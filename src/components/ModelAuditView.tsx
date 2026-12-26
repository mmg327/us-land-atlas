import React from 'react';
import { AlertTriangle, CheckCircle2, Database, ExternalLink, Layers } from 'lucide-react';
import type { NationalDataset } from '../types';
import { fmtInt, fmtPct } from '../utils/format';

interface ModelAuditViewProps {
  national: NationalDataset;
}

export const ModelAuditView: React.FC<ModelAuditViewProps> = ({ national }) => {
  const { model, sources } = national;
  const bt = model.backtest;
  const maxBeta = Math.max(0.5, ...model.features.map((f) => Math.abs(f.ridgeBeta)));

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Model Methodology & Walk-Forward Backtest Audit</h1>
        <p className="mt-1 text-sm text-slate-400">
          Zero synthetic data, zero lookahead leakage. Every prediction is validated strictly out-of-sample across non-overlapping 3-year horizons.
        </p>
      </div>

      {/* Pooled Out-of-Sample KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
          <div className="text-xs text-slate-400">Top vs. Bottom Decile Spread</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-400">+{bt.decileSpread}%/yr</div>
          <div className="mt-1 text-[11px] text-slate-400">
            Top 10%: +{bt.topDecileAlpha}%/yr · Bottom 10%: {bt.bottomDecileAlpha}%/yr
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs text-slate-400">OOS Spearman Rank Corr (ρ)</div>
          <div className="mt-1 font-mono text-2xl font-bold text-sky-400">{bt.spearman}</div>
          <div className="mt-1 text-[11px] text-slate-400">
            Across {fmtInt(bt.totalOosObservations)} county-year predictions
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs text-slate-400">Top-Quartile Beat-Avg Hit Rate</div>
          <div className="mt-1 font-mono text-2xl font-bold text-white">{bt.topQuartileHitRate}%</div>
          <div className="mt-1 text-[11px] text-slate-400">Random baseline = 50.0%</div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs text-slate-400">Production Ensemble</div>
          <div className="mt-1 text-sm font-semibold text-amber-300">55% Ridge + 45% GBDT</div>
          <div className="mt-1 text-[11px] text-slate-400">
            Trained on {fmtInt(model.trainingObservations)} obs · {fmtInt(model.scoredCounties)} counties scored
          </div>
        </div>
      </div>

      {/* Walk-Forward Horizon Breakdown */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <h2 className="text-base font-semibold text-white">Walk-Forward Out-of-Sample Results by Horizon</h2>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          For each test window (t → t+3), the model trains exclusively on past windows whose 3-year outcomes were already fully realized on or before year t.
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-2.5 pr-4">Test Horizon</th>
                <th className="px-3 py-2.5">Train Samples</th>
                <th className="px-3 py-2.5">Counties Tested</th>
                <th className="px-3 py-2.5">Spearman ρ</th>
                <th className="px-3 py-2.5">Top 10% Alpha</th>
                <th className="px-3 py-2.5">Bottom 10% Alpha</th>
                <th className="px-3 py-2.5">Decile Spread</th>
                <th className="pl-3 py-2.5">Top-25% Hit Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono">
              {bt.windows.map((w) => (
                <tr key={w.horizon} className="hover:bg-slate-800/40">
                  <td className="py-2.5 pr-4 font-semibold text-white">{w.horizon}</td>
                  <td className="px-3 py-2.5 text-slate-400">{fmtInt(w.trainCount)}</td>
                  <td className="px-3 py-2.5 text-slate-300">{fmtInt(w.testCount)}</td>
                  <td className={`px-3 py-2.5 font-semibold ${w.spearman > 0 ? 'text-sky-400' : 'text-rose-400'}`}>
                    {w.spearman.toFixed(3)}
                  </td>
                  <td className={`px-3 py-2.5 ${w.topDecileAlpha >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {fmtPct(w.topDecileAlpha, true, 2)}/yr
                  </td>
                  <td className="px-3 py-2.5 text-slate-300">{fmtPct(w.bottomDecileAlpha, true, 2)}/yr</td>
                  <td className={`px-3 py-2.5 font-semibold ${w.decileSpread >= 0 ? 'text-emerald-300' : 'text-rose-400'}`}>
                    {fmtPct(w.decileSpread, true, 2)}/yr
                  </td>
                  <td className="pl-3 py-2.5 text-slate-200">{w.topQuartileHitRate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Honest Regime-Shift Note */}
        <div className="mt-4 flex gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 text-xs text-amber-200/90">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="space-y-1">
            <div className="font-semibold text-amber-300">Honest Takeaway: Notice the 2022–2025 Rate-Hike Regime Shift</div>
            <p className="leading-relaxed text-slate-300">
              From 2018–2024, momentum + Sunbelt migration produced massive out-of-sample spreads (+2.4% to +6.5%/yr). When mortgage rates spiked to 7% in 2022–2025, previously booming metros (Austin, Boise, Phoenix) cooled off while affordable Midwest & Northeast value markets outperformed—causing pure trend-following to briefly invert. That is exactly why the UI lets you pair the backtested ML forecast with <strong>Custom Factor Sliders</strong> to stress-test Value Catch-Up vs. Migration regimes.
            </p>
          </div>
        </div>
      </div>

      {/* Learned Feature Weights */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-sky-400" />
          <h2 className="text-base font-semibold text-white">Learned Ridge Feature Betas (2013–2022 Training Panel)</h2>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Predicted change in annualized excess appreciation (%/yr) per +1 standard deviation increase in each cross-sectionally normalized feature.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {model.features.map((f) => {
            const pctW = Math.min(100, (Math.abs(f.ridgeBeta) / maxBeta) * 100);
            const pos = f.ridgeBeta >= 0;
            return (
              <div key={f.key} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-100">{f.label}</span>
                  <span className={`font-mono font-bold ${pos ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {pos ? '+' : ''}
                    {f.ridgeBeta.toFixed(3)}%/yr
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-400">{f.desc}</p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full ${pos ? 'bg-emerald-500' : 'bg-rose-500'}`}
                    style={{ width: `${pctW}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Open Data Sources */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-emerald-400" />
          <h2 className="text-base font-semibold text-white">Official Open Data Sources</h2>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          All raw datasets are publicly downloadable with zero API keys via <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-emerald-300">npm run pipeline</code>.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {sources.map((s) => (
            <a
              key={s.name}
              href={s.url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-3.5 py-2.5 text-xs text-slate-200 transition hover:border-emerald-500/40 hover:text-emerald-300"
            >
              <span>{s.name}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            </a>
          ))}
        </div>
      </div>
    </div>
  );
};
