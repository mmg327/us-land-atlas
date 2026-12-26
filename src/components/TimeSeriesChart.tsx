import React, { useState, useMemo } from 'react';

export interface SeriesPoint {
  x: number;
  y: number;
  label?: string;
}

export interface ChartSeries {
  id: string;
  name: string;
  color: string;
  data: SeriesPoint[];
  dashed?: boolean;
  area?: boolean;
}

export interface ChartAnnotation {
  x: number;
  label: string;
}

interface TimeSeriesChartProps {
  series: ChartSeries[];
  height?: number;
  yFormat?: (v: number) => string;
  annotations?: ChartAnnotation[];
  highlightX?: number | null;
  logScale?: boolean;
  emptyText?: string;
}

export const TimeSeriesChart: React.FC<TimeSeriesChartProps> = ({
  series,
  height = 240,
  yFormat = (v) => String(Math.round(v)),
  annotations = [],
  highlightX = null,
  logScale = false,
  emptyText = 'No time series data available.',
}) => {
  const [hoverX, setHoverX] = useState<number | null>(null);

  const validSeries = useMemo(
    () => series.map((s) => ({ ...s, data: s.data.filter((d) => Number.isFinite(d.y) && (!logScale || d.y > 0)) })).filter((s) => s.data.length > 0),
    [series, logScale]
  );

  const bounds = useMemo(() => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const s of validSeries) {
      for (const p of s.data) {
        xs.push(p.x);
        ys.push(p.y);
      }
    }
    if (!xs.length) return null;
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    let minY = Math.min(...ys);
    let maxY = Math.max(...ys);
    if (logScale) {
      minY = Math.max(1e-3, minY * 0.85);
      maxY = maxY * 1.15;
    } else {
      const pad = (maxY - minY) * 0.1 || Math.abs(maxY) * 0.1 || 1;
      minY = minY >= 0 ? Math.max(0, minY - pad * 0.5) : minY - pad;
      maxY = maxY + pad;
    }
    return { minX, maxX, minY, maxY };
  }, [validSeries, logScale]);

  if (!bounds) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-slate-800 bg-slate-900/50 text-xs text-slate-500" style={{ height }}>
        {emptyText}
      </div>
    );
  }

  const width = 760;
  const padL = 62;
  const padR = 20;
  const padT = 18;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const mapX = (x: number) =>
    bounds.maxX === bounds.minX ? padL + innerW / 2 : padL + ((x - bounds.minX) / (bounds.maxX - bounds.minX)) * innerW;

  const mapY = (y: number) => {
    if (logScale) {
      const lMin = Math.log10(bounds.minY);
      const lMax = Math.log10(bounds.maxY);
      const ly = Math.log10(Math.max(bounds.minY, y));
      return padT + innerH - ((ly - lMin) / (lMax - lMin || 1)) * innerH;
    }
    return padT + innerH - ((y - bounds.minY) / (bounds.maxY - bounds.minY || 1)) * innerH;
  };

  // Generate 5 crisp Y ticks
  const yTicks = Array.from({ length: 5 }, (_, i) => {
    const frac = i / 4;
    if (logScale) {
      const lMin = Math.log10(bounds.minY);
      const lMax = Math.log10(bounds.maxY);
      return 10 ** (lMin + frac * (lMax - lMin));
    }
    return bounds.minY + frac * (bounds.maxY - bounds.minY);
  });

  // Generate ~6 X ticks
  const span = bounds.maxX - bounds.minX;
  const step = span > 120 ? 25 : span > 60 ? 10 : span > 25 ? 5 : span > 10 ? 2 : 1;
  const xTicks: number[] = [];
  const firstTick = Math.ceil(bounds.minX / step) * step;
  for (let x = firstTick; x <= bounds.maxX; x += step) xTicks.push(x);

  const activeX = hoverX ?? highlightX;

  // Find closest data point per series for tooltip
  const activePoints = activeX !== null
    ? validSeries.map((s) => {
        let best = s.data[0];
        let bestDist = Infinity;
        for (const p of s.data) {
          const d = Math.abs(p.x - activeX);
          if (d < bestDist) {
            bestDist = d;
            best = p;
          }
        }
        return { series: s, point: best };
      })
    : [];

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const frac = Math.max(0, Math.min(1, (relX - padL) / innerW));
    setHoverX(Math.round(bounds.minX + frac * (bounds.maxX - bounds.minX)));
  };

  return (
    <div className="relative w-full select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full overflow-visible"
        style={{ height }}
        onMouseMove={handleMove}
        onMouseLeave={() => setHoverX(null)}
      >
        <defs>
          {validSeries.map((s) => (
            <linearGradient key={s.id} id={`grad-${s.id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
            </linearGradient>
          ))}
        </defs>

        {/* Horizontal gridlines & Y labels */}
        {yTicks.map((t, i) => {
          const py = mapY(t);
          return (
            <g key={i}>
              <line x1={padL} x2={width - padR} y1={py} y2={py} stroke="#1e293b" strokeWidth="1" />
              <text x={padL - 8} y={py + 4} textAnchor="end" className="fill-slate-400 font-mono text-[10px]">
                {yFormat(t)}
              </text>
            </g>
          );
        })}

        {/* X ticks */}
        {xTicks.map((x) => {
          const px = mapX(x);
          return (
            <text key={x} x={px} y={height - 6} textAnchor="middle" className="fill-slate-400 font-mono text-[10px]">
              {x}
            </text>
          );
        })}

        {/* Historical era annotations */}
        {annotations
          .filter((a) => a.x >= bounds.minX && a.x <= bounds.maxX)
          .map((a) => {
            const px = mapX(a.x);
            return (
              <g key={a.x}>
                <line x1={px} x2={px} y1={padT} y2={padT + innerH} stroke="#475569" strokeDasharray="3 3" strokeWidth="1" />
                <text x={px + 4} y={padT + 10} className="fill-slate-400 text-[9px] font-medium">
                  {a.label}
                </text>
              </g>
            );
          })}

        {/* Area & line paths */}
        {validSeries.map((s) => {
          const pts = s.data.map((p) => `${mapX(p.x).toFixed(1)},${mapY(p.y).toFixed(1)}`);
          const linePath = `M ${pts.join(' L ')}`;
          const areaPath = `${linePath} L ${mapX(s.data[s.data.length - 1].x).toFixed(1)},${(padT + innerH).toFixed(1)} L ${mapX(s.data[0].x).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;
          return (
            <g key={s.id}>
              {s.area && <path d={areaPath} fill={`url(#grad-${s.id})`} />}
              <path
                d={linePath}
                fill="none"
                stroke={s.color}
                strokeWidth="2.2"
                strokeDasharray={s.dashed ? '5 4' : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          );
        })}

        {/* Active crosshair */}
        {activePoints.length > 0 && (
          <g>
            <line
              x1={mapX(activePoints[0].point.x)}
              x2={mapX(activePoints[0].point.x)}
              y1={padT}
              y2={padT + innerH}
              stroke="#94a3b8"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            {activePoints.map(({ series: s, point }) => (
              <circle
                key={s.id}
                cx={mapX(point.x)}
                cy={mapY(point.y)}
                r="4"
                fill={s.color}
                stroke="#020617"
                strokeWidth="2"
              />
            ))}
          </g>
        )}
      </svg>

      {/* Floating readout pill */}
      {activePoints.length > 0 && (
        <div className="pointer-events-none absolute right-3 top-1.5 flex flex-wrap items-center gap-3 rounded-md border border-slate-700/80 bg-slate-900/95 px-2.5 py-1 text-[11px] shadow-lg backdrop-blur">
          <span className="font-mono font-semibold text-slate-200">{activePoints[0].point.x}</span>
          {activePoints.map(({ series: s, point }) => (
            <span key={s.id} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
              <span className="text-slate-400">{s.name}:</span>
              <span className="font-mono font-semibold text-white">{yFormat(point.y)}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
