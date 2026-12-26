import fs from 'node:fs/promises';
import path from 'node:path';
import XLSX from 'xlsx';

const RAW_DIR = path.resolve('data/raw');
const OUT_DIR = path.resolve('public/data');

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

// Official U.S. Census of Agriculture / Historical Statistics of the U.S. & USDA SB-751
// Average value of U.S. farm real estate (land & buildings) per acre, 1850-1945 (nominal USD)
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

// Minneapolis Fed Historical CPI (Hoover/Rees, 1850-1912) anchored to 1913=29.7 -> BLS 1913=9.9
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
// 3. Linear Algebra (Ridge Regression) & Shallow GBDT in Pure JS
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
  // Augment with intercept column at index 0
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
      for (let k = j; k < p; k++) {
        XtX[j + 1][k + 1] += xij * xi[k];
      }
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

  let bestGain = 1e-6;
  let bestFeat = -1;
  let bestThresh = 0;
  let bestLeft = null;
  let bestRight = null;

  for (let f = 0; f < p; f++) {
    // Evaluate 9 quantile thresholds per feature for speed & stability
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

  if (bestFeat === -1) {
    return { leaf: true, value: totalSum / n };
  }
  bestLeft = [];
  bestRight = [];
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
  while (!cur.leaf) {
    cur = row[cur.feature] <= cur.threshold ? cur.left : cur.right;
  }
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
// 4. Load & Parse Official Datasets
// ---------------------------------------------------------------------------
console.log('1/7 Loading FRED CPI-U + Minneapolis Fed Historical CPI (1850-2026)...');
const cpiRaw = parseCSV(await fs.readFile(path.join(RAW_DIR, 'fred_cpiaucns.csv'), 'utf8'));
const cpiBuckets = {};
for (let i = 1; i < cpiRaw.length; i++) {
  const yr = Number(cpiRaw[i][0].slice(0, 4));
  const val = num(cpiRaw[i][1]);
  if (yr && val) {
    cpiBuckets[yr] ??= [];
    cpiBuckets[yr].push(val);
  }
}
const cpiByYear = {};
for (const [yr, vals] of Object.entries(cpiBuckets)) {
  cpiByYear[Number(yr)] = mean(vals);
}
// Stitch 1850-1912 using Minneapolis Fed historical CPI anchored cleanly to BLS 1913
const cpi1913Scale = cpiByYear[1913] / MPLS_CPI_PRE1913[1913];
const mplsYears = Object.keys(MPLS_CPI_PRE1913).map(Number).sort((a, b) => a - b);
for (let y = 1850; y < 1913; y++) {
  let lo = mplsYears[0], hi = mplsYears[mplsYears.length - 1];
  for (let k = 0; k < mplsYears.length - 1; k++) {
    if (y >= mplsYears[k] && y <= mplsYears[k + 1]) {
      lo = mplsYears[k];
      hi = mplsYears[k + 1];
      break;
    }
  }
  const frac = hi === lo ? 0 : (y - lo) / (hi - lo);
  const val = MPLS_CPI_PRE1913[lo] + frac * (MPLS_CPI_PRE1913[hi] - MPLS_CPI_PRE1913[lo]);
  cpiByYear[y] = val * cpi1913Scale;
}
const CPI_BASE_YEAR = 2025;
const CPI_BASE = cpiByYear[CPI_BASE_YEAR] || cpiByYear[2024];
const toReal = (nominal, year) => {
  if (nominal === null || !cpiByYear[year]) return null;
  return nominal * (CPI_BASE / cpiByYear[year]);
};

console.log('2/7 Loading USDA ERS (1950-1995) + USDA NASS (1997-2026) Farmland Values...');
const ersWb = XLSX.readFile(path.join(RAW_DIR, 'usda_ers_farm_1950_95.xlsx'), { sheets: ['MASTER'] });
const ersRows = XLSX.utils.sheet_to_json(ersWb.Sheets['MASTER'], { header: 1 });

// stateFarm[fipsOrUS][year] = { farmRealEstate, landOnly, cropland, pasture }
const stateFarm = { US: {} };
for (const [f] of STATE_META) stateFarm[f] = {};

for (let i = 2; i < ersRows.length; i++) {
  const r = ersRows[i];
  const yr = num(r[0]);
  const landOnly = num(r[3]);
  const farmRE = num(r[4]); // Value of land and buildings per acre ($)
  const stateName = String(r[9] || '').trim();
  if (!yr || (!farmRE && !landOnly) || !stateName) continue;
  const key = stateName.toLowerCase() === 'united states' ? 'US' : NAME_TO_FIPS[stateName.toLowerCase()];
  if (!key) continue;
  stateFarm[key][yr] = {
    farmRealEstate: round(farmRE ?? landOnly, 2),
    landOnly: round(landOnly, 2),
  };
}

const nassRows = parseCSV(await fs.readFile(path.join(RAW_DIR, 'usda_nass_farmland_1997.csv'), 'utf8'));
for (let i = 1; i < nassRows.length; i++) {
  const [yrStr, geo, geoType, stateCode, landType, valStr] = nassRows[i];
  const yr = num(yrStr);
  const val = num(valStr);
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

// Fill 1996 (single-year gap between ERS 1995 and NASS 1997) via geometric mean
for (const key of Object.keys(stateFarm)) {
  const v95 = stateFarm[key][1995]?.farmRealEstate;
  const v97 = stateFarm[key][1997]?.farmRealEstate;
  if (v95 && v97 && !stateFarm[key][1996]?.farmRealEstate) {
    stateFarm[key][1996] = { farmRealEstate: round(Math.sqrt(v95 * v97), 2) };
  }
}

console.log('3/7 Loading AEI / Davis-Heathcote (1930-2018) & 46 Metros (1984-2018)...');
const aeiHistWb = XLSX.readFile(path.join(RAW_DIR, 'aei_land_history_1930.xlsx'));
const aeiHistRows = XLSX.utils.sheet_to_json(aeiHistWb.Sheets[aeiHistWb.SheetNames[0]], { header: 1 });
const aeiHistByYear = {};
for (let i = 1; i < aeiHistRows.length; i++) {
  const yr = num(aeiHistRows[i][0]);
  const landNom = num(aeiHistRows[i][1]);
  const mkvalNom = num(aeiHistRows[i][2]);
  const landPi = num(aeiHistRows[i][4]);
  if (yr && landPi) {
    aeiHistByYear[yr] = {
      landPi,
      landShare: landNom && mkvalNom ? landNom / mkvalNom : null,
    };
  }
}

const aeiNatWb = XLSX.readFile(path.join(RAW_DIR, 'aei_land_national.xlsx'));
const aeiNatRows = XLSX.utils.sheet_to_json(aeiNatWb.Sheets[aeiNatWb.SheetNames[0]], { header: 1 });
const aeiNatBuckets = {};
for (let i = 1; i < aeiNatRows.length; i++) {
  const obs = String(aeiNatRows[i][0] || '');
  const yr = Number(obs.slice(0, 4));
  const landNom = num(aeiNatRows[i][1]);
  const mkvalNom = num(aeiNatRows[i][2]);
  const landPi = num(aeiNatRows[i][4]);
  if (yr && landPi) {
    aeiNatBuckets[yr] ??= { pi: [], share: [] };
    aeiNatBuckets[yr].pi.push(landPi);
    if (landNom && mkvalNom) aeiNatBuckets[yr].share.push(landNom / mkvalNom);
  }
}
const aeiNatByYear = {};
for (const [yr, b] of Object.entries(aeiNatBuckets)) {
  aeiNatByYear[Number(yr)] = { landPi: mean(b.pi), landShare: mean(b.share) };
}

// 46 Metros from AEI / Davis-Palumbo
const aeiMsaWb = XLSX.readFile(path.join(RAW_DIR, 'aei_land_msa.xlsx'));
const aeiMsaRows = XLSX.utils.sheet_to_json(aeiMsaWb.Sheets[aeiMsaWb.SheetNames[0]], { header: 1 });
const msaBuckets = {};
for (let i = 2; i < aeiMsaRows.length; i++) {
  const r = aeiMsaRows[i];
  const msa = String(r[0] || '').trim();
  const dateStr = String(r[1] || '');
  const yr = Number(dateStr.slice(0, 4));
  const homeVal = num(r[2]);
  const landVal = num(r[4]);
  const landShare = num(r[5]);
  const landPi = num(r[7]);
  if (!msa || !yr || !landVal) continue;
  msaBuckets[msa] ??= {};
  msaBuckets[msa][yr] ??= { landVal: [], homeVal: [], landShare: [], landPi: [] };
  msaBuckets[msa][yr].landVal.push(landVal);
  if (homeVal) msaBuckets[msa][yr].homeVal.push(homeVal);
  if (landShare) msaBuckets[msa][yr].landShare.push(landShare);
  if (landPi) msaBuckets[msa][yr].landPi.push(landPi);
}
const metrosHistorical = Object.entries(msaBuckets).map(([msa, yearsObj]) => {
  const series = Object.keys(yearsObj)
    .map(Number)
    .sort((a, b) => a - b)
    .map((yr) => ({
      year: yr,
      landVal: Math.round(mean(yearsObj[yr].landVal)),
      landValReal: Math.round(toReal(mean(yearsObj[yr].landVal), yr)),
      homeVal: Math.round(mean(yearsObj[yr].homeVal)),
      landShare: round(mean(yearsObj[yr].landShare) * 100, 1),
    }));
  const first = series[0];
  const last = series[series.length - 1];
  const years = last.year - first.year || 1;
  return {
    name: msa.replace(/\b\w/g, (c) => c.toUpperCase()).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
    rawName: msa,
    startYear: first.year,
    endYear: last.year,
    latestLandVal: last.landVal,
    latestLandShare: last.landShare,
    realCagr: round(((last.landValReal / first.landValReal) ** (1 / years) - 1) * 100, 2),
    series,
  };
}).sort((a, b) => b.latestLandVal - a.latestLandVal);

console.log('4/7 Loading FHFA WP 19-01 Residential Land Prices (Nation, States, Counties)...');
const fhfaLandWb = XLSX.readFile(path.join(RAW_DIR, 'fhfa_land_prices_2024.xlsx'), {
  sheets: ['Panel Nation', 'Panel States', 'Panel Counties', 'Cross-Section Counties '],
});

const fhfaNatPanel = {};
const natRows = XLSX.utils.sheet_to_json(fhfaLandWb.Sheets['Panel Nation'], { header: 1 });
for (let i = 2; i < natRows.length; i++) {
  const [yr, lotVal, acreVal, landShare, propStd, propAsIs] = natRows[i];
  const y = num(yr);
  if (!y) continue;
  fhfaNatPanel[y] = {
    lotValue: num(lotVal),
    perAcre: num(acreVal),
    landShare: num(landShare),
    propValue: num(propAsIs) ?? num(propStd),
  };
}

const fhfaStatePanel = {};
const stLandRows = XLSX.utils.sheet_to_json(fhfaLandWb.Sheets['Panel States'], { header: 1 });
for (let i = 2; i < stLandRows.length; i++) {
  const [, , stFipsRaw, yr, lotVal, acreVal, landShare, propStd, propAsIs] = stLandRows[i];
  const stFips = String(stFipsRaw || '').padStart(2, '0');
  const y = num(yr);
  if (!FIPS_TO_STATE[stFips] || !y) continue;
  fhfaStatePanel[stFips] ??= {};
  fhfaStatePanel[stFips][y] = {
    lotValue: num(lotVal),
    perAcre: num(acreVal),
    landShare: num(landShare),
    propValue: num(propAsIs) ?? num(propStd),
  };
}

const fhfaCountyPanel = {};
const ctyLandRows = XLSX.utils.sheet_to_json(fhfaLandWb.Sheets['Panel Counties'], { header: 1 });
for (let i = 2; i < ctyLandRows.length; i++) {
  const [, , fipsRaw, yr, lotVal, acreVal, landShare, propStd, propAsIs] = ctyLandRows[i];
  const fips = String(fipsRaw || '').padStart(5, '0');
  const y = num(yr);
  if (!y || fips.length !== 5) continue;
  fhfaCountyPanel[fips] ??= {};
  fhfaCountyPanel[fips][y] = {
    lotValue: num(lotVal),
    perAcre: num(acreVal),
    landShare: num(landShare),
    propValue: num(propAsIs) ?? num(propStd),
  };
}

const fhfaCountyCross = {};
const ctyCrossRows = XLSX.utils.sheet_to_json(fhfaLandWb.Sheets['Cross-Section Counties '], { header: 1 });
for (let i = 2; i < ctyCrossRows.length; i++) {
  const [, , fipsRaw, lotVal, acreVal, landShare, lotSize, sqft, propStd, propAsIs] = ctyCrossRows[i];
  const fips = String(fipsRaw || '').padStart(5, '0');
  if (fips.length !== 5) continue;
  fhfaCountyCross[fips] = {
    lotValue: num(lotVal),
    perAcre: num(acreVal),
    landShare: num(landShare),
    lotSizeSqft: num(lotSize),
    propValue: num(propAsIs) ?? num(propStd),
  };
}

console.log('5/7 Loading FHFA Annual County HPI (1975-2025)...');
const hpiWb = XLSX.readFile(path.join(RAW_DIR, 'fhfa_hpi_county.xlsx'));
const hpiRows = XLSX.utils.sheet_to_json(hpiWb.Sheets[hpiWb.SheetNames[0]], { header: 1 });
const countyHpi = {}; // fips -> { name, state, series: { year: hpi } }
for (let i = 6; i < hpiRows.length; i++) {
  const [stAbbr, ctyName, fipsRaw, yrRaw, , hpiRaw, hpi1990Raw, hpi2000Raw] = hpiRows[i];
  const fips = String(fipsRaw || '').padStart(5, '0');
  const yr = num(yrRaw);
  const hpi = num(hpi2000Raw) ?? num(hpi1990Raw) ?? num(hpiRaw);
  if (fips.length !== 5 || !yr || !hpi) continue;
  if (!countyHpi[fips]) {
    countyHpi[fips] = {
      fips,
      stateAbbr: String(stAbbr || '').trim(),
      stateFips: fips.slice(0, 2),
      name: String(ctyName || '').trim(),
      series: {},
    };
  }
  countyHpi[fips].series[yr] = hpi;
}

console.log('6/7 Loading US Census County Population, Migration (2010-2024) & Building Permits (2019-2024)...');
const countyDemo = {}; // fips -> { name, stateName, stateFips, pop: {yr}, domMig: {yr}, permits: {yr} }

function loadCensusPop(filename, years) {
  return fs.readFile(path.join(RAW_DIR, filename), 'latin1').then((text) => {
    const rows = parseCSV(text);
    const hdr = rows[0];
    const idx = Object.fromEntries(hdr.map((h, i) => [h.trim(), i]));
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (r[idx.SUMLEV] !== '050') continue;
      const st = String(r[idx.STATE]).padStart(2, '0');
      const co = String(r[idx.COUNTY]).padStart(3, '0');
      const fips = st + co;
      countyDemo[fips] ??= {
        fips,
        stateFips: st,
        stateName: r[idx.STNAME],
        name: r[idx.CTYNAME],
        pop: {},
        domMig: {},
        netMig: {},
        permits: {},
      };
      // Prefer latest Census name
      countyDemo[fips].name = r[idx.CTYNAME];
      for (const yr of years) {
        const p = num(r[idx[`POPESTIMATE${yr}`]]);
        if (p) countyDemo[fips].pop[yr] = p;
        const dm = num(r[idx[`DOMESTICMIG${yr}`]]);
        if (dm !== null) countyDemo[fips].domMig[yr] = dm;
        const nm = num(r[idx[`NETMIG${yr}`]]);
        if (nm !== null) countyDemo[fips].netMig[yr] = nm;
      }
    }
  });
}

await loadCensusPop('co-est2020-alldata.csv', [2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020]);
await loadCensusPop('co-est2024-alldata.csv', [2020, 2021, 2022, 2023, 2024]);

// Building permits (1-unit + 2-unit + 3-4 unit + 5+ unit total units)
for (const yr of [2019, 2021, 2023, 2024]) {
  const txt = await fs.readFile(path.join(RAW_DIR, `bps_co${yr}a.txt`), 'latin1');
  const lines = txt.split(/\r?\n/);
  for (let i = 3; i < lines.length; i++) {
    const parts = lines[i].split(',');
    if (parts.length < 18) continue;
    const st = String(parts[1] || '').trim().padStart(2, '0');
    const co = String(parts[2] || '').trim().padStart(3, '0');
    const fips = st + co;
    const units = (num(parts[7]) || 0) + (num(parts[10]) || 0) + (num(parts[13]) || 0) + (num(parts[16]) || 0);
    if (countyDemo[fips]) {
      countyDemo[fips].permits[yr] = units;
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Build Walk-Forward Backtested ML Forecast Model (Ridge + GBDT Ensemble)
// ---------------------------------------------------------------------------
console.log('7/7 Training & walk-forward backtesting County Relative Land Appreciation Model...');

// Helper: get county standardized land $/acre estimate at any year t using FHFA Land + HPI scaling
function getCountyLandPerAcre(fips, year) {
  const panel = fhfaCountyPanel[fips];
  if (panel && panel[year]?.perAcre) return panel[year].perAcre;
  const hpi = countyHpi[fips]?.series;
  if (!hpi || !hpi[year]) return null;
  // Anchor to 2022 panel if available, else cross-section (centered around ~2017)
  if (panel && panel[2022]?.perAcre && hpi[2022]) {
    // Land appreciates ~1.25x faster than total home HPI because structures depreciate/track construction cost
    const ratio = hpi[year] / hpi[2022];
    const landShare = panel[2022].landShare ?? 0.3;
    const elasticity = 1 + 0.35 * (1 - clamp(landShare, 0.1, 0.7));
    return panel[2022].perAcre * Math.pow(ratio, Math.min(elasticity, 1.35));
  }
  const cross = fhfaCountyCross[fips];
  if (cross?.perAcre && hpi[2017]) {
    const ratio = hpi[year] / hpi[2017];
    return cross.perAcre * Math.pow(ratio, 1.15);
  }
  return null;
}

function getCountyLandShare(fips, year) {
  const panel = fhfaCountyPanel[fips];
  if (panel && panel[year]?.landShare) return panel[year].landShare;
  if (panel && panel[2022]?.landShare) return panel[2022].landShare;
  return fhfaCountyCross[fips]?.landShare ?? null;
}

// Precompute national median 3-yr and 5-yr HPI CAGRs by year
const allFips = Object.keys(countyDemo).filter((f) => countyHpi[f] && countyDemo[f].pop[2024]);
const natMedCagr3 = {};
const natMedCagr5 = {};
const stateTrailing3 = {}; // stateTrailing3[year][stFips] = median 3-yr excess CAGR

for (let yr = 2013; yr <= 2025; yr++) {
  const c3 = [];
  const c5 = [];
  for (const f of allFips) {
    const s = countyHpi[f].series;
    if (s[yr] && s[yr - 3]) c3.push((s[yr] / s[yr - 3]) ** (1 / 3) - 1);
    if (s[yr] && s[yr - 5]) c5.push((s[yr] / s[yr - 5]) ** (1 / 5) - 1);
  }
  natMedCagr3[yr] = median(c3);
  natMedCagr5[yr] = median(c5);

  // State-level trailing 3-yr excess CAGR
  const bySt = {};
  for (const f of allFips) {
    const s = countyHpi[f].series;
    if (s[yr] && s[yr - 3]) {
      const ex = (s[yr] / s[yr - 3]) ** (1 / 3) - 1 - natMedCagr3[yr];
      const st = f.slice(0, 2);
      bySt[st] ??= [];
      bySt[st].push(ex);
    }
  }
  stateTrailing3[yr] = {};
  for (const [st, arr] of Object.entries(bySt)) {
    stateTrailing3[yr][st] = median(arr);
  }
}

const FEATURE_META = [
  { key: 'domMigRate', label: 'Net Domestic Migration', short: 'Migration', desc: '3-yr avg net domestic inflow (% of pop)' },
  { key: 'popGrowth3y', label: 'Population Growth', short: 'Pop Growth', desc: '3-yr annualized population growth' },
  { key: 'supplySqueeze', label: 'Supply-Demand Squeeze', short: 'Supply Tightness', desc: 'Pop growth outpacing new permits' },
  { key: 'affordability', label: 'Affordability Discount', short: 'Affordability', desc: 'Lower land $/acre vs. U.S. median' },
  { key: 'landLeverage', label: 'Land Share Leverage', short: 'Land Share', desc: 'Land % of total property value (FHFA)' },
  { key: 'momentum3y', label: '3-Yr Price Momentum', short: 'Momentum', desc: 'Trailing 3-yr excess appreciation' },
  { key: 'meanReversion', label: '5-Yr Value Catch-Up', short: 'Catch-Up', desc: 'Room to catch up vs. 5-yr leaders' },
  { key: 'stateSpillover', label: 'Regional Spillover', short: 'Spillover', desc: 'Neighboring state corridor momentum' },
];

// Build feature rows strictly using information available at year t (NO lookahead!)
function buildOriginRows(originYear, requireTarget = true) {
  const rawRows = [];
  const landPricesAtT = [];

  // Map Census population year (latest available is 2024 for 2025 forecast)
  const popY = Math.min(originYear, 2024);

  for (const f of allFips) {
    const demo = countyDemo[f];
    const hpi = countyHpi[f].series;
    const pNow = demo.pop[popY];
    const pPrev3 = demo.pop[popY - 3];
    if (!pNow || !pPrev3 || pNow < 2500) continue; // exclude ultra-tiny noisy counties (<2.5k pop)
    if (!hpi[originYear] || !hpi[originYear - 3] || !hpi[originYear - 5]) continue;

    let target = null;
    if (requireTarget) {
      const targetYear = originYear + 3;
      if (!hpi[targetYear]) continue;
      const fwdCagr = (hpi[targetYear] / hpi[originYear]) ** (1 / 3) - 1;
      target = (fwdCagr - natMedCagr3[targetYear]) * 100; // excess % per year
      if (!Number.isFinite(target) || Math.abs(target) > 25) continue;
    }

    // 3-yr avg domestic migration rate (% of pop)
    const dmVals = [];
    for (let y = popY - 2; y <= popY; y++) {
      if (demo.domMig[y] !== undefined && demo.pop[y]) {
        dmVals.push((demo.domMig[y] / demo.pop[y]) * 100);
      }
    }
    const domMigRate = dmVals.length ? mean(dmVals) : 0;
    const popGrowth3y = ((pNow / pPrev3) ** (1 / 3) - 1) * 100;

    // Permits per 1,000 residents (use nearest available permit year <= originYear)
    const permYr = [2024, 2023, 2021, 2019].find((py) => py <= originYear && demo.permits[py] !== undefined);
    const permitsPer1k = permYr ? (demo.permits[permYr] / pNow) * 1000 : 3.2;
    // Supply squeeze: strong pop growth without matching permit surge
    const supplySqueeze = popGrowth3y - permitsPer1k * 0.22;

    const landAcre = getCountyLandPerAcre(f, Math.min(originYear, 2025));
    if (landAcre) landPricesAtT.push(landAcre);

    const landShare = (getCountyLandShare(f, Math.min(originYear, 2022)) ?? 0.26) * 100;
    const mom3 = ((hpi[originYear] / hpi[originYear - 3]) ** (1 / 3) - 1 - natMedCagr3[originYear]) * 100;
    const mom5 = ((hpi[originYear] / hpi[originYear - 5]) ** (1 / 5) - 1 - natMedCagr5[originYear]) * 100;
    const stSpill = (stateTrailing3[originYear]?.[f.slice(0, 2)] ?? 0) * 100;

    rawRows.push({
      fips: f,
      originYear,
      target,
      landAcre,
      permitsPer1k,
      raw: {
        domMigRate,
        popGrowth3y,
        supplySqueeze,
        landAcre,
        landLeverage: landShare,
        momentum3y: mom3,
        meanReversion: -mom5, // positive = undervalued/lagging 5-yr leaders
        stateSpillover: stSpill,
      },
    });
  }

  const medLand = median(landPricesAtT) || 120000;
  for (const r of rawRows) {
    const la = r.raw.landAcre || medLand;
    r.raw.affordability = -Math.log(la / medLand); // positive = more affordable than U.S. median
  }

  // Cross-sectional z-score normalization within each origin year (prevents macro drift!)
  const keys = FEATURE_META.map((m) => m.key);
  const stats = {};
  for (const k of keys) {
    const vals = rawRows.map((r) => r.raw[k]);
    const mu = mean(vals);
    const sd = std(vals, mu);
    stats[k] = { mu, sd };
  }
  for (const r of rawRows) {
    r.z = keys.map((k) => clamp((r.raw[k] - stats[k].mu) / stats[k].sd, -3.5, 3.5));
  }
  return rawRows;
}

const originPanels = {};
for (let yr = 2013; yr <= 2022; yr++) {
  originPanels[yr] = buildOriginRows(yr, true);
}
const currentPanel2025 = buildOriginRows(2025, false);

// Strict Walk-Forward Out-of-Sample Backtest (non-overlapping train/test horizons!)
const backtestWindows = [];
const allOosPreds = [];
const allOosActual = [];

for (const testOrigin of [2018, 2019, 2020, 2021, 2022]) {
  // Strictly train only on origins whose 3-yr outcome finished ON OR BEFORE testOrigin
  const trainRows = [];
  for (let tr = 2013; tr <= testOrigin - 3; tr++) {
    trainRows.push(...originPanels[tr]);
  }
  const testRows = originPanels[testOrigin];
  const Xtr = trainRows.map((r) => r.z);
  const ytr = trainRows.map((r) => r.target);

  const ridge = fitRidge(Xtr, ytr, 60);
  const gbdt = fitGBDT(Xtr, ytr, { nTrees: 32, lr: 0.08, maxDepth: 2, minLeaf: 50 });

  const scored = testRows.map((r) => {
    const pred = 0.55 * ridge.predict(r.z) + 0.45 * gbdt.predict(r.z);
    return { pred, actual: r.target };
  });

  scored.sort((a, b) => b.pred - a.pred);
  const decileN = Math.max(10, Math.floor(scored.length * 0.1));
  const quartN = Math.max(10, Math.floor(scored.length * 0.25));
  const topDecileActual = mean(scored.slice(0, decileN).map((s) => s.actual));
  const botDecileActual = mean(scored.slice(-decileN).map((s) => s.actual));
  const topQuartHitRate = scored.slice(0, quartN).filter((s) => s.actual > 0).length / quartN;
  const rho = spearman(scored.map((s) => s.pred), scored.map((s) => s.actual));

  backtestWindows.push({
    horizon: `${testOrigin}-${testOrigin + 3}`,
    trainCount: trainRows.length,
    testCount: testRows.length,
    spearman: round(rho, 3),
    topDecileAlpha: round(topDecileActual, 2),
    bottomDecileAlpha: round(botDecileActual, 2),
    decileSpread: round(topDecileActual - botDecileActual, 2),
    topQuartileHitRate: round(topQuartHitRate * 100, 1),
  });

  for (const s of scored) {
    allOosPreds.push(s.pred);
    allOosActual.push(s.actual);
  }
}

// Overall pooled OOS backtest summary
const pooledPairs = allOosPreds.map((p, i) => ({ pred: p, actual: allOosActual[i] })).sort((a, b) => b.pred - a.pred);
const pDec = Math.floor(pooledPairs.length * 0.1);
const pQrt = Math.floor(pooledPairs.length * 0.25);
const backtestSummary = {
  totalOosObservations: pooledPairs.length,
  windows: backtestWindows,
  spearman: round(spearman(allOosPreds, allOosActual), 3),
  topDecileAlpha: round(mean(pooledPairs.slice(0, pDec).map((x) => x.actual)), 2),
  bottomDecileAlpha: round(mean(pooledPairs.slice(-pDec).map((x) => x.actual)), 2),
  decileSpread: round(
    mean(pooledPairs.slice(0, pDec).map((x) => x.actual)) -
      mean(pooledPairs.slice(-pDec).map((x) => x.actual)),
    2
  ),
  topQuartileHitRate: round((pooledPairs.slice(0, pQrt).filter((x) => x.actual > 0).length / pQrt) * 100, 1),
};

console.log('\n=== WALK-FORWARD OUT-OF-SAMPLE BACKTEST RESULTS ===');
console.table(backtestWindows);
console.log('Pooled OOS Summary:', {
  obs: backtestSummary.totalOosObservations,
  spearman: backtestSummary.spearman,
  topDecileAlpha: `+${backtestSummary.topDecileAlpha}%/yr`,
  bottomDecileAlpha: `${backtestSummary.bottomDecileAlpha}%/yr`,
  spread: `+${backtestSummary.decileSpread}%/yr`,
  topQuartileHitRate: `${backtestSummary.topQuartileHitRate}%`,
});

// Fit Final Production Ensemble on ALL completed windows (2013-2022 origins)
const fullTrain = [];
for (let yr = 2013; yr <= 2022; yr++) fullTrain.push(...originPanels[yr]);
const Xfull = fullTrain.map((r) => r.z);
const yfull = fullTrain.map((r) => r.target);

const finalRidge = fitRidge(Xfull, yfull, 60);
const finalGBDT = fitGBDT(Xfull, yfull, { nTrees: 40, lr: 0.08, maxDepth: 2, minLeaf: 50 });

const featureWeights = FEATURE_META.map((m, idx) => ({
  ...m,
  ridgeBeta: round(finalRidge.weights[idx], 3),
}));
console.log('\nLearned Ridge Feature Betas (%/yr excess appreciation per +1 std dev):');
for (const fw of featureWeights) {
  console.log(`  ${fw.key.padEnd(16)} : ${fw.ridgeBeta >= 0 ? '+' : ''}${fw.ridgeBeta}%/yr  (${fw.label})`);
}

// Score 2025 -> 2028 Forward Forecast for every county
const forecastByFips = {};
const scored2025 = currentPanel2025.map((r) => {
  const ridgePred = finalRidge.predict(r.z);
  const gbdtPred = finalGBDT.predict(r.z);
  const ensemblePred = 0.55 * ridgePred + 0.45 * gbdtPred;
  const contribs = FEATURE_META.map((m, i) => ({
    key: m.key,
    label: m.short,
    impact: round(finalRidge.weights[i] * r.z[i], 2),
    z: round(r.z[i], 2),
  }));
  return { ...r, ridgePred, gbdtPred, ensemblePred, contribs };
});

// Center ensemble predictions around 0 so positive = predicted faster than US median
const medPred2025 = median(scored2025.map((s) => s.ensemblePred));
const sortedPreds = scored2025.map((s) => s.ensemblePred - medPred2025).sort((a, b) => a - b);

for (const s of scored2025) {
  const rel = s.ensemblePred - medPred2025;
  // Percentile rank 0..100
  let lo = 0, hi = sortedPreds.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedPreds[mid] < rel) lo = mid + 1;
    else hi = mid;
  }
  const pct = Math.round((lo / Math.max(1, sortedPreds.length - 1)) * 100);
  const topDrivers = [...s.contribs]
    .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
    .slice(0, 3)
    .map((d) => ({ key: d.key, label: d.label, impact: d.impact }));

  forecastByFips[s.fips] = {
    excessCagr: round(rel, 2), // predicted %/yr faster (+) or slower (-) than U.S. median
    ridgeExcess: round(s.ridgePred - medPred2025, 2),
    gbdtExcess: round(s.gbdtPred - medPred2025, 2),
    percentile: pct,
    z: s.z.map((v) => round(v, 2)),
    topDrivers,
    permitsPer1k: round(s.permitsPer1k, 2),
    domMigRate: round(s.raw.domMigRate, 2),
    popGrowth3y: round(s.raw.popGrowth3y, 2),
  };
}

// ---------------------------------------------------------------------------
// 6. Assemble National, State & County Output JSONs for GitHub Pages
// ---------------------------------------------------------------------------
await fs.mkdir(OUT_DIR, { recursive: true });

// --- A. National 1850-2026 Farmland + 1930-2025 Residential Land ---
const nationalFarm = [];
for (const b of US_FARM_HISTORICAL_BENCHMARKS) {
  nationalFarm.push({
    year: b.year,
    nominal: b.value,
    real: round(toReal(b.value, b.year), 2),
    source: b.source,
  });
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

// Chain National Residential Land Price Index: 1930-1974 (AEI Hist) -> 1975-2011 (AEI Nat) -> 2012-2022 (FHFA WP19-01) -> 2023-2025 (FHFA HPI)
const nationalRes = [];
const scaleHistToNat = aeiNatByYear[1975].landPi / aeiHistByYear[1975].landPi;
const scaleNatToFhfa2012 = fhfaNatPanel[2012].perAcre / aeiNatByYear[2012].landPi;

// Compute median US county HPI ratio for 2022->2023, 2024, 2025
const usHpiRatioFrom2022 = {};
for (const yr of [2023, 2024, 2025]) {
  const ratios = [];
  for (const f of allFips) {
    const s = countyHpi[f].series;
    if (s[yr] && s[2022]) ratios.push(s[yr] / s[2022]);
  }
  usHpiRatioFrom2022[yr] = median(ratios);
}

for (let yr = 1930; yr <= 2025; yr++) {
  let perAcre = null;
  let landShare = null;
  let lotValue = null;
  let source = '';
  if (yr < 1975 && aeiHistByYear[yr]) {
    perAcre = aeiHistByYear[yr].landPi * scaleHistToNat * scaleNatToFhfa2012;
    landShare = aeiHistByYear[yr].landShare;
    source = 'AEI / Davis-Heathcote Historical Series (1930-1974)';
  } else if (yr >= 1975 && yr < 2012 && aeiNatByYear[yr]) {
    perAcre = aeiNatByYear[yr].landPi * scaleNatToFhfa2012;
    landShare = aeiNatByYear[yr].landShare;
    source = 'AEI / Davis-Heathcote National Series (1975-2011)';
  } else if (yr >= 2012 && yr <= 2022 && fhfaNatPanel[yr]) {
    perAcre = fhfaNatPanel[yr].perAcre;
    lotValue = fhfaNatPanel[yr].lotValue;
    landShare = fhfaNatPanel[yr].landShare;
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
for (let yr = 1850; yr <= 2026; yr++) {
  if (cpiByYear[yr]) cpiCompact[yr] = round(cpiByYear[yr], 3);
}

// --- B. States Dataset (1950-2026 Farmland + 2012-2025 Residential + Forecast Aggregates) ---
const statesOut = {};
for (const [stFips, abbr, name] of STATE_META) {
  const farmSeries = {};
  const croplandSeries = {};
  const pastureSeries = {};
  for (let yr = 1950; yr <= 2026; yr++) {
    const f = stateFarm[stFips]?.[yr];
    if (f?.farmRealEstate) farmSeries[yr] = f.farmRealEstate;
    if (f?.cropland) croplandSeries[yr] = f.cropland;
    if (f?.pasture) pastureSeries[yr] = f.pasture;
  }

  // Residential land per acre (2012-2022 exact FHFA, extended 2023-2025 via state county HPI median)
  const resSeries = {};
  const shareSeries = {};
  const stPanel = fhfaStatePanel[stFips] || {};
  for (let yr = 2012; yr <= 2022; yr++) {
    if (stPanel[yr]?.perAcre) resSeries[yr] = Math.round(stPanel[yr].perAcre);
    if (stPanel[yr]?.landShare) shareSeries[yr] = round(stPanel[yr].landShare * 100, 1);
  }
  const stCounties = allFips.filter((f) => f.slice(0, 2) === stFips);
  for (const yr of [2023, 2024, 2025]) {
    if (resSeries[2022]) {
      const ratios = stCounties
        .map((f) => (countyHpi[f].series[yr] && countyHpi[f].series[2022] ? countyHpi[f].series[yr] / countyHpi[f].series[2022] : null))
        .filter(Boolean);
      if (ratios.length) {
        resSeries[yr] = Math.round(resSeries[2022] * Math.pow(median(ratios), 1.15));
      }
    }
  }

  // Population-weighted state forecast & migration
  let popSum = 0, fcWeighted = 0, migWeighted = 0;
  const stScored = stCounties.filter((f) => forecastByFips[f]);
  for (const f of stScored) {
    const p = countyDemo[f].pop[2024] || 0;
    popSum += p;
    fcWeighted += p * forecastByFips[f].excessCagr;
    migWeighted += p * forecastByFips[f].domMigRate;
  }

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
    forecastExcessCagr: popSum ? round(fcWeighted / popSum, 2) : null,
    domMigRate: popSum ? round(migWeighted / popSum, 2) : null,
    countyCount: stScored.length,
  };
}

// --- C. Counties Dataset (~2,600+ counties with history + forecast + z-scores) ---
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
    for (const yr of HPI_YEARS_EXPORT) {
      if (hpiObj.series[yr]) hpiHist[yr] = round(hpiObj.series[yr], 1);
    }
  }

  const fc = forecastByFips[fips] ?? null;
  if (fc) countyWithForecast++;

  const h25 = hpiObj?.series?.[2025];
  const h20 = hpiObj?.series?.[2020];
  const h15 = hpiObj?.series?.[2015];
  const h00 = hpiObj?.series?.[2000];

  countiesOut[fips] = {
    f: fips,
    n: demo.name,
    s: st.abbr,
    sf: st.fips,
    pop: demo.pop[2024],
    pop10: demo.pop[2010] ?? null,
    // Residential land $/acre
    la12: res2012 ? Math.round(res2012) : null,
    la17: res2017 ? Math.round(res2017) : null,
    la22: res2022 ? Math.round(res2022) : null,
    la25: res2025 ? Math.round(res2025) : null,
    lot22: lotVal2022 ? Math.round(lotVal2022) : null,
    ls: landShare ? round(landShare * 100, 1) : null,
    // Historical annualized CAGRs (%)
    cagr5: h25 && h20 ? round(((h25 / h20) ** (1 / 5) - 1) * 100, 2) : null,
    cagr10: h25 && h15 ? round(((h25 / h15) ** (1 / 10) - 1) * 100, 2) : null,
    cagr25: h25 && h00 ? round(((h25 / h00) ** (1 / 25) - 1) * 100, 2) : null,
    hpi: hpiHist,
    // Forecast & factors
    fc: fc ? fc.excessCagr : null,
    fcR: fc ? fc.ridgeExcess : null,
    fcG: fc ? fc.gbdtExcess : null,
    pct: fc ? fc.percentile : null,
    mig: fc ? fc.domMigRate : null,
    pg3: fc ? fc.popGrowth3y : null,
    prm: fc ? fc.permitsPer1k : null,
    z: fc ? fc.z : null,
    drv: fc ? fc.topDrivers : null,
  };
}

// Top 25 predicted outperformers (pop >= 25,000 so results are meaningful investable markets)
const topPredictedCounties = Object.values(countiesOut)
  .filter((c) => c.fc !== null && c.pop >= 25000)
  .sort((a, b) => b.fc - a.fc)
  .slice(0, 30)
  .map((c) => ({
    fips: c.f,
    name: c.n,
    state: c.s,
    pop: c.pop,
    landPerAcre25: c.la25,
    landShare: c.ls,
    forecastExcessCagr: c.fc,
    percentile: c.pct,
    domMigRate: c.mig,
    popGrowth3y: c.pg3,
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
    architecture: '55% L2 Ridge Regression + 45% Gradient-Boosted Decision Trees (depth 2, 40 trees)',
    trainingObservations: fullTrain.length,
    scoredCounties: countyWithForecast,
    features: featureWeights,
    backtest: backtestSummary,
    topPredictedCounties,
  },
  sources: [
    { name: 'U.S. Census of Agriculture / Historical Statistics (1850-1945)', url: 'https://www.ers.usda.gov/topics/farm-economy/land-use-land-value-tenure/farmland-value' },
    { name: 'USDA ERS Selected Farm Real Estate Statistics (1950-1995)', url: 'https://www.ers.usda.gov/media/20811/selected-statistics-on-farm-real-estate-1950-95.xlsx' },
    { name: 'USDA NASS Land Values Annual Summary (1997-2026)', url: 'https://quickstats.nass.usda.gov/' },
    { name: 'FHFA Working Paper 19-01 Residential Land Prices v4.0 (June 2024)', url: 'https://www.fhfa.gov/research/papers/wp1901' },
    { name: 'AEI / Davis-Heathcote & Davis-Palumbo Historical Land Prices (1930-2018)', url: 'https://www.aei.org/historical-land-price-indicators/' },
    { name: 'FHFA Annual County House Price Index (1975-2025)', url: 'https://www.fhfa.gov/data/hpi/datasets' },
    { name: 'U.S. Census Population Estimates (PEP 2010-2024) & Building Permits Survey', url: 'https://www2.census.gov/programs-surveys/popest/' },
    { name: 'FRED CPI-U (1913-2026) & Minneapolis Fed Historical CPI (1850-1912)', url: 'https://fred.stlouisfed.org/series/CPIAUCNS' },
  ],
};

await fs.writeFile(path.join(OUT_DIR, 'national.json'), JSON.stringify(nationalPayload));
await fs.writeFile(path.join(OUT_DIR, 'states.json'), JSON.stringify(statesOut));
await fs.writeFile(path.join(OUT_DIR, 'counties.json'), JSON.stringify(countiesOut));

const sizes = await Promise.all(
  ['national.json', 'states.json', 'counties.json'].map(async (f) => {
    const st = await fs.stat(path.join(OUT_DIR, f));
    return `${f}: ${(st.size / 1024).toFixed(1)} KB`;
  })
);
console.log('\nExported static datasets to public/data/:', sizes.join(' | '));
console.log(`Total counties exported: ${Object.keys(countiesOut).length} (${countyWithForecast} with ML forecasts)`);
console.log('\nTop 10 Predicted Outperforming Counties (Pop >= 25k, 2025-2028):');
for (const c of topPredictedCounties.slice(0, 10)) {
  console.log(
    `  ${(c.name + ', ' + c.state).padEnd(32)} | +${c.forecastExcessCagr.toFixed(2)}%/yr vs avg | Mig: ${c.domMigRate >= 0 ? '+' : ''}${c.domMigRate}%/yr | Land: $${c.landPerAcre25?.toLocaleString() ?? 'N/A'}/ac`
  );
}
