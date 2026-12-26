import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const RAW_DIR = path.resolve('data/raw');
const force = process.argv.includes('--force');

const SOURCES = [
  {
    id: 'fhfa_land_prices',
    file: 'fhfa_land_prices_2024.xlsx',
    url: 'https://www.fhfa.gov/document/land-prices_2024_20_june.xlsx',
    label: 'FHFA WP 19-01 Residential Land Prices (2012-2022, Nation/States/Counties/ZIPs)',
  },
  {
    id: 'fhfa_hpi_county',
    file: 'fhfa_hpi_county.xlsx',
    url: 'https://www.fhfa.gov/hpi/download/annual/hpi_at_county.xlsx',
    label: 'FHFA Annual County House Price Index (1975-2025)',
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
    id: 'usda_ers_cash_rents_hist',
    file: 'usda_ers_cash_rents_1960_96.xlsx',
    url: 'https://www.ers.usda.gov/media/20812/average-gross-cash-rents-and-percentage-of-rent-to-land-value-1960-96.xlsx',
    label: 'USDA ERS Cash Rents & Rent-to-Value Ratio by State (1960-1996)',
  },
  {
    id: 'usda_nass_1997_present',
    file: 'usda_nass_farmland_1997.csv',
    url: 'https://raw.githubusercontent.com/datasets/us-farmland-values/main/data/farmland-values.csv',
    label: 'USDA NASS Farmland Values by State (1997-2026)',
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
    id: 'census_county_adj',
    file: 'county_adjacency2024.txt',
    url: 'https://www2.census.gov/geo/docs/reference/county_adjacency/county_adjacency2024.txt',
    label: 'US Census County Adjacency Graph (2024)',
  },
  {
    id: 'census_zcta_county',
    file: 'zcta20_county20_natl.txt',
    url: 'https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_county20_natl.txt',
    label: 'US Census 2020 ZCTA-to-County Relationship Crosswalk',
  },
  {
    id: 'census_saipe_2015',
    file: 'saipe_2015.xls',
    url: 'https://www2.census.gov/programs-surveys/saipe/datasets/2015/2015-state-and-county/est15all.xls',
    label: 'US Census SAIPE County Median Income (2015)',
  },
  {
    id: 'census_saipe_2019',
    file: 'saipe_2019.xls',
    url: 'https://www2.census.gov/programs-surveys/saipe/datasets/2019/2019-state-and-county/est19all.xls',
    label: 'US Census SAIPE County Median Income (2019)',
  },
  {
    id: 'census_saipe_2023',
    file: 'saipe_2023.xls',
    url: 'https://www2.census.gov/programs-surveys/saipe/datasets/2023/2023-state-and-county/est23all.xls',
    label: 'US Census SAIPE County Median Income (2023)',
  },
  {
    id: 'fema_nri_counties',
    file: 'fema_nri_counties.zip',
    url: 'https://www.fema.gov/about/reports-and-data/openfema/nri/v120/NRI_Table_Counties.zip',
    label: 'FEMA National Risk Index — County Hazard & Climate Exposure (v1.20)',
    unzipTo: 'fema_nri',
  },
  {
    id: 'usda_state_cash_rents',
    file: 'usda_county_cash_rents.csv',
    url: 'https://www.landleaserates.com/api/v1/agricultural-state-rates.csv',
    label: 'USDA NASS State Cash Rents (2019-2026)',
  },
  {
    id: 'usda_county_cash_rents',
    file: 'usda_county_cash_rents_2019_2026.csv',
    url: 'https://www.landleaserates.com/api/v1/agricultural-rates.csv?scope=national&from_year=2019&to_year=2026',
    label: 'USDA NASS County Cash Rents (2019-2026)',
  },
  {
    id: 'fred_cpi',
    file: 'fred_cpiaucns.csv',
    url: 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCNS',
    label: 'FRED CPI-U All Urban Consumers (1913-2026)',
  },
];

await fs.mkdir(RAW_DIR, { recursive: true });

console.log(`Fetching ${SOURCES.length} official open datasets into ${RAW_DIR}...\n`);

const results = await Promise.all(
  SOURCES.map(async (src) => {
    const dest = path.join(RAW_DIR, src.file);
    try {
      let bytes = 0;
      const existing = !force ? await fs.stat(dest).catch(() => null) : null;
      if (existing && existing.size > 100) {
        bytes = existing.size;
        console.log(`[cached] ${src.file} (${(bytes / 1024).toFixed(1)} KB)`);
      } else {
        const res = await fetch(src.url, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; USLandAtlas/2.0)' },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        await fs.writeFile(dest, buf);
        bytes = buf.length;
        console.log(`[ok]     ${src.file} (${(bytes / 1024).toFixed(1)} KB) - ${src.label}`);
      }
      if (src.unzipTo) {
        const outSub = path.join(RAW_DIR, src.unzipTo);
        const hasExtracted = await fs.readdir(outSub).then((a) => a.length > 0).catch(() => false);
        if (!hasExtracted || force) {
          await fs.mkdir(outSub, { recursive: true });
          execFileSync('powershell.exe', [
            '-NoProfile',
            '-Command',
            `Expand-Archive -Force -Path '${dest}' -DestinationPath '${outSub}'`,
          ]);
          console.log(`[unzip]  ${src.file} -> data/raw/${src.unzipTo}/`);
        }
      }
      return { ...src, ok: true, bytes };
    } catch (err) {
      console.error(`[FAIL]   ${src.file} - ${err.message}`);
      return { ...src, ok: false, error: err.message };
    }
  })
);

const failed = results.filter((r) => !r.ok);
console.log(`\nDone: ${results.length - failed.length}/${results.length} succeeded.`);
if (failed.length > 0) process.exitCode = 1;
