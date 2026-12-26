import React, { useMemo, useState } from 'react';
import { ArrowDownUp, Download, MapPin, Search } from 'lucide-react';
import type { CountyRecord, StateRecord } from '../types';
import { fmtInt, fmtPct, fmtUsd } from '../utils/format';

interface ScreenerViewProps {
  counties: Record<string, CountyRecord>;
  states: Record<string, StateRecord>;
  customScores: Record<string, number>;
  onInspectCounty: (fips: string) => void;
}

type SortKey = 'fc' | 'custom' | 'mig' | 'inc' | 'la25' | 'fema' | 'rc' | 'cagr5' | 'pop';

export const ScreenerView: React.FC<ScreenerViewProps> = ({
  counties,
  states,
  customScores,
  onInspectCounty,
}) => {
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState('ALL');
  const [minPop, setMinPop] = useState(25000);
  const [maxPrice, setMaxPrice] = useState(0);
  const [maxFema, setMaxFema] = useState(0);
  const [sortBy, setSortBy] = useState<SortKey>('fc');
  const [sortAsc, setSortAsc] = useState(false);

  const stateOptions = useMemo(
    () => Object.values(states).sort((a, b) => a.name.localeCompare(b.name)),
    [states]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = Object.values(counties).filter((c) => {
      if (c.fc === null) return false;
      if (c.pop < minPop) return false;
      if (stateFilter !== 'ALL' && c.sf !== stateFilter) return false;
      if (maxPrice > 0 && c.la25 !== null && c.la25 > maxPrice) return false;
      if (maxFema > 0 && c.fema != null && c.fema > maxFema) return false;
      if (q && !`${c.n} ${c.s} ${c.f}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const getSortVal = (c: CountyRecord): number => {
      if (sortBy === 'custom') return customScores[c.f] ?? -999;
      const v = c[sortBy];
      return v === null || v === undefined ? (sortAsc ? 999999999 : -999) : v;
    };

    list.sort((a, b) => {
      const diff = getSortVal(a) - getSortVal(b);
      return sortAsc ? diff : -diff;
    });
    return list;
  }, [counties, query, stateFilter, minPop, maxPrice, maxFema, sortBy, sortAsc, customScores]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) setSortAsc((v) => !v);
    else {
      setSortBy(key);
      setSortAsc(key === 'fema');
    }
  };

  const exportCsv = () => {
    const headers = ['FIPS', 'County', 'State', 'ML_Forecast_PctYr', 'CI_Half', 'Custom_Score', 'Dom_Migration_PctYr', 'Median_Income', 'Res_Land_PerAcre', 'FEMA_Risk', 'Crop_Cash_Rent', 'Population'];
    const rows = filtered.slice(0, 500).map((c) => [
      c.f,
      `"${c.n}"`,
      c.s,
      c.fc ?? '',
      c.ci ?? '',
      customScores[c.f] ?? '',
      c.mig ?? '',
      c.inc ?? '',
      c.la25 ?? '',
      c.fema ?? '',
      c.rc ?? '',
      c.pop,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `us-land-atlas-screener-${stateFilter}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">County Outperformer Screener</h1>
          <p className="mt-1 text-sm text-slate-400">
            Filter and rank {fmtInt(filtered.length)} scored U.S. counties by 10-signal ML forecast, median income, FEMA climate risk, cash rents, and land value.
          </p>
        </div>
        <button
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV ({Math.min(500, filtered.length)})
        </button>
      </div>

      {/* Filter Bar */}
      <div className="grid gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search county, state, or FIPS..."
            className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
        >
          <option value="ALL">All 50 States + DC</option>
          {stateOptions.map((s) => (
            <option key={s.fips} value={s.fips}>
              {s.name} ({s.abbr})
            </option>
          ))}
        </select>

        <select
          value={minPop}
          onChange={(e) => setMinPop(Number(e.target.value))}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
        >
          <option value={0}>Any Population</option>
          <option value={10000}>Pop ≥ 10,000</option>
          <option value={25000}>Pop ≥ 25,000</option>
          <option value={50000}>Pop ≥ 50,000</option>
          <option value={100000}>Pop ≥ 100,000</option>
          <option value={250000}>Pop ≥ 250,000</option>
        </select>

        <select
          value={maxPrice}
          onChange={(e) => setMaxPrice(Number(e.target.value))}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
        >
          <option value={0}>Any Land $/Acre</option>
          <option value={100000}>Under $100k/ac</option>
          <option value={250000}>Under $250k/ac</option>
          <option value={500000}>Under $500k/ac</option>
        </select>

        <select
          value={maxFema}
          onChange={(e) => setMaxFema(Number(e.target.value))}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
        >
          <option value={0}>Any FEMA Risk</option>
          <option value={40}>Low Risk (&lt; 40)</option>
          <option value={65}>Low-Mod Risk (&lt; 65)</option>
          <option value={80}>Exclude Extreme (&lt; 80)</option>
        </select>
      </div>

      {/* Results Table */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/50">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/90 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-3 py-3">#</th>
                <th className="px-3 py-3">County</th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('fc')}>
                  <span className="inline-flex items-center gap-1">ML Fcst <ArrowDownUp className="h-3 w-3" /></span>
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('custom')}>
                  <span className="inline-flex items-center gap-1">Custom <ArrowDownUp className="h-3 w-3" /></span>
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('inc')}>
                  <span className="inline-flex items-center gap-1">Income <ArrowDownUp className="h-3 w-3" /></span>
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('mig')}>
                  <span className="inline-flex items-center gap-1">Mig/yr <ArrowDownUp className="h-3 w-3" /></span>
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('la25')}>
                  <span className="inline-flex items-center gap-1">Res $/Ac <ArrowDownUp className="h-3 w-3" /></span>
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('fema')}>
                  <span className="inline-flex items-center gap-1">FEMA <ArrowDownUp className="h-3 w-3" /></span>
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('rc')}>
                  Crop Rent
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('pop')}>
                  Pop
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filtered.slice(0, 100).map((c, idx) => {
                const custom = customScores[c.f] ?? null;
                return (
                  <tr
                    key={c.f}
                    onClick={() => onInspectCounty(c.f)}
                    className="cursor-pointer transition hover:bg-slate-800/60"
                  >
                    <td className="px-3 py-2.5 font-mono text-slate-500">{idx + 1}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-100">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3 w-3 text-emerald-500/80" />
                        {c.n}, <span className="text-slate-400">{c.s}</span>
                      </span>
                    </td>
                    <td className={`px-3 py-2.5 font-mono font-semibold ${(c.fc ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {fmtPct(c.fc, true, 2)}
                      {c.ci != null && <span className="ml-1 text-[10px] font-normal text-slate-500">±{c.ci}</span>}
                    </td>
                    <td className={`px-3 py-2.5 font-mono ${(custom ?? 0) >= 0 ? 'text-sky-300' : 'text-rose-300'}`}>
                      {custom !== null ? fmtPct(custom, true, 2) : '—'}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-200">{c.inc ? fmtUsd(c.inc, true) : '—'}</td>
                    <td className={`px-3 py-2.5 font-mono ${(c.mig ?? 0) >= 0 ? 'text-slate-200' : 'text-slate-400'}`}>
                      {fmtPct(c.mig, true, 1)}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-200">{c.la25 ? fmtUsd(c.la25, true) : '—'}</td>
                    <td
                      className={`px-3 py-2.5 font-mono ${
                        c.fema == null ? 'text-slate-500' : c.fema < 40 ? 'text-emerald-400' : c.fema < 75 ? 'text-amber-300' : 'text-rose-400'
                      }`}
                    >
                      {c.fema ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-300">{c.rc ? `$${c.rc}` : '—'}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-400">{fmtInt(c.pop)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {filtered.length > 100 && (
          <div className="border-t border-slate-800 bg-slate-900/80 px-4 py-2 text-center text-[11px] text-slate-400">
            Showing top 100 of {fmtInt(filtered.length)} matching counties (CSV exports up to 500).
          </div>
        )}
      </div>
    </div>
  );
};
