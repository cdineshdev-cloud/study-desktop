# Verification
Run npm ci, npm ci --prefix qa, npm run build, npm test, and node scripts/verify-pages.mjs. Tests exercise actual React entry points with synthetic fixture data and fake IndexedDB; local results are not the same as actual browser storage.

GitHub Actions also installs the lockfile-pinned Playwright browser test tool in a separate QA package and runs desktop/mobile Chromium with disposable browser profiles and a loopback /study-desktop/ deployment. Browser tests include local data, native mouse/touch interactions, offline server-stopped restart, and backup/recovery when supported by the candidate. All synthetic fixtures and browser profiles are kept separate from personal data. Production jobs run only on verified main revisions; development verification never publishes a site.

The manual practical browser benchmark is opt-in (small smoke or 1,000-image data set). It records actual hardware/runtime, data sizes, exact integrity checks, export time, staged import and full usable restoration. It is not a substitute for physical phone measurements.
