# Cupertino-inspired visual audit

Study Desktop uses original browser-native components, system font fallbacks,
and its existing theme colors. This is an adaptation of Apple's public design
guidance, not Apple-native code, asset copying, or certification.

References: [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons),
[Typography](https://developer.apple.com/design/human-interface-guidelines/typography),
[Layout](https://developer.apple.com/design/human-interface-guidelines/layout),
[Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility),
[Color](https://developer.apple.com/design/human-interface-guidelines/color),
[Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode).

The CSS uses semantic chrome, stronger field boundaries, opaque surfaces for
reduced-transparency/high-contrast preferences, restrained depth, and a Tamil
system fallback font (no downloaded font). Collection form controls expand to a
44×44 CSS-pixel target in coarse-pointer contexts while desktop compactness,
Dock geometry, underlying window behavior and existing file hierarchy remain
unchanged. Apple logical points and browser CSS pixels are not universal
physical equivalents.

Native browser acceptance: existing Note, Terms, Concept, Flowchart and Sticky
collection editors. Four viewport
sizes (320×780, 390×844, 844×390, 820×1180), measured controls and hit testing,
Tamil labels, no viewport overflow. Shell test checks light/dark/Focus/Retro/
Sketch/Notebook/Index Cards field contrast and high-contrast surfaces. Existing offline,
backup, integrity and window geometry gates must all stay enabled before
release. The historical note retains its current live interaction model; future
manual legacy and linked sticky prototypes are intentionally outside this
visual-only candidate.

Index Cards is an optional theme value in the existing appearance preference.
Existing themes and System default stay available.

No schema, attachment, backup, codec, storage engine or service worker source
changes. Physical device, native PWA installation, and actual browser layout
must be verified independently; CSS compilation alone is not evidence of UI
acceptance or WCAG certification.
