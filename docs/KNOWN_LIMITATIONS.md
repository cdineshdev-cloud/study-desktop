# Known limitations and verification gates
This is a development branch until the complete release gates pass. A passing build is not proof of production readiness.

- Real Chromium desktop and mobile-viewport emulation can prove browser workflows, not actual Android/iOS installed-PWA behavior or physical device speed.
- Global synchronous metadata/content maps remain necessary for parts of the existing UI, notwithstanding bounded Finder/deck rendering and startup batching. Million-record capacity is not guaranteed.
- Portable backups need browser support for a safe direct writer or OPFS file-backed download to handle large libraries. Keeping previous verified libraries and prepared downloads consumes device storage. Storage estimates are advisory, and quota/eviction can vary.
- New bounded raster uploads reuse an existing exact-content asset only when bytes, MIME and original filename all match; different filenames remain separate to preserve their semantics, and existing assets are not migrated. Full schema-engine migration and large editable paged navigation require further verification. Pixel-exact lossless image optimization can change source-file bytes and metadata; protected metadata-sensitive and unsupported images retain their original files. Existing media is not silently migrated.
- No universal 10-second export/30-second restore promise. The 1,000-image random-PNG desktop Chromium acceptance run retained exact archive bytes and all records: export 13.44s (10s target missed), usable restore 15.73s (30s target met). Direct-save and physical-device timing remain unverified.
- Local data remains tied to the host origin; never clear site data or uninstall as part of a host migration. Keep independent portable backups.
