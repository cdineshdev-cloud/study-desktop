# Large portable backup download compatibility

The user-visible File System save picker remains preferred where available.
Otherwise the app attempts an app-owned Origin Private File System (OPFS) temporary
file, with bounded stream writes. It uses FileSystemFileHandle.createWritable if
available; if unavailable, a local dedicated Worker tries a SyncAccessHandle.
The sync writer receives only the specific random file handle, loops short
writes, and flushes/closes before the archive can be marked ready. Worker
scripts and codec code are included in built offline assets.

If neither writer is supported, the prior explicit 64 MiB memory download cap
remains. That fallback rejects large sources instead of silently truncating or
buffering unlimited data. Browser quotas or actual disk failures are reported,
not treated as permission to override application protections.

## Completed copy lifecycle

All temporary exports live inside the single OPFS directory
`study-desktop-portable-downloads-v1`. A random `backup-<UUID>.sdesk` file is
reserved and written; no user-chosen archive path or existing unrelated file is
overwritten. A successful close is followed by file-backed size readback and a
small `backup-<UUID>.ready.json` marker containing the generated display name,
byte count, creation time, and export transcript. An archive is offered as a
complete download only when the marker is valid and the file's size agrees.
The marker demonstrates the writer completed; full independent archive checksum
validation happens during import, not merely from the marker.

The browser gets a file-backed File/Blob and an object URL, never a full archive
ArrayBuffer. The app offers a download and **retains** that OPFS file and marker
until explicit user-confirmed disposal. Download success cannot be inferred
from anchor.click(); the UI says the download was offered, not confirmed saved.
Objects URLs for temporary files are not revoked on a short fixed timer.
The temporary-files list reopens ready files after document reload, permits
Download again, and clearly labels incomplete or invalid copies as not
downloadable. The user must confirm their separately saved file before removing
the temporary copy. Removal only touches exact UUID-based archive/marker names
inside the app's own directory; unrelated names are ignored. No completed
temporary backup is automatically aged out.

Cancellation/failure aborts the current writer and removes only the current
operation's unfinished file pair. If cleanup fails, the error is surfaced; a
later UI can remove owned incomplete artifacts. An interrupted/crashed writer
has no valid ready marker and cannot masquerade as a complete backup.

The app's active and retained IndexedDB libraries are never changed by this
export path. The same verified replacement/pointer logic remains unchanged for
imports. A browser clearing all site data or evicting origin storage may remove
temporary and active local data. OPFS is not equivalent to an independent saved
backup. Temporary ready copies coexist with the current library and consume
origin quota until explicitly removed.

## Storage information

The backup panel shows the browser's estimated *site-wide* usage/quota, not an
invented precise library size. Persistence status is read from StorageManager;
the user may explicitly request persistent storage where supported. Last
portable backup preparation is recorded as a small local receipt containing only
date, generated filename, output bytes, mode and whether download was offered.
It is not a guarantee a user-confirmed downloaded file still exists.

## Evidence limitations

Synthetic test coverage verifies byte writes, marker lifecycle, reuse after module
reload, unsupported writer, logical >64 MiB streaming (sparse 68 MiB test with
4 MiB max writes; no physical large fixture), quota/write failure, cancellation,
safe cleanup and worker protocol. Actual React UI coverage uses mock OPFS,
fake IndexedDB and real local ZSTD WASM. Production bundle/offline asset manifest
includes worker code, but actual Chromium, physical Android/iOS storage behavior,
download consumption, large archive throughput and resident-memory budgets remain
distinct release gates. No 1,000-image browser timing is claimed.
