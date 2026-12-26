# U.S. Land Atlas (1850–2028)

An open-data historical U.S. land price explorer and walk-forward backtested county appreciation model built for **100% static GitHub Pages** hosting.

## What's Inside

1. **Interactive U.S. County & State Map** (`3,144` counties, `51` states/DC):
   - **ML Forecast (2025–2028):** Predicted 3-year annualized excess appreciation vs. the U.S. median.
   - **Custom Factor Lab:** Live browser-side sliders across 8 open-data growth drivers (Domestic Migration, Population Growth, Supply Squeeze, Affordability Discount, Land Share Leverage, Momentum, Value Catch-Up, Regional Spillover).
   - **Residential Land Prices ($/acre & Land Share %):** Official FHFA Working Paper 19-01 panel (2012–2022, extended to 2025 via FHFA County HPI).
   - **77-Year Animated Farmland Map (1950–2026):** State-by-state USDA ERS + NASS farm real estate values per acre with play/pause timelapse.
2. **Deep History Explorer (1850–2026):**
   - 176-year U.S. Farmland value history (1850–2026) with Nominal vs. Real (CPI-adjusted 2025$) and Linear/Log toggles.
   - 95-year U.S. Residential Land value & Land Share history (1930–2025).
   - Multi-state farmland race (1950–2026) and 46 major U.S. metros comparison (1984–2018).
3. **County Outperformer Screener & Walk-Forward Backtest Audit:**
   - Filter/sort all 2,659 scored counties by state, population, $/acre, ML score, or custom slider score.
   - Full out-of-sample walk-forward backtest table across 5 non-overlapping 3-year horizons (`13,360` county-year predictions, `+3.16%/yr` top-vs-bottom decile spread, `69.2%` top-quartile hit rate).

## Quick Start

```bash
npm install
npm run pipeline   # Downloads all 14 official open datasets & runs ML backtest + forecast
npm run dev        # Launch local dev server
npm run build      # Build static site into dist/ for GitHub Pages
```

## Deploy to GitHub Pages

This repo includes `.github/workflows/deploy.yml` and pre-built static JSONs under `public/data/`.

1. Push this folder to a GitHub repository (default branch `main`).
2. In your GitHub repo, open **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. Every push to `main` automatically builds and publishes your interactive atlas to `https://<username>.github.io/<repo>/`.

## Official Open Data Sources (Zero API Keys Required)

- **U.S. Census of Agriculture / Historical Statistics (1850–1945)**
- **USDA ERS Selected Farm Real Estate Statistics (1950–1995)**
- **USDA NASS Land Values Annual Summary (1997–2026)**
- **FHFA Working Paper 19-01 Residential Land Prices v4.0 (June 2024)**
- **AEI / Davis–Heathcote & Davis–Palumbo Historical Land Prices (1930–2018)**
- **FHFA Annual County House Price Index (1975–2025)**
- **U.S. Census Population Estimates (PEP 2010–2024) & Building Permits Survey**
- **FRED CPI-U (1913–2026) & Minneapolis Fed Historical CPI (1850–1912)**
