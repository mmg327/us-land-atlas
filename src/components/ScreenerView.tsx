import React, { useMemo, useState } from 'react';
import { ArrowDownUp, MapPin, Search } from 'lucide-react';
import type { CountyRecord, StateRecord } from '../types';
import { fmtInt, fmtPct, fmtUsd } from '../utils/format';

interface ScreenerViewProps {
  counties: Record<string, CountyRecord>;
  states: Record<string, StateRecord>;
  customScores: Record<string, number>;
  onInspectCounty: (fips: string) => void;
}

type SortKey = 'fc' | 'custom' | 'mig' | 'la25' | 'ls' | 'cagr5' | 'cagr10' | 'pop';

export const ScreenerView: React.FC<ScreenerViewProps> = ({
  counties,
  states,
  customScores,
  onInspectCounty,
}) => {
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState('ALL');
  const [minPop, setMinPop] = useState(25000);
  const [maxPrice, setMaxPrice] = useState(0); // 0 = unlimited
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
      if (q && !`${c.n} ${c.s} ${c.f}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const getSortVal = (c: CountyRecord): number => {
      if (sortBy === 'custom') return customScores[c.f] ?? -999;
      const v = c[sortBy];
      return v === null || v === undefined ? -999 : v;
    };

    list.sort((a, b) => {
      const diff = getSortVal(a) - getSortVal(b);
      return sortAsc ? diff : -diff;
    });
    return list;
  }, [counties, query, stateFilter, minPop, maxPrice, sortBy, sortAsc, customScores]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) setSortAsc((v) => !v);
    else {
      setSortBy(key);
      setSortAsc(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">County Outperformer Screener</h1>
          <p className="mt-1 text-sm text-slate-400">
            Filter and rank {fmtInt(filtered.length)} scored U.S. counties by predicted 2025–2028 excess growth, custom factor weights, migration, and land value.
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 sm:grid-cols-2 lg:grid-cols-5">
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
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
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
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
        >
          <option value={0}>Any Population</option>
          <option value={10000}>Pop ≥ 10,000</option>
          <option value={25000}>Pop ≥ 25,000</option>
          <option value={50000}>Pop ≥ 50,000</option>
          <option value={100000}>Pop ≥ 100,000</option>
          <option value={250000}>Pop ≥ 250,000 (Major)</option>
        </select>

        <select
          value={maxPrice}
          onChange={(e) => setMaxPrice(Number(e.target.value))}
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
        >
          <option value={0}>Any Land $/Acre</option>
          <option value={100000}>Under $100k / acre</option>
          <option value={250000}>Under $250k / acre</option>
          <option value={500000}>Under $500k / acre</option>
        </select>
      </div>

      {/* Results Table */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/50">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/90 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">County</th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('fc')}>
                  <span className="inline-flex items-center gap-1">
                    ML Forecast <ArrowDownUp className="h-3 w-3" />
                  </span>
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('custom')}>
                  <span className="inline-flex items-center gap-1">
                    Custom Score <ArrowDownUp className="h-3 w-3" />
                  </span>
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('mig')}>
                  <span className="inline-flex items-center gap-1">
                    Dom. Migration <ArrowDownUp className="h-3 w-3" />
                  </span>
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('la25')}>
                  <span className="inline-flex items-center gap-1">
                    Res. Land $/Ac <ArrowDownUp className="h-3 w-3" />
                  </span>
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('ls')}>
                  Land Share
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('cagr5')}>
                  5y CAGR
                </th>
                <th className="cursor-pointer px-3 py-3 hover:text-white" onClick={() => toggleSort('pop')}>
                  Population
                </th>
                <th className="px-4 py-3">Primary Driver</th>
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
                    <td className="px-4 py-2.5 font-mono text-slate-500">{idx + 1}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-100">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3 w-3 text-emerald-500/80" />
                        {c.n}, <span className="text-slate-400">{c.s}</span>
                      </span>
                    </td>
                    <td className={`px-3 py-2.5 font-mono font-semibold ${(c.fc ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {fmtPct(c.fc, true, 2)}/yr
                    </td>
                    <td className={`px-3 py-2.5 font-mono ${(custom ?? 0) >= 0 ? 'text-sky-300' : 'text-rose-300'}`}>
                      {custom !== null ? `${fmtPct(custom, true, 2)}/yr` : '—'}
                    </td>
                    <td className={`px-3 py-2.5 font-mono ${(c.mig ?? 0) >= 0 ? 'text-slate-200' : 'text-slate-400'}`}>
                      {fmtPct(c.mig, true, 2)}/yr
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-200">
                      {c.la25 ? fmtUsd(c.la25, true) : '—'}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-300">
                      {c.ls !== null ? `${c.ls}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-300">
                      {fmtPct(c.cagr5, false, 1)}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-400">{fmtInt(c.pop)}</td>
                    <td className="px-4 py-2.5 text-slate-300">
                      {c.drv?.[0] ? (
                        <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[11px]">
                          {c.drv[0].label}{' '}
                          <span className={c.drv[0].impact >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            ({c.drv[0].impact >= 0 ? '+' : ''}
                            {c.drv[0].impact}%)
                          </span>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {filtered.length > 100 && (
          <div className="border-t border-slate-800 bg-slate-900/80 px-4 py-2 text-center text-[11px] text-slate-400">
            Showing top 100 of {fmtInt(filtered.length)} matching counties. Narrow filters above to inspect more.
          </div>
        )}
      </div>
    </div>
  );
};
