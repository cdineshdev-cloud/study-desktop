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
