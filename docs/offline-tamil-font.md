# Offline Tamil font attribution and scope

Study Desktop redistributes the upstream **Noto Sans Tamil v2.004** variable
Tamil subset (weight axis 100–900, normal style), unchanged, under the
[SIL Open Font License 1.1](../public/noto-sans-tamil-OFL.txt).

- Copyright 2022 The Noto Project Authors (https://github.com/notofonts/tamil).
- Upstream source for this version: [notofonts/tamil at 626575fa](https://github.com/notofonts/tamil/tree/626575fa0c68c81dee17a0342003c08c0ab8375e), [source license](https://github.com/notofonts/tamil/blob/626575fa0c68c81dee17a0342003c08c0ab8375e/OFL.txt), and [Google Fonts upstream provenance](https://github.com/google/fonts/blob/main/ofl/notosanstamil/upstream_info.md).
- Exact Tamil WOFF2 URL from Google's public font CSS:
  https://fonts.gstatic.com/s/notosanstamil/v31/ieVp2YdFI3GCY6SyQy1KfStzYKZgzN1z4LKDbeZce-048cFpwEFI.woff2
- Original `woff2` 50,468 bytes; SHA-256 `98e5b968b0e64d56a5833e1f8059453784190564ceeeda96613fd87282d3d8a1`.
- License file SHA-256 `f8ff8ce7d0a81bf8d5e121c635ef027250c531f2fd37d5988b8dd6e45f19d7f1`.

The application never contacts these upstream sites. The unchanged font and
license are in `public/`; build copies them to the scoped, versioned offline
asset list and verifies bytes. CSS gives the local font an application-only
alias and limits it to Tamil and zero-width joining characters. All other
text retains existing fonts. Visual export embeds the exact same font bytes,
only for Tamil-containing text, in the isolated print/PNG document so that
neither its sandbox nor its foreignObject image rendering depends on a
third-party font request. The export module caches only a bounded CSS string
in memory, not a font copy in IndexedDB, user attachments or backups.

This addresses Tamil text glyph availability, not full font coverage for
every Unicode script. Nested third-party-renderer diagrams serialized as
separate SVG images retain their existing rendering behavior; no claims are
made about their custom-font support. Native PDF save dialogs and physical
devices require separate testing.
