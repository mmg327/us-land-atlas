import React, { useMemo, useRef, useState } from 'react';
import { geoAlbersUsa, geoPath } from 'd3-geo';
import { scaleDiverging, scaleSequentialLog, scaleSequential } from 'd3-scale';
import { interpolateRdYlGn, interpolateYlGnBu, interpolateViridis, interpolateTurbo } from 'd3-scale-chromatic';
import { Maximize2, Minus, Plus } from 'lucide-react';
import * as topojson from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import statesAtlas from 'us-atlas/states-10m.json';
import countiesAtlas from 'us-atlas/counties-10m.json';
import type { BacktestReplayData, CountyRecord, MapMode, ReplayMetric, StateRecord } from '../types';
import { adjustForInflation, fmtInt, fmtPct, fmtUsd } from '../utils/format';

interface USMapProps {
  mode: MapMode;
  geoLevel: 'county' | 'state';
  year: number;
  cagrHorizon: 'cagr5' | 'cagr10' | 'cagr25';
  replayHorizon: string;
  replayMetric: ReplayMetric;
  backtestReplay: BacktestReplayData | null;
  farmLayerMetric: 'forecast' | 'cap_rate' | 'county_rent';
  useReal: boolean;
  cpi: Record<string, number>;
  cpiBaseYear: number;
  states: Record<string, StateRecord>;
  counties: Record<string, CountyRecord>;
  customScores: Record<string, number>;
  selectedFips: string | null;
  onSelect: (fips: string, level: 'county' | 'state') => void;
}

interface HoverInfo {
  x: number;
  y: number;
  title: string;
  subtitle: string;
  primaryLabel: string;
  primaryValue: string;
  secondary?: string;
}

const WIDTH = 975;
const HEIGHT = 610;

export const USMap: React.FC<USMapProps> = ({
  mode,
  geoLevel,
  year,
  cagrHorizon,
  replayHorizon,
  replayMetric,
  backtestReplay,
  farmLayerMetric,
  useReal,
  cpi,
  cpiBaseYear,
  states,
  counties,
  customScores,
  selectedFips,
  onSelect,
}) => {
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [zoom, setZoom] = useState({ k: 1, x: 0, y: 0 });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStart = useRef<{ dist: number; k: number; cx: number; cy: number; x: number; y: number } | null>(null);
  const dragStart = useRef<{ sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);

  // Precompute SVG paths + state bounding boxes for instant Zoom-to-State!
  const { stateFeatures, countyFeatures, stateBordersPath, stateBounds } = useMemo(() => {
    const projection = geoAlbersUsa().scale(1280).translate([WIDTH / 2, HEIGHT / 2]);
    const pathGen = geoPath(projection);

    const stTopo = statesAtlas as unknown as Topology<{ states: GeometryCollection }>;
    const coTopo = countiesAtlas as unknown as Topology<{ counties: GeometryCollection }>;

    const stGeo = topojson.feature(stTopo, stTopo.objects.states);
    const coGeo = topojson.feature(coTopo, coTopo.objects.counties);
    const stMesh = topojson.mesh(stTopo, stTopo.objects.states, (a, b) => a !== b);

    const boundsMap: Record<string, [[number, number], [number, number]]> = {};
    const stFeats = stGeo.features
      .map((f) => {
        const id = String(f.id).padStart(2, '0');
        const d = pathGen(f) || '';
        if (d) boundsMap[id] = pathGen.bounds(f);
        return { id, d };
      })
      .filter((f) => f.d);

    return {
      stateFeatures: stFeats,
      countyFeatures: coGeo.features
        .map((f) => ({ id: String(f.id).padStart(5, '0'), d: pathGen(f) || '' }))
        .filter((f) => f.d),
      stateBordersPath: pathGen(stMesh) || '',
      stateBounds: boundsMap,
    };
  }, []);

  const clampZoom = (k: number, x: number, y: number) => {
    const nk = Math.max(1, Math.min(10, k));
    if (nk === 1) return { k: 1, x: 0, y: 0 };
    const maxX = WIDTH * 0.25;
    const minX = WIDTH - WIDTH * nk - maxX;
    const maxY = HEIGHT * 0.25;
    const minY = HEIGHT - HEIGHT * nk - maxY;
    return { k: nk, x: Math.max(minX, Math.min(maxX, x)), y: Math.max(minY, Math.min(maxY, y)) };
  };

  const zoomAroundCenter = (factor: number) => {
    setZoom((z) => {
      const nk = Math.max(1, Math.min(10, z.k * factor));
      const cx = WIDTH / 2;
      const cy = HEIGHT / 2;
      const nx = cx - ((cx - z.x) / z.k) * nk;
      const ny = cy - ((cy - z.y) / z.k) * nk;
      return clampZoom(nk, nx, ny);
    });
  };

  const zoomToState = (stFips: string) => {
    if (!stFips) {
      setZoom({ k: 1, x: 0, y: 0 });
      return;
    }
    const b = stateBounds[stFips];
    if (!b) return;
    const [[x0, y0], [x1, y1]] = b;
    const bw = Math.max(10, x1 - x0);
    const bh = Math.max(10, y1 - y0);
    const k = Math.max(1.5, Math.min(8, 0.78 / Math.max(bw / WIDTH, bh / HEIGHT)));
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    setZoom(clampZoom(k, WIDTH / 2 - cx * k, HEIGHT / 2 - cy * k));
  };

  const clientToSvg = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return { x: WIDTH / 2, y: HEIGHT / 2 };
    return {
      x: ((clientX - rect.left) / rect.width) * WIDTH,
      y: ((clientY - rect.top) / rect.height) * HEIGHT,
    };
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.25 : 0.8;
    const pt = clientToSvg(e.clientX, e.clientY);
    setZoom((z) => {
      const nk = Math.max(1, Math.min(10, z.k * factor));
      const nx = pt.x - ((pt.x - z.x) / z.k) * nk;
      const ny = pt.y - ((pt.y - z.y) / z.k) * nk;
      return clampZoom(nk, nx, ny);
    });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'touch') setHover(null);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) {
      dragStart.current = { sx: e.clientX, sy: e.clientY, ox: zoom.x, oy: zoom.y, moved: false };
      pinchStart.current = null;
    } else if (pointers.current.size === 2) {
      const [p1, p2] = [...pointers.current.values()];
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
      const mid = clientToSvg((p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
      pinchStart.current = { dist, k: zoom.k, cx: mid.x, cy: mid.y, x: zoom.x, y: zoom.y };
      dragStart.current = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size === 2 && pinchStart.current) {
      const [p1, p2] = [...pointers.current.values()];
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
      const ps = pinchStart.current;
      const nk = Math.max(1, Math.min(10, ps.k * (dist / ps.dist)));
      const nx = ps.cx - ((ps.cx - ps.x) / ps.k) * nk;
      const ny = ps.cy - ((ps.cy - ps.y) / ps.k) * nk;
      setZoom(clampZoom(nk, nx, ny));
      return;
    }

    if (pointers.current.size === 1 && dragStart.current && zoom.k > 1) {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect || !rect.width) return;
      const dxClient = e.clientX - dragStart.current.sx;
      const dyClient = e.clientY - dragStart.current.sy;
      if (Math.hypot(dxClient, dyClient) > 5) dragStart.current.moved = true;
      const dxSvg = (dxClient / rect.width) * WIDTH;
      const dySvg = (dyClient / rect.height) * HEIGHT;
      setZoom((z) => clampZoom(z.k, dragStart.current!.ox + dxSvg, dragStart.current!.oy + dySvg));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinchStart.current = null;
    if (pointers.current.size === 0) {
      setTimeout(() => {
        dragStart.current = null;
      }, 20);
    }
  };

  const effectiveLevel: 'county' | 'state' =
    mode === 'farm_land'
      ? 'state'
      : mode === 'farm_forecast'
      ? farmLayerMetric === 'county_rent'
        ? 'county'
        : 'state'
      : mode === 'backtest_replay'
      ? 'county'
      : geoLevel;

  // Compute value extractor & color scale for current mode
  const { getValue, colorScale, legendStops, legendTitle, formatVal } = useMemo(() => {
    if (mode === 'forecast_ml' || mode === 'forecast_custom') {
      const scale = scaleDiverging<string>(interpolateRdYlGn).domain([-2.0, 0, 2.0]).clamp(true);
      const getVal = (id: string): number | null => {
        if (effectiveLevel === 'state') {
          if (mode === 'forecast_ml') return states[id]?.forecastExcessCagr ?? null;
          let pSum = 0, wSum = 0;
          for (const c of Object.values(counties)) {
            if (c.sf === id && customScores[c.f] !== undefined) {
              pSum += c.pop;
              wSum += c.pop * customScores[c.f];
            }
          }
          return pSum ? wSum / pSum : null;
        }
        return mode === 'forecast_ml' ? counties[id]?.fc ?? null : customScores[id] ?? null;
      };
      return {
        getValue: getVal,
        colorScale: (v: number) => scale(v),
        legendStops: [
          { val: -2.0, label: '-2.0%/yr' },
          { val: 0, label: 'US Avg' },
          { val: 2.0, label: '+2.0%/yr' },
        ],
        legendTitle:
          mode === 'forecast_ml'
            ? '10-Signal ML Forecast — Predicted Excess Growth vs. U.S. Median (2025–2028)'
            : 'Custom 10-Factor Score — Live Relative Expected Growth',
        formatVal: (v: number | null) => (v === null ? 'No data' : `${fmtPct(v, true, 2)}/yr vs avg`),
      };
    }

    if (mode === 'backtest_replay') {
      const horizonMap = backtestReplay?.[replayHorizon] ?? {};
      const domain = replayMetric === 'predicted' ? [-2.0, 0, 2.0] : [-4.0, 0, 4.0];
      const scale = scaleDiverging<string>(interpolateRdYlGn).domain(domain).clamp(true);
      const getVal = (id: string): number | null => {
        const pair = horizonMap[id];
        if (!pair) return null;
        if (replayMetric === 'predicted') return pair[0];
        if (replayMetric === 'actual') return pair[1];
        return pair[1] - pair[0]; // actual minus predicted surprise
      };
      return {
        getValue: getVal,
        colorScale: (v: number) => scale(v),
        legendStops: [
          { val: domain[0], label: `${domain[0]}%/yr` },
          { val: 0, label: replayMetric === 'error' ? 'Exact' : 'US Avg' },
          { val: domain[2], label: `+${domain[2]}%/yr` },
        ],
        legendTitle: `Walk-Forward Backtest Replay (${replayHorizon}): ${
          replayMetric === 'predicted' ? 'Model OOS Prediction' : replayMetric === 'actual' ? 'Actual Realized Excess Growth' : 'Realized Surprise (Actual − Predicted)'
        }`,
        formatVal: (v: number | null) => (v === null ? 'Not in test set' : `${fmtPct(v, true, 2)}/yr`),
      };
    }

    if (mode === 'farm_forecast') {
      if (farmLayerMetric === 'county_rent') {
        const scale = scaleSequentialLog(interpolateViridis).domain([25, 350]).clamp(true);
        return {
          getValue: (id: string) => counties[id]?.rc ?? null,
          colorScale: (v: number) => scale(Math.max(25, v)),
          legendStops: [
            { val: 30, label: '$30/ac' },
            { val: 120, label: '$120/ac' },
            { val: 320, label: '$320+/ac' },
          ],
          legendTitle: 'USDA NASS County Cropland Cash Rent (2024–2026, $/acre/yr)',
          formatVal: (v: number | null) => (v === null ? 'No USDA rent data' : `${fmtUsd(v)}/ac/yr`),
        };
      }
      if (farmLayerMetric === 'cap_rate') {
        const scale = scaleSequential(interpolateYlGnBu).domain([1.0, 4.5]).clamp(true);
        return {
          getValue: (id: string) => states[id]?.agCapRate ?? null,
          colorScale: (v: number) => scale(v),
          legendStops: [
            { val: 1.0, label: '1.0%' },
            { val: 2.75, label: '2.75%' },
            { val: 4.5, label: '4.5%+' },
          ],
          legendTitle: 'State Cropland Cash-Rent Yield / Cap Rate (Rent ÷ Land Value)',
          formatVal: (v: number | null) => (v === null ? 'No USDA data' : `${v.toFixed(2)}% yield`),
        };
      }
      const scale = scaleDiverging<string>(interpolateRdYlGn).domain([-2.0, 0, 2.0]).clamp(true);
      return {
        getValue: (id: string) => states[id]?.farmForecastExcess ?? null,
        colorScale: (v: number) => scale(v),
        legendStops: [
          { val: -2.0, label: '-2.0%/yr' },
          { val: 0, label: 'US Avg' },
          { val: 2.0, label: '+2.0%/yr' },
        ],
        legendTitle: 'Dedicated Farmland Forecast — Predicted Excess Growth (2026–2029)',
        formatVal: (v: number | null) => (v === null ? 'No forecast' : `${fmtPct(v, true, 2)}/yr vs avg`),
      };
    }

    if (mode === 'fema_risk') {
      // Inverted RdYlGn so Green = Safer (0), Red = High Hazard (100)
      const scale = scaleDiverging<string>(interpolateRdYlGn).domain([100, 50, 0]).clamp(true);
      const getVal = (id: string): number | null => {
        if (effectiveLevel === 'state') {
          const vals = Object.values(counties).filter((c) => c.sf === id && c.fema != null).map((c) => c.fema as number);
          return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        }
        return counties[id]?.fema ?? null;
      };
      return {
        getValue: getVal,
        colorScale: (v: number) => scale(v),
        legendStops: [
          { val: 10, label: 'Low Risk (10)' },
          { val: 50, label: 'Moderate (50)' },
          { val: 95, label: 'High Risk (95)' },
        ],
        legendTitle: 'FEMA National Risk Index v1.20 — Flood, Wildfire, Hurricane & Heat Exposure',
        formatVal: (v: number | null) => (v === null ? 'No FEMA data' : `Risk ${v.toFixed(1)} / 100`),
      };
    }

    if (mode === 'farm_land') {
      const maxDomain = useReal ? 18000 : year < 1975 ? 1200 : year < 2000 ? 6000 : 18000;
      const minDomain = useReal ? 400 : year < 1975 ? 15 : year < 2000 ? 150 : 400;
      const scale = scaleSequentialLog(interpolateViridis).domain([minDomain, maxDomain]).clamp(true);
      return {
        getValue: (id: string) => {
          const stFips = id.length === 5 ? id.slice(0, 2) : id;
          return adjustForInflation(states[stFips]?.farm?.[String(year)] ?? null, year, cpi, cpiBaseYear, useReal);
        },
        colorScale: (v: number) => scale(Math.max(minDomain, v)),
        legendStops: [minDomain, Math.sqrt(minDomain * maxDomain), maxDomain].map((v) => ({ val: v, label: fmtUsd(v, true) + '/ac' })),
        legendTitle: `USDA Farm Real Estate $/Acre (${year}${useReal ? `, Real ${cpiBaseYear}$` : ', Nominal'})`,
        formatVal: (v: number | null) => (v === null ? 'No USDA data' : `${fmtUsd(v)}/acre`),
      };
    }

    if (mode === 'res_land') {
      const scale = scaleSequentialLog(interpolateTurbo).domain([15000, 1500000]).clamp(true);
      return {
        getValue: (id: string) => {
          if (effectiveLevel === 'state') {
            return adjustForInflation(states[id]?.resLandPerAcre?.[String(year)] ?? states[id]?.latestResPerAcre ?? null, year, cpi, cpiBaseYear, useReal);
          }
          const c = counties[id];
          if (!c) return null;
          const nom = year <= 2014 ? c.la12 : year <= 2019 ? c.la17 : year <= 2022 ? c.la22 : c.la25;
          return adjustForInflation(nom, year, cpi, cpiBaseYear, useReal);
        },
        colorScale: (v: number) => scale(Math.max(15000, v)),
        legendStops: [
          { val: 20000, label: '$20k/ac' },
          { val: 150000, label: '$150k/ac' },
          { val: 1200000, label: '$1.2M+/ac' },
        ],
        legendTitle: `FHFA Residential Land $/Acre (${year}${useReal ? `, Real ${cpiBaseYear}$` : ', Nominal'})`,
        formatVal: (v: number | null) => (v === null ? 'No FHFA data' : `${fmtUsd(v, true)}/acre`),
      };
    }

    if (mode === 'res_share') {
      const scale = scaleSequential(interpolateYlGnBu).domain([10, 62]).clamp(true);
      return {
        getValue: (id: string) => (effectiveLevel === 'state' ? states[id]?.latestLandShare ?? null : counties[id]?.ls ?? null),
        colorScale: (v: number) => scale(v),
        legendStops: [
          { val: 12, label: '12%' },
          { val: 35, label: '35%' },
          { val: 60, label: '60%+' },
        ],
        legendTitle: 'Land Share of Total Single-Family Property Value (FHFA)',
        formatVal: (v: number | null) => (v === null ? 'No data' : `${v.toFixed(1)}% land`),
      };
    }

    const scale = scaleSequential(interpolateYlGnBu).domain([1, 10]).clamp(true);
    const horizonLbl = cagrHorizon === 'cagr5' ? '5-Yr (2020–25)' : cagrHorizon === 'cagr10' ? '10-Yr (2015–25)' : '25-Yr (2000–25)';
    return {
      getValue: (id: string) => {
        if (effectiveLevel === 'state') {
          const vals = Object.values(counties).filter((c) => c.sf === id && c[cagrHorizon] !== null).map((c) => c[cagrHorizon] as number);
          return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        }
        return counties[id]?.[cagrHorizon] ?? null;
      },
      colorScale: (v: number) => scale(v),
      legendStops: [
        { val: 1, label: '1%/yr' },
        { val: 5.5, label: '5.5%/yr' },
        { val: 10, label: '10%+/yr' },
      ],
      legendTitle: `Historical Annualized Appreciation — FHFA HPI ${horizonLbl}`,
      formatVal: (v: number | null) => (v === null ? 'No data' : `${fmtPct(v, false, 2)}/yr`),
    };
  }, [mode, effectiveLevel, year, cagrHorizon, replayHorizon, replayMetric, backtestReplay, farmLayerMetric, useReal, cpi, cpiBaseYear, states, counties, customScores]);

  const sortedStateOpts = useMemo(
    () => Object.values(states).sort((a, b) => a.name.localeCompare(b.name)),
    [states]
  );

  const handleFeatureHover = (e: React.PointerEvent<SVGPathElement>, id: string, level: 'county' | 'state') => {
    if (e.pointerType === 'touch') return;
    const val = getValue(id);
    if (level === 'county') {
      const c = counties[id];
      const title = c ? `${c.n}, ${c.s}` : `FIPS ${id}`;
      let secondary: string | undefined;
      if (mode === 'backtest_replay' && backtestReplay?.[replayHorizon]?.[id]) {
        const [p, a] = backtestReplay[replayHorizon][id];
        secondary = `Pred: ${fmtPct(p, true, 2)}/yr · Actual: ${fmtPct(a, true, 2)}/yr`;
      } else if (mode === 'fema_risk' && c?.femaH) {
        secondary = `Rating: ${c.femaR} · Top hazard: ${c.femaH}`;
      } else if (c && mode.startsWith('forecast') && c.drv?.[0]) {
        secondary = `Top driver: ${c.drv[0].label} (${c.drv[0].impact >= 0 ? '+' : ''}${c.drv[0].impact}%/yr)`;
      } else if (c) {
        secondary = `Pop: ${fmtInt(c.pop)} · Med Inc: ${c.inc ? fmtUsd(c.inc, true) : 'N/A'}`;
      }
      setHover({
        x: e.clientX,
        y: e.clientY,
        title,
        subtitle: c ? `FIPS ${id} · ${c.zc ?? 0} ZIPs` : '',
        primaryLabel: mode === 'backtest_replay' ? replayHorizon : 'Value',
        primaryValue: formatVal(val),
        secondary,
      });
    } else {
      const st = states[id];
      setHover({
        x: e.clientX,
        y: e.clientY,
        title: st ? st.name : `State ${id}`,
        subtitle: st ? `${st.abbr} · Cap Rate: ${st.agCapRate ? st.agCapRate + '%' : 'N/A'}` : '',
        primaryLabel: mode === 'farm_land' ? `${year} Farmland` : 'State Value',
        primaryValue: formatVal(val),
        secondary: st?.cropCashRent ? `Cropland Rent: ${fmtUsd(st.cropCashRent)}/ac/yr` : undefined,
      });
    }
  };

  const handleFeatureClick = (id: string, level: 'county' | 'state') => {
    if (dragStart.current?.moved) return;
    onSelect(id, level);
  };

  return (
    <div className="relative flex h-full w-full flex-col justify-between">
      {/* Legend Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/40 px-3 py-2 sm:px-4">
        <div className="text-[11px] font-medium text-slate-300 sm:text-xs">{legendTitle}</div>
        <div className="flex items-center gap-2">
          <div className="flex h-2 w-28 overflow-hidden rounded-full border border-slate-700 sm:h-2.5 sm:w-36">
            {Array.from({ length: 24 }, (_, i) => {
              const first = legendStops[0].val;
              const last = legendStops[legendStops.length - 1].val;
              const v = first + (i / 23) * (last - first);
              return <div key={i} className="h-full flex-1" style={{ backgroundColor: colorScale(v) }} />;
            })}
          </div>
          <div className="flex gap-2 font-mono text-[9px] text-slate-400 sm:text-[10px]">
            {legendStops.map((s, i) => (
              <span key={i}>{s.label}</span>
            ))}
          </div>
        </div>
      </div>

      {/* Main Zoomable/Pannable Choropleth SVG */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-1 sm:p-3">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="max-h-full w-full touch-none select-none"
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <g transform={`translate(${zoom.x},${zoom.y}) scale(${zoom.k})`}>
            {effectiveLevel === 'county' ? (
              <g>
                {countyFeatures.map((feat) => {
                  const val = getValue(feat.id);
                  const isSelected = selectedFips === feat.id;
                  return (
                    <path
                      key={feat.id}
                      d={feat.d}
                      fill={val !== null ? colorScale(val) : '#1e293b'}
                      stroke={isSelected ? '#ffffff' : '#0f172a'}
                      strokeWidth={(isSelected ? 2.2 : 0.3) / Math.sqrt(zoom.k)}
                      className="cursor-pointer transition-opacity hover:opacity-85"
                      onPointerMove={(e) => handleFeatureHover(e, feat.id, 'county')}
                      onPointerLeave={() => setHover(null)}
                      onClick={() => handleFeatureClick(feat.id, 'county')}
                    />
                  );
                })}
                <path
                  d={stateBordersPath}
                  fill="none"
                  stroke="#020617"
                  strokeWidth={1.15 / Math.sqrt(zoom.k)}
                  strokeOpacity="0.85"
                  className="pointer-events-none"
                />
              </g>
            ) : (
              <g>
                {stateFeatures.map((feat) => {
                  const val = getValue(feat.id);
                  const isSelected = selectedFips === feat.id;
                  return (
                    <path
                      key={feat.id}
                      d={feat.d}
                      fill={val !== null ? colorScale(val) : '#1e293b'}
                      stroke={isSelected ? '#ffffff' : '#020617'}
                      strokeWidth={(isSelected ? 2.5 : 1) / Math.sqrt(zoom.k)}
                      className="cursor-pointer transition-opacity hover:opacity-85"
                      onPointerMove={(e) => handleFeatureHover(e, feat.id, 'state')}
                      onPointerLeave={() => setHover(null)}
                      onClick={() => handleFeatureClick(feat.id, 'state')}
                    />
                  );
                })}
              </g>
            )}
          </g>
        </svg>

        {/* Top-Right Floating Zoom & State-Focus Toolbar (Super Handy on Phone!) */}
        <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
          <select
            aria-label="Zoom to state"
            onChange={(e) => zoomToState(e.target.value)}
            defaultValue=""
            className="rounded-lg border border-slate-700/90 bg-slate-950/90 px-2 py-1 text-[11px] text-slate-200 shadow-lg backdrop-blur focus:border-emerald-500 focus:outline-none"
          >
            <option value="">Zoom to State...</option>
            {sortedStateOpts.map((s) => (
              <option key={s.fips} value={s.fips}>
                {s.name}
              </option>
            ))}
          </select>
          <div className="flex items-center overflow-hidden rounded-lg border border-slate-700/90 bg-slate-950/90 shadow-lg backdrop-blur">
            <button
              onClick={() => zoomAroundCenter(1.5)}
              className="p-1.5 text-slate-300 transition hover:bg-slate-800 hover:text-white"
              title="Zoom in"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => zoomAroundCenter(0.67)}
              className="border-x border-slate-800 p-1.5 text-slate-300 transition hover:bg-slate-800 hover:text-white"
              title="Zoom out"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setZoom({ k: 1, x: 0, y: 0 })}
              className="p-1.5 text-slate-300 transition hover:bg-slate-800 hover:text-white"
              title="Reset zoom"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Bottom hint */}
        <div className="pointer-events-none absolute bottom-2 left-3 rounded-md border border-slate-800 bg-slate-950/80 px-2 py-0.5 text-[10px] text-slate-400 backdrop-blur sm:text-[11px]">
          {zoom.k > 1 ? `Zoom ${zoom.k.toFixed(1)}× · Drag to pan · Tap ${effectiveLevel} to inspect` : `Pinch/scroll to zoom · Tap any ${effectiveLevel} to inspect`}
        </div>
      </div>

      {/* Desktop Hover Tooltip */}
      {hover && (
        <div
          className="pointer-events-none fixed z-50 max-w-xs rounded-lg border border-slate-700 bg-slate-950/95 px-3 py-2 text-xs shadow-2xl backdrop-blur"
          style={{ left: Math.min(hover.x + 14, window.innerWidth - 260), top: Math.max(12, hover.y - 72) }}
        >
          <div className="font-semibold text-white">{hover.title}</div>
          {hover.subtitle && <div className="text-[10px] text-slate-400">{hover.subtitle}</div>}
          <div className="mt-1.5 flex items-baseline justify-between gap-4 border-t border-slate-800 pt-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">{hover.primaryLabel}</span>
            <span className="font-mono font-semibold text-emerald-300">{hover.primaryValue}</span>
          </div>
          {hover.secondary && <div className="mt-0.5 text-[10px] text-slate-300">{hover.secondary}</div>}
        </div>
      )}
    </div>
  );
};
