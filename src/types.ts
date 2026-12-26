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
  windows: BacktestWindow[];
  spearman: number;
  topDecileAlpha: number;
  bottomDecileAlpha: number;
  decileSpread: number;
  topQuartileHitRate: number;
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
  percentile: number;
  domMigRate: number;
  popGrowth3y: number;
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
  la12: number | null; // residential land $/acre 2012
  la17: number | null;
  la22: number | null;
  la25: number | null;
  lot22: number | null; // standardized 1/4-acre lot value
  ls: number | null; // land share %
  cagr5: number | null;
  cagr10: number | null;
  cagr25: number | null;
  hpi: Record<string, number>;
  fc: number | null; // ML predicted excess CAGR %/yr
  fcR: number | null; // Ridge component
  fcG: number | null; // GBDT component
  pct: number | null; // percentile 0..100
  mig: number | null; // net domestic migration %/yr
  pg3: number | null; // 3-yr pop growth %/yr
  prm: number | null; // building permits per 1k residents
  z: number[] | null; // 8 standardized factor z-scores
  drv: DriverContribution[] | null;
}

export type MapMode =
  | 'forecast_ml'
  | 'forecast_custom'
  | 'res_land'
  | 'res_share'
  | 'farm_land'
  | 'county_cagr';
