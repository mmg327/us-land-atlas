import fs from 'node:fs/promises';
import path from 'node:path';
import XLSX from 'xlsx';

const RAW_DIR = path.resolve('data/raw');
const OUT_DIR = path.resolve('public/data');
const ZIP_OUT_DIR = path.join(OUT_DIR, 'zips');

// ---------------------------------------------------------------------------
// 1. State lookups & historical verified benchmarks
// ---------------------------------------------------------------------------
const STATE_META = [
  ['01', 'AL', 'Alabama'], ['02', 'AK', 'Alaska'], ['04', 'AZ', 'Arizona'],
  ['05', 'AR', 'Arkansas'], ['06', 'CA', 'California'], ['08', 'CO', 'Colorado'],
  ['09', 'CT', 'Connecticut'], ['10', 'DE', 'Delaware'], ['11', 'DC', 'District of Columbia'],
  ['12', 'FL', 'Florida'], ['13', 'GA', 'Georgia'], ['15', 'HI', 'Hawaii'],
  ['16', 'ID', 'Idaho'], ['17', 'IL', 'Illinois'], ['18', 'IN', 'Indiana'],
  ['19', 'IA', 'Iowa'], ['20', 'KS', 'Kansas'], ['21', 'KY', 'Kentucky'],
  ['22', 'LA', 'Louisiana'], ['23', 'ME', 'Maine'], ['24', 'MD', 'Maryland'],
  ['25', 'MA', 'Massachusetts'], ['26', 'MI', 'Michigan'], ['27', 'MN', 'Minnesota'],
  ['28', 'MS', 'Mississippi'], ['29', 'MO', 'Missouri'], ['30', 'MT', 'Montana'],
  ['31', 'NE', 'Nebraska'], ['32', 'NV', 'Nevada'], ['33', 'NH', 'New Hampshire'],
  ['34', 'NJ', 'New Jersey'], ['35', 'NM', 'New Mexico'], ['36', 'NY', 'New York'],
  ['37', 'NC', 'North Carolina'], ['38', 'ND', 'North Dakota'], ['39', 'OH', 'Ohio'],
  ['40', 'OK', 'Oklahoma'], ['41', 'OR', 'Oregon'], ['42', 'PA', 'Pennsylvania'],
  ['44', 'RI', 'Rhode Island'], ['45', 'SC', 'South Carolina'], ['46', 'SD', 'South Dakota'],
  ['47', 'TN', 'Tennessee'], ['48', 'TX', 'Texas'], ['49', 'UT', 'Utah'],
  ['50', 'VT', 'Vermont'], ['51', 'VA', 'Virginia'], ['53', 'WA', 'Washington'],
  ['54', 'WV', 'West Virginia'], ['55', 'WI', 'Wisconsin'], ['56', 'WY', 'Wyoming'],
];

const FIPS_TO_STATE = Object.fromEntries(STATE_META.map(([f, a, n]) => [f, { fips: f, abbr: a, name: n }]));
const ABBR_TO_FIPS = Object.fromEntries(STATE_META.map(([f, a]) => [a, f]));
const NAME_TO_FIPS = Object.fromEntries(STATE_META.map(([f, , n]) => [n.toLowerCase(), f]));

const US_FARM_HISTORICAL_BENCHMARKS = [
  { year: 1850, value: 11.14, source: 'U.S. Census of Agriculture (1850)' },
  { year: 1860, value: 16.32, source: 'U.S. Census of Agriculture (1860)' },
  { year: 1870, value: 18.26, source: 'U.S. Census of Agriculture (1870)' },
  { year: 1880, value: 19.02, source: 'U.S. Census of Agriculture (1880)' },
  { year: 1890, value: 21.31, source: 'U.S. Census of Agriculture (1890)' },
  { year: 1900, value: 19.82, source: 'U.S. Census of Agriculture (1900)' },
  { year: 1910, value: 39.58, source: 'U.S. Census of Agriculture (1910)' },
  { year: 1920, value: 69.31, source: 'U.S. Census of Agriculture (1920)' },
  { year: 1925, value: 54.0, source: 'USDA Historical Farm Real Estate Series' },
  { year: 1930, value: 49.0, source: 'USDA Historical Farm Real Estate Series' },
  { year: 1935, value: 32.0, source: 'USDA Historical Farm Real Estate Series' },
  { year: 1940, value: 32.0, source: 'USDA Historical Farm Real Estate Series' },
  { year: 1945, value: 47.0, source: 'USDA Historical Farm Real Estate Series' },
];

const MPLS_CPI_PRE1913 = {
  1850: 25, 1855: 28, 1860: 27, 1865: 46, 1870: 38, 1875: 33, 1880: 29,
  1885: 27, 1890: 27, 1895: 25, 1900: 25, 1905: 27, 1910: 28, 1912: 29, 1913: 29.7,
};

// ---------------------------------------------------------------------------
// 2. Utility helpers
// ---------------------------------------------------------------------------
function parseCSV(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ',') {
        row.push(cur);
        cur = '';
      } else if (ch === '\n') {
        row.push(cur);
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
        cur = '';
      } else if (ch !== '\r') {
        cur += ch;
      }
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

function num(v) {
  if (v === null || v === undefined || v === '' || v === '.') return null;
  const n = Number(String(v).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

function median(arr) {
  const clean = arr.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!clean.length) return 0;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

function mean(arr) {
  const clean = arr.filter((x) => Number.isFinite(x));
  if (!clean.length) return 0;
  return clean.reduce((a, b) => a + b, 0) / clean.length;
}

function std(arr, mu) {
  const clean = arr.filter((x) => Number.isFinite(x));
  if (clean.length < 2) return 1;
  const m = mu ?? mean(clean);
  const v = clean.reduce((acc, x) => acc + (x - m) ** 2, 0) / clean.length;
  return Math.sqrt(v) || 1;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round(v, d = 2) {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  const p = 10 ** d;
  return Math.round(v * p) / p;
}

function spearman(xs, ys) {
  const pairs = [];
  for (let i = 0; i < xs.length; i++) {
    if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) pairs.push([xs[i], ys[i]]);
  }
  const n = pairs.length;
  if (n < 5) return 0;
  const rank = (vals) => {
    const idx = vals.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(vals.length);
    let i = 0;
    while (i < idx.length) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      const avgRank = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k][1]] = avgRank;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(pairs.map((p) => p[0]));
  const ry = rank(pairs.map((p) => p[1]));
  const mx = mean(rx);
  const my = mean(ry);
  let numSum = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const a = rx[i] - mx;
    const b = ry[i] - my;
    numSum += a * b;
    dx2 += a * a;
    dy2 += b * b;
  }
  return dx2 && dy2 ? numSum / Math.sqrt(dx2 * dy2) : 0;
}

// ---------------------------------------------------------------------------
// 3. Ridge Regression & Shallow GBDT
// ---------------------------------------------------------------------------
function solveLinearSystem(A, b) {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-12) continue;
    for (let j = col; j <= n; j++) M[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

function fitRidge(X, y, lambda = 25) {
  const n = X.length;
  const p = X[0].length;
  const dim = p + 1;
  const XtX = Array.from({ length: dim }, () => new Array(dim).fill(0));
  const Xty = new Array(dim).fill(0);
  for (let i = 0; i < n; i++) {
    const xi = X[i];
    const yi = y[i];
    XtX[0][0] += 1;
    Xty[0] += yi;
    for (let j = 0; j < p; j++) {
      const xij = xi[j];
      XtX[0][j + 1] += xij;
      XtX[j + 1][0] += xij;
      Xty[j + 1] += xij * yi;
      for (let k = j; k < p; k++) XtX[j + 1][k + 1] += xij * xi[k];
    }
  }
  for (let j = 0; j < p; j++) {
    for (let k = 0; k < j; k++) XtX[j + 1][k + 1] = XtX[k + 1][j + 1];
    XtX[j + 1][j + 1] += lambda;
  }
  const coef = solveLinearSystem(XtX, Xty);
  return {
    intercept: coef[0],
    weights: coef.slice(1),
    predict(row) {
      let s = this.intercept;
      for (let j = 0; j < this.weights.length; j++) s += this.weights[j] * row[j];
      return s;
    },
  };
}

function buildTree(X, residuals, indices, depth, maxDepth, minLeaf) {
  if (depth >= maxDepth || indices.length < minLeaf * 2) {
    let sum = 0;
    for (const idx of indices) sum += residuals[idx];
    return { leaf: true, value: sum / indices.length };
  }
  const p = X[0].length;
  let totalSum = 0;
  for (const idx of indices) totalSum += residuals[idx];
  const n = indices.length;
  const baseScore = (totalSum * totalSum) / n;

  let bestGain = 1e-6, bestFeat = -1, bestThresh = 0;
  for (let f = 0; f < p; f++) {
    const vals = indices.map((idx) => X[idx][f]).sort((a, b) => a - b);
    const thresholds = [];
    for (let q = 1; q <= 9; q++) {
      const t = vals[Math.floor((q / 10) * (vals.length - 1))];
      if (thresholds.length === 0 || t > thresholds[thresholds.length - 1]) thresholds.push(t);
    }
    for (const thresh of thresholds) {
      let lSum = 0, lCnt = 0;
      for (const idx of indices) {
        if (X[idx][f] <= thresh) {
          lSum += residuals[idx];
          lCnt++;
        }
      }
      const rCnt = n - lCnt;
      if (lCnt < minLeaf || rCnt < minLeaf) continue;
      const rSum = totalSum - lSum;
      const gain = (lSum * lSum) / lCnt + (rSum * rSum) / rCnt - baseScore;
      if (gain > bestGain) {
        bestGain = gain;
        bestFeat = f;
        bestThresh = thresh;
      }
    }
  }
  if (bestFeat === -1) return { leaf: true, value: totalSum / n };
  const bestLeft = [], bestRight = [];
  for (const idx of indices) {
    if (X[idx][bestFeat] <= bestThresh) bestLeft.push(idx);
    else bestRight.push(idx);
  }
  return {
    leaf: false,
    feature: bestFeat,
    threshold: bestThresh,
    left: buildTree(X, residuals, bestLeft, depth + 1, maxDepth, minLeaf),
    right: buildTree(X, residuals, bestRight, depth + 1, maxDepth, minLeaf),
  };
}

function evalTree(node, row) {
  let cur = node;
  while (!cur.leaf) cur = row[cur.feature] <= cur.threshold ? cur.left : cur.right;
  return cur.value;
}

function fitGBDT(X, y, { nTrees = 35, lr = 0.08, maxDepth = 2, minLeaf = 40 } = {}) {
  const n = X.length;
  const base = mean(y);
  const preds = new Array(n).fill(base);
  const trees = [];
  const allIdx = Array.from({ length: n }, (_, i) => i);
  for (let t = 0; t < nTrees; t++) {
    const residuals = y.map((yi, i) => yi - preds[i]);
    const tree = buildTree(X, residuals, allIdx, 0, maxDepth, minLeaf);
    trees.push(tree);
    for (let i = 0; i < n; i++) preds[i] += lr * evalTree(tree, X[i]);
  }
  return {
    base,
    lr,
    trees,
    predict(row) {
      let s = this.base;
      for (const tree of this.trees) s += this.lr * evalTree(tree, row);
      return s;
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Load All 23 Official Open Datasets
// ---------------------------------------------------------------------------
console.log('1/10 Loading CPI (FRED 1913-2026 + Minneapolis Fed 1850-1912)...');
const cpiRaw = parseCSV(await fs.readFile(path.join(RAW_DIR, 'fred_cpiaucns.csv'), 'utf8'));
const cpiBuckets = {};
for (let i = 1; i < cpiRaw.length; i++) {
  const yr = Number(cpiRaw[i][0].slice(0, 4));
  const val = num(cpiRaw[i][1]);
  if (yr && val) (cpiBuckets[yr] ??= []).push(val);
}
const cpiByYear = {};
for (const [yr, vals] of Object.entries(cpiBuckets)) cpiByYear[Number(yr)] = mean(vals);
const cpi1913Scale = cpiByYear[1913] / MPLS_CPI_PRE1913[1913];
const mplsYears = Object.keys(MPLS_CPI_PRE1913).map(Number).sort((a, b) => a - b);
for (let y = 1850; y < 1913; y++) {
  let lo = mplsYears[0], hi = mplsYears[mplsYears.length - 1];
  for (let k = 0; k < mplsYears.length - 1; k++) {
    if (y >= mplsYears[k] && y <= mplsYears[k + 1]) {
      lo = mplsYears[k]; hi = mplsYears[k + 1]; break;
    }
  }
  const frac = hi === lo ? 0 : (y - lo) / (hi - lo);
  cpiByYear[y] = (MPLS_CPI_PRE1913[lo] + frac * (MPLS_CPI_PRE1913[hi] - MPLS_CPI_PRE1913[lo])) * cpi1913Scale;
}
const CPI_BASE_YEAR = 2025;
const CPI_BASE = cpiByYear[CPI_BASE_YEAR] || cpiByYear[2024];
const toReal = (nominal, year) => (nominal === null || !cpiByYear[year] ? null : nominal * (CPI_BASE / cpiByYear[year]));

console.log('2/10 Loading USDA ERS (1950-1995) + USDA NASS (1997-2026) Farmland Values & Cash Rents...');
const ersWb = XLSX.readFile(path.join(RAW_DIR, 'usda_ers_farm_1950_95.xlsx'), { sheets: ['MASTER'] });
const ersRows = XLSX.utils.sheet_to_json(ersWb.Sheets['MASTER'], { header: 1 });
const stateFarm = { US: {} };
for (const [f] of STATE_META) stateFarm[f] = {};

for (let i = 2; i < ersRows.length; i++) {
  const r = ersRows[i];
  const yr = num(r[0]);
  const landOnly = num(r[3]);
  const farmRE = num(r[4]);
  const stateName = String(r[9] || '').trim();
  if (!yr || (!farmRE && !landOnly) || !stateName) continue;
  const key = stateName.toLowerCase() === 'united states' ? 'US' : NAME_TO_FIPS[stateName.toLowerCase()];
  if (!key) continue;
  stateFarm[key][yr] = { farmRealEstate: round(farmRE ?? landOnly, 2), landOnly: round(landOnly, 2) };
}

const nassRows = parseCSV(await fs.readFile(path.join(RAW_DIR, 'usda_nass_farmland_1997.csv'), 'utf8'));
for (let i = 1; i < nassRows.length; i++) {
  const [yrStr, geo, geoType, stateCode, landType, valStr] = nassRows[i];
  const yr = num(yrStr), val = num(valStr);
  if (!yr || !val) continue;
  let key = null;
  if (geoType === 'country' && geo === 'United States') key = 'US';
  else if (geoType === 'state' && ABBR_TO_FIPS[stateCode]) key = ABBR_TO_FIPS[stateCode];
  if (!key) continue;
  stateFarm[key][yr] ??= {};
  if (landType === 'farm_real_estate') stateFarm[key][yr].farmRealEstate = round(val, 2);
  else if (landType === 'cropland') stateFarm[key][yr].cropland = round(val, 2);
  else if (landType === 'pasture') stateFarm[key][yr].pasture = round(val, 2);
}
for (const key of Object.keys(stateFarm)) {
  const v95 = stateFarm[key][1995]?.farmRealEstate;
  const v97 = stateFarm[key][1997]?.farmRealEstate;
  if (v95 && v97 && !stateFarm[key][1996]?.farmRealEstate) {
    stateFarm[key][1996] = { farmRealEstate: round(Math.sqrt(v95 * v97), 2) };
  }
}

// State Cash Rents (2019-2026)
const stateRents = {}; // stFips -> { yr -> { nonIrr, irr, pasture } }
const stRentRows = parseCSV(await fs.readFile(path.join(RAW_DIR, 'usda_county_cash_rents.csv'), 'utf8'));
for (let i = 1; i < stRentRows.length; i++) {
  const [stFipsRaw, , , yrStr, landType, valStr, status] = stRentRows[i];
  if (status !== 'published') continue;
  const stFips = String(stFipsRaw || '').padStart(2, '0');
  const yr = num(yrStr), val = num(valStr);
  if (!FIPS_TO_STATE[stFips] || !yr || !val) continue;
  stateRents[stFips] ??= {};
  stateRents[stFips][yr] ??= {};
  if (landType === 'non_irrigated_cropland') stateRents[stFips][yr].nonIrr = val;
  else if (landType === 'irrigated_cropland') stateRents[stFips][yr].irr = val;
  else if (landType === 'pasture') stateRents[stFips][yr].pasture = val;
}

// County Cash Rents (2019-2026, 77k rows!)
const countyRents = {}; // fips -> { latestYr, nonIrr, irr, pasture, nonIrr19 }
const coRentRows = parseCSV(await fs.readFile(path.join(RAW_DIR, 'usda_county_cash_rents_2019_2026.csv'), 'utf8'));
for (let i = 1; i < coRentRows.length; i++) {
  const [fipsRaw, , , yrStr, landType, valStr, status] = coRentRows[i];
  if (status !== 'published') continue;
  const fips = String(fipsRaw || '').padStart(5, '0');
  const yr = num(yrStr), val = num(valStr);
  if (fips.length !== 5 || !yr || !val) continue;
  countyRents[fips] ??= { byYr: {} };
  countyRents[fips].byYr[yr] ??= {};
  if (landType === 'non_irrigated_cropland') countyRents[fips].byYr[yr].nonIrr = val;
  else if (landType === 'irrigated_cropland') countyRents[fips].byYr[yr].irr = val;
  else if (landType === 'pasture') countyRents[fips].byYr[yr].pasture = val;
}

console.log('3/10 Loading AEI Historical Residential Land (1930-2018) & 46 Metros (1984-2018)...');
const aeiHistWb = XLSX.readFile(path.join(RAW_DIR, 'aei_land_history_1930.xlsx'));
const aeiHistRows = XLSX.utils.sheet_to_json(aeiHistWb.Sheets[aeiHistWb.SheetNames[0]], { header: 1 });
const aeiHistByYear = {};
for (let i = 1; i < aeiHistRows.length; i++) {
  const yr = num(aeiHistRows[i][0]), landNom = num(aeiHistRows[i][1]), mkvalNom = num(aeiHistRows[i][2]), landPi = num(aeiHistRows[i][4]);
  if (yr && landPi) aeiHistByYear[yr] = { landPi, landShare: landNom && mkvalNom ? landNom / mkvalNom : null };
}
const aeiNatWb = XLSX.readFile(path.join(RAW_DIR, 'aei_land_national.xlsx'));
const aeiNatRows = XLSX.utils.sheet_to_json(aeiNatWb.Sheets[aeiNatWb.SheetNames[0]], { header: 1 });
const aeiNatBuckets = {};
for (let i = 1; i < aeiNatRows.length; i++) {
  const yr = Number(String(aeiNatRows[i][0] || '').slice(0, 4));
  const landNom = num(aeiNatRows[i][1]), mkvalNom = num(aeiNatRows[i][2]), landPi = num(aeiNatRows[i][4]);
  if (yr && landPi) {
    aeiNatBuckets[yr] ??= { pi: [], share: [] };
    aeiNatBuckets[yr].pi.push(landPi);
    if (landNom && mkvalNom) aeiNatBuckets[yr].share.push(landNom / mkvalNom);
  }
}
const aeiNatByYear = {};
for (const [yr, b] of Object.entries(aeiNatBuckets)) aeiNatByYear[Number(yr)] = { landPi: mean(b.pi), landShare: mean(b.share) };

const aeiMsaWb = XLSX.readFile(path.join(RAW_DIR, 'aei_land_msa.xlsx'));
const aeiMsaRows = XLSX.utils.sheet_to_json(aeiMsaWb.Sheets[aeiMsaWb.SheetNames[0]], { header: 1 });
const msaBuckets = {};
for (let i = 2; i < aeiMsaRows.length; i++) {
  const r = aeiMsaRows[i];
  const msa = String(r[0] || '').trim(), yr = Number(String(r[1] || '').slice(0, 4));
  const homeVal = num(r[2]), landVal = num(r[4]), landShare = num(r[5]);
  if (!msa || !yr || !landVal) continue;
  msaBuckets[msa] ??= {};
  msaBuckets[msa][yr] ??= { landVal: [], homeVal: [], landShare: [] };
  msaBuckets[msa][yr].landVal.push(landVal);
  if (homeVal) msaBuckets[msa][yr].homeVal.push(homeVal);
  if (landShare) msaBuckets[msa][yr].landShare.push(landShare);
}
const metrosHistorical = Object.entries(msaBuckets).map(([msa, yearsObj]) => {
  const series = Object.keys(yearsObj).map(Number).sort((a, b) => a - b).map((yr) => ({
    year: yr,
    landVal: Math.round(mean(yearsObj[yr].landVal)),
    landValReal: Math.round(toReal(mean(yearsObj[yr].landVal), yr)),
    homeVal: Math.round(mean(yearsObj[yr].homeVal)),
    landShare: round(mean(yearsObj[yr].landShare) * 100, 1),
  }));
  const first = series[0], last = series[series.length - 1];
  const years = last.year - first.year || 1;
  return {
    name: msa.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
    rawName: msa,
    startYear: first.year,
    endYear: last.year,
    latestLandVal: last.landVal,
    latestLandShare: last.landShare,
    realCagr: round(((last.landValReal / first.landValReal) ** (1 / years) - 1) * 100, 2),
    series,
  };
}).sort((a, b) => b.latestLandVal - a.latestLandVal);

console.log('4/10 Loading FHFA WP 19-01 Residential Land Prices (Nation, States, Counties & ZIP Codes)...');
const fhfaLandWb = XLSX.readFile(path.join(RAW_DIR, 'fhfa_land_prices_2024.xlsx'), {
  sheets: ['Panel Nation', 'Panel States', 'Panel Counties', 'Cross-Section Counties ', 'Panel ZIP Codes', 'Cross-Section ZIP Codes'],
});

const fhfaNatPanel = {};
for (const r of XLSX.utils.sheet_to_json(fhfaLandWb.Sheets['Panel Nation'], { header: 1 }).slice(2)) {
  const y = num(r[0]);
  if (y) fhfaNatPanel[y] = { lotValue: num(r[1]), perAcre: num(r[2]), landShare: num(r[3]), propValue: num(r[5]) ?? num(r[4]) };
}

const fhfaStatePanel = {};
for (const r of XLSX.utils.sheet_to_json(fhfaLandWb.Sheets['Panel States'], { header: 1 }).slice(2)) {
  const stFips = String(r[2] || '').padStart(2, '0'), y = num(r[3]);
  if (FIPS_TO_STATE[stFips] && y) {
    fhfaStatePanel[stFips] ??= {};
    fhfaStatePanel[stFips][y] = { lotValue: num(r[4]), perAcre: num(r[5]), landShare: num(r[6]), propValue: num(r[8]) ?? num(r[7]) };
  }
}

const fhfaCountyPanel = {};
for (const r of XLSX.utils.sheet_to_json(fhfaLandWb.Sheets['Panel Counties'], { header: 1 }).slice(2)) {
  const fips = String(r[2] || '').padStart(5, '0'), y = num(r[3]);
  if (fips.length === 5 && y) {
    fhfaCountyPanel[fips] ??= {};
    fhfaCountyPanel[fips][y] = { lotValue: num(r[4]), perAcre: num(r[5]), landShare: num(r[6]), propValue: num(r[8]) ?? num(r[7]) };
  }
}

const fhfaCountyCross = {};
for (const r of XLSX.utils.sheet_to_json(fhfaLandWb.Sheets['Cross-Section Counties '], { header: 1 }).slice(2)) {
  const fips = String(r[2] || '').padStart(5, '0');
  if (fips.length === 5) {
    fhfaCountyCross[fips] = { lotValue: num(r[3]), perAcre: num(r[4]), landShare: num(r[5]), propValue: num(r[9]) ?? num(r[8]) };
  }
}

// Parse ZIP-to-County crosswalk (assign each ZCTA to its primary county by largest AREALAND_PART)
console.log('5/10 Building Per-State ZIP-Code Residential Land Drill-Down Files...');
const zctaToCounty = {}; // zip5 -> { fips, maxArea }
const zctaLines = (await fs.readFile(path.join(RAW_DIR, 'zcta20_county20_natl.txt'), 'utf8')).split(/\r?\n/);
for (let i = 1; i < zctaLines.length; i++) {
  const parts = zctaLines[i].split('|');
  if (parts.length < 17) continue;
  const zip = parts[1]?.trim();
  const fips = parts[9]?.trim();
  const area = Number(parts[16] || 0);
  if (zip && zip.length === 5 && fips && fips.length === 5) {
    if (!zctaToCounty[zip] || area > zctaToCounty[zip].area) {
      zctaToCounty[zip] = { fips, area };
    }
  }
}

const zipPanel = {}; // zip5 -> { v12, v22, lot22, ls22 }
for (const r of XLSX.utils.sheet_to_json(fhfaLandWb.Sheets['Panel ZIP Codes'], { header: 1 }).slice(2)) {
  const zip = String(r[0] || '').padStart(5, '0');
  const yr = num(r[1]);
  if (zip.length !== 5 || !yr) continue;
  if (yr !== 2012 && yr !== 2022) continue;
  zipPanel[zip] ??= {};
  if (yr === 2012) zipPanel[zip].v12 = num(r[3]);
  if (yr === 2022) {
    zipPanel[zip].lot22 = num(r[2]);
    zipPanel[zip].v22 = num(r[3]);
    zipPanel[zip].ls22 = num(r[4]);
  }
}

const zipCross = {};
for (const r of XLSX.utils.sheet_to_json(fhfaLandWb.Sheets['Cross-Section ZIP Codes'], { header: 1 }).slice(2)) {
  const zip = String(r[0] || '').padStart(5, '0');
  if (zip.length === 5) {
    zipCross[zip] = { lot: num(r[1]), perAcre: num(r[2]), ls: num(r[3]), prop: num(r[7]) ?? num(r[6]) };
  }
}

// Group ZIPs by state -> county
const zipsByState = {};
let totalZipsExported = 0;
const allZips = new Set([...Object.keys(zipPanel), ...Object.keys(zipCross)]);
for (const zip of allZips) {
  const match = zctaToCounty[zip];
  if (!match) continue;
  const fips = match.fips;
  const stFips = fips.slice(0, 2);
  if (!FIPS_TO_STATE[stFips]) continue;
  const p = zipPanel[zip];
  const x = zipCross[zip];
  const perAcre = p?.v22 ?? x?.perAcre ?? null;
  if (!perAcre) continue;
  const lot = p?.lot22 ?? x?.lot ?? null;
  const ls = p?.ls22 ?? x?.ls ?? null;
  const cagr10 = p?.v22 && p?.v12 ? round(((p.v22 / p.v12) ** (1 / 10) - 1) * 100, 1) : null;
  zipsByState[stFips] ??= {};
  zipsByState[stFips][fips] ??= [];
  zipsByState[stFips][fips].push({
    z: zip,
    ac: Math.round(perAcre),
    lot: lot ? Math.round(lot) : null,
    ls: ls ? round(ls * 100, 1) : null,
    g10: cagr10,
  });
  totalZipsExported++;
}
await fs.mkdir(ZIP_OUT_DIR, { recursive: true });
for (const [stFips, byCounty] of Object.entries(zipsByState)) {
  for (const list of Object.values(byCounty)) list.sort((a, b) => b.ac - a.ac);
  await fs.writeFile(path.join(ZIP_OUT_DIR, `${stFips}.json`), JSON.stringify(byCounty));
}
console.log(`   Exported ${totalZipsExported} ZIP codes across ${Object.keys(zipsByState).length} per-state JSON files.`);

console.log('6/10 Loading FHFA County HPI (1975-2025), Census PEP (2010-2024) & Building Permits...');
const hpiWb = XLSX.readFile(path.join(RAW_DIR, 'fhfa_hpi_county.xlsx'));
const hpiRows = XLSX.utils.sheet_to_json(hpiWb.Sheets[hpiWb.SheetNames[0]], { header: 1 });
const countyHpi = {};
for (let i = 6; i < hpiRows.length; i++) {
  const [stAbbr, ctyName, fipsRaw, yrRaw, , hpiRaw, hpi1990Raw, hpi2000Raw] = hpiRows[i];
  const fips = String(fipsRaw || '').padStart(5, '0'), yr = num(yrRaw);
  const hpi = num(hpi2000Raw) ?? num(hpi1990Raw) ?? num(hpiRaw);
  if (fips.length !== 5 || !yr || !hpi) continue;
  countyHpi[fips] ??= { fips, stateAbbr: String(stAbbr || '').trim(), stateFips: fips.slice(0, 2), name: String(ctyName || '').trim(), series: {} };
  countyHpi[fips].series[yr] = hpi;
}

const countyDemo = {};
async function loadCensusPop(filename, years) {
  const rows = parseCSV(await fs.readFile(path.join(RAW_DIR, filename), 'latin1'));
  const idx = Object.fromEntries(rows[0].map((h, i) => [h.trim(), i]));
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r[idx.SUMLEV] !== '050') continue;
    const fips = String(r[idx.STATE]).padStart(2, '0') + String(r[idx.COUNTY]).padStart(3, '0');
    countyDemo[fips] ??= { fips, stateFips: fips.slice(0, 2), stateName: r[idx.STNAME], name: r[idx.CTYNAME], pop: {}, domMig: {}, permits: {}, income: {} };
    countyDemo[fips].name = r[idx.CTYNAME];
    for (const yr of years) {
      const p = num(r[idx[`POPESTIMATE${yr}`]]);
      if (p) countyDemo[fips].pop[yr] = p;
      const dm = num(r[idx[`DOMESTICMIG${yr}`]]);
      if (dm !== null) countyDemo[fips].domMig[yr] = dm;
    }
  }
}
await loadCensusPop('co-est2020-alldata.csv', [2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020]);
await loadCensusPop('co-est2024-alldata.csv', [2020, 2021, 2022, 2023, 2024]);

for (const yr of [2019, 2021, 2023, 2024]) {
  const lines = (await fs.readFile(path.join(RAW_DIR, `bps_co${yr}a.txt`), 'latin1')).split(/\r?\n/);
  for (let i = 3; i < lines.length; i++) {
    const parts = lines[i].split(',');
    if (parts.length < 18) continue;
    const fips = String(parts[1] || '').trim().padStart(2, '0') + String(parts[2] || '').trim().padStart(3, '0');
    const units = (num(parts[7]) || 0) + (num(parts[10]) || 0) + (num(parts[13]) || 0) + (num(parts[16]) || 0);
    if (countyDemo[fips]) countyDemo[fips].permits[yr] = units;
  }
}

console.log('7/10 Loading Census SAIPE County Income (2015/2019/2023), County Adjacency (2024) & FEMA NRI v1.20...');
for (const [yr, file] of [[2015, 'saipe_2015.xls'], [2019, 'saipe_2019.xls'], [2023, 'saipe_2023.xls']]) {
  const wb = XLSX.readFile(path.join(RAW_DIR, file));
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
  const hdrIdx = rows.findIndex((r) => String(r[0] || '').trim() === 'State FIPS Code');
  const startRow = hdrIdx >= 0 ? hdrIdx + 1 : 4;
  const incCol = hdrIdx >= 0 ? rows[hdrIdx].findIndex((c) => /Median Household Income/i.test(String(c || ''))) : 22;
  for (let i = startRow; i < rows.length; i++) {
    const r = rows[i];
    const st = String(r[0] || '').trim().padStart(2, '0');
    const co = String(r[1] || '').trim().padStart(3, '0');
    if (co === '000' || st === '00') continue;
    const fips = st + co;
    const inc = num(r[incCol >= 0 ? incCol : 22]);
    if (countyDemo[fips] && inc && inc > 10000) countyDemo[fips].income[yr] = inc;
  }
}

// County Adjacency Graph (cross-border bordering counties!)
const countyNeighbors = {}; // fips -> Set<neighborFips>
const adjLines = (await fs.readFile(path.join(RAW_DIR, 'county_adjacency2024.txt'), 'utf8')).split(/\r?\n/);
for (let i = 1; i < adjLines.length; i++) {
  const parts = adjLines[i].split('|');
  if (parts.length < 4) continue;
  const f1 = parts[1].trim(), f2 = parts[3].trim();
  if (f1.length === 5 && f2.length === 5 && f1 !== f2) {
    (countyNeighbors[f1] ??= new Set()).add(f2);
  }
}

// FEMA National Risk Index v1.20
const countyFema = {}; // fips -> { score, rating, wildfire, flood, heat, hurricane, drought }
const femaRows = parseCSV(await fs.readFile(path.join(RAW_DIR, 'fema_nri/NRI_Table_Counties.csv'), 'utf8'));
const fIdx = Object.fromEntries(femaRows[0].map((h, i) => [h.trim(), i]));
for (let i = 1; i < femaRows.length; i++) {
  const r = femaRows[i];
  const fips = String(r[fIdx.STCOFIPS] || '').padStart(5, '0');
  if (fips.length !== 5) continue;
  const score = num(r[fIdx.RISK_SCORE]);
  if (score === null) continue;
  const wfir = num(r[fIdx.WFIR_RISKS]) ?? 0;
  const rfld = num(r[fIdx.RFLD_RISKS]) ?? 0;
  const cfld = num(r[fIdx.CFLD_RISKS]) ?? 0;
  const hwav = num(r[fIdx.HWAV_RISKS]) ?? 0;
  const hrcn = num(r[fIdx.HRCN_RISKS]) ?? 0;
  const drgt = num(r[fIdx.DRGT_RISKS]) ?? 0;
  const hazards = [
    ['Wildfire', wfir],
    ['River Flood', rfld],
    ['Coastal Flood', cfld],
    ['Heat Wave', hwav],
    ['Hurricane', hrcn],
    ['Drought', drgt],
  ].sort((a, b) => b[1] - a[1]);
  countyFema[fips] = {
    score: round(score, 1),
    rating: String(r[fIdx.RISK_RATNG] || '').trim(),
    topHazard: hazards[0][1] > 40 ? hazards[0][0] : 'Low Hazard',
    wfir: round(wfir, 1),
    flood: round(Math.max(rfld, cfld), 1),
    heat: round(hwav, 1),
    hrcn: round(hrcn, 1),
  };
}

// ---------------------------------------------------------------------------
// 5. 10-Factor Walk-Forward Backtested County ML Model + Replay Maps
// ---------------------------------------------------------------------------
console.log('8/10 Training & backtesting 10-Factor County ML Model + Confidence Intervals...');

function getCountyLandPerAcre(fips, year) {
  const panel = fhfaCountyPanel[fips];
  if (panel && panel[year]?.perAcre) return panel[year].perAcre;
  const hpi = countyHpi[fips]?.series;
  if (!hpi || !hpi[year]) return null;
  if (panel && panel[2022]?.perAcre && hpi[2022]) {
    const ratio = hpi[year] / hpi[2022];
    const landShare = panel[2022].landShare ?? 0.3;
    const elasticity = 1 + 0.35 * (1 - clamp(landShare, 0.1, 0.7));
    return panel[2022].perAcre * Math.pow(ratio, Math.min(elasticity, 1.35));
  }
  const cross = fhfaCountyCross[fips];
  if (cross?.perAcre && hpi[2017]) return cross.perAcre * Math.pow(hpi[year] / hpi[2017], 1.15);
  return null;
}

function getCountyLandShare(fips, year) {
  const panel = fhfaCountyPanel[fips];
  if (panel && panel[year]?.landShare) return panel[year].landShare;
  if (panel && panel[2022]?.landShare) return panel[2022].landShare;
  return fhfaCountyCross[fips]?.landShare ?? null;
}

function getCountyIncomeAt(demo, year) {
  const i15 = demo.income[2015], i19 = demo.income[2019], i23 = demo.income[2023];
  if (year <= 2015) return i15 ?? i19 ?? i23 ?? 60000;
  if (year >= 2023) return i23 ?? i19 ?? i15 ?? 68000;
  if (year <= 2019 && i15 && i19) return i15 + ((year - 2015) / 4) * (i19 - i15);
  if (year > 2019 && i19 && i23) return i19 + ((year - 2019) / 4) * (i23 - i19);
  return i23 ?? i19 ?? i15 ?? 65000;
}

const allFips = Object.keys(countyDemo).filter((f) => countyHpi[f] && countyDemo[f].pop[2024]);
const natMedCagr3 = {}, natMedCagr5 = {}, countyTrailing3 = {}, stateTrailing3 = {};

for (let yr = 2013; yr <= 2025; yr++) {
  const c3 = [], c5 = [];
  countyTrailing3[yr] = {};
  for (const f of allFips) {
    const s = countyHpi[f].series;
    if (s[yr] && s[yr - 3]) {
      const g = (s[yr] / s[yr - 3]) ** (1 / 3) - 1;
      c3.push(g);
      countyTrailing3[yr][f] = g;
    }
    if (s[yr] && s[yr - 5]) c5.push((s[yr] / s[yr - 5]) ** (1 / 5) - 1);
  }
  natMedCagr3[yr] = median(c3);
  natMedCagr5[yr] = median(c5);
  const bySt = {};
  for (const f of allFips) {
    if (countyTrailing3[yr][f] !== undefined) {
      const ex = countyTrailing3[yr][f] - natMedCagr3[yr];
      countyTrailing3[yr][f] = ex;
      (bySt[f.slice(0, 2)] ??= []).push(ex);
    }
  }
  stateTrailing3[yr] = {};
  for (const [st, arr] of Object.entries(bySt)) stateTrailing3[yr][st] = median(arr);
}

const FEATURE_META = [
  { key: 'domMigRate', label: 'Net Domestic Migration', short: 'Migration', desc: '3-yr avg net domestic inflow (% of pop)' },
  { key: 'popGrowth3y', label: 'Population Growth', short: 'Pop Growth', desc: '3-yr annualized population growth (Census PEP)' },
  { key: 'incomeGrowth', label: 'Household Income Growth', short: 'Income Growth', desc: '4-yr county median income growth (Census SAIPE)' },
  { key: 'supplySqueeze', label: 'Supply-Demand Squeeze', short: 'Supply Tightness', desc: 'Pop growth outpacing new building permits' },
  { key: 'priceToIncome', label: 'Land-to-Income Value', short: 'Income Afford.', desc: 'Lower residential land $/acre relative to local income' },
  { key: 'landLeverage', label: 'Land Share Leverage', short: 'Land Share', desc: 'Land % of total single-family home value (FHFA)' },
  { key: 'momentum3y', label: '3-Yr Price Momentum', short: 'Momentum', desc: 'Trailing 3-yr excess county appreciation' },
  { key: 'meanReversion', label: '5-Yr Value Catch-Up', short: 'Catch-Up', desc: 'Room to catch up vs. 5-yr market leaders' },
  { key: 'neighborSpillover', label: 'Bordering-County Spillover', short: 'Border Spillover', desc: 'True cross-border neighboring counties growth (Census)' },
  { key: 'climateSafety', label: 'FEMA Climate Resilience', short: 'Climate Safety', desc: 'Lower composite flood/fire/storm/heat hazard (FEMA NRI)' },
];

function buildOriginRows(originYear, requireTarget = true) {
  const rawRows = [];
  const priceToIncArr = [];
  const popY = Math.min(originYear, 2024);

  for (const f of allFips) {
    const demo = countyDemo[f];
    const hpi = countyHpi[f].series;
    const pNow = demo.pop[popY], pPrev3 = demo.pop[popY - 3];
    if (!pNow || !pPrev3 || pNow < 2500) continue;
    if (!hpi[originYear] || !hpi[originYear - 3] || !hpi[originYear - 5]) continue;

    let target = null;
    if (requireTarget) {
      const targetYear = originYear + 3;
      if (!hpi[targetYear]) continue;
      const fwdCagr = (hpi[targetYear] / hpi[originYear]) ** (1 / 3) - 1;
      target = (fwdCagr - natMedCagr3[targetYear]) * 100;
      if (!Number.isFinite(target) || Math.abs(target) > 25) continue;
    }

    const dmVals = [];
    for (let y = popY - 2; y <= popY; y++) {
      if (demo.domMig[y] !== undefined && demo.pop[y]) dmVals.push((demo.domMig[y] / demo.pop[y]) * 100);
    }
    const domMigRate = dmVals.length ? mean(dmVals) : 0;
    const popGrowth3y = ((pNow / pPrev3) ** (1 / 3) - 1) * 100;

    // Income level & strictly backward-looking income CAGR
    const incNow = getCountyIncomeAt(demo, originYear);
    const incPrev = getCountyIncomeAt(demo, Math.max(2015, originYear - 4));
    const incSpan = Math.max(1, Math.min(originYear, 2023) - Math.max(2015, originYear - 4));
    const incomeGrowth = incNow && incPrev && originYear >= 2016 ? ((incNow / incPrev) ** (1 / incSpan) - 1) * 100 : 3.5;

    const permYr = [2024, 2023, 2021, 2019].find((py) => py <= originYear && demo.permits[py] !== undefined);
    const permitsPer1k = permYr ? (demo.permits[permYr] / pNow) * 1000 : 3.2;
    const supplySqueeze = popGrowth3y - permitsPer1k * 0.22;

    const landAcre = getCountyLandPerAcre(f, Math.min(originYear, 2025));
    const pti = landAcre && incNow ? landAcre / incNow : null;
    if (pti) priceToIncArr.push(pti);

    const landShare = (getCountyLandShare(f, Math.min(originYear, 2022)) ?? 0.26) * 100;
    const mom3 = (countyTrailing3[originYear]?.[f] ?? 0) * 100;
    const mom5 = ((hpi[originYear] / hpi[originYear - 5]) ** (1 / 5) - 1 - natMedCagr5[originYear]) * 100;

    // True cross-border neighboring county spillover!
    const nbrs = countyNeighbors[f];
    const nbrVals = [];
    if (nbrs) {
      for (const nf of nbrs) {
        if (countyTrailing3[originYear]?.[nf] !== undefined) nbrVals.push(countyTrailing3[originYear][nf] * 100);
      }
    }
    const neighborSpillover = nbrVals.length >= 2 ? mean(nbrVals) : (stateTrailing3[originYear]?.[f.slice(0, 2)] ?? 0) * 100;

    // FEMA Climate Resilience: 100 - RISK_SCORE (higher = safer, lower natural hazard exposure)
    const femaScore = countyFema[f]?.score ?? 50;
    const climateSafety = 100 - femaScore;

    rawRows.push({
      fips: f,
      originYear,
      target,
      landAcre,
      incNow,
      permitsPer1k,
      raw: {
        domMigRate,
        popGrowth3y,
        incomeGrowth,
        supplySqueeze,
        pti,
        landLeverage: landShare,
        momentum3y: mom3,
        meanReversion: -mom5,
        neighborSpillover,
        climateSafety,
      },
    });
  }

  const medPti = median(priceToIncArr) || 2.0;
  for (const r of rawRows) {
    r.raw.priceToIncome = -Math.log((r.raw.pti || medPti) / medPti);
  }

  const keys = FEATURE_META.map((m) => m.key);
  const stats = {};
  for (const k of keys) {
    const vals = rawRows.map((r) => r.raw[k]);
    const mu = mean(vals);
    stats[k] = { mu, sd: std(vals, mu) };
  }
  for (const r of rawRows) {
    r.z = keys.map((k) => clamp((r.raw[k] - stats[k].mu) / stats[k].sd, -3.5, 3.5));
  }
  return rawRows;
}

const originPanels = {};
for (let yr = 2013; yr <= 2022; yr++) originPanels[yr] = buildOriginRows(yr, true);
const currentPanel2025 = buildOriginRows(2025, false);

// Strict Walk-Forward Out-of-Sample Backtest + Per-County Replay Map Data!
const backtestWindows = [];
const backtestReplay = {}; // horizon -> { fips: [pred, actual] }
const allOosPreds = [], allOosActual = [], allOosErrSq = [];

for (const testOrigin of [2018, 2019, 2020, 2021, 2022]) {
  const trainRows = [];
  for (let tr = 2013; tr <= testOrigin - 3; tr++) trainRows.push(...originPanels[tr]);
  const testRows = originPanels[testOrigin];

  const Xtr = trainRows.map((r) => r.z), ytr = trainRows.map((r) => r.target);
  const ridge = fitRidge(Xtr, ytr, 70);
  const gbdt = fitGBDT(Xtr, ytr, { nTrees: 34, lr: 0.08, maxDepth: 2, minLeaf: 50 });

  const horizonKey = `${testOrigin}-${testOrigin + 3}`;
  backtestReplay[horizonKey] = {};

  const scored = testRows.map((r) => {
    const pred = 0.55 * ridge.predict(r.z) + 0.45 * gbdt.predict(r.z);
    return { fips: r.fips, pred, actual: r.target };
  });

  // Center predictions around 0 within horizon for clean visual comparison
  const medP = median(scored.map((s) => s.pred));
  for (const s of scored) {
    s.predRel = s.pred - medP;
    backtestReplay[horizonKey][s.fips] = [round(s.predRel, 2), round(s.actual, 2)];
    allOosPreds.push(s.predRel);
    allOosActual.push(s.actual);
    allOosErrSq.push((s.predRel - s.actual) ** 2);
  }

  scored.sort((a, b) => b.predRel - a.predRel);
  const decileN = Math.max(10, Math.floor(scored.length * 0.1));
  const quartN = Math.max(10, Math.floor(scored.length * 0.25));
  const topDecileActual = mean(scored.slice(0, decileN).map((s) => s.actual));
  const botDecileActual = mean(scored.slice(-decileN).map((s) => s.actual));
  const topQuartHitRate = scored.slice(0, quartN).filter((s) => s.actual > 0).length / quartN;
  const rho = spearman(scored.map((s) => s.predRel), scored.map((s) => s.actual));

  backtestWindows.push({
    horizon: horizonKey,
    trainCount: trainRows.length,
    testCount: testRows.length,
    spearman: round(rho, 3),
    topDecileAlpha: round(topDecileActual, 2),
    bottomDecileAlpha: round(botDecileActual, 2),
    decileSpread: round(topDecileActual - botDecileActual, 2),
    topQuartileHitRate: round(topQuartHitRate * 100, 1),
  });
}

const oosRmse = Math.sqrt(mean(allOosErrSq));
const pooledPairs = allOosPreds.map((p, i) => ({ pred: p, actual: allOosActual[i] })).sort((a, b) => b.pred - a.pred);
const pDec = Math.floor(pooledPairs.length * 0.1);
const pQrt = Math.floor(pooledPairs.length * 0.25);
const backtestSummary = {
  totalOosObservations: pooledPairs.length,
  oosRmse: round(oosRmse, 2),
  windows: backtestWindows,
  spearman: round(spearman(allOosPreds, allOosActual), 3),
  topDecileAlpha: round(mean(pooledPairs.slice(0, pDec).map((x) => x.actual)), 2),
  bottomDecileAlpha: round(mean(pooledPairs.slice(-pDec).map((x) => x.actual)), 2),
  decileSpread: round(mean(pooledPairs.slice(0, pDec).map((x) => x.actual)) - mean(pooledPairs.slice(-pDec).map((x) => x.actual)), 2),
  topQuartileHitRate: round((pooledPairs.slice(0, pQrt).filter((x) => x.actual > 0).length / pQrt) * 100, 1),
};

console.log('\n=== 10-FACTOR COUNTY WALK-FORWARD BACKTEST ===');
console.table(backtestWindows);
console.log('Pooled OOS:', { obs: backtestSummary.totalOosObservations, rho: backtestSummary.spearman, spread: `+${backtestSummary.decileSpread}%/yr`, hitRate: `${backtestSummary.topQuartileHitRate}%`, rmse: `${backtestSummary.oosRmse}%/yr` });

// Fit Final Production County Ensemble (2013-2022)
const fullTrain = [];
for (let yr = 2013; yr <= 2022; yr++) fullTrain.push(...originPanels[yr]);
const finalRidge = fitRidge(fullTrain.map((r) => r.z), fullTrain.map((r) => r.target), 70);
const finalGBDT = fitGBDT(fullTrain.map((r) => r.z), fullTrain.map((r) => r.target), { nTrees: 42, lr: 0.08, maxDepth: 2, minLeaf: 50 });

const featureWeights = FEATURE_META.map((m, idx) => ({ ...m, ridgeBeta: round(finalRidge.weights[idx], 3) }));

const forecastByFips = {};
const scored2025 = currentPanel2025.map((r) => {
  const ridgePred = finalRidge.predict(r.z);
  const gbdtPred = finalGBDT.predict(r.z);
  const ensemblePred = 0.55 * ridgePred + 0.45 * gbdtPred;
  const contribs = FEATURE_META.map((m, i) => ({
    key: m.key,
    label: m.short,
    impact: round(finalRidge.weights[i] * r.z[i], 2),
  }));
  return { ...r, ridgePred, gbdtPred, ensemblePred, contribs };
});
const medPred2025 = median(scored2025.map((s) => s.ensemblePred));
const sortedPreds = scored2025.map((s) => s.ensemblePred - medPred2025).sort((a, b) => a - b);

for (const s of scored2025) {
  const rel = s.ensemblePred - medPred2025;
  const rRel = s.ridgePred - medPred2025;
  const gRel = s.gbdtPred - medPred2025;
  // 80% uncertainty half-width combining OOS residual noise + Ridge/GBDT model disagreement
  const ciHalf = clamp(Math.sqrt((oosRmse * 0.65) ** 2 + (rRel - gRel) ** 2), 0.7, 3.2);
  let lo = 0, hi = sortedPreds.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedPreds[mid] < rel) lo = mid + 1;
    else hi = mid;
  }
  const pct = Math.round((lo / Math.max(1, sortedPreds.length - 1)) * 100);
  const topDrivers = [...s.contribs].sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact)).slice(0, 3);
  forecastByFips[s.fips] = {
    excessCagr: round(rel, 2),
    ciHalf: round(ciHalf, 2),
    ridgeExcess: round(rRel, 2),
    gbdtExcess: round(gRel, 2),
    percentile: pct,
    z: s.z.map((v) => round(v, 2)),
    topDrivers,
    permitsPer1k: round(s.permitsPer1k, 2),
    domMigRate: round(s.raw.domMigRate, 2),
    popGrowth3y: round(s.raw.popGrowth3y, 2),
    incomeGrowth: round(s.raw.incomeGrowth, 2),
  };
}

// ---------------------------------------------------------------------------
// 6. Dedicated State Farmland Yield & Appreciation Forecast Model (2026-2029)
// ---------------------------------------------------------------------------
console.log('9/10 Training Dedicated State Farmland Yield & Appreciation Forecast Model...');
const FARM_STATES = STATE_META.map(([f]) => f).filter((f) => stateFarm[f]?.[2026]?.farmRealEstate && stateFarm[f]?.[1997]?.farmRealEstate);

// Precompute state domestic migration & residential/farm land spread
const stateMigLatest = {};
for (const stFips of FARM_STATES) {
  let pSum = 0, mSum = 0;
  for (const f of allFips) {
    if (f.slice(0, 2) === stFips && forecastByFips[f]) {
      const p = countyDemo[f].pop[2024] || 0;
      pSum += p;
      mSum += p * forecastByFips[f].domMigRate;
    }
  }
  stateMigLatest[stFips] = pSum ? mSum / pSum : 0;
}

const FARM_FEATURES = [
  { key: 'capRate', label: 'Cash-Rent Cap Rate (%)', desc: 'Annual cropland cash rent divided by $/acre value' },
  { key: 'agDiscount', label: 'Value Discount vs. U.S.', desc: 'Lower farmland $/acre vs. 48-state median' },
  { key: 'agMom3', label: '3-Yr Farmland Momentum', desc: 'Trailing 3-yr excess state farmland growth' },
  { key: 'agReversion7', label: '7-Yr Catch-Up Potential', desc: 'Room to catch up vs. 7-yr farmland leaders' },
  { key: 'urbanSpread', label: 'Urban Conversion Pressure', desc: 'Residential-to-farm land ratio × migration tailwind' },
];

function getStateCapRate(stFips, yr) {
  const latestYr = [yr, 2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019].find((y) => stateRents[stFips]?.[y]?.nonIrr || stateRents[stFips]?.[y]?.irr);
  const rent = latestYr ? (stateRents[stFips][latestYr].nonIrr ?? stateRents[stFips][latestYr].irr) : null;
  const val = stateFarm[stFips]?.[yr]?.cropland ?? stateFarm[stFips]?.[yr]?.farmRealEstate ?? null;
  if (!rent || !val) return null;
  return (rent / val) * 100;
}

function buildFarmOriginRows(originYear, requireTarget = true) {
  const valsAtT = FARM_STATES.map((f) => stateFarm[f][originYear]?.farmRealEstate).filter(Boolean);
  const medVal = median(valsAtT) || 3000;
  const c3All = FARM_STATES.map((f) => {
    const a = stateFarm[f][originYear]?.farmRealEstate, b = stateFarm[f][originYear - 3]?.farmRealEstate;
    return a && b ? (a / b) ** (1 / 3) - 1 : null;
  }).filter(Boolean);
  const medC3 = median(c3All);
  const c7All = FARM_STATES.map((f) => {
    const a = stateFarm[f][originYear]?.farmRealEstate, b = stateFarm[f][originYear - 7]?.farmRealEstate;
    return a && b ? (a / b) ** (1 / 7) - 1 : null;
  }).filter(Boolean);
  const medC7 = median(c7All);

  let fwdMed = 0;
  if (requireTarget) {
    const fwdAll = FARM_STATES.map((f) => {
      const a = stateFarm[f][originYear + 3]?.farmRealEstate, b = stateFarm[f][originYear]?.farmRealEstate;
      return a && b ? (a / b) ** (1 / 3) - 1 : null;
    }).filter(Boolean);
    fwdMed = median(fwdAll);
  }

  const rows = [];
  for (const stFips of FARM_STATES) {
    const vNow = stateFarm[stFips][originYear]?.farmRealEstate;
    const v3 = stateFarm[stFips][originYear - 3]?.farmRealEstate;
    const v7 = stateFarm[stFips][originYear - 7]?.farmRealEstate;
    if (!vNow || !v3 || !v7) continue;
    let target = null;
    if (requireTarget) {
      const vFwd = stateFarm[stFips][originYear + 3]?.farmRealEstate;
      if (!vFwd) continue;
      target = ((vFwd / vNow) ** (1 / 3) - 1 - fwdMed) * 100;
    }
    const capRate = getStateCapRate(stFips, originYear) ?? 2.8;
    const agDiscount = -Math.log(vNow / medVal);
    const agMom3 = ((vNow / v3) ** (1 / 3) - 1 - medC3) * 100;
    const agReversion7 = -(((vNow / v7) ** (1 / 7) - 1 - medC7) * 100);
    const resPerAc = fhfaStatePanel[stFips]?.[Math.min(Math.max(originYear, 2012), 2022)]?.perAcre ?? 150000;
    const urbanSpread = Math.log(Math.max(2, resPerAc / vNow)) * (1 + clamp(stateMigLatest[stFips] || 0, -1, 2) * 0.35);

    rows.push({ stFips, originYear, target, raw: { capRate, agDiscount, agMom3, agReversion7, urbanSpread } });
  }
  const keys = FARM_FEATURES.map((f) => f.key);
  const stats = {};
  for (const k of keys) {
    const arr = rows.map((r) => r.raw[k]);
    const mu = mean(arr);
    stats[k] = { mu, sd: std(arr, mu) };
  }
  for (const r of rows) r.z = keys.map((k) => clamp((r.raw[k] - stats[k].mu) / stats[k].sd, -3, 3));
  return rows;
}

const farmPanels = {};
for (let yr = 2005; yr <= 2023; yr++) farmPanels[yr] = buildFarmOriginRows(yr, true);
const farmCurrent2026 = buildFarmOriginRows(2026, false);

// Walk-forward backtest for State Farmland Model (origins 2014..2023 -> 2017..2026)
const farmOosPreds = [], farmOosActual = [];
for (let testYr = 2014; testYr <= 2023; testYr++) {
  const tr = [];
  for (let y = 2005; y <= testYr - 3; y++) tr.push(...farmPanels[y]);
  const ridge = fitRidge(tr.map((r) => r.z), tr.map((r) => r.target), 18);
  for (const r of farmPanels[testYr]) {
    farmOosPreds.push(ridge.predict(r.z));
    farmOosActual.push(r.target);
  }
}
const farmOosPairs = farmOosPreds.map((p, i) => ({ p, a: farmOosActual[i] })).sort((x, y) => y.p - x.p);
const fTop = Math.floor(farmOosPairs.length * 0.25);
const farmBacktest = {
  observations: farmOosPairs.length,
  spearman: round(spearman(farmOosPreds, farmOosActual), 3),
  topQuartileAlpha: round(mean(farmOosPairs.slice(0, fTop).map((x) => x.a)), 2),
  bottomQuartileAlpha: round(mean(farmOosPairs.slice(-fTop).map((x) => x.a)), 2),
  spread: round(mean(farmOosPairs.slice(0, fTop).map((x) => x.a)) - mean(farmOosPairs.slice(-fTop).map((x) => x.a)), 2),
};

const fullFarmTrain = [];
for (let yr = 2005; yr <= 2023; yr++) fullFarmTrain.push(...farmPanels[yr]);
const finalFarmRidge = fitRidge(fullFarmTrain.map((r) => r.z), fullFarmTrain.map((r) => r.target), 18);
const farmScored2026 = farmCurrent2026.map((r) => ({ stFips: r.stFips, pred: finalFarmRidge.predict(r.z), raw: r.raw }));
const medFarmPred = median(farmScored2026.map((x) => x.pred));
const stateFarmForecast = {};
for (const s of farmScored2026) {
  stateFarmForecast[s.stFips] = {
    excessCagr: round(s.pred - medFarmPred, 2),
    capRate: round(s.raw.capRate, 2),
  };
}
console.log('Dedicated Farmland Model OOS (2014-2026):', farmBacktest);

// ---------------------------------------------------------------------------
// 7. Export Compact Static JSONs for GitHub Pages
// ---------------------------------------------------------------------------
console.log('10/10 Exporting static JSON payloads to public/data/...');
await fs.mkdir(OUT_DIR, { recursive: true });

const nationalFarm = [];
for (const b of US_FARM_HISTORICAL_BENCHMARKS) {
  nationalFarm.push({ year: b.year, nominal: b.value, real: round(toReal(b.value, b.year), 2), source: b.source });
}
for (let yr = 1950; yr <= 2026; yr++) {
  const row = stateFarm.US[yr];
  if (!row?.farmRealEstate) continue;
  nationalFarm.push({
    year: yr,
    nominal: row.farmRealEstate,
    real: round(toReal(row.farmRealEstate, yr), 2),
    cropland: row.cropland ?? null,
    croplandReal: row.cropland ? round(toReal(row.cropland, yr), 2) : null,
    pasture: row.pasture ?? null,
    pastureReal: row.pasture ? round(toReal(row.pasture, yr), 2) : null,
    source: yr <= 1995 ? 'USDA ERS (1950-1995)' : 'USDA NASS (1997-2026)',
  });
}

const nationalRes = [];
const scaleHistToNat = aeiNatByYear[1975].landPi / aeiHistByYear[1975].landPi;
const scaleNatToFhfa2012 = fhfaNatPanel[2012].perAcre / aeiNatByYear[2012].landPi;
const usHpiRatioFrom2022 = {};
for (const yr of [2023, 2024, 2025]) {
  const ratios = allFips.map((f) => (countyHpi[f].series[yr] && countyHpi[f].series[2022] ? countyHpi[f].series[yr] / countyHpi[f].series[2022] : null)).filter(Boolean);
  usHpiRatioFrom2022[yr] = median(ratios);
}
for (let yr = 1930; yr <= 2025; yr++) {
  let perAcre = null, landShare = null, lotValue = null, source = '';
  if (yr < 1975 && aeiHistByYear[yr]) {
    perAcre = aeiHistByYear[yr].landPi * scaleHistToNat * scaleNatToFhfa2012;
    landShare = aeiHistByYear[yr].landShare;
    source = 'AEI / Davis-Heathcote Historical Series (1930-1974)';
  } else if (yr >= 1975 && yr < 2012 && aeiNatByYear[yr]) {
    perAcre = aeiNatByYear[yr].landPi * scaleNatToFhfa2012;
    landShare = aeiNatByYear[yr].landShare;
    source = 'AEI / Davis-Heathcote National Series (1975-2011)';
  } else if (yr >= 2012 && yr <= 2022 && fhfaNatPanel[yr]) {
    perAcre = fhfaNatPanel[yr].perAcre; lotValue = fhfaNatPanel[yr].lotValue; landShare = fhfaNatPanel[yr].landShare;
    source = 'FHFA WP 19-01 Official Residential Land Series (2012-2022)';
  } else if (yr > 2022 && fhfaNatPanel[2022] && usHpiRatioFrom2022[yr]) {
    perAcre = fhfaNatPanel[2022].perAcre * Math.pow(usHpiRatioFrom2022[yr], 1.15);
    lotValue = fhfaNatPanel[2022].lotValue * Math.pow(usHpiRatioFrom2022[yr], 1.15);
    landShare = fhfaNatPanel[2022].landShare;
    source = 'FHFA WP 19-01 Extended via FHFA County HPI (2023-2025)';
  }
  if (perAcre) {
    nationalRes.push({
      year: yr,
      perAcreNominal: Math.round(perAcre),
      perAcreReal: Math.round(toReal(perAcre, yr)),
      lotValueNominal: lotValue ? Math.round(lotValue) : null,
      landSharePct: landShare ? round(landShare * 100, 1) : null,
      source,
    });
  }
}

const cpiCompact = {};
for (let yr = 1850; yr <= 2026; yr++) if (cpiByYear[yr]) cpiCompact[yr] = round(cpiByYear[yr], 3);

// States JSON
const statesOut = {};
for (const [stFips, abbr, name] of STATE_META) {
  const farmSeries = {}, croplandSeries = {}, pastureSeries = {};
  for (let yr = 1950; yr <= 2026; yr++) {
    const f = stateFarm[stFips]?.[yr];
    if (f?.farmRealEstate) farmSeries[yr] = f.farmRealEstate;
    if (f?.cropland) croplandSeries[yr] = f.cropland;
    if (f?.pasture) pastureSeries[yr] = f.pasture;
  }
  const resSeries = {}, shareSeries = {};
  const stPanel = fhfaStatePanel[stFips] || {};
  for (let yr = 2012; yr <= 2022; yr++) {
    if (stPanel[yr]?.perAcre) resSeries[yr] = Math.round(stPanel[yr].perAcre);
    if (stPanel[yr]?.landShare) shareSeries[yr] = round(stPanel[yr].landShare * 100, 1);
  }
  const stCounties = allFips.filter((f) => f.slice(0, 2) === stFips);
  for (const yr of [2023, 2024, 2025]) {
    if (resSeries[2022]) {
      const ratios = stCounties.map((f) => (countyHpi[f].series[yr] && countyHpi[f].series[2022] ? countyHpi[f].series[yr] / countyHpi[f].series[2022] : null)).filter(Boolean);
      if (ratios.length) resSeries[yr] = Math.round(resSeries[2022] * Math.pow(median(ratios), 1.15));
    }
  }
  let popSum = 0, fcWeighted = 0, migWeighted = 0;
  const stScored = stCounties.filter((f) => forecastByFips[f]);
  for (const f of stScored) {
    const p = countyDemo[f].pop[2024] || 0;
    popSum += p;
    fcWeighted += p * forecastByFips[f].excessCagr;
    migWeighted += p * forecastByFips[f].domMigRate;
  }

  const latestRentYr = [2026, 2025, 2024, 2023].find((y) => stateRents[stFips]?.[y]?.nonIrr || stateRents[stFips]?.[y]?.irr);
  const cropRent = latestRentYr ? (stateRents[stFips][latestRentYr].nonIrr ?? stateRents[stFips][latestRentYr].irr ?? null) : null;
  const pastureRent = latestRentYr ? (stateRents[stFips][latestRentYr].pasture ?? null) : null;
  const latestCropVal = croplandSeries[2026] ?? croplandSeries[2025] ?? farmSeries[2026] ?? null;
  const agCapRate = cropRent && latestCropVal ? round((cropRent / latestCropVal) * 100, 2) : null;

  statesOut[stFips] = {
    fips: stFips,
    abbr,
    name,
    farm: farmSeries,
    cropland: croplandSeries,
    pasture: pastureSeries,
    resLandPerAcre: resSeries,
    resLandShare: shareSeries,
    latestFarm: farmSeries[2026] ?? farmSeries[2025] ?? farmSeries[2024] ?? null,
    latestResPerAcre: resSeries[2025] ?? resSeries[2022] ?? null,
    latestLandShare: shareSeries[2022] ?? null,
    cropCashRent: cropRent,
    pastureCashRent: pastureRent,
    agCapRate,
    farmForecastExcess: stateFarmForecast[stFips]?.excessCagr ?? null,
    forecastExcessCagr: popSum ? round(fcWeighted / popSum, 2) : null,
    domMigRate: popSum ? round(migWeighted / popSum, 2) : null,
    countyCount: stScored.length,
  };
}

// Counties JSON
const HPI_YEARS_EXPORT = [1990, 1995, 2000, 2005, 2007, 2010, 2012, 2014, 2016, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
const countiesOut = {};
let countyWithForecast = 0;

for (const fips of Object.keys(countyDemo)) {
  const demo = countyDemo[fips];
  const hpiObj = countyHpi[fips];
  const st = FIPS_TO_STATE[demo.stateFips];
  if (!st || !demo.pop[2024]) continue;

  const res2012 = getCountyLandPerAcre(fips, 2012);
  const res2017 = getCountyLandPerAcre(fips, 2017);
  const res2022 = getCountyLandPerAcre(fips, 2022);
  const res2025 = getCountyLandPerAcre(fips, 2025);
  const landShare = getCountyLandShare(fips, 2022);
  const lotVal2022 = fhfaCountyPanel[fips]?.[2022]?.lotValue ?? fhfaCountyCross[fips]?.lotValue ?? null;

  const hpiHist = {};
  if (hpiObj) {
    for (const yr of HPI_YEARS_EXPORT) if (hpiObj.series[yr]) hpiHist[yr] = round(hpiObj.series[yr], 1);
  }

  const fc = forecastByFips[fips] ?? null;
  if (fc) countyWithForecast++;
  const h25 = hpiObj?.series?.[2025], h20 = hpiObj?.series?.[2020], h15 = hpiObj?.series?.[2015], h00 = hpiObj?.series?.[2000];

  // County cash rent (latest 2026/2025/2024)
  const crByYr = countyRents[fips]?.byYr;
  const crYr = crByYr ? [2026, 2025, 2024, 2023].find((y) => crByYr[y]?.nonIrr || crByYr[y]?.irr || crByYr[y]?.pasture) : null;
  const cRentCrop = crYr ? (crByYr[crYr].nonIrr ?? crByYr[crYr].irr ?? null) : null;
  const cRentPast = crYr ? (crByYr[crYr].pasture ?? null) : null;
  const fema = countyFema[fips] ?? null;
  const zipCount = zipsByState[st.fips]?.[fips]?.length ?? 0;

  countiesOut[fips] = {
    f: fips,
    n: demo.name,
    s: st.abbr,
    sf: st.fips,
    pop: demo.pop[2024],
    pop10: demo.pop[2010] ?? null,
    inc: demo.income[2023] ?? demo.income[2019] ?? null,
    incG: fc ? fc.incomeGrowth : null,
    la12: res2012 ? Math.round(res2012) : null,
    la17: res2017 ? Math.round(res2017) : null,
    la22: res2022 ? Math.round(res2022) : null,
    la25: res2025 ? Math.round(res2025) : null,
    lot22: lotVal2022 ? Math.round(lotVal2022) : null,
    ls: landShare ? round(landShare * 100, 1) : null,
    cagr5: h25 && h20 ? round(((h25 / h20) ** (1 / 5) - 1) * 100, 2) : null,
    cagr10: h25 && h15 ? round(((h25 / h15) ** (1 / 10) - 1) * 100, 2) : null,
    cagr25: h25 && h00 ? round(((h25 / h00) ** (1 / 25) - 1) * 100, 2) : null,
    hpi: hpiHist,
    fc: fc ? fc.excessCagr : null,
    ci: fc ? fc.ciHalf : null,
    fcR: fc ? fc.ridgeExcess : null,
    fcG: fc ? fc.gbdtExcess : null,
    pct: fc ? fc.percentile : null,
    mig: fc ? fc.domMigRate : null,
    pg3: fc ? fc.popGrowth3y : null,
    prm: fc ? fc.permitsPer1k : null,
    fema: fema ? fema.score : null,
    femaR: fema ? fema.rating : null,
    femaH: fema ? fema.topHazard : null,
    rc: cRentCrop,
    rp: cRentPast,
    zc: zipCount,
    z: fc ? fc.z : null,
    drv: fc ? fc.topDrivers : null,
  };
}

const topPredictedCounties = Object.values(countiesOut)
  .filter((c) => c.fc !== null && c.pop >= 25000)
  .sort((a, b) => b.fc - a.fc)
  .slice(0, 30)
  .map((c) => ({
    fips: c.f, name: c.n, state: c.s, pop: c.pop,
    landPerAcre25: c.la25, landShare: c.ls,
    forecastExcessCagr: c.fc, ciHalf: c.ci, percentile: c.pct,
    domMigRate: c.mig, popGrowth3y: c.pg3, femaScore: c.fema, income: c.inc,
    topDrivers: c.drv,
  }));

const nationalPayload = {
  generatedAt: new Date().toISOString(),
  cpiBaseYear: CPI_BASE_YEAR,
  cpi: cpiCompact,
  farmHistory: nationalFarm,
  residentialHistory: nationalRes,
  metrosHistory: metrosHistorical,
  model: {
    targetDescription: '3-Year Forward Annualized Excess Appreciation (County CAGR minus U.S. Median CAGR, %/yr)',
    horizon: '2025-2028',
    architecture: '55% L2 Ridge Regression + 45% Gradient-Boosted Decision Trees (10 open-data signals)',
    trainingObservations: fullTrain.length,
    scoredCounties: countyWithForecast,
    features: featureWeights,
    backtest: backtestSummary,
    topPredictedCounties,
    farmModel: {
      horizon: '2026-2029',
      features: FARM_FEATURES.map((f, i) => ({ ...f, ridgeBeta: round(finalFarmRidge.weights[i], 3) })),
      backtest: farmBacktest,
    },
  },
  sources: [
    { name: 'U.S. Census of Agriculture / Historical Statistics (1850-1945)', url: 'https://www.ers.usda.gov/topics/farm-economy/land-use-land-value-tenure/farmland-value' },
    { name: 'USDA ERS Selected Farm Real Estate Statistics (1950-1995)', url: 'https://www.ers.usda.gov/media/20811/selected-statistics-on-farm-real-estate-1950-95.xlsx' },
    { name: 'USDA NASS Land Values & County Cash Rents (1997-2026)', url: 'https://quickstats.nass.usda.gov/' },
    { name: 'FHFA Working Paper 19-01 Residential Land Prices v4.0 — Counties & ZIPs', url: 'https://www.fhfa.gov/research/papers/wp1901' },
    { name: 'AEI / Davis-Heathcote & Davis-Palumbo Historical Land Prices (1930-2018)', url: 'https://www.aei.org/historical-land-price-indicators/' },
    { name: 'FHFA Annual County House Price Index (1975-2025)', url: 'https://www.fhfa.gov/data/hpi/datasets' },
    { name: 'U.S. Census PEP Migration, SAIPE County Income, Building Permits & County Adjacency', url: 'https://www2.census.gov/programs-surveys/' },
    { name: 'FEMA National Risk Index v1.20 — County Climate & Hazard Exposure (Dec 2025)', url: 'https://www.fema.gov/about/openfema/data-sets/national-risk-index-data' },
    { name: 'FRED CPI-U (1913-2026) & Minneapolis Fed Historical CPI (1850-1912)', url: 'https://fred.stlouisfed.org/series/CPIAUCNS' },
  ],
};

await fs.writeFile(path.join(OUT_DIR, 'national.json'), JSON.stringify(nationalPayload));
await fs.writeFile(path.join(OUT_DIR, 'states.json'), JSON.stringify(statesOut));
await fs.writeFile(path.join(OUT_DIR, 'counties.json'), JSON.stringify(countiesOut));
await fs.writeFile(path.join(OUT_DIR, 'backtest-replay.json'), JSON.stringify(backtestReplay));

const sizes = await Promise.all(
  ['national.json', 'states.json', 'counties.json', 'backtest-replay.json'].map(async (f) => {
    const st = await fs.stat(path.join(OUT_DIR, f));
    return `${f}: ${(st.size / 1024).toFixed(1)} KB`;
  })
);
console.log('\nExported static datasets:', sizes.join(' | '));
console.log(`Counties: ${Object.keys(countiesOut).length} (${countyWithForecast} scored) | ZIPs: ${totalZipsExported}`);
console.log('\nLearned 10-Factor Ridge Betas:');
for (const fw of featureWeights) console.log(`  ${fw.key.padEnd(18)} : ${fw.ridgeBeta >= 0 ? '+' : ''}${fw.ridgeBeta}%/yr`);
console.log('\nTop 8 Predicted Counties (Pop >= 25k):');
for (const c of topPredictedCounties.slice(0, 8)) {
  console.log(`  ${(c.name + ', ' + c.state).padEnd(28)} | +${c.forecastExcessCagr.toFixed(2)}% ± ${c.ciHalf}%/yr | Inc: $${c.income?.toLocaleString() ?? 'N/A'} | FEMA: ${c.femaScore ?? 'N/A'}`);
}
