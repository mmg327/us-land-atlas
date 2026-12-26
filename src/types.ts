export interface NationalFarmPoint {
  year: number;
  nominal: number;
  real: number | null;
  cropland?: number | null;
  croplandReal?: number | null;
  pasture?: number | null;
  pastureReal?: number | null;
  source: string;
}

export interface NationalResPoint {
  year: number;
  perAcreNominal: number;
  perAcreReal: number | null;
  lotValueNominal: number | null;
  landSharePct: number | null;
  source: string;
}

export interface MetroSeriesPoint {
  year: number;
  landVal: number;
  landValReal: number;
  homeVal: number;
  landShare: number;
}

export interface MetroRecord {
  name: string;
  rawName: string;
  startYear: number;
  endYear: number;
  latestLandVal: number;
  latestLandShare: number;
  realCagr: number;
  series: MetroSeriesPoint[];
}

export interface FeatureWeight {
  key: string;
  label: string;
  short: string;
  desc: string;
  ridgeBeta: number;
}

export interface BacktestWindow {
  horizon: string;
  trainCount: number;
  testCount: number;
  spearman: number;
  topDecileAlpha: number;
  bottomDecileAlpha: number;
  decileSpread: number;
  topQuartileHitRate: number;
}

export interface BacktestSummary {
  totalOosObservations: number;
  oosRmse?: number;
  windows: BacktestWindow[];
  spearman: number;
  topDecileAlpha: number;
  bottomDecileAlpha: number;
  decileSpread: number;
  topQuartileHitRate: number;
}

export interface FarmModelMeta {
  horizon: string;
  features: { key: string; label: string; desc: string; ridgeBeta: number }[];
  backtest: {
    observations: number;
    spearman: number;
    topQuartileAlpha: number;
    bottomQuartileAlpha: number;
    spread: number;
  };
}

export interface DriverContribution {
  key: string;
  label: string;
  impact: number;
}

export interface TopPredictedCounty {
  fips: string;
  name: string;
  state: string;
  pop: number;
  landPerAcre25: number | null;
  landShare: number | null;
  forecastExcessCagr: number;
  ciHalf?: number | null;
  percentile: number;
  domMigRate: number;
  popGrowth3y: number;
  femaScore?: number | null;
  income?: number | null;
  topDrivers: DriverContribution[];
}

export interface NationalDataset {
  generatedAt: string;
  cpiBaseYear: number;
  cpi: Record<string, number>;
  farmHistory: NationalFarmPoint[];
  residentialHistory: NationalResPoint[];
  metrosHistory: MetroRecord[];
  model: {
    targetDescription: string;
    horizon: string;
    architecture: string;
    trainingObservations: number;
    scoredCounties: number;
    features: FeatureWeight[];
    backtest: BacktestSummary;
    topPredictedCounties: TopPredictedCounty[];
    farmModel?: FarmModelMeta;
  };
  sources: { name: string; url: string }[];
}

export interface StateRecord {
  fips: string;
  abbr: string;
  name: string;
  farm: Record<string, number>;
  cropland: Record<string, number>;
  pasture: Record<string, number>;
  resLandPerAcre: Record<string, number>;
  resLandShare: Record<string, number>;
  latestFarm: number | null;
  latestResPerAcre: number | null;
  latestLandShare: number | null;
  cropCashRent?: number | null;
  pastureCashRent?: number | null;
  agCapRate?: number | null;
  farmForecastExcess?: number | null;
  forecastExcessCagr: number | null;
  domMigRate: number | null;
  countyCount: number;
}

export interface CountyRecord {
  f: string; // 5-digit FIPS
  n: string; // county name
  s: string; // state abbr
  sf: string; // state FIPS
  pop: number;
  pop10: number | null;
  inc?: number | null; // 2023 SAIPE median household income
  incG?: number | null; // 4-yr income CAGR %
  la12: number | null;
  la17: number | null;
  la22: number | null;
  la25: number | null;
  lot22: number | null;
  ls: number | null;
  cagr5: number | null;
  cagr10: number | null;
  cagr25: number | null;
  hpi: Record<string, number>;
  fc: number | null;
  ci?: number | null; // ± uncertainty band %/yr
  fcR: number | null;
  fcG: number | null;
  pct: number | null;
  mig: number | null;
  pg3: number | null;
  prm: number | null;
  fema?: number | null; // FEMA NRI score 0..100
  femaR?: string | null; // FEMA rating text
  femaH?: string | null; // Top hazard
  rc?: number | null; // USDA county cropland cash rent $/ac
  rp?: number | null; // USDA county pasture cash rent $/ac
  zc?: number; // ZIP code count
  z: number[] | null;
  drv: DriverContribution[] | null;
}

export interface ZipLandRecord {
  z: string; // 5-digit ZIP
  ac: number; // $/acre
  lot: number | null; // 1/4-acre lot value
  ls: number | null; // land share %
  g10: number | null; // 2012-2022 CAGR %
}

export type BacktestReplayData = Record<string, Record<string, [number, number]>>;

export type ReplayMetric = 'predicted' | 'actual' | 'error';

export type MapMode =
  | 'forecast_ml'
  | 'forecast_custom'
  | 'farm_forecast'
  | 'backtest_replay'
  | 'res_land'
  | 'res_share'
  | 'fema_risk'
  | 'farm_land'
  | 'county_cagr';
