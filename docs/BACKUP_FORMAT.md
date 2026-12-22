# Study Desktop .dc portable binary format (legacy .sdesk) — v1

New files use the .dc extension; .sdesk imports remain compatible. The v1 binary signature and format below are unchanged.

This is a **candidate**, not the published Study Desktop format. It must pass actual
browser, end-to-end activation and compatibility gates before becoming the primary
backup. Legacy JSON and Parquet remain untouched. Compatibility of future published
versions should be implemented through migration adapters, never by silently deleting
unknown fields.

## Wire format

All fixed-width integers are unsigned big-endian (Zstandard payloads themselves use
the standard Zstandard byte format). Text frames are strict UTF-8 JSON; no base64.
The app schema remains the V2 store's logical tables and names.

Header (16 bytes):
- 8-byte ASCII magic `SDESK01\n` (final character is an actual LF).
- u32 container version, currently 1.
- u32 manifest length, 1–65,536.
- Then manifest bytes and 32-byte SHA-256 of those exact bytes.

Manifest fields: `schema:"study-desktop-v2"`, `counts` for entries/progress/history/
positions/preferences/assets, and `mediaBytes` (sum of original asset bytes).
Counts are validated, with exactly one preference row, up to 10,000,000 entries and
30,000,000 for other tables, and a configurable total raw/asset safety cap
(default 32 GiB, not a device storage guarantee). Manifest contains no private
content beyond counts/sizes. A caller may estimate required storage before staging.
Metadata raw byte total is checked while decoding, not predeclared.

Each frame begins with a 48-byte header:
- offset 0: kind — 1 record batch, 2 asset metadata, 3 asset payload, 255 footer.
- offset 1: codec — 0 uncompressed, 1 Zstandard.
- offset 2: logical table index for record batch (0 entries, 1 progress, 2 history,
  3 positions, 4 preferences); all other frame kinds use 0.
- offset 3: reserved, must be 0.
- offset 4: u32 sequence number, 0-based, no gaps; footer seq=preceding frame count.
- offset 8: u32 decoded size (1–4 MiB).
- offset 12: u32 stored size (bounded <=4 MiB+64 KiB).
- offset 16: 32-byte SHA-256 of decoded frame data.

Payload immediately follows header. Record batches are JSON arrays of 1–4096
current-schema records, maximum 4 MiB UTF-8. Tables appear in increasing table order;
each table's primary keys must be strictly ascending ASCII IDs. Unknown or invalid
fields are rejected; this avoids silently discarding fields if a later schema is used.

After all record batches come asset groups in increasing ID order. An asset group
has one JSON descriptor `{id,name,mime,size}` then enough binary payload chunks to
cover exactly `size` bytes; every chunk is 4 MiB except the last. Zero-byte files
have no payload. Distinct IDs whose bytes happen to match remain distinct IDs in
this v1 format so references and filenames are exactly retained. No recompression
of JPEG/PNG/WebP/GIF/AVIF/HEIF, audio, video, or other already-compressed media;
metadata and eligible binary data may use independent level-1/3 ZSTD frames only
if saving more than 16 bytes. Raw fallback is explicit per frame. Whole-file
content deduplication and whole-asset streaming digests beyond single chunks are
future storage enhancements; **per-frame SHA-256 preserves exact asset bytes now**.

Transcript starts as SHA256(fixedHeader || manifestHash), then for each non-footer
frame becomes SHA256(previousTranscript || exact48ByteFrameHeader). The frame
header contains the SHA256 of decoded payload, sequence, kind, codec, table and
sizes. Footer is a raw canonical JSON object containing the pre-footer frame count,
decoded raw byte total, archive byte position before footer, observed per-table
counts, media bytes and transcript hex digest. Its own decoded bytes are hashed
in the footer header. Import requires exact footer equality and EOF. This detects
truncation, reordering or corruption; archives are **not signed**, encrypted, or
trusted merely because a checksum is valid. Recomputed malicious archives still
require full schema, relationship, rendering and resource-limit validation.

## Codec safety

Only one standard ZSTD frame with an explicit content size matching the bounded
decoded length is accepted. No dictionaries, skippable frames, unknown-size
frames, concatenated frames, excessive window, oversized/reserved blocks or
trailing frame bytes. Preflight validates the frame structure before calling the
real codec. `@hpcc-js/wasm-zstd` 1.19.1 (actual tested ZSTD 1.5.7) known-size decode
then allocates a bounded output buffer. Passing an alternate codec is an explicit
trusted dependency decision: it must enforce the same bounded single-frame decode.

## Integration contract

`exportSdesk(source, writer, options)` calls a backend-independent Source
(manifest + sorted sync/async record and binary-asset iterators). It writes bounded
frames and closes the writer only after all declared counts/media bytes match.
On failure/cancel it invokes writer.abort. A direct file-stream writer is preferred. If a user-visible picker is absent, the integrated app first attempts retained temporary OPFS output and file-backed download (see OPFS_DOWNLOAD_FALLBACK.md). If only the bounded in-memory Blob fallback is supported, the app refuses exports exceeding 64 MiB instead of pretending to stream large archives. The codec processes
media in <=4 MiB slices and records in <=4 MiB/4096-row batches; transient buffers
are multiple frames' worth during hashing/compression, not whole database size.

`sourceFromFrozenIdb(db, assertFrozen)` is an optional current-store adapter. It
does not open or alter the database. It pages records in 16-row primary-key
queries and bounded pages of 32 file-backed Blob handles, using metadata counts and Blob sizes; only individual binary chunks are materialized.
The application **must** flush drafts and recoverable writes, refuse export if
uncommitted edits exist, and hold its exclusive writer queue and workspace lock
from BEFORE source initialization to writer close/abort. A Dexie await outside
an active RW transaction can continue safely because the external application
freeze—not a long-lived IndexedDB transaction—guarantees snapshot consistency.
The assertFrozen callback is an invariant check, not a substitute for the lock.
For a SQLite backend, a snapshot connection/read transaction can implement Source
without any IndexedDB code or full DB deserialization.

`importSdesk(file, stage, options)` verifies the manifest before stage.begin.
Stage calls must write only to isolated temporary storage. Every record/asset ID
uses strict insert and never overwrite. Checksums, counts and EOF are verified
before stage.validate; validate must check every stored hierarchy, attachment,
progress, history, position, preferences and content-security constraint.
`validateStagedWorkspace` provides indexed relationship checks, and uses persistent
temporary validation marks to avoid retaining a full database graph in a JS Map.
It still has per-path memory proportional to folder depth and needs an indexed adapter. The integrated validator uses bounded metadata/key caches (8,192 links/positive marks/references), 128-entry mark lookups, 256 attachment-key queries and 1,024 strict temporary mark commits; no full-database row/Blob cache.

`IdbSdeskStage` is a candidate temporary named IndexedDB implementation, optional
for current V2 app integration. It only opens a random
`study-desktop-library-<UUID>` database. It validates and **seals**, never
activates the current DB by itself. The separate application-layer pointer
transaction is documented in PORTABLE_BACKUP_INTEGRATION.md. The app-supplied htmlRefs callback must parse using a
safe HTML/DOM policy (no regex-only production validation), reject unsafe markup,
extract all local attachment references; rendering still needs current sanitizer.
Stage retains at most one media asset in Blob parts, default 50 MiB matching current
UI's file size cap. It checks estimated free space vs raw media bytes where
available; actual quota error cleanup remains necessary. Stage metadata/validation
overhead and simultaneously existing source/restore data need additional space.
It does not provide OPFS or streaming persistent per-chunk staging for huge single
assets. It never changes the existing active data.

An application layer still must:
1. Use a worker for codec/decode, and communicate bounded progress/cancel state.
2. Verify idle edits and hold import/write locks; estimate quota and maintain stage
   checkpoint ownership.
3. Finish strict validation and preserve a verified sealed stage.
4. Implement a durable atomic activation pointer (preferred for a new architecture)
   or thoroughly tested transactional migration for legacy live DB; verify active
   DB open, data/readability and data integrity before deleting prior recovery data.
   Do not issue active table clears followed by asynchronous cross-DB copies.
5. Distinguish replace and merge UI with explicit semantics; do not silently merge.
6. Preserve verified stages on interrupted activation, clean abandoned stages only
   by verified ownership and never by deletion of active database names.
7. Keep JSON/Parquet adapters; reject unsafe legacy content and document ambiguity.
8. Cache the lazy ZSTD codec and worker scripts in offline-ready assets and verify
   actual browser airplane-mode operation.

## Limits and evidence

No full browser/phone/production restore is claimed. The existing native
1,000-image SQLite+ZSTD benchmark is separate architecture evidence and must not be
reported as timing for this codec. The codec has deterministic/negative tests in
`tests/codec.test.mjs`, and current IndexedDB contract tests in
`tests/idb.test.mjs` using fake IndexedDB, plus an optional real browser fixture
proof in `tests/browser_test.py` (requires working Chromium). See logs.

## Bounded I/O optimization (same v1 wire format)

Archive writer calls may be coalesced to at most 4 MiB + one frame header; logical
frame bytes, offsets, checksums, codec decisions and chained transcript are unchanged.
Import uses a 4 MiB sequential file read-ahead buffer; crossing a buffer boundary
copies only the requested bounded frame. It still verifies every frame before writing
its content. In the staged database, strict asset commits batch at most 8 MiB/4
assets, with a larger single attachment using its own transaction. Each stored
asset's metadata and every persisted binary chunk are read back and SHA-256 checked
against the exact input digest already verified by the decoder. Readback and SHA verification are serial; single complete asset frames use a direct typed Blob, while zero-byte and multi-frame assets are assembled without changing bytes. The smaller strict batch and serial readback avoid the renderer crash reproduced with parallel readback on a representative 1,000-image archive. No integrity check is removed, and the active
library pointer/old library retention are unchanged.
