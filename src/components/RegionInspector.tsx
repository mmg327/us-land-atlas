import React from 'react';
import { ArrowUpRight, Building2, MapPin, Sprout, TrendingUp, Users } from 'lucide-react';
import type { CountyRecord, FeatureWeight, NationalDataset, StateRecord } from '../types';
import { adjustForInflation, fmtInt, fmtPct, fmtUsd } from '../utils/format';
import { TimeSeriesChart } from './TimeSeriesChart';

interface RegionInspectorProps {
  selectedFips: string | null;
  selectedLevel: 'county' | 'state';
  useReal: boolean;
  national: NationalDataset;
  states: Record<string, StateRecord>;
  counties: Record<string, CountyRecord>;
  customScores: Record<string, number>;
  customWeights: number[];
  isCustomMode: boolean;
  onSelect: (fips: string, level: 'county' | 'state') => void;
}

export const RegionInspector: React.FC<RegionInspectorProps> = ({
  selectedFips,
  selectedLevel,
  useReal,
  national,
  states,
  counties,
  customScores,
  customWeights,
  isCustomMode,
  onSelect,
}) => {
  const county = selectedLevel === 'county' && selectedFips ? counties[selectedFips] : null;
  const state =
    selectedLevel === 'state' && selectedFips
      ? states[selectedFips]
      : county
      ? states[county.sf]
      : null;

  // Empty state: show quick highlights + top picks
  if (!county && !state) {
    return (
      <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
        <div>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
            U.S. Overview
          </span>
          <h2 className="mt-1.5 text-base font-semibold text-white">Select a County or State</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Click anywhere on the map to inspect historical land price trajectories, land-share leverage, and ML growth drivers.
          </p>
        </div>

        {/* Backtest Proof Snapshot */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Out-of-Sample Model Signal (2018–2025)
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            <div className="rounded-lg bg-slate-950/70 p-2.5">
              <div className="text-[10px] text-slate-400">Top vs. Bottom Decile</div>
              <div className="mt-0.5 font-mono text-base font-bold text-emerald-400">
                +{national.model.backtest.decileSpread}%/yr
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/70 p-2.5">
              <div className="text-[10px] text-slate-400">Top-Quartile Hit Rate</div>
              <div className="mt-0.5 font-mono text-base font-bold text-sky-400">
                {national.model.backtest.topQuartileHitRate}%
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-slate-400">
            Validated strictly out-of-sample across {fmtInt(national.model.backtest.totalOosObservations)} county-year horizons.
          </p>
        </div>

        {/* Top 8 Predicted Counties */}
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Top Predicted Markets (Pop ≥ 25k)
          </div>
          <div className="space-y-1.5">
            {national.model.topPredictedCounties.slice(0, 8).map((c) => (
              <button
                key={c.fips}
                onClick={() => onSelect(c.fips, 'county')}
                className="flex w-full items-center justify-between rounded-lg border border-slate-800/80 bg-slate-900/50 px-3 py-2 text-left transition hover:border-emerald-500/40 hover:bg-slate-800/70"
              >
                <div>
                  <div className="text-xs font-medium text-slate-100">
                    {c.name}, <span className="text-slate-400">{c.state}</span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Pop {fmtInt(c.pop)} · Mig {fmtPct(c.domMigRate, true, 1)}/yr
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-xs font-semibold text-emerald-400">
                    {fmtPct(c.forecastExcessCagr, true, 2)}/yr
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {c.landPerAcre25 ? `${fmtUsd(c.landPerAcre25, true)}/ac` : '—'}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // COUNTY DETAIL VIEW
  if (county) {
    const activeScore = isCustomMode ? customScores[county.f] ?? null : county.fc;
    const features: FeatureWeight[] = national.model.features;

    // Factor contributions for bar chart
    const contributions =
      county.z && features.length === county.z.length
        ? features
            .map((feat, i) => {
              const weight = isCustomMode ? customWeights[i] : feat.ridgeBeta;
              return {
                key: feat.key,
                label: feat.short,
                impact: weight * county.z![i],
                z: county.z![i],
              };
            })
            .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
        : [];

    const maxAbsImpact = Math.max(0.5, ...contributions.map((c) => Math.abs(c.impact)));

    // Historical HPI chart (rebased to 2000=100 or earliest available)
    const hpiYears = Object.keys(county.hpi)
      .map(Number)
      .sort((a, b) => a - b);
    const hpiSeries = hpiYears.map((yr) => {
      const val = county.hpi[String(yr)];
      return {
        x: yr,
        y: useReal ? adjustForInflation(val, yr, national.cpi, national.cpiBaseYear, true) || val : val,
      };
    });

    // Land $/acre trajectory (2012, 2017, 2022, 2025)
    const landPoints = [
      { x: 2012, v: county.la12 },
      { x: 2017, v: county.la17 },
      { x: 2022, v: county.la22 },
      { x: 2025, v: county.la25 },
    ]
      .filter((p) => p.v !== null)
      .map((p) => ({
        x: p.x,
        y: adjustForInflation(p.v, p.x, national.cpi, national.cpiBaseYear, useReal) || (p.v as number),
      }));

    return (
      <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <MapPin className="h-3 w-3 text-emerald-400" />
              <span>FIPS {county.f}</span>
              {state && (
                <button
                  onClick={() => onSelect(state.fips, 'state')}
                  className="inline-flex items-center gap-0.5 text-sky-400 hover:underline"
                >
                  · {state.name} <ArrowUpRight className="h-3 w-3" />
                </button>
              )}
            </div>
            <h2 className="mt-0.5 text-lg font-bold text-white">
              {county.n}, {county.s}
            </h2>
          </div>
          {county.pct !== null && (
            <div className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-right">
              <div className="text-[9px] uppercase tracking-wider text-slate-400">Rank</div>
              <div className="font-mono text-sm font-bold text-emerald-300">{county.pct}th pct</div>
            </div>
          )}
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <TrendingUp className="h-3 w-3 text-emerald-400" />
              {isCustomMode ? 'Custom Factor Score' : 'Forecast vs. U.S. Avg'}
            </div>
            <div
              className={`mt-1 font-mono text-lg font-bold ${
                (activeScore ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {activeScore !== null ? `${fmtPct(activeScore, true, 2)}/yr` : '—'}
            </div>
            {!isCustomMode && county.fcR !== null && county.fcG !== null && (
              <div className="mt-0.5 text-[10px] text-slate-500">
                Ridge {fmtPct(county.fcR, true, 1)} · GBDT {fmtPct(county.fcG, true, 1)}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <Building2 className="h-3 w-3 text-amber-400" />
              Res. Land Value (2025 est.)
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-white">
              {county.la25 ? `${fmtUsd(county.la25, true)}/ac` : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              {county.ls !== null ? `Land Share: ${county.ls}% of home` : 'No FHFA land share'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <Users className="h-3 w-3 text-sky-400" />
              Net Domestic Migration
            </div>
            <div
              className={`mt-1 font-mono text-base font-bold ${
                (county.mig ?? 0) >= 0 ? 'text-sky-300' : 'text-rose-300'
              }`}
            >
              {county.mig !== null ? `${fmtPct(county.mig, true, 2)}/yr` : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              Pop {fmtInt(county.pop)} ({fmtPct(county.pg3, true, 1)}/yr)
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-[10px] text-slate-400">Historical Appreciation</div>
            <div className="mt-1 font-mono text-base font-bold text-slate-100">
              {county.cagr5 !== null ? `${fmtPct(county.cagr5, false, 1)}/yr` : '—'}
              <span className="ml-1 text-[10px] font-normal text-slate-400">(5y)</span>
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              10y: {fmtPct(county.cagr10, false, 1)} · 25y: {fmtPct(county.cagr25, false, 1)}
            </div>
          </div>
        </div>

        {/* Factor Drivers Breakdown */}
        {contributions.length > 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">
                Why This County Scores Here
              </h3>
              <span className="text-[10px] text-slate-500">
                {isCustomMode ? 'Custom weights' : 'Ridge factor attribution'}
              </span>
            </div>
            <div className="mt-2.5 space-y-2">
              {contributions.slice(0, 6).map((d) => {
                const pctW = Math.min(100, (Math.abs(d.impact) / maxAbsImpact) * 100);
                const pos = d.impact >= 0;
                return (
                  <div key={d.key} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-300">{d.label}</span>
                      <span className={`font-mono font-medium ${pos ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {pos ? '+' : ''}
                        {d.impact.toFixed(2)}%/yr
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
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
        )}

        {/* Residential Land $/Acre (2012-2025) */}
        {landPoints.length >= 2 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">
                Residential Land $/Acre (2012–2025)
              </h3>
              <span className="text-[10px] text-slate-500">{useReal ? `Real ${national.cpiBaseYear}$` : 'Nominal'}</span>
            </div>
            <TimeSeriesChart
              height={150}
              series={[{ id: 'cty-land', name: 'Land $/acre', color: '#f59e0b', data: landPoints, area: true }]}
              yFormat={(v) => fmtUsd(v, true)}
            />
          </div>
        )}

        {/* Long-Run County HPI (1990-2025) */}
        {hpiSeries.length >= 3 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">
                FHFA County Price Index ({hpiYears[0]}–{hpiYears[hpiYears.length - 1]})
              </h3>
              <span className="text-[10px] text-slate-500">{useReal ? 'Inflation-Adjusted' : 'Nominal Index'}</span>
            </div>
            <TimeSeriesChart
              height={160}
              series={[{ id: 'cty-hpi', name: 'FHFA HPI', color: '#38bdf8', data: hpiSeries, area: true }]}
              yFormat={(v) => String(Math.round(v))}
            />
          </div>
        )}

        {/* State Farmland Context */}
        {state?.latestFarm && (
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/50 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Sprout className="h-4 w-4 text-emerald-400" />
              <div>
                <div className="text-xs font-medium text-slate-200">{state.name} Farmland Context</div>
                <div className="text-[10px] text-slate-400">2026 USDA avg: {fmtUsd(state.latestFarm)}/acre</div>
              </div>
            </div>
            <button
              onClick={() => onSelect(state.fips, 'state')}
              className="rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/50"
            >
              View State
            </button>
          </div>
        )}
      </div>
    );
  }

  // STATE DETAIL VIEW (1950-2026 Farmland + 2012-2025 Residential Land!)
  if (state) {
    const farmYears = Object.keys(state.farm)
      .map(Number)
      .sort((a, b) => a - b);
    const farmSeries = farmYears.map((yr) => ({
      x: yr,
      y: adjustForInflation(state.farm[String(yr)], yr, national.cpi, national.cpiBaseYear, useReal) || state.farm[String(yr)],
    }));

    const resYears = Object.keys(state.resLandPerAcre)
      .map(Number)
      .sort((a, b) => a - b);
    const resSeries = resYears.map((yr) => ({
      x: yr,
      y: adjustForInflation(state.resLandPerAcre[String(yr)], yr, national.cpi, national.cpiBaseYear, useReal) || state.resLandPerAcre[String(yr)],
    }));

    const stateTopCounties = Object.values(counties)
      .filter((c) => c.sf === state.fips && c.fc !== null && c.pop >= 15000)
      .sort((a, b) => (b.fc ?? -99) - (a.fc ?? -99))
      .slice(0, 5);

    const farm1950 = state.farm['1950'];
    const farmLatest = state.latestFarm;
    const farmReal1950 = farm1950 ? adjustForInflation(farm1950, 1950, national.cpi, national.cpiBaseYear, true) : null;
    const farmRealCagr =
      farmReal1950 && farmLatest ? ((farmLatest / farmReal1950) ** (1 / 76) - 1) * 100 : null;

    return (
      <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
        <div>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
            State Profile · {state.abbr}
          </span>
          <h2 className="mt-0.5 text-xl font-bold text-white">{state.name}</h2>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-[10px] text-slate-400">2026 Farmland $/Acre</div>
            <div className="mt-1 font-mono text-lg font-bold text-emerald-400">
              {state.latestFarm ? fmtUsd(state.latestFarm) : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              {farmRealCagr !== null ? `1950–2026 real: ${fmtPct(farmRealCagr, true, 1)}/yr` : 'USDA NASS'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-[10px] text-slate-400">2025 Res. Land $/Acre</div>
            <div className="mt-1 font-mono text-lg font-bold text-amber-300">
              {state.latestResPerAcre ? fmtUsd(state.latestResPerAcre, true) : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              {state.latestLandShare ? `Land Share: ${state.latestLandShare}%` : 'FHFA WP 19-01'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-[10px] text-slate-400">Pop-Weighted Forecast</div>
            <div
              className={`mt-1 font-mono text-base font-bold ${
                (state.forecastExcessCagr ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {state.forecastExcessCagr !== null ? `${fmtPct(state.forecastExcessCagr, true, 2)}/yr` : '—'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="text-[10px] text-slate-400">Net Domestic Migration</div>
            <div
              className={`mt-1 font-mono text-base font-bold ${
                (state.domMigRate ?? 0) >= 0 ? 'text-sky-300' : 'text-rose-300'
              }`}
            >
              {state.domMigRate !== null ? `${fmtPct(state.domMigRate, true, 2)}/yr` : '—'}
            </div>
          </div>
        </div>

        {/* 77-Year State Farmland Chart */}
        {farmSeries.length > 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">
                USDA Farmland Value per Acre (1950–2026)
              </h3>
              <span className="text-[10px] text-slate-500">{useReal ? `Real ${national.cpiBaseYear}$` : 'Nominal $'}</span>
            </div>
            <TimeSeriesChart
              height={175}
              series={[{ id: `st-farm-${state.fips}`, name: 'Farmland $/ac', color: '#10b981', data: farmSeries, area: true }]}
              yFormat={(v) => fmtUsd(v, true)}
              annotations={[{ x: 1981, label: '80s Crisis' }]}
            />
          </div>
        )}

        {/* Residential Land Chart */}
        {resSeries.length > 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">
                FHFA Residential Land $/Acre (2012–2025)
              </h3>
              <span className="text-[10px] text-slate-500">{useReal ? `Real ${national.cpiBaseYear}$` : 'Nominal $'}</span>
            </div>
            <TimeSeriesChart
              height={150}
              series={[{ id: `st-res-${state.fips}`, name: 'Res. Land $/ac', color: '#f59e0b', data: resSeries, area: true }]}
              yFormat={(v) => fmtUsd(v, true)}
            />
          </div>
        )}

        {/* Top Forecasted Counties in State */}
        {stateTopCounties.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Top Forecasted Counties in {state.name}
            </div>
            {stateTopCounties.map((c) => (
              <button
                key={c.f}
                onClick={() => onSelect(c.f, 'county')}
                className="flex w-full items-center justify-between rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-left transition hover:border-emerald-500/40"
              >
                <div>
                  <div className="text-xs font-medium text-slate-100">{c.n}</div>
                  <div className="text-[10px] text-slate-400">
                    Pop {fmtInt(c.pop)} · {c.la25 ? `${fmtUsd(c.la25, true)}/ac` : '—'}
                  </div>
                </div>
                <span className={`font-mono text-xs font-semibold ${(c.fc ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {fmtPct(c.fc, true, 2)}/yr
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return null;
};
