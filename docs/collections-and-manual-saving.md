# Study Desktop collection files and explicit editing

This describes the source behavior of Study Desktop, not the state of a particular deployment.

## Organize your own workspace

Create folders and nested folders anywhere. Every collection file holds multiple entries; there is no required subject, module or chapter hierarchy.

- `.terms`: vocabulary and technical terms, Meaning, Memory Trick, rich Extra, search, dictionary lookup when online, prompt copy and pronunciation when supported. Flashcard front is the term and back is Memory Trick; the full details remain available.
- `.notes`: rich text Notes with individual entries, headings, lists, tables, links and images.
- `.concept`: concepts, optional topic grouping, rich Extra and search.
- `.flowchart`: local Mermaid source and preview, zoom, fit and export controls.
- `.sticky`: independent sticky-note collection with optional title, colour and short rich text.

Each can be opened independently. The same collection owns its entries rather than producing a separate desktop item for each editor.

## Save, Cancel and offline behavior

User content changes remain in memory until explicit Save. Cancel discards the draft only after confirmation when dirty. Existing pre-collection Notes, Concepts, Flowcharts and desktop stickies use the same manual editing principle; existing stable IDs and saved content are preserved rather than converted to new files.

The activity pill lists unsaved file names, supports selecting and saving one file, shows the actual backup stage/progress when measurable, and includes a focus/break timer. Minimize and window switching preserve manual drafts. Close or destructive actions must not silently discard an unsaved edit. A conservative guard can refuse unrelated file operations while there are unsaved edits; save or cancel the draft first.

An unsaved draft is not a backup. An unexpected browser process termination can discard an in-memory draft; browsers do not always deliver an unload warning. Save important content before leaving or switching devices.

## Images and backups

New file picker, paste and drop attachments are raster images only (PNG, JPEG, WebP, GIF, AVIF and BMP when supported). Non-image bytes masquerading as images and definitively damaged PNG/JPEG files are rejected. Ordinary URLs stay text links. Existing saved historical attachments remain readable/exportable and are not rewritten; a supported format can be retained unchanged when conversion or decoder support is unavailable. No promise of universal decoding on every device.

Study Desktop uses the existing browser-local storage and backup codecs. Export a single portable `.dc` file and preserve it independently. Imported saved data is validated before replacing a local library; automatic deployment does not synchronize data between host origins or devices. Never clear browser/site storage or uninstall an app without a verified backup.

## Release verification

See the repository's exact GitHub Actions results and live deployment verification documents. Synthetic fixtures and emulated browsers do not prove physical mobile-device behavior. The app does not require a cloud login for saved local learning content. No paid runtime is required by this source.
