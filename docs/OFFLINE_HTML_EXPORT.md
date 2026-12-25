# Offline read-only HTML and study card exports

## HTML reader
- **One saved item:** use its card menu or supported detail view and choose **Save as HTML**.
- **One saved file:** choose **HTML (offline, read-only)** from its collection's export menu.
- **Whole workspace:** open Settings → Export HTML, or Backup & Storage → Export HTML. This is deliberately separate from the editable .dc backup.

The single .html file includes committed study content, local images, linked Sticky Notes and rendered linked Flowcharts. Standalone Flowcharts include saved Mermaid source as text under the diagram. The reader has five type tabs, file filtering, search, folder breadcrumbs, adjustable reading text, and theme controls. Open the file in a normal browser; it does not need the Study Desktop site or a network connection. The export excludes Trash and unsaved drafts, and does not include credentials, application preferences other than the visual reading palette, or editable workspace state. It is not an importable backup.

All reader assets and fonts are embedded locally; original HTTP(S) and safe email links are navigational only. An exported file contains the owner's selected study material, so share it only with intended recipients. The reader strips app controls, executable user markup and external media; it contains a hash-allowlisted local script for reader controls. Export rejects missing attachments, inconsistent snapshots and safe size-limit violations rather than silently dropping content. For larger libraries, export individual collections or retain a .dc backup.

## PDF and PNG
PDF uses the independent genuine selectable text/vector pipeline, not a screenshot of the page. Notes exports include linked Sticky Notes after their own note. The standalone Flowchart export includes diagram and saved source; linked previews inside Notes omit the source. Diagrams requiring an image-only fallback are explicitly identified. PNG is rendered natively at the maximum safe integer density up to 3×, preserving the original layout; unusually tall sheets are bounded by the existing 12-million-pixel and dimension limits. Longer collections can be saved as numbered PNG ZIP sheets.

## Device-local cat preference
An explicit Island animation On choice allows discrete mascot reactions even if the OS requests reduced motion; continuous CSS movement remains off under the system motion setting. The app's own Reduce motion setting, background visibility and active operations always pause the mascot. This preference stays on the device; .dc backup data and compression are unchanged.
