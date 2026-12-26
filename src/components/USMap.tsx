import React, { useMemo, useState } from 'react';
import { geoAlbersUsa, geoPath } from 'd3-geo';
import { scaleDiverging, scaleSequentialLog, scaleSequential } from 'd3-scale';
import { interpolateRdYlGn, interpolateYlGnBu, interpolateViridis, interpolateTurbo } from 'd3-scale-chromatic';
import * as topojson from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import statesAtlas from 'us-atlas/states-10m.json';
import countiesAtlas from 'us-atlas/counties-10m.json';
import type { CountyRecord, MapMode, StateRecord } from '../types';
import { adjustForInflation, fmtInt, fmtPct, fmtUsd } from '../utils/format';

interface USMapProps {
  mode: MapMode;
  geoLevel: 'county' | 'state';
  year: number;
  cagrHorizon: 'cagr5' | 'cagr10' | 'cagr25';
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

  // Precompute SVG paths once from bundled us-atlas TopoJSON
  const { stateFeatures, countyFeatures, stateBordersPath } = useMemo(() => {
    const projection = geoAlbersUsa().scale(1280).translate([WIDTH / 2, HEIGHT / 2]);
    const pathGen = geoPath(projection);

    const stTopo = statesAtlas as unknown as Topology<{ states: GeometryCollection }>;
    const coTopo = countiesAtlas as unknown as Topology<{ counties: GeometryCollection }>;

    const stGeo = topojson.feature(stTopo, stTopo.objects.states);
    const coGeo = topojson.feature(coTopo, coTopo.objects.counties);
    const stMesh = topojson.mesh(stTopo, stTopo.objects.states, (a, b) => a !== b);

    return {
      stateFeatures: stGeo.features
        .map((f) => ({
          id: String(f.id).padStart(2, '0'),
          d: pathGen(f) || '',
        }))
        .filter((f) => f.d),
      countyFeatures: coGeo.features
        .map((f) => ({
          id: String(f.id).padStart(5, '0'),
          d: pathGen(f) || '',
        }))
        .filter((f) => f.d),
      stateBordersPath: pathGen(stMesh) || '',
    };
  }, []);

  // Compute value extractor & color scale for current mode
  const { getValue, colorScale, legendStops, legendTitle, formatVal } = useMemo(() => {
    if (mode === 'forecast_ml' || mode === 'forecast_custom') {
      const scale = scaleDiverging<string>(interpolateRdYlGn).domain([-2.0, 0, 2.0]).clamp(true);
      const getVal = (id: string): number | null => {
        if (geoLevel === 'state') {
          if (mode === 'forecast_ml') return states[id]?.forecastExcessCagr ?? null;
          // Pop-weighted custom state average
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
          { val: -1.0, label: '-1.0%' },
          { val: 0, label: 'US Avg' },
          { val: 1.0, label: '+1.0%' },
          { val: 2.0, label: '+2.0%/yr' },
        ],
        legendTitle:
          mode === 'forecast_ml'
            ? 'Predicted 3-Yr Excess Annual Appreciation vs. U.S. Median (2025–2028)'
            : 'Custom Factor Score — Relative Expected Growth vs. U.S. Median',
        formatVal: (v: number | null) => (v === null ? 'No data' : `${fmtPct(v, true, 2)}/yr vs avg`),
      };
    }

    if (mode === 'farm_land') {
      const maxDomain = useReal ? 18000 : year < 1975 ? 1200 : year < 2000 ? 6000 : 18000;
      const minDomain = useReal ? 400 : year < 1975 ? 15 : year < 2000 ? 150 : 400;
      const scale = scaleSequentialLog(interpolateViridis).domain([minDomain, maxDomain]).clamp(true);
      const getVal = (id: string): number | null => {
        const stFips = id.length === 5 ? id.slice(0, 2) : id;
        const nom = states[stFips]?.farm?.[String(year)] ?? null;
        return adjustForInflation(nom, year, cpi, cpiBaseYear, useReal);
      };
      return {
        getValue: getVal,
        colorScale: (v: number) => scale(Math.max(minDomain, v)),
        legendStops: [minDomain, Math.sqrt(minDomain * maxDomain), maxDomain].map((v) => ({
          val: v,
          label: fmtUsd(v, true) + '/ac',
        })),
        legendTitle: `USDA Farm Real Estate Value per Acre (${year}${useReal ? `, Real ${cpiBaseYear}$` : ', Nominal'})`,
        formatVal: (v: number | null) => (v === null ? 'No USDA data' : `${fmtUsd(v)}/acre`),
      };
    }

    if (mode === 'res_land') {
      const scale = scaleSequentialLog(interpolateTurbo).domain([15000, 1500000]).clamp(true);
      const getVal = (id: string): number | null => {
        if (geoLevel === 'state') {
          const nom = states[id]?.resLandPerAcre?.[String(year)] ?? states[id]?.latestResPerAcre ?? null;
          return adjustForInflation(nom, year, cpi, cpiBaseYear, useReal);
        }
        const c = counties[id];
        if (!c) return null;
        const nom = year <= 2014 ? c.la12 : year <= 2019 ? c.la17 : year <= 2022 ? c.la22 : c.la25;
        return adjustForInflation(nom, year, cpi, cpiBaseYear, useReal);
      };
      return {
        getValue: getVal,
        colorScale: (v: number) => scale(Math.max(15000, v)),
        legendStops: [
          { val: 20000, label: '$20k/ac' },
          { val: 150000, label: '$150k/ac' },
          { val: 1200000, label: '$1.2M+/ac' },
        ],
        legendTitle: `FHFA Residential Land Value per Acre (${year}${useReal ? `, Real ${cpiBaseYear}$` : ', Nominal'})`,
        formatVal: (v: number | null) => (v === null ? 'No FHFA data' : `${fmtUsd(v, true)}/acre`),
      };
    }

    if (mode === 'res_share') {
      const scale = scaleSequential(interpolateYlGnBu).domain([10, 62]).clamp(true);
      const getVal = (id: string): number | null =>
        geoLevel === 'state' ? states[id]?.latestLandShare ?? null : counties[id]?.ls ?? null;
      return {
        getValue: getVal,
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

    // county_cagr
    const scale = scaleSequential(interpolateYlGnBu).domain([1, 10]).clamp(true);
    const getVal = (id: string): number | null => {
      if (geoLevel === 'state') {
        const vals = Object.values(counties)
          .filter((c) => c.sf === id && c[cagrHorizon] !== null)
          .map((c) => c[cagrHorizon] as number);
        return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      }
      return counties[id]?.[cagrHorizon] ?? null;
    };
    const horizonLbl = cagrHorizon === 'cagr5' ? '5-Yr (2020–25)' : cagrHorizon === 'cagr10' ? '10-Yr (2015–25)' : '25-Yr (2000–25)';
    return {
      getValue: getVal,
      colorScale: (v: number) => scale(v),
      legendStops: [
        { val: 1, label: '1%/yr' },
        { val: 5.5, label: '5.5%/yr' },
        { val: 10, label: '10%+/yr' },
      ],
      legendTitle: `Historical Annualized Appreciation — FHFA HPI ${horizonLbl}`,
      formatVal: (v: number | null) => (v === null ? 'No data' : `${fmtPct(v, false, 2)}/yr`),
    };
  }, [mode, geoLevel, year, cagrHorizon, useReal, cpi, cpiBaseYear, states, counties, customScores]);

  const effectiveLevel = mode === 'farm_land' ? 'state' : geoLevel;

  const handleMouseMove = (e: React.MouseEvent<SVGPathElement>, id: string, level: 'county' | 'state') => {
    const val = getValue(id);
    if (level === 'county') {
      const c = counties[id];
      const title = c ? `${c.n}, ${c.s}` : `FIPS ${id}`;
      const secondary =
        c && mode.startsWith('forecast') && c.drv?.[0]
          ? `Top driver: ${c.drv[0].label} (${c.drv[0].impact >= 0 ? '+' : ''}${c.drv[0].impact}%/yr)`
          : c
          ? `Pop: ${fmtInt(c.pop)} · Land: ${c.la25 ? fmtUsd(c.la25, true) + '/ac' : 'N/A'}`
          : undefined;
      setHover({
        x: e.clientX,
        y: e.clientY,
        title,
        subtitle: c ? `FIPS ${id} · Pop ${fmtInt(c.pop)}` : 'No Census match',
        primaryLabel: mode.startsWith('forecast') ? 'Forecast' : 'Value',
        primaryValue: formatVal(val),
        secondary,
      });
    } else {
      const st = states[id];
      setHover({
        x: e.clientX,
        y: e.clientY,
        title: st ? st.name : `State ${id}`,
        subtitle: st ? `${st.abbr} · ${st.countyCount} scored counties` : '',
        primaryLabel: mode === 'farm_land' ? `${year} Farmland` : 'State Value',
        primaryValue: formatVal(val),
        secondary: st?.latestFarm ? `2026 Farmland: ${fmtUsd(st.latestFarm)}/ac` : undefined,
      });
    }
  };

  return (
    <div className="relative flex h-full w-full flex-col justify-between">
      {/* Legend Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/40 px-4 py-2.5">
        <div className="text-xs font-medium text-slate-300">{legendTitle}</div>
        <div className="flex items-center gap-2">
          <div className="flex h-2.5 w-40 overflow-hidden rounded-full border border-slate-700">
            {Array.from({ length: 24 }, (_, i) => {
              const first = legendStops[0].val;
              const last = legendStops[legendStops.length - 1].val;
              const v = first + (i / 23) * (last - first);
              return <div key={i} className="h-full flex-1" style={{ backgroundColor: colorScale(v) }} />;
            })}
          </div>
          <div className="flex gap-2.5 font-mono text-[10px] text-slate-400">
            {legendStops.map((s, i) => (
              <span key={i}>{s.label}</span>
            ))}
          </div>
        </div>
      </div>

      {/* Main Choropleth SVG */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-2 sm:p-4">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="max-h-full w-full select-none">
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
                    strokeWidth={isSelected ? 2 : 0.3}
                    className="cursor-pointer transition-opacity hover:opacity-85"
                    onMouseMove={(e) => handleMouseMove(e, feat.id, 'county')}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => onSelect(feat.id, 'county')}
                  />
                );
              })}
              {/* Crisp state boundary overlay */}
              <path d={stateBordersPath} fill="none" stroke="#020617" strokeWidth="1.15" strokeOpacity="0.85" className="pointer-events-none" />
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
                    strokeWidth={isSelected ? 2.5 : 1}
                    className="cursor-pointer transition-opacity hover:opacity-85"
                    onMouseMove={(e) => handleMouseMove(e, feat.id, 'state')}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => onSelect(feat.id, 'state')}
                  />
                );
              })}
            </g>
          )}
        </svg>

        {/* Bottom hint */}
        <div className="pointer-events-none absolute bottom-3 left-4 rounded-md border border-slate-800 bg-slate-950/80 px-2.5 py-1 text-[11px] text-slate-400 backdrop-blur">
          Click any {effectiveLevel} to inspect full historical trajectory & forecast drivers
        </div>
      </div>

      {/* Fixed Hover Tooltip */}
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
