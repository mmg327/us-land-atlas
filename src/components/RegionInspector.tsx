import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Building2, DollarSign, MapPin, ShieldAlert, Sprout, TrendingUp, Users } from 'lucide-react';
import type { BacktestReplayData, CountyRecord, FeatureWeight, NationalDataset, StateRecord, ZipLandRecord } from '../types';
import { adjustForInflation, fmtInt, fmtPct, fmtUsd } from '../utils/format';
import { TimeSeriesChart } from './TimeSeriesChart';

// In-memory cache for lazy-loaded per-state ZIP files (~25 KB each)
const zipStateCache: Record<string, Record<string, ZipLandRecord[]>> = {};

interface RegionInspectorProps {
  selectedFips: string | null;
  selectedLevel: 'county' | 'state';
  useReal: boolean;
  national: NationalDataset;
  states: Record<string, StateRecord>;
  counties: Record<string, CountyRecord>;
  backtestReplay: BacktestReplayData | null;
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
  backtestReplay,
  customScores,
  customWeights,
  isCustomMode,
  onSelect,
}) => {
  const [countyZips, setCountyZips] = useState<ZipLandRecord[] | null>(null);
  const [zipLoading, setZipLoading] = useState(false);

  const county = selectedLevel === 'county' && selectedFips ? counties[selectedFips] : null;
  const state =
    selectedLevel === 'state' && selectedFips
      ? states[selectedFips]
      : county
      ? states[county.sf]
      : null;

  // Lazy-load ZIP codes for the selected county's state
  useEffect(() => {
    if (!county || !county.zc) {
      setCountyZips(null);
      return;
    }
    const stFips = county.sf;
    if (zipStateCache[stFips]) {
      setCountyZips(zipStateCache[stFips][county.f] ?? []);
      return;
    }
    let cancelled = false;
    setZipLoading(true);
    fetch(`./data/zips/${stFips}.json`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((data: Record<string, ZipLandRecord[]>) => {
        zipStateCache[stFips] = data;
        if (!cancelled) setCountyZips(data[county.f] ?? []);
      })
      .catch(() => {
        if (!cancelled) setCountyZips([]);
      })
      .finally(() => {
        if (!cancelled) setZipLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [county?.f, county?.sf, county?.zc]);

  // Empty state: U.S. Overview
  if (!county && !state) {
    return (
      <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
        <div>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
            U.S. Overview · v2
          </span>
          <h2 className="mt-1.5 text-base font-semibold text-white">Tap Any County or State</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Zoom in and tap anywhere on the map to inspect ZIP-code land prices, household income, FEMA climate risk, cash rents, and 10-signal ML drivers.
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            10-Signal OOS Backtest (2018–2025)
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
            Spearman ρ = <span className="font-mono text-slate-200">{national.model.backtest.spearman}</span> across {fmtInt(national.model.backtest.totalOosObservations)} out-of-sample county-years.
          </p>
        </div>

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
                    Pop {fmtInt(c.pop)} · {c.income ? `Inc ${fmtUsd(c.income, true)}` : `Mig ${fmtPct(c.domMigRate, true, 1)}/yr`}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-xs font-semibold text-emerald-400">
                    {fmtPct(c.forecastExcessCagr, true, 2)}/yr
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {c.ciHalf ? `±${c.ciHalf}%` : ''} · FEMA {c.femaScore ?? '—'}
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

    const contributions =
      county.z && features.length === county.z.length
        ? features
            .map((feat, i) => ({
              key: feat.key,
              label: feat.short,
              impact: (isCustomMode ? customWeights[i] : feat.ridgeBeta) * county.z![i],
            }))
            .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
        : [];
    const maxAbsImpact = Math.max(0.5, ...contributions.map((c) => Math.abs(c.impact)));

    const hpiYears = Object.keys(county.hpi).map(Number).sort((a, b) => a - b);
    const hpiSeries = hpiYears.map((yr) => ({
      x: yr,
      y: useReal ? adjustForInflation(county.hpi[String(yr)], yr, national.cpi, national.cpiBaseYear, true) || county.hpi[String(yr)] : county.hpi[String(yr)],
    }));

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

    // County's personal historical backtest replay track record
    const countyReplayRows = backtestReplay
      ? Object.entries(backtestReplay)
          .map(([horizon, map]) => (map[county.f] ? { horizon, pred: map[county.f][0], actual: map[county.f][1] } : null))
          .filter((x): x is NonNullable<typeof x> => x !== null)
      : [];

    const femaColor =
      county.fema == null
        ? 'text-slate-300'
        : county.fema < 40
        ? 'text-emerald-400'
        : county.fema < 75
        ? 'text-amber-300'
        : 'text-rose-400';

    return (
      <div className="flex h-full flex-col gap-3.5 overflow-y-auto p-4">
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

        {/* 6-Card KPI Grid */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <TrendingUp className="h-3 w-3 text-emerald-400" />
              {isCustomMode ? 'Custom Score' : 'Forecast vs. Avg'}
            </div>
            <div className={`mt-1 font-mono text-base font-bold ${(activeScore ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {activeScore !== null ? `${fmtPct(activeScore, true, 2)}/yr` : '—'}
            </div>
            {!isCustomMode && county.ci != null && (
              <div className="mt-0.5 text-[10px] text-slate-500">
                80% band: ±{county.ci}%/yr
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <Building2 className="h-3 w-3 text-amber-400" />
              Res. Land (2025 est.)
            </div>
            <div className="mt-1 font-mono text-base font-bold text-white">
              {county.la25 ? `${fmtUsd(county.la25, true)}/ac` : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              {county.ls !== null ? `Land Share: ${county.ls}%` : 'No FHFA share'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <DollarSign className="h-3 w-3 text-emerald-300" />
              Med. Household Income
            </div>
            <div className="mt-1 font-mono text-sm font-bold text-slate-100">
              {county.inc ? fmtUsd(county.inc) : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              {county.incG != null ? `4y growth: ${fmtPct(county.incG, true, 1)}/yr` : 'Census SAIPE'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <ShieldAlert className="h-3 w-3 text-amber-400" />
              FEMA Climate Risk
            </div>
            <div className={`mt-1 font-mono text-sm font-bold ${femaColor}`}>
              {county.fema != null ? `${county.fema} / 100` : '—'}
            </div>
            <div className="mt-0.5 truncate text-[10px] text-slate-500" title={county.femaH || ''}>
              {county.femaR ? `${county.femaR} · ${county.femaH}` : 'FEMA NRI v1.20'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <Users className="h-3 w-3 text-sky-400" />
              Domestic Migration
            </div>
            <div className={`mt-1 font-mono text-sm font-bold ${(county.mig ?? 0) >= 0 ? 'text-sky-300' : 'text-rose-300'}`}>
              {county.mig !== null ? `${fmtPct(county.mig, true, 2)}/yr` : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">Pop {fmtInt(county.pop)}</div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="flex items-center gap-1 text-[10px] text-slate-400">
              <Sprout className="h-3 w-3 text-emerald-400" />
              USDA Cash Rent (2026)
            </div>
            <div className="mt-1 font-mono text-sm font-bold text-slate-100">
              {county.rc ? `${fmtUsd(county.rc)}/ac` : county.rp ? `${fmtUsd(county.rp)}/ac` : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              {county.rc ? `Crop${county.rp ? ` · Past ${fmtUsd(county.rp)}` : ''}` : county.rp ? 'Pasture rent' : 'Urban / No USDA data'}
            </div>
          </div>
        </div>

        {/* Why This County Scores Here */}
        {contributions.length > 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">Top Forecast Drivers</h3>
              <span className="text-[10px] text-slate-500">{isCustomMode ? 'Custom weights' : '10-Signal Ridge'}</span>
            </div>
            <div className="mt-2 space-y-1.5">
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
                      <div className={`h-full rounded-full ${pos ? 'bg-emerald-500' : 'bg-rose-500'}`} style={{ width: `${pctW}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ZIP-Code Residential Land Drill-Down! */}
        {(zipLoading || (countyZips && countyZips.length > 0)) && (
          <div className="rounded-xl border border-amber-500/25 bg-slate-900/60 p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-amber-300">
                ZIP-Code Land Drill-Down ({countyZips?.length ?? county.zc} ZIPs)
              </h3>
              <span className="text-[10px] text-slate-500">FHFA WP 19-01</span>
            </div>
            {zipLoading ? (
              <div className="py-3 text-center text-[11px] text-slate-400">Loading ZIP codes...</div>
            ) : (
              <div className="mt-2 max-h-44 overflow-y-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-slate-900 text-[10px] text-slate-400">
                    <tr>
                      <th className="py-1">ZIP</th>
                      <th className="py-1 text-right">$/Acre</th>
                      <th className="py-1 text-right">1/4 Ac Lot</th>
                      <th className="py-1 text-right">Land %</th>
                      <th className="py-1 text-right">10y/yr</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 font-mono">
                    {countyZips!.slice(0, 20).map((z) => (
                      <tr key={z.z} className="hover:bg-slate-800/50">
                        <td className="py-1 font-semibold text-slate-200">{z.z}</td>
                        <td className="py-1 text-right text-amber-200">{fmtUsd(z.ac, true)}</td>
                        <td className="py-1 text-right text-slate-300">{z.lot ? fmtUsd(z.lot, true) : '—'}</td>
                        <td className="py-1 text-right text-slate-400">{z.ls != null ? `${z.ls}%` : '—'}</td>
                        <td className={`py-1 text-right ${(z.g10 ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {z.g10 != null ? `${z.g10 > 0 ? '+' : ''}${z.g10}%` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Personal County Backtest Track Record */}
        {countyReplayRows.length > 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <h3 className="text-xs font-semibold text-slate-200">Past Model Calls on {county.n}</h3>
            <div className="mt-2 space-y-1 font-mono text-[11px]">
              {countyReplayRows.map((r) => (
                <div key={r.horizon} className="flex items-center justify-between rounded bg-slate-950/60 px-2 py-1">
                  <span className="text-slate-400">{r.horizon}</span>
                  <span>
                    Pred{' '}
                    <span className={r.pred >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {fmtPct(r.pred, true, 1)}
                    </span>
                  </span>
                  <span>
                    Actual{' '}
                    <span className={r.actual >= 0 ? 'text-sky-300' : 'text-amber-300'}>
                      {fmtPct(r.actual, true, 1)}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Residential Land $/Acre (2012-2025) */}
        {landPoints.length >= 2 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">Residential Land $/Acre (2012–2025)</h3>
              <span className="text-[10px] text-slate-500">{useReal ? `Real ${national.cpiBaseYear}$` : 'Nominal'}</span>
            </div>
            <TimeSeriesChart
              height={140}
              series={[{ id: 'cty-land', name: 'Land $/acre', color: '#f59e0b', data: landPoints, area: true }]}
              yFormat={(v) => fmtUsd(v, true)}
            />
          </div>
        )}

        {/* Long-Run County HPI */}
        {hpiSeries.length >= 3 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">
                FHFA County Price Index ({hpiYears[0]}–{hpiYears[hpiYears.length - 1]})
              </h3>
              <span className="text-[10px] text-slate-500">{useReal ? 'Real' : 'Nominal'}</span>
            </div>
            <TimeSeriesChart
              height={145}
              series={[{ id: 'cty-hpi', name: 'FHFA HPI', color: '#38bdf8', data: hpiSeries, area: true }]}
              yFormat={(v) => String(Math.round(v))}
            />
          </div>
        )}
      </div>
    );
  }

  // STATE DETAIL VIEW
  if (state) {
    const farmYears = Object.keys(state.farm).map(Number).sort((a, b) => a - b);
    const farmSeries = farmYears.map((yr) => ({
      x: yr,
      y: adjustForInflation(state.farm[String(yr)], yr, national.cpi, national.cpiBaseYear, useReal) || state.farm[String(yr)],
    }));

    const resYears = Object.keys(state.resLandPerAcre).map(Number).sort((a, b) => a - b);
    const resSeries = resYears.map((yr) => ({
      x: yr,
      y: adjustForInflation(state.resLandPerAcre[String(yr)], yr, national.cpi, national.cpiBaseYear, useReal) || state.resLandPerAcre[String(yr)],
    }));

    const stateTopCounties = Object.values(counties)
      .filter((c) => c.sf === state.fips && c.fc !== null && c.pop >= 15000)
      .sort((a, b) => (b.fc ?? -99) - (a.fc ?? -99))
      .slice(0, 5);

    return (
      <div className="flex h-full flex-col gap-3.5 overflow-y-auto p-4">
        <div>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
            State Profile · {state.abbr}
          </span>
          <h2 className="mt-0.5 text-xl font-bold text-white">{state.name}</h2>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="text-[10px] text-slate-400">2026 Farmland $/Ac</div>
            <div className="mt-1 font-mono text-base font-bold text-emerald-400">
              {state.latestFarm ? fmtUsd(state.latestFarm) : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              {state.cropCashRent ? `Crop Rent: ${fmtUsd(state.cropCashRent)}/ac` : 'USDA NASS'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="text-[10px] text-slate-400">Farmland Cap Rate / Forecast</div>
            <div className="mt-1 font-mono text-base font-bold text-sky-300">
              {state.agCapRate != null ? `${state.agCapRate}%` : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-400">
              26–29 Fcst:{' '}
              <span className={(state.farmForecastExcess ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                {state.farmForecastExcess != null ? `${fmtPct(state.farmForecastExcess, true, 1)}/yr` : '—'}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="text-[10px] text-slate-400">2025 Res. Land $/Ac</div>
            <div className="mt-1 font-mono text-base font-bold text-amber-300">
              {state.latestResPerAcre ? fmtUsd(state.latestResPerAcre, true) : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              {state.latestLandShare ? `Land Share: ${state.latestLandShare}%` : 'FHFA'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
            <div className="text-[10px] text-slate-400">Res. Forecast / Mig</div>
            <div className={`mt-1 font-mono text-base font-bold ${(state.forecastExcessCagr ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {state.forecastExcessCagr !== null ? `${fmtPct(state.forecastExcessCagr, true, 2)}/yr` : '—'}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              Mig: {fmtPct(state.domMigRate, true, 2)}/yr
            </div>
          </div>
        </div>

        {farmSeries.length > 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">USDA Farmland $/Acre (1950–2026)</h3>
              <span className="text-[10px] text-slate-500">{useReal ? `Real ${national.cpiBaseYear}$` : 'Nominal'}</span>
            </div>
            <TimeSeriesChart
              height={165}
              series={[{ id: `st-farm-${state.fips}`, name: 'Farmland $/ac', color: '#10b981', data: farmSeries, area: true }]}
              yFormat={(v) => fmtUsd(v, true)}
              annotations={[{ x: 1981, label: '80s Crisis' }]}
            />
          </div>
        )}

        {resSeries.length > 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200">FHFA Residential Land $/Acre (2012–2025)</h3>
              <span className="text-[10px] text-slate-500">{useReal ? `Real ${national.cpiBaseYear}$` : 'Nominal'}</span>
            </div>
            <TimeSeriesChart
              height={145}
              series={[{ id: `st-res-${state.fips}`, name: 'Res. Land $/ac', color: '#f59e0b', data: resSeries, area: true }]}
              yFormat={(v) => fmtUsd(v, true)}
            />
          </div>
        )}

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
