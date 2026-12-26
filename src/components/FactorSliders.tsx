import React from 'react';
import { RotateCcw, Sliders } from 'lucide-react';
import type { FeatureWeight } from '../types';

export interface FactorPreset {
  id: string;
  label: string;
  // 10 features: domMig, popGrowth, incGrowth, supplySqueeze, priceToInc, landShare, mom3y, catchUp5y, borderSpill, climateSafe
  weights: number[];
}

export const FACTOR_PRESETS: FactorPreset[] = [
  { id: 'value', label: 'High-Rate Value', weights: [0.4, 0.2, 0.5, 0.3, 1.1, 0.0, 0.0, 1.2, 0.5, 0.4] },
  { id: 'migration', label: 'Migration Boom', weights: [1.3, 0.8, 0.5, 0.6, 0.2, 0.1, 0.5, 0.0, 0.8, 0.1] },
  { id: 'climate', label: 'Climate-Safe Growth', weights: [0.7, 0.4, 0.6, 0.4, 0.6, 0.1, 0.2, 0.4, 0.5, 1.4] },
  { id: 'supply', label: 'Supply Crunch', weights: [0.6, 0.5, 0.5, 1.4, 0.1, 0.8, 0.3, 0.2, 0.4, 0.2] },
];

interface FactorSlidersProps {
  features: FeatureWeight[];
  weights: number[];
  onChange: (weights: number[]) => void;
  onResetToML: () => void;
}

export const FactorSliders: React.FC<FactorSlidersProps> = ({
  features,
  weights,
  onChange,
  onResetToML,
}) => {
  const updateWeight = (idx: number, val: number) => {
    const next = [...weights];
    next[idx] = val;
    onChange(next);
  };

  return (
    <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-slate-900/80 p-3.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
          <Sliders className="h-3.5 w-3.5" />
          <span>10-Signal Factor Lab</span>
        </div>
        <button
          onClick={onResetToML}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
          title="Reset sliders to backtested Ridge ML weights"
        >
          <RotateCcw className="h-3 w-3" />
          ML Default
        </button>
      </div>

      {/* Macro Regime Presets */}
      <div className="grid grid-cols-2 gap-1.5">
        {FACTOR_PRESETS.map((p) => (
          <button
            key={p.id}
            onClick={() => onChange(p.weights.slice(0, features.length))}
            className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-1 text-[10px] font-medium text-slate-300 transition hover:border-emerald-500/60 hover:text-emerald-200"
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Individual Factor Sliders */}
      <div className="space-y-2 pt-1">
        {features.map((f, idx) => {
          const w = weights[idx] ?? f.ridgeBeta;
          return (
            <div key={f.key} className="space-y-0.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-200" title={f.desc}>
                  {f.short}
                </span>
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    w > 0.05 ? 'text-emerald-400' : w < -0.05 ? 'text-rose-400' : 'text-slate-500'
                  }`}
                >
                  {w >= 0 ? '+' : ''}
                  {w.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={-1.5}
                max={1.5}
                step={0.05}
                value={w}
                onChange={(e) => updateWeight(idx, parseFloat(e.target.value))}
                className="h-1.5 w-full cursor-pointer rounded-lg bg-slate-800"
              />
            </div>
          );
        })}
      </div>
      <p className="text-[10px] leading-relaxed text-slate-500">
        Instantly re-ranks all 2,659 counties in your browser across migration, income, permits, border spillover, and FEMA climate risk.
      </p>
    </div>
  );
};
