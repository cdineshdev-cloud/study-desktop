# Portable backup integration — verification and recovery

## User workflow

Backups & storage now includes Export .dc and Import .dc / .sdesk, alongside the
existing JSON / Parquet backup formats.

The primary file is a versioned, single-file stream with original stored binary
attachments, strict current-schema records, bounded independent Zstandard/raw
frames, manifest counts, per-frame SHA-256 and a chained transcript footer.
Import never modifies the current library while parsing, decompressing, or
validating. A complete verified local library is staged and shown to the user;
only typing **REPLACE** exactly and selecting the replacement action can turn it
into the active workspace.

On browsers with the File System Access save picker, the user chooses a single
file and writes go directly into its writable stream. The writer closes only on
successful export; cancellation/error aborts it. Other browsers first try bounded temporary OPFS file writing (main-thread writable or dedicated sync-access worker), with a retained ready marker and explicit file download/cleanup. Only browsers without either supported file-writing path use the explicitly limited 64 MiB memory fallback. The UI refuses larger memory-only exports rather than buffering unlimited data or silently truncating. See OPFS_DOWNLOAD_FALLBACK.md. Browser writer support, storage capacity and physically measured timings remain platform/device dependent.

Worker-based ZSTD compression and decompression are preferred; the worker and
lazy WASM package are local build assets. If worker startup is unsupported,
bounded per-frame main-thread compatibility is available with explicit progress
state. This is **not** a guarantee that a slow device will meet the 10/30-second
targets. Export reads a frozen committed workspace; pending/failed editor or
attachment writes prevent the operation. No full-database JS snapshot or Base64
media string is constructed.

## Atomic activation and retained recovery

The original default IndexedDB database remains `study-desktop`. A portable
import creates a fresh random `study-desktop-library-<UUID>` database with
the same content stores and indexes as the application (Dexie version 1/native
version 10), plus private staging metadata. Strict insert, frame/schema checks,
record readback, binary chunk hash readback, relationship validation, safe HTML
policy, and raster MIME signature checks all complete before its marker is sealed.
Temporary validation indexes are emptied at seal; only the activation marker is
retained.

While the existing origin's exclusive app writer lock is held, the confirmed
replacement checks the sealed marker and existing schema again. The new database
is retained before committing a single small localStorage selection value
(`study.desktop.active-library.v1`); this pointer is the atomic commit point.
All writers check the currently selected pointer and stale pages cannot continue
writing silently after the selection changes. The old DB is never cleared or
overwritten by this portable selection operation. If the pointer write fails,
the previous pointer and both verified databases remain available for retry or
explicit recovery. If execution stops after pointer commit, the next launch
opens the complete new database. A missing or malformed selected database is an
error, not a reason to silently create an empty replacement.

"Retained libraries" allows an explicit switch back to a verified original or
previously imported database. Startup recovery can discover strict app-specific
verified names, including a fully verified import left after an interrupted
pointer commit, where the browser supports IndexedDB database enumeration.
Selection does not erase the formerly active library. Retaining previous
libraries consumes storage; this integration introduces no automatic deletion of
verified libraries. Browser/version limitations and a storage quota warning remain
important. The old-origin user's data is still origin-local; moving a website
to a different hostname requires explicit backup and import, not a pointer
transfer. Older versions of the app do not know this selection format and should
not be used to edit the same origin after a portable replacement.

JSON/Parquet functions still read/write the selected current library. Their legacy
explicit replace/clear semantics remain transaction-based for that library;
the portable activation marker and other retained libraries aren't deleted by
those operations. Merge semantics are not implemented; the portable import UI
only offers explicit replacement by switching to the verified staged library.

## Scope and remaining gates

- Archive code does not encrypt/sign backups; checksums demonstrate integrity,
  not authorship or trust.
- Imported images are preserved byte-for-byte as currently stored, and supported
  inline raster MIME signatures are checked. A valid archive could still contain
  damaged source media; the codec does not promise to repair preexisting image
  corruption or decode every image. The editor's safe renderer remains separate.
- Default single-asset staging limit is 50 MiB matching the app's current
  attachment-entry limit; the archive safety limits are documented in
  BACKUP_FORMAT.md.
- Quota preflight estimates available bytes versus media size; actual browser
  metadata/DB/index/retention overhead can increase required storage. Quota
  failure does not clear the selected library.
- If browser storage is evicted externally, neither an IndexedDB pointer nor a
  retained library is a substitute for the user's downloaded backup.
- Actual browser/worker execution, physical Android/iOS cold launch and large
  representative-device backup throughput remain release gates. Fake IndexedDB
  and a successful production bundle are not physical-browser performance proof.
