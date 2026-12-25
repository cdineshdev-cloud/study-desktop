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

## Actual 1,000-entry cold hydration body-size study (25 December 2026)

The [opt-in native benchmark](../tests/benchmark/hydration-body-native.mjs) isolates body size at a fixed 1,000 committed entries: 993 generated Tamil/English rich-text notes and seven support records (nested folders, two Notes files, a linked Sticky, and a trashed branch). IDs, ordering, hierarchy and note-link fields are identical across body classes; only note HTML length varies. Each completed class used five cold document reloads with the verified service-worker shell already prepared, then a separate read-instrumented reload. Synthetic seeding and per-row digest checks are measured separately and bypass CRUD.

Exact tested SW SHA-256: `e88167b00ee55839fbb0d33304c673256b8482e045cb57bd1ecfcadaf6467fa5`. Local Chromium 158.0.8127.0 (nine logical cores, reported 8 GiB device memory); no real learning data, images, physical devices or production-network measurements.

| Completed class | Short, 512 UTF-16 units/note | Medium, 8,192 UTF-16 units/note |
|---|---:|---:|
| Total note body units | 508,416 | 8,134,656 |
| Document desktop-ready median / p95 | 242.1 / 261.5 ms | 406.1 / 489.7 ms |
| Observed desktop + offline-shell ready median / p95 | 300.47 / 388.09 ms | 496.08 / 953.13 ms |
| Native entry-table getAll calls (separate probe) | 8 | 8 |
| Largest observed read batch, all string fields (UTF-16 units) | 69,505 | 1,052,545 |
| Maximum sampled renderer V8 used bytes across reloads | 31,181,244 | 103,662,236 |
| Maximum sampled renderer backing-storage bytes | 2,961,305 | 7,632,853 |
| Sampled Long Tasks | 0 | 0 |

Both classes verified all 1,000 committed fields before and after (canonical digest), independent relationship digest, exact six body result IDs with the hidden record excluded, title search, nested manual order, saved note and linked Sticky rendering. No page errors or off-origin requests. Synthetic seeding plus expected digests took 174.6 ms / 353.3 ms respectively, excluded from readiness timings. The common relationship digest was `eca84b03178e9f335e26e4adc5b6990b684f747b605b05d09a27570e9bad5754`.

| Completed class | Canonical digest, identical before/after | Original JSON report SHA-256 |
|---|---|---|
| Short | `bc75ffb9d0d1e70543e22c473c2f5b26285816add098700ad2d935150d60d4de` | `91cb77cd7755abfa6ddc25cd1cd9a41a1a91125c9d704f7ece012b1c2ed7a249` |
| Medium | `e9c027dfd5e78fb51286e9e2de4f291990f83d7c01fd2d61ea6285dcecd2d355` | `37c9e8623e02447e290383e9613facb4f266c7f502fa76b42b5445b4b2719e97` |

**Guarded rich class (not a completed benchmark or included in the comparison):** 32,768 units/note, 32,538,624 total body units. The expected and initial canonical digest `0db141dc61c7ab6939e8d4e6db97f49095b853f4dd221ca31ee2350e04e56d57` and the common relationship digest matched. Five primary cold observations completed, but the optional 500 ms safety monitor closed only the disposable browser at 2,518.86 MiB available RAM, below the 2,560 MiB floor, before the separate native read probe, final UI or final integrity check. Partial observations included seven Long Tasks (maximum 75 ms) and sampled renderer used heap up to 348,324,060 B. Do not infer final data verification, a full rich acceptance result, or a memory leak. Original partial report SHA-256: `e782e3318f433af84cc57e64fd52919a73911f924e0874bc47e7e02dc597941d`. No retry was forced.

The five-sample nearest-rank p95 is the observed maximum. Heap/backing-storage samples are not exact peaks, process RSS, worker heap, or proof of retained/leaked allocations; repeated reloads can leave garbage collection deferred. String-unit counts are not exact native allocation sizes. Read-response size measurement is isolated from the primary timing samples. Compare only identical hosts/browser conditions and report actual variability, not universal latency or app capacity.

Reproduce one class at a time after building, with browser tooling installed and an isolated runner:

```sh
npm run build
STUDY_HYDRATION_BENCH_ALLOW=YES \
STUDY_HYDRATION_BODY=short \
STUDY_HYDRATION_MONITOR=YES \
STUDY_HYDRATION_REPORT=hydration-short.json \
STUDY_PLAYWRIGHT_MODULE="$PWD/qa/browser/node_modules/playwright" \
node tests/benchmark/hydration-body-native.mjs dist
```

Use `medium` or `rich` only in separate runs when resources allow. Initial guard: 3,072 MiB RAM, 1,536 MiB temporary space, 128 MiB free origin quota; runtime phase floor: 2,560 MiB. Optional continuous monitor checks that floor every 500 ms. Bounded seed/digest work and disposable browser cleanup remain mandatory. Short/medium used the phase checks; rich additionally enabled continuous monitoring. No default heavyweight CI step, 10k-rich extrapolation, 100-image rerun, or changed backup/storage contract.

### Next optimization priorities (hypotheses only)

1. **Isolate fresh-process resident footprint first.** `initialize` and `hydratePages` in `src/storage/store.ts` retain every canonical entry in `items` and preserve the group/title/sticky indexes for synchronous UI lookup. The fixed 128-row pages avoid a second whole-library array, but startup read batches grew from 69,505 to over 1 million string units with larger HTML. A separate fresh-browser-process restart per sample (using an isolated synthetic persistent profile) would distinguish resident cost from delayed GC across document reloads. Start with the complete short/medium classes under the guard.
2. **Measure a conservative entry-read batch hypothesis only next.** If the fresh-process evidence supports a transient read bottleneck, compare the existing 128-row path with smaller/adaptive entry pages in an isolated prototype. Preserve complete row objects, ID-key traversal, all indexes, selection fence, initial editor and relationship behavior; keep progress/positions and schema unchanged. Record actual native read counts, memory samples and readiness/long-task tradeoffs. More transactions can slow startup, a large individual row cannot be strictly byte-bounded using historical batch estimates, and the resident full map remains. No adaptive production implementation is part of this study.
3. **Do not remove durable search verification to save a read.** The cold committed pager reads keys then bounded canonical rows from IndexedDB and rechecks active selection/revision; selected worker candidates are likewise re-read and matched. Those are deliberate correctness fences. Reusing a map-only view or assuming a title/body hash without measured durable equivalence would risk stale results. If profiling later identifies repeated text normalization rather than allocation as the hotspot, investigate a bounded field-equality-verified cache only as a separate hypothesis. The already measured selective worker acceleration is the safer current path for eligible libraries; larger full-map/metadata-only architectures require their own staged compatibility work.

### 25 December: current candidate portable backup sanity check

The exact candidate with worker `e88167b00ee55839fbb0d33304c673256b8482e045cb57bd1ecfcadaf6467fa5` completed the existing opt-in mixed-WebP fixture with 30 synthetic PNG/JPEG input images, five cards per image (desktop Chromium, fresh disposable profile; source generation and ingestion are separately measured). All 30 input images accepted; original logical bytes 9,601,062, downloaded .dc archive 1,649,262 bytes (82.8221% original-input-to-archive reduction, including image normalization; already-stored raw baseline-to-archive reduction only 3.9219%). Stored media 1,639,440 bytes from 9,523,950 source media bytes. Archive SHA-256 `7cef65332a7c3c74487f614dae65a748f173f4db8fd798e69f55b801f0f90827`. Observed export from click to download 256.33 ms, verified stage plus first usable restored note/image 1,310.73 ms; one run only, not a hardware-independent speed/ratio or large-library capacity guarantee. Every stored image hash, record field and relationship matched; previous library retained, first restored note/image usable, and 14 independent original/stored sample checks passed (7 exact lossless RGBA, 3 paper protected pixels, 4 photo-quality checks). Original file bytes are not claimed identical after permitted normalization. Report SHA-256 `c7afaca7605d064b32b7bd5c4cc2fd7119b9ea1dcbc65f449c0503c27cb48a7d`. The existing .dc codec/schema/serialization contract was not changed. No 100/3200-image stress run undertaken on this resource-limited host.

### Fresh-process medium-body control (25 December)

The exact same 1,000-row medium fixture (8,134,656 HTML UTF16 units, unchanged canonical and relationship hashes) was measured with three independent persistent-profile browser process restarts after the source was physically stopped, plus a separate instrumented restart. Each process/context closed before the next; the disposable profile was removed and all 1,000 final fields/relationships, six body IDs, title result, linked ink and nested order checks matched. Median document-to-desktop 425.5 ms (maximum 494.1), observed navigation-to-both-ready 507.55 ms (maximum 565.93), launch/setup 75.59 ms (maximum 82.51), full launch-to-ready 585.28 ms (maximum 642.78). The same eight native getAll batches and maximum 1,052,545 string units per batch were observed. Sampled renderer V8 used peaks 22,253,292 / 22,252,636 / 22,401,912 bytes, backing maximum 871,121 bytes, no observed Long Tasks. These are samples, not process RSS, forced GC or leak diagnostics. Previous repeated-document-reload medium observations peaked at 103,662,236 bytes; fresh-process data shows why those observations should not be equated to stable resident memory. It does not establish the cause or show any optimization. Report SHA-256 `b9f17eca60281b5c9bdace977ba4d24bb6ad308c832d329690a9ee1b3710aba8`. The opt-in benchmark's fresh method is medium-only; use its documented environment flags. Continuous 500 ms host guard and 3 GiB per launch were enforced; rich-body guarded run was not repeated.

No hydration batch-size change is justified by this evidence. A future controlled alternating A/B experiment could compare current128 vs entry-only64 while retaining full maps/order/identity and leaving progress/position paths unchanged. Halving entries per read predicts twice as many native reads, not guaranteed responsiveness or lower retained memory; proceed only if independent fresh profiling identifies a meaningful problem and all durable search, linked content, draft and schema invariants remain exact.

### Native bilingual Notes Book export responsiveness (25 December 2026)
A disposable Chromium fixture created 8 synthetic saved notes of 65,531 UTF-16 units each (524,248 units total). The source server was physically stopped after verified shell setup; a real All Notes Book HTML download was triggered, then the actual downloaded document was opened offline. Before and after, all eight body digests, titles, order and TOC matched, and the saved fixture was unchanged. Both output files were byte-identical, 1,192,814 bytes (same SHA-256). No actual personal data or outside requests.

The previous renderer batches up to 50 serialized sections between task yields. On this same fixture, one observed overlapping click-to-anchor Long Task was 131 ms and maximum sampled heartbeat gap 135.6 ms. A bounded elapsed-time check (8 ms between sections, or the existing 50-row bound) followed by a cooperative task yield and rechecking the current snapshot/cancellation produced no reported Long Tasks in the corresponding sample, with maximum heartbeat gap 68.7 ms (about 49% lower). Total click-to-anchor rose 204.5→291.1 ms and click-to-file 266.8→380.7 ms. This is an observed responsiveness trade-off rather than a throughput improvement; one run each, not a universal speed claim or a causal attribution of the entire measured blocked interval to one function. A single very large text node remains synchronous and was not tested in this browser run. Cancellation availability was not asserted. No backup or storage changes.

Reproduce only in a disposable test context using the opt-in benchmark script tests/benchmark/html-export-responsiveness-native.mjs with STUDY_HTML_RESP_ALLOW=YES and STUDY_HTML_RESP_CASE=book and sufficient memory/disk. The script refuses unsafe loads, reports actual phases, and compares downloaded visible text/order/hash and preserved data. The optional single-node or cancellation case is a distinct test, not part of the result above.
