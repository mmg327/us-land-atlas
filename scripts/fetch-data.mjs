import fs from 'node:fs/promises';
import path from 'node:path';

const RAW_DIR = path.resolve('data/raw');
const force = process.argv.includes('--force');

const SOURCES = [
  {
    id: 'fhfa_land_prices',
    file: 'fhfa_land_prices_2024.xlsx',
    url: 'https://www.fhfa.gov/document/land-prices_2024_20_june.xlsx',
    label: 'FHFA WP 19-01 Residential Land Prices (2012-2023+)',
  },
  {
    id: 'fhfa_hpi_county',
    file: 'fhfa_hpi_county.xlsx',
    url: 'https://www.fhfa.gov/hpi/download/annual/hpi_at_county.xlsx',
    label: 'FHFA Annual County House Price Index (1975-present)',
  },
  {
    id: 'aei_land_history',
    file: 'aei_land_history_1930.xlsx',
    url: 'https://www.aei.org/wp-content/uploads/2018/10/LANDDATA_HISTORY.xlsx',
    label: 'AEI / Davis-Heathcote Historical US Land Prices (1930-2000)',
  },
  {
    id: 'aei_land_national',
    file: 'aei_land_national.xlsx',
    url: 'https://www.aei.org/wp-content/uploads/2018/10/LANDDATA_FHFA.NATIONAL.2018Q2.xlsx',
    label: 'AEI / Davis-Heathcote National Land Prices (1975-2018)',
  },
  {
    id: 'aei_land_msa',
    file: 'aei_land_msa.xlsx',
    url: 'https://www.aei.org/wp-content/uploads/2018/10/LANDDATA.MSA_.2018Q2.xlsx',
    label: 'AEI / Davis-Palumbo 46 Metro Land Prices (1984-2018)',
  },
  {
    id: 'usda_ers_1950_95',
    file: 'usda_ers_farm_1950_95.xlsx',
    url: 'https://www.ers.usda.gov/media/20811/selected-statistics-on-farm-real-estate-1950-95.xlsx',
    label: 'USDA ERS Farm Real Estate Values by State (1950-1995)',
  },
  {
    id: 'usda_nass_1997_present',
    file: 'usda_nass_farmland_1997.csv',
    url: 'https://raw.githubusercontent.com/datasets/us-farmland-values/main/data/farmland-values.csv',
    label: 'USDA NASS Farmland Values by State (1997-present)',
  },
  {
    id: 'census_pop_2024',
    file: 'co-est2024-alldata.csv',
    url: 'https://www2.census.gov/programs-surveys/popest/datasets/2020-2024/counties/totals/co-est2024-alldata.csv',
    label: 'US Census County Population & Migration (2020-2024)',
  },
  {
    id: 'census_pop_2020',
    file: 'co-est2020-alldata.csv',
    url: 'https://www2.census.gov/programs-surveys/popest/datasets/2010-2020/counties/totals/co-est2020-alldata.csv',
    label: 'US Census County Population & Migration (2010-2020)',
  },
  {
    id: 'census_bps_2019',
    file: 'bps_co2019a.txt',
    url: 'https://www2.census.gov/econ/bps/County/co2019a.txt',
    label: 'US Census Building Permits by County (2019)',
  },
  {
    id: 'census_bps_2021',
    file: 'bps_co2021a.txt',
    url: 'https://www2.census.gov/econ/bps/County/co2021a.txt',
    label: 'US Census Building Permits by County (2021)',
  },
  {
    id: 'census_bps_2023',
    file: 'bps_co2023a.txt',
    url: 'https://www2.census.gov/econ/bps/County/co2023a.txt',
    label: 'US Census Building Permits by County (2023)',
  },
  {
    id: 'census_bps_2024',
    file: 'bps_co2024a.txt',
    url: 'https://www2.census.gov/econ/bps/County/co2024a.txt',
    label: 'US Census Building Permits by County (2024)',
  },
  {
    id: 'fred_cpi',
    file: 'fred_cpiaucns.csv',
    url: 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCNS',
    label: 'FRED CPI-U All Urban Consumers (1913-present)',
  },
];

await fs.mkdir(RAW_DIR, { recursive: true });

console.log(`Fetching ${SOURCES.length} official open datasets into ${RAW_DIR}...\n`);

const results = await Promise.all(
  SOURCES.map(async (src) => {
    const dest = path.join(RAW_DIR, src.file);
    try {
      if (!force) {
        const stat = await fs.stat(dest).catch(() => null);
        if (stat && stat.size > 100) {
          console.log(`[cached] ${src.file} (${(stat.size / 1024).toFixed(1)} KB)`);
          return { ...src, ok: true, bytes: stat.size };
        }
      }
      const res = await fetch(src.url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; USLandAtlas/1.0)' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      await fs.writeFile(dest, buf);
      console.log(`[ok]     ${src.file} (${(buf.length / 1024).toFixed(1)} KB) - ${src.label}`);
      return { ...src, ok: true, bytes: buf.length };
    } catch (err) {
      console.error(`[FAIL]   ${src.file} - ${err.message}`);
      return { ...src, ok: false, error: err.message };
    }
  })
);

const failed = results.filter((r) => !r.ok);
console.log(`\nDone: ${results.length - failed.length}/${results.length} succeeded.`);
if (failed.length > 0) process.exitCode = 1;
