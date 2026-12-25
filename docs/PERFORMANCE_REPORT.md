# Performance evidence and limits

Results below are synthetic isolated test-library measurements on desktop Linux CI; they are not physical Android/iPhone benchmarks. No personal data was used.

## Latest verified representative benchmarks (23 December 2026)

The normal application optimizes accepted images **on ingestion**, not on every backup. New standard images default to compressed WebP; HD is opt-in and may increase backup size. The portable filename extension is `.dc`; historical reports below use the earlier `.sdesk` name. Do not infer new-image behavior from historical experiments.

| Actual native Chromium workload | Original logical input | `.dc` archive | Reduction | Export | First usable verified import |
|---|---:|---:|---:|---:|---:|
| 3,200 unique images + 19,585 records | 1,031,605,751 B | 179,107,592 B | 82.638% | 4.649 s | 16.114 s |
| 10,000 study items (10,301 records) | 5,352,566 B | 259,428 B | 95.1532% | 0.319 s | 4.249 s |

The [exact 3,200-image full native run](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51283670943) verified every record field, all 3,200 stored image SHA-256 hashes and relationships, prior-library retention, and 331 independent image quality samples (7 exact decoded pixel, 320 protected-paper ink, 4 photo quality). Archive SHA-256 `bde2ac729fc4b35cdc0753d353526d34abd7965291889300709f4d5391107981`. The output is byte-identical to the [prior exact repeat](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51279664079). Input includes the original image uploads, not already compressed stored bytes; the stored logical input was 186,611,039 B, so archive-only savings are 4.0209%. Image ingestion was separately measured (1,170.545 s for 3,200 images on this runner). Observed import/activation long frames exceeded 50 ms (80.7 ms and 64.6 ms); no observed export long frame. The strict size and time gates passed for this corpus, but perfect responsiveness did not. Benchmark times vary with the device and I/O. The [text-only run](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51278132019) verified every field, including rich Tamil text, with no image media.

Already-compressed or high-entropy media and HD assets need not shrink by 82%. Do not re-compress images on backup or alter user data to produce a target ratio. The portable output roundtrip preserves the *stored* image bytes and rich content, not necessarily original upload bytes after explicitly approved lossy image conversion. Physical mobile devices, OS storage eviction, and 1 crore editable records remain unverified. The lower historical figures below are different datasets and versions, retained as historical evidence.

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

Final UI candidate (source development `d7dc5cb2f8d44946e1075de8d833c20f8e473cde`): [standard CI](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51106735674) 31/31 suites plus actual Chromium desktop/mobile-emulation and asymmetric landscape safe-area gate passed; exact same-name upload dedup preserved independent references and binary WebP. [Final 14-width matrix](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51106826884) and [actual Firefox/WebKit image and offline matrix](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51106826755) passed, including exact original retention when optimizer was deliberately unavailable. Latest [hard random PNG benchmark](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51106913512) again restored all record fields and 1,000 exact hashes and the same archive bytes: export14.44s, usable restore17.39s on Intel Xeon Platinum 8573C (runner differs from earlier samples). The fallback 10s export budget is not consistently achieved; integrity is prioritized, and direct file writing where supported avoids an additional browser copy. Real phone measurement remains required.

Final candidate representative 1,000-image continuous [acceptance run](https://github.com/cdineshdev-cloud/study-desktop/actions/runs/51106913514) PASS on actual Chromium, original logical150,319,947→95,404,530 bytes (36.5324% smaller), 900/1,000 images optimized and 100 safe originals retained. Export 1.760s, full usable import 5.877s. All 1,000 stored image hashes, 6,121 record fields/relationships, decoded sample equality and previous library retention passed. Earlier failure remains recorded; the production fixed serial/direct Blob policy passed independently without diagnostic overrides. Neither test represents physical-device performance; the full 1 crore editable desktop remains a long-term scaling target.

## Actual 5,100-note Spotlight benchmark (25 December 2026)

The opt-in [native benchmark](../tests/benchmark/search-worker-native.mjs) used the real Study Desktop build in a disposable local Chromium context: 5,100 synthetic Tamil/English notes plus two folders, 7,150,291 UTF-16 body units, mixed short/medium/long HTML, and a hidden (trashed-folder) record. An entity-containing subset deliberately exercises the optional body index's uncovered-record path. Synthetic IDB seeding (477.3 ms) is separate from the timings; no CRUD, image, personal-library or production-network performance is implied.

Exact tested shell: `study-desktop-shell-6f2ce1632bfe7e0a223e9a51`; SW SHA-256 `e3f84c011ab8e9d0960ce9171adaae0d906441bd1b8694314c3e9c26c0bcb9fe`. The original local JSON report SHA-256 is `9ecda1fa17c9e7371e81ef3f63d506b0b412f71c275b54df438821620550f1a5` (its local path fields are environment-specific).

| Actual UI measurement (five samples each) | Cold durable search, median / p95 | Naturally warm optional worker, median / p95 |
|---|---:|---:|
| First result | 147.1 / 150.0 ms | 37.9 / 40.5 ms |
| Complete six-result query | 675.5 / 774.0 ms | 37.9 / 40.5 ms |

Each cold sample reloaded offline and made 79 durable IDB key-page requests, with no body-worker query. The browser reported 8 GiB device memory and nine logical cores; the worker became available through the normal idle/capability gate, not a forced test flag. Its measured build took 1,019.2 ms after dispatch, with all 5,102 records, 6,356 posting buckets, an estimated 1,187,478 retained bytes and 51 uncovered rows. Each warm sample received 57–58 candidate IDs and performed zero durable key-page scans; all six expected result IDs matched and the hidden record remained excluded. The median complete time was 94.4% lower **between these two existing search paths on this fixture**, not a before/after code optimization or universal speed guarantee.

Other actual checks: the broad query returned a null worker candidate result and fell back to exactly 100+100 non-overlapping committed rows (141.7 ms first page); a two-character absent query bypassed the worker and scanned all pages (702.2 ms); a started durable search was superseded, then only the six new expected results appeared. There were no observed page errors or off-origin requests; the committed record count remained 5,102. Cold populated offline startup measured 979–1,071 ms (median 1,004.8 ms, including a 100 ms observation settle).

Renderer V8 used-heap samples were approximately 25.6–123.7 MB across cold reloads and 105.7–112.9 MB across warm queries. These are samples without forced garbage collection, not a leak diagnosis, process RSS, exact peak, or worker heap; retained worker bytes above are the app's estimate. No sampled Long Task exceeded 50 ms during measured query windows. With only five values, nearest-rank p95 is simply the observed maximum. This is one local Linux Chromium environment, not physical Android/iOS, other browsers or an application capacity guarantee.

Reproduce one size at a time from the repository root, with installed browser tooling and a disposable runner:

```sh
npm run build
STUDY_SEARCH_BENCH_ALLOW=YES \
STUDY_SEARCH_BENCH_ROWS=5100 \
STUDY_SEARCH_BENCH_REPORT=search-worker-5100.json \
STUDY_PLAYWRIGHT_MODULE="$PWD/qa/browser/node_modules/playwright" \
node tests/benchmark/search-worker-native.mjs dist
```

The launch guard requires at least 3 GiB available RAM for 5,100 notes, 5 GiB for 10,000, 1.5 GiB free temporary space, 96 MiB free origin quota, and bounded synthetic seeding/runtime checks. Use only an isolated profile; do not run simultaneous heavy jobs. The optional 10,000-note run and a separate 100-image backup run were deferred under the available-resource guards. They are not part of this result, and no default heavyweight CI step is required.

### Future full-map hypothesis (not implemented or measured)

Production startup still hydrates every canonical entry into synchronous maps in batches of 128 rows (see `hydratePages` and `initialize` in `src/storage/store.ts`). The worker accelerates selective body queries but does not remove that resident map. An inexpensive next experiment is to hold record count constant while varying rich-text body size, initially at 1,000 notes and then the guarded 5,100 size; separately measure cold offline readiness, renderer heap/backing-storage samples, long tasks, and exact existing editor/relationship/search behavior. A fixed row-count fetch can deserialize a larger batch when bodies are large. Compare its actual transient allocation and latency against a conservative adaptive/chunked entry-read prototype in isolation, retaining identical canonical rows and safety fences. A smaller batch may trade memory for more IndexedDB round trips; an individual oversized record remains a distinct constraint. Do not change persisted schema, create an unapproved derived store, or claim bounded total resident memory while all full rows remain in the maps. Evidence is required before any architectural migration.
