import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Compass,
  FlaskConical,
  History,
  Map as MapIcon,
  Pause,
  Play,
  Search,
  Sliders,
  Sprout,
  Table2,
  TrendingUp,
} from 'lucide-react';
import type { CountyRecord, MapMode, NationalDataset, StateRecord } from './types';
import { USMap } from './components/USMap';
import { FactorSliders } from './components/FactorSliders';
import { RegionInspector } from './components/RegionInspector';
import { HistoryView } from './components/HistoryView';
import { ScreenerView } from './components/ScreenerView';
import { ModelAuditView } from './components/ModelAuditView';

type TabId = 'map' | 'history' | 'screener' | 'audit';

const MAP_MODES: { id: MapMode; label: string; sub: string; icon: React.ReactNode }[] = [
  { id: 'forecast_ml', label: 'ML Forecast (2025–28)', sub: 'Predicted excess %/yr vs avg', icon: <TrendingUp className="h-3.5 w-3.5" /> },
  { id: 'forecast_custom', label: 'Custom Factor Lab', sub: 'Live interactive slider weights', icon: <Sliders className="h-3.5 w-3.5" /> },
  { id: 'res_land', label: 'Residential Land $/Ac', sub: 'FHFA WP 19-01 (2012–2025)', icon: <MapIcon className="h-3.5 w-3.5" /> },
  { id: 'res_share', label: 'Land Share of Home %', sub: 'Dirt % of property value', icon: <BarChart3 className="h-3.5 w-3.5" /> },
  { id: 'farm_land', label: 'Farmland History (1950–26)', sub: '77-year USDA animated map', icon: <Sprout className="h-3.5 w-3.5" /> },
  { id: 'county_cagr', label: 'Historical Growth (CAGR)', sub: '5y / 10y / 25y FHFA HPI', icon: <History className="h-3.5 w-3.5" /> },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('map');
  const [national, setNational] = useState<NationalDataset | null>(null);
  const [states, setStates] = useState<Record<string, StateRecord> | null>(null);
  const [counties, setCounties] = useState<Record<string, CountyRecord> | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Explorer state
  const [mapMode, setMapMode] = useState<MapMode>('forecast_ml');
  const [geoLevel, setGeoLevel] = useState<'county' | 'state'>('county');
  const [useReal, setUseReal] = useState(true);
  const [farmYear, setFarmYear] = useState(2026);
  const [resYear, setResYear] = useState(2025);
  const [cagrHorizon, setCagrHorizon] = useState<'cagr5' | 'cagr10' | 'cagr25'>('cagr10');
  const [isPlaying, setIsPlaying] = useState(false);

  const [selectedFips, setSelectedFips] = useState<string | null>(null);
  const [selectedLevel, setSelectedLevel] = useState<'county' | 'state'>('county');
  const [quickSearch, setQuickSearch] = useState('');
  const [customWeights, setCustomWeights] = useState<number[]>([0.56, 0.02, 0.33, 0.25, 0.27, 0.53, 0.91, 1.0]);

  useEffect(() => {
    Promise.all([
      fetch('./data/national.json').then((r) => {
        if (!r.ok) throw new Error('Failed to load national.json');
        return r.json();
      }),
      fetch('./data/states.json').then((r) => {
        if (!r.ok) throw new Error('Failed to load states.json');
        return r.json();
      }),
      fetch('./data/counties.json').then((r) => {
        if (!r.ok) throw new Error('Failed to load counties.json');
        return r.json();
      }),
    ])
      .then(([nat, st, co]: [NationalDataset, Record<string, StateRecord>, Record<string, CountyRecord>]) => {
        setNational(nat);
        setStates(st);
        setCounties(co);
        setCustomWeights(nat.model.features.map((f) => f.ridgeBeta));
      })
      .catch((err) => setError(err.message));
  }, []);

  // Animate farmland map timeline when playing
  useEffect(() => {
    if (!isPlaying || mapMode !== 'farm_land') return;
    const timer = window.setInterval(() => {
      setFarmYear((y) => (y >= 2026 ? 1950 : y + 1));
    }, 140);
    return () => window.clearInterval(timer);
  }, [isPlaying, mapMode]);

  // Compute live custom factor scores for all 2,659 counties whenever sliders move
  const customScores = useMemo(() => {
    if (!counties) return {};
    const raw: [string, number][] = [];
    for (const c of Object.values(counties)) {
      if (!c.z) continue;
      let sum = 0;
      for (let i = 0; i < customWeights.length; i++) sum += customWeights[i] * (c.z[i] ?? 0);
      raw.push([c.f, sum]);
    }
    if (!raw.length) return {};
    const vals = raw.map((x) => x[1]).sort((a, b) => a - b);
    const med = vals[Math.floor(vals.length / 2)];
    const out: Record<string, number> = {};
    for (const [f, v] of raw) out[f] = Math.round((v - med) * 100) / 100;
    return out;
  }, [counties, customWeights]);

  // Quick search results for instant map jump
  const searchMatches = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q || !counties || !states) return [];
    const results: { fips: string; label: string; level: 'county' | 'state' }[] = [];
    for (const s of Object.values(states)) {
      if (s.name.toLowerCase().includes(q) || s.abbr.toLowerCase() === q) {
        results.push({ fips: s.fips, label: `${s.name} (State)`, level: 'state' });
      }
    }
    for (const c of Object.values(counties)) {
      if (results.length >= 10) break;
      if (`${c.n}, ${c.s}`.toLowerCase().includes(q)) {
        results.push({ fips: c.f, label: `${c.n}, ${c.s}`, level: 'county' });
      }
    }
    return results.slice(0, 8);
  }, [quickSearch, counties, states]);

  const handleSelect = (fips: string, level: 'county' | 'state') => {
    setSelectedFips(fips);
    setSelectedLevel(level);
  };

  const handleInspectFromScreener = (fips: string) => {
    setSelectedFips(fips);
    setSelectedLevel('county');
    setGeoLevel('county');
    setTab('map');
  };

  if (error) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 p-6 text-center">
        <div className="max-w-md rounded-2xl border border-rose-500/30 bg-slate-900 p-6">
          <h1 className="text-lg font-bold text-rose-400">Could not load atlas data</h1>
          <p className="mt-2 text-xs text-slate-400">{error}</p>
          <p className="mt-3 text-xs text-slate-500">
            Run <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-200">npm run pipeline</code> to build static data files.
          </p>
        </div>
      </div>
    );
  }

  if (!national || !states || !counties) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-slate-950 text-slate-400">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
        <div className="text-xs font-medium tracking-wide">Loading 176 years of U.S. land price data...</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-slate-950 shadow-lg shadow-emerald-500/20">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-white">U.S. Land Atlas</span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-400">
                  1850–2028
                </span>
              </div>
              <div className="text-[10px] text-slate-400">Open Historical Land Prices & Appreciation Model</div>
            </div>
          </div>

          {/* Primary Nav Tabs */}
          <nav className="flex w-full items-center justify-between gap-1 overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/80 p-1 sm:w-auto">
            {[
              { id: 'map' as const, label: 'Map', fullLabel: 'Map & Forecast', icon: <MapIcon className="h-3.5 w-3.5" /> },
              { id: 'history' as const, label: '1850+', fullLabel: 'Deep History (1850+)', icon: <History className="h-3.5 w-3.5" /> },
              { id: 'screener' as const, label: 'Screener', fullLabel: 'Screener', icon: <Table2 className="h-3.5 w-3.5" /> },
              { id: 'audit' as const, label: 'Backtest', fullLabel: 'Backtest & Data', icon: <FlaskConical className="h-3.5 w-3.5" /> },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition sm:flex-initial sm:px-3 ${
                  tab === item.id
                    ? 'bg-emerald-500/20 text-emerald-300 shadow-inner'
                    : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
                }`}
              >
                {item.icon}
                <span className="sm:hidden">{item.label}</span>
                <span className="hidden sm:inline">{item.fullLabel}</span>
              </button>
            ))}
          </nav>

          {/* Global Inflation Toggle */}
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-[11px]">
            <button
              onClick={() => setUseReal(true)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                useReal ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
              title="CPI Inflation-Adjusted to 2025 Dollars"
            >
              Real ({national.cpiBaseYear}$)
            </button>
            <button
              onClick={() => setUseReal(false)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                !useReal ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Unadjusted Historical Nominal Dollars"
            >
              Nominal $
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {tab === 'map' && (
          <div className="mx-auto grid max-w-[1600px] lg:h-[calc(100vh-58px)] lg:grid-cols-[290px_1fr_360px]">
            {/* Left Sidebar: Map Controls */}
            <aside className="flex flex-col gap-4 overflow-y-auto border-b border-slate-800/80 bg-slate-950/60 p-4 lg:border-b-0 lg:border-r">
              {/* Quick Search */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={quickSearch}
                  onChange={(e) => setQuickSearch(e.target.value)}
                  placeholder="Jump to county or state..."
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 py-2 pl-8 pr-3 text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                {searchMatches.length > 0 && (
                  <div className="absolute left-0 right-0 top-10 z-30 overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-xl">
                    {searchMatches.map((m) => (
                      <button
                        key={`${m.level}-${m.fips}`}
                        onClick={() => {
                          handleSelect(m.fips, m.level);
                          setGeoLevel(m.level);
                          setQuickSearch('');
                        }}
                        className="block w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Layer Mode Buttons */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Map Layer</div>
                <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-1">
                {MAP_MODES.map((m) => {
                  const active = mapMode === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => {
                        setMapMode(m.id);
                        setIsPlaying(false);
                        if (m.id === 'farm_land') setGeoLevel('state');
                      }}
                      className={`flex w-full items-start gap-2 rounded-xl border px-2.5 py-2 text-left transition lg:gap-2.5 lg:px-3 ${
                        active
                          ? 'border-emerald-500/50 bg-emerald-500/10 text-white'
                          : 'border-slate-800/80 bg-slate-900/40 text-slate-300 hover:border-slate-700 hover:bg-slate-900'
                      }`}
                    >
                      <span className={`mt-0.5 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-500'}`}>{m.icon}</span>
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-semibold leading-tight lg:text-xs">{m.label}</div>
                        <div className="mt-0.5 hidden text-[10px] text-slate-400 lg:block">{m.sub}</div>
                      </div>
                    </button>
                  );
                })}
                </div>
              </div>

              {/* Geography Level Toggle (County vs State) */}
              {mapMode !== 'farm_land' && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Granularity</div>
                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1 text-xs">
                    <button
                      onClick={() => setGeoLevel('county')}
                      className={`rounded-md py-1 font-medium transition ${
                        geoLevel === 'county' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Counties (3,144)
                    </button>
                    <button
                      onClick={() => setGeoLevel('state')}
                      className={`rounded-md py-1 font-medium transition ${
                        geoLevel === 'state' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      States (51)
                    </button>
                  </div>
                </div>
              )}

              {/* Contextual Controls per Mode */}
              {mapMode === 'farm_land' && (
                <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-slate-900/80 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-emerald-300">USDA Timeline</span>
                    <span className="font-mono text-base font-bold text-white">{farmYear}</span>
                  </div>
                  <input
                    type="range"
                    min={1950}
                    max={2026}
                    step={1}
                    value={farmYear}
                    onChange={(e) => {
                      setIsPlaying(false);
                      setFarmYear(Number(e.target.value));
                    }}
                    className="h-1.5 w-full cursor-pointer"
                  />
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                    <span>1950</span>
                    <span>1981</span>
                    <span>2008</span>
                    <span>2026</span>
                  </div>
                  <button
                    onClick={() => {
                      if (farmYear >= 2026) setFarmYear(1950);
                      setIsPlaying((p) => !p);
                    }}
                    className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500/20 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/30"
                  >
                    {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {isPlaying ? 'Pause Animation' : 'Play 1950 → 2026 Timelapse'}
                  </button>
                </div>
              )}

              {mapMode === 'res_land' && (
                <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-200">Snapshot Year</span>
                    <span className="font-mono text-sm font-bold text-amber-300">{resYear}</span>
                  </div>
                  <input
                    type="range"
                    min={2012}
                    max={2025}
                    step={1}
                    value={resYear}
                    onChange={(e) => setResYear(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer"
                  />
                  <div className="flex justify-between font-mono text-[10px] text-slate-500">
                    <span>2012</span>
                    <span>2017</span>
                    <span>2022</span>
                    <span>2025</span>
                  </div>
                </div>
              )}

              {mapMode === 'county_cagr' && (
                <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Lookback Horizon</div>
                  <div className="grid grid-cols-3 gap-1">
                    {[
                      { id: 'cagr5' as const, label: '5-Yr' },
                      { id: 'cagr10' as const, label: '10-Yr' },
                      { id: 'cagr25' as const, label: '25-Yr' },
                    ].map((h) => (
                      <button
                        key={h.id}
                        onClick={() => setCagrHorizon(h.id)}
                        className={`rounded-md py-1.5 text-xs font-medium transition ${
                          cagrHorizon === h.id
                            ? 'bg-sky-500/25 text-sky-300'
                            : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {h.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {mapMode === 'forecast_custom' && (
                <FactorSliders
                  features={national.model.features}
                  weights={customWeights}
                  onChange={setCustomWeights}
                  onResetToML={() => setCustomWeights(national.model.features.map((f) => f.ridgeBeta))}
                />
              )}
            </aside>

            {/* Center: Interactive U.S. Choropleth Map */}
            <section className="min-h-[420px] bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-slate-950 to-slate-950">
              <USMap
                mode={mapMode}
                geoLevel={geoLevel}
                year={mapMode === 'farm_land' ? farmYear : resYear}
                cagrHorizon={cagrHorizon}
                useReal={useReal}
                cpi={national.cpi}
                cpiBaseYear={national.cpiBaseYear}
                states={states}
                counties={counties}
                customScores={customScores}
                selectedFips={selectedFips}
                onSelect={handleSelect}
              />
            </section>

            {/* Right: Region Inspector */}
            <aside className="border-t border-slate-800/80 bg-slate-950/70 lg:overflow-hidden lg:border-l lg:border-t-0">
              <RegionInspector
                selectedFips={selectedFips}
                selectedLevel={selectedLevel}
                useReal={useReal}
                national={national}
                states={states}
                counties={counties}
                customScores={customScores}
                customWeights={customWeights}
                isCustomMode={mapMode === 'forecast_custom'}
                onSelect={handleSelect}
              />
            </aside>
          </div>
        )}

        {tab === 'history' && <HistoryView national={national} states={states} useReal={useReal} />}

        {tab === 'screener' && (
          <ScreenerView
            counties={counties}
            states={states}
            customScores={customScores}
            onInspectCounty={handleInspectFromScreener}
          />
        )}

        {tab === 'audit' && <ModelAuditView national={national} />}
      </main>
    </div>
  );
}
