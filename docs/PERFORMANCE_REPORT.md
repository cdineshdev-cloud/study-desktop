# Performance evidence and limits

Results below are synthetic isolated test-library measurements on desktop Linux CI; they are not physical Android/iPhone benchmarks. No personal data was used.

## Practical hard-to-compress workload

1,000 unique valid random RGB PNG files, each 996,272 bytes; 6,121 entries including 5,000 study cards, nested folders, concepts, diagrams and sticky notes. Raw canonical logical payload (media + UTF-8 JSON tables and attachment metadata) 998,838,210 bytes. Both versions produced the identical 996,518,720-byte `.sdesk` (SHA-256 `98a4bd0b357d254ec0367de283fc740bc632abbb61ac8ecba14e3d21c63541d9`), saving 0.2322% on deliberately incompressible already-compressed PNGs.

| Measurement | Prior | Optimized |
|---|---:|---:|
| Completed export | 16.56s | 13.44s |
| Full first usable restore | 33.51s | 15.73s |
| Integrity | exact | exact |

Actual optimized archive preparation/download offered 5.87s; browser download transfer another 7.57s. Direct native file writer avoids the temporary archive copy where available, but it has not been timed on physical hardware. On browsers without it, the recoverable OPFS download avoids a giant RAM buffer. Retaining old verified library uses additional storage and is intentional. The 10s target is not met for this stress test; 30s restore target is met on the measured CI runner. Different CPU instances were used; these are individual samples, not guaranteed latency or a controlled hardware speedup.

Evidence: [original run](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51090716810), [optimized run](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51096947550). All records, images, relationships, and usable restore verified; prior library retained. Chrome headless 161, 4 logical cores, approx 16.76 GB RAM in optimized run.

## Image ingestion research

Native libwebp lossless codec experiments: 24 representative synthetic screenshots and diagrams 1,233,502→406,418 bytes (67.05% smaller); 27 mixed PNG/JPEG originals 1,718,796→891,712 bytes (48.12% smaller) when keeping original JPEGs that were smaller than converted files. All decoded RGBA values exact; reencoding changes original file SHA. A six-PNG effort comparison chose method 1/quality 60, 302,575→101,798 bytes, median 252ms native CPU encode time (not physical phone or browser timing). These are small samples; no universal ratio. Smart WebP ingestion is verified separately via actual app worker and relevant browser tests, and never runs during backup export. See [image ingestion design](IMAGE_INGESTION.md).

## Scale adapter measurements

Isolated synthetic IndexedDB (not full app, no images) 10,000 and 100,000 records: existing full-map hydration 51.9ms/861.1ms; indexed first folder page 2.9ms/4.1ms; separate metadata projection first page after verified build 1.8ms/3.3ms; projection creation 2.60s/29.69s. The production UI still uses synchronous maps and cannot claim 10-million-record readiness. [10k run](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51096947932), [100k run](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51097395784). Million-record isolated guard and stepwise migration are under investigation.

## Cross browser

Full core Chromium browser regression and separate actual Firefox/WebKit engine smoke tests passed at development 2234153fb99c368e8d623c529686024c8fb78439. They include server-stopped cold starts and persistence; [cross-browser CI](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51095390183). Physical devices and installed mobile shells require device verification; browser emulation is not that test.

## Actual offline smart-ingestion smoke

At the representative [12-image browser test](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51098800607), production pinned WASM worker optimized eleven images and retained one JPEG. Media 1,618,376→993,994 bytes (38.58% saved); original logical data 1,650,013→archive 999,127 bytes (39.45% saved). Every source/stored decoded sample SHA and stored image hash after restore matched, as did all 79 entries/relationships. Worker processing 1.16s across twelve images, export 0.127s, first usable restore 1.368s. This is a small real Chromium synthetic test. Separate 1,000-image representative test is running and must not be inferred from this sample.

## Further verification

[One-million-record isolated adapter run](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51098234233) seeded exactly 1,000,000 records (135.321s), measured first/next native indexed pages at 5.5/4.8ms, deliberately skipped full synchronous map hydration on memory guard, then built an exact-count projection in 596.457s (combined estimated 1.031GB). Metadata open and first page 6.9ms, indexed folder pagination 7.9/8.0ms, first search page 27.6ms; target search scan took 2.088s. It is a **partial isolated adapter result**, not a 1M-record full desktop test, and 10M source data remains a long-term architecture goal. A full projection adds substantial time/storage at this scale.

[Actual smart 1,000-image representative run](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51099119199) selected 900 smaller lossless WebPs and retained 100 source JPEGs: original media 147,754,337→95,157,509 bytes (35.60% saving), export 1.683s; **Chromium renderer crashed during restore staging, so usable import and round-trip were not verified**. Both [diagnostic 12-image modes](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51100833357) passed, with separate continuous and cold-restart-after-ingestion measurements. Full diagnostic runs investigate this known limitation; do not equate small smoke successes with large restore readiness.

[Exact fixed Chromium regression](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51100209196) passed 29/29 automated suites, offline smart image pixel verification and both repeated attachments retained and restored. [Responsive browser matrix](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51100283099) passed all 14 widths from 320 to 2560, with keyboard/mouse/touch emulation, rich Unicode, Dock/window switching and flashcard controls. Physical device checks still outstanding.

The [latest raw PNG 1,000-image retest](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51102329465) on the prior production candidate measured export 10.43s and full usable import 8.67s; exactly the same original archive bytes and verified integrity. [250 representative images](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51102329345): original media 36.69 MB→23.67 MB, archive 23.74 MB, export 0.491s and usable restore 2.47s, exact 1,531 entries and all assets/relationships.

[Structural 1,000-image import diagnostics](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51102926014): 16-asset batch with 4 parallel readbacks and 8-asset batch with 4 parallel readbacks both reproduced renderer crashes during the first persisted digest readback group ending at asset 448, not during image decoding or relationship checks. The 4-asset batch, serial readback, direct single-chunk Blob configuration completed: original logical payload 150,319,947→95,404,530 bytes (36.53% reduction), export 1.712s, verified stage 5.390s, full usable restore 6.650s; exact 1,000 stored image hashes, 6,121 rows/relationships and prior library retained. A fixed production configuration has been incorporated without runtime test controls; exact final-source browser reruns are required before release. No guarantee about physical devices or other datasets.

## Normal application serial restore acceptance

The exact normal application source (not diagnostic import code) using the fixed serial/direct Blob policy passed both acceptance workloads on actual Chromium: [hard 1GB PNG run](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51104518617) export 10.788s, usable restore 9.155s, byte-identical archive and all records/relationships; [representative 1,000-image continuous run](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51104518202) original logical 150,319,947→95,404,530 bytes (36.5324% savings), export 1.780s, verified staging 4.956s, full usable restore 5.912s. All 1,000 stored image hashes, 6,121 entry fields/relationships and prior library retention passed. Both tested on disposable desktop Chromium profiles, not physical phones or universal guarantees. The 10s maximum for the deliberately incompressible 1GB fallback remains narrowly missed on the tested runner, largely due to the browser download transfer.

[Controlled renderer crash recovery](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51103792603) deliberately interrupted a 12-image synthetic import before activation; same browser profile reopened offline from the verified service worker, and unchanged active selection, 79 original entries and 12 stored image hashes were verified. The interrupted import was not falsely marked completed. This small controlled test is evidence of recovery behavior, not a guarantee against all device/storage failures.
