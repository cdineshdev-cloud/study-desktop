# Known limitations and verification gates
This is a development branch until the complete release gates pass. A passing build is not proof of production readiness.

- Real Chromium desktop and mobile-viewport emulation can prove browser workflows, not actual Android/iOS installed-PWA behavior or physical device speed.
- Global synchronous metadata/content maps remain necessary for parts of the existing UI, notwithstanding bounded Finder/deck rendering and startup batching. Million-record capacity is not guaranteed.
- Portable backups need browser support for a safe direct writer or OPFS file-backed download to handle large libraries. Keeping previous verified libraries and prepared downloads consumes device storage. Storage estimates are advisory, and quota/eviction can vary.
- Exact deduplication of independent new attachment references and full schema-engine migration require further verification; originals are prioritized over lossy size reduction.
- No universal 10-second export/30-second restore promise. The practical 1,000-image acceptance benchmark and separate scale stress test require measured actual results.
- Local data remains tied to the host origin; never clear site data or uninstall as part of a host migration. Keep independent portable backups.
