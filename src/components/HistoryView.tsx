import React, { useState, useMemo } from 'react';
import { Building2, Sprout, TrendingUp } from 'lucide-react';
import type { NationalDataset, StateRecord } from '../types';
import { adjustForInflation, fmtPct, fmtUsd } from '../utils/format';
import { TimeSeriesChart } from './TimeSeriesChart';

interface HistoryViewProps {
  national: NationalDataset;
  states: Record<string, StateRecord>;
  useReal: boolean;
}

const METRO_COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#f43f5e', '#a78bfa'];

export const HistoryView: React.FC<HistoryViewProps> = ({ national, states, useReal }) => {
  const [logScale, setLogScale] = useState(false);
  const [selectedMetros, setSelectedMetros] = useState<string[]>([
    'SAN FRANCISCO',
    'AUSTIN',
    'NEW YORK',
    'ATLANTA',
  ]);
  const [selectedFarmStates, setSelectedFarmStates] = useState<string[]>(['19', '06', '48', '12']); // IA, CA, TX, FL

  const farmSeries = useMemo(() => {
    const base = national.farmHistory.map((p) => ({
      x: p.year,
      y: useReal ? p.real ?? p.nominal : p.nominal,
    }));
    const crop = national.farmHistory
      .filter((p) => p.cropland)
      .map((p) => ({
        x: p.year,
        y: useReal ? p.croplandReal ?? (p.cropland as number) : (p.cropland as number),
      }));
    const past = national.farmHistory
      .filter((p) => p.pasture)
      .map((p) => ({
        x: p.year,
        y: useReal ? p.pastureReal ?? (p.pasture as number) : (p.pasture as number),
      }));
    return [
      { id: 'us-farm', name: 'All Farm Real Estate', color: '#10b981', data: base, area: true },
      { id: 'us-crop', name: 'Cropland (1997+)', color: '#f59e0b', data: crop },
      { id: 'us-past', name: 'Pasture (1997+)', color: '#38bdf8', data: past, dashed: true },
    ];
  }, [national.farmHistory, useReal]);

  const resSeries = useMemo(() => {
    return [
      {
        id: 'us-res',
        name: 'U.S. Residential Land $/Acre',
        color: '#38bdf8',
        area: true,
        data: national.residentialHistory.map((p) => ({
          x: p.year,
          y: useReal ? p.perAcreReal ?? p.perAcreNominal : p.perAcreNominal,
        })),
      },
    ];
  }, [national.residentialHistory, useReal]);

  const shareSeries = useMemo(() => {
    return [
      {
        id: 'us-share',
        name: 'Land % of Home Value',
        color: '#a78bfa',
        area: true,
        data: national.residentialHistory
          .filter((p) => p.landSharePct !== null)
          .map((p) => ({ x: p.year, y: p.landSharePct as number })),
      },
    ];
  }, [national.residentialHistory]);

  // Multi-state farmland comparison (1950-2026)
  const stateFarmCompareSeries = useMemo(() => {
    return selectedFarmStates
      .map((fips, idx) => {
        const st = states[fips];
        if (!st) return null;
        const pts = Object.keys(st.farm)
          .map(Number)
          .sort((a, b) => a - b)
          .map((yr) => ({
            x: yr,
            y: adjustForInflation(st.farm[String(yr)], yr, national.cpi, national.cpiBaseYear, useReal) || st.farm[String(yr)],
          }));
        return {
          id: `st-cmp-${fips}`,
          name: st.name,
          color: METRO_COLORS[idx % METRO_COLORS.length],
          data: pts,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [selectedFarmStates, states, national.cpi, national.cpiBaseYear, useReal]);

  // Multi-metro residential land comparison (1984-2018)
  const metroChartSeries = useMemo(() => {
    return selectedMetros
      .map((rawName, idx) => {
        const m = national.metrosHistory.find((x) => x.rawName === rawName);
        if (!m) return null;
        return {
          id: `metro-${rawName}`,
          name: m.name,
          color: METRO_COLORS[idx % METRO_COLORS.length],
          data: m.series.map((pt) => ({ x: pt.year, y: useReal ? pt.landValReal : pt.landVal })),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [selectedMetros, national.metrosHistory, useReal]);

  const toggleMetro = (rawName: string) => {
    setSelectedMetros((prev) =>
      prev.includes(rawName)
        ? prev.length > 1
          ? prev.filter((m) => m !== rawName)
          : prev
        : [...prev.slice(-4), rawName]
    );
  };

  const toggleFarmState = (fips: string) => {
    setSelectedFarmStates((prev) =>
      prev.includes(fips)
        ? prev.length > 1
          ? prev.filter((s) => s !== fips)
          : prev
        : [...prev.slice(-4), fips]
    );
  };

  const firstFarm = national.farmHistory[0];
  const lastFarm = national.farmHistory[national.farmHistory.length - 1];
  const farmYears = lastFarm.year - firstFarm.year;
  const farmNominalCagr = ((lastFarm.nominal / firstFarm.nominal) ** (1 / farmYears) - 1) * 100;
  const farmRealCagr =
    firstFarm.real && lastFarm.real ? ((lastFarm.real / firstFarm.real) ** (1 / farmYears) - 1) * 100 : null;

  const firstRes = national.residentialHistory[0];
  const lastRes = national.residentialHistory[national.residentialHistory.length - 1];
  const resYears = lastRes.year - firstRes.year;
  const resRealCagr =
    firstRes.perAcreReal && lastRes.perAcreReal
      ? ((lastRes.perAcreReal / firstRes.perAcreReal) ** (1 / resYears) - 1) * 100
      : null;

  const farmStatesList = Object.values(states)
    .filter((s) => Object.keys(s.farm).length > 30)
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">176 Years of U.S. Land Prices (1850–2026)</h1>
          <p className="mt-1 text-sm text-slate-400">
            Long-run inflation-adjusted wealth creation across agricultural land (since 1850) and urban/residential land (since 1930).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setLogScale((v) => !v)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              logScale
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600'
            }`}
          >
            Scale: {logScale ? 'Logarithmic' : 'Linear'}
          </button>
        </div>
      </div>

      {/* Headline Long-Run Stats */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Sprout className="h-3.5 w-3.5 text-emerald-400" />
            U.S. Farmland (1850 → 2026)
          </div>
          <div className="mt-1.5 font-mono text-xl font-bold text-white">
            {fmtUsd(useReal ? firstFarm.real : firstFarm.nominal)} → {fmtUsd(useReal ? lastFarm.real : lastFarm.nominal)}
          </div>
          <div className="mt-1 text-xs text-emerald-400">
            {useReal ? `Real CAGR: ${fmtPct(farmRealCagr, true, 2)}/yr` : `Nominal CAGR: ${fmtPct(farmNominalCagr, true, 2)}/yr`}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Building2 className="h-3.5 w-3.5 text-sky-400" />
            U.S. Res. Land $/Acre (1930 → 2025)
          </div>
          <div className="mt-1.5 font-mono text-xl font-bold text-white">
            {fmtUsd(useReal ? firstRes.perAcreReal : firstRes.perAcreNominal, true)} →{' '}
            {fmtUsd(useReal ? lastRes.perAcreReal : lastRes.perAcreNominal, true)}
          </div>
          <div className="mt-1 text-xs text-sky-400">
            Real CAGR: {fmtPct(resRealCagr, true, 2)}/yr (95 years)
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <TrendingUp className="h-3.5 w-3.5 text-violet-400" />
            Land Share of U.S. Home Value
          </div>
          <div className="mt-1.5 font-mono text-xl font-bold text-white">
            {firstRes.landSharePct}% → {lastRes.landSharePct}%
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Up nearly 3× since 1930 as urban land grew scarcer
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs text-slate-400">Key Structural Insight</div>
          <div className="mt-1.5 text-sm font-semibold text-amber-300">
            Houses depreciate; land appreciates.
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Nearly all long-run real estate gains above inflation come from underlying land scarcity.
          </div>
        </div>
      </div>

      {/* 1. 176-Year U.S. Farmland Chart */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">
              U.S. Average Farm Real Estate Value per Acre (1850–2026)
            </h2>
            <p className="text-xs text-slate-400">
              Stitched from U.S. Census of Agriculture (1850–1945), USDA ERS (1950–1995), and USDA NASS (1997–2026).{' '}
              {useReal ? `Adjusted to ${national.cpiBaseYear} dollars via CPI.` : 'Nominal historical dollars.'}
            </p>
          </div>
          <div className="flex gap-3 text-[11px]">
            <span className="flex items-center gap-1.5 text-slate-300">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Farm Real Estate
            </span>
            <span className="flex items-center gap-1.5 text-slate-300">
              <span className="h-2 w-2 rounded-full bg-amber-500" /> Cropland
            </span>
            <span className="flex items-center gap-1.5 text-slate-300">
              <span className="h-2 w-2 rounded-full bg-sky-400" /> Pasture
            </span>
          </div>
        </div>
        <TimeSeriesChart
          height={290}
          series={farmSeries}
          yFormat={(v) => fmtUsd(v, true)}
          logScale={logScale}
          annotations={[
            { x: 1920, label: 'WWI Boom' },
            { x: 1933, label: 'Depression' },
            { x: 1981, label: '80s Farm Crisis' },
            { x: 2022, label: 'Inflation Surge' },
          ]}
        />
      </div>

      {/* 2. 95-Year Residential Land Price & Land Share */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-2">
          <h2 className="text-base font-semibold text-white">
            U.S. Residential Land Value per Acre (1930–2025)
          </h2>
          <p className="mb-3 text-xs text-slate-400">
            Davis–Heathcote Historical Series (1930–2011) chained to FHFA WP 19-01 Official Residential Land Series (2012–2025).
          </p>
          <TimeSeriesChart
            height={250}
            series={resSeries}
            yFormat={(v) => fmtUsd(v, true)}
            logScale={logScale}
            annotations={[
              { x: 1979, label: '70s Boom' },
              { x: 2006, label: 'Housing Peak' },
              { x: 2012, label: 'Post-GFC Trough' },
            ]}
          />
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-base font-semibold text-white">
            Land Share of Home Value (%)
          </h2>
          <p className="mb-3 text-xs text-slate-400">
            How much of the average U.S. home's value is dirt vs. structure (1930–2025).
          </p>
          <TimeSeriesChart
            height={250}
            series={shareSeries}
            yFormat={(v) => `${Math.round(v)}%`}
          />
        </div>
      </div>

      {/* 3. State Farmland Race (1950-2026) */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">Compare State Farmland Values (1950–2026)</h2>
            <p className="text-xs text-slate-400">Click states below to overlay up to 5 states across 77 continuous years.</p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {stateFarmCompareSeries.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1.5 rounded-md bg-slate-800/80 px-2 py-0.5 text-slate-200">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                {s.name}
              </span>
            ))}
          </div>
        </div>
        <TimeSeriesChart
          height={250}
          series={stateFarmCompareSeries}
          yFormat={(v) => fmtUsd(v, true)}
          logScale={logScale}
        />
        <div className="mt-3 flex flex-wrap gap-1.5">
          {farmStatesList.map((st) => {
            const active = selectedFarmStates.includes(st.fips);
            return (
              <button
                key={st.fips}
                onClick={() => toggleFarmState(st.fips)}
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                  active
                    ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {st.abbr}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. 46 Major Metros Residential Land Values (1984-2018) */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">
              46 Major U.S. Metros — Residential Lot Land Value (1984–2018)
            </h2>
            <p className="text-xs text-slate-400">
              Source: AEI / Davis–Palumbo Quarterly Metro Land Series. Click any metro pill to compare up to 5 cities.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {metroChartSeries.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1.5 rounded-md bg-slate-800/80 px-2 py-0.5 text-slate-200">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                {s.name}
              </span>
            ))}
          </div>
        </div>
        <TimeSeriesChart
          height={250}
          series={metroChartSeries}
          yFormat={(v) => fmtUsd(v, true)}
          logScale={logScale}
        />
        <div className="mt-3 flex flex-wrap gap-1.5">
          {national.metrosHistory.map((m) => {
            const active = selectedMetros.includes(m.rawName);
            return (
              <button
                key={m.rawName}
                onClick={() => toggleMetro(m.rawName)}
                className={`rounded-md border px-2 py-1 text-[11px] transition ${
                  active
                    ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {m.name} <span className="font-mono text-[10px] opacity-70">({fmtPct(m.realCagr, true, 1)}/yr)</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
