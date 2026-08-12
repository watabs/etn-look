# Version 0.1 QA checklist

Date: 2026-08-12

- PASS — Mobile 390×844 opening and editor layouts have no horizontal overflow.
- PASS — Desktop 1440×1000 opening and editor layouts keep the photo as the largest region.
- PASS — JPEG/PNG/WebP routing is covered by signature tests; PNG is loaded in Chromium workflow tests.
- PASS — Real iPhone HEIC (`IMG_5195.HEIC`, CC BY-SA test sample) uses the local `heic-to` worker in Chromium, displays portrait, and raises no page error.
- PASS — HEIF signature, unsupported variant, corruption/decoder, and memory error paths are mapped explicitly.
- PASS — Native and libheif fallback decoder results are marked orientation-applied and are not rotated twice; explicitly raw decoder output is normalized once.
- PASS — ETN processing changes representative neutral, red, blue, and highlight pixels.
- PASS — Strength 0 is byte-identical to the decoded original; Strength 100 applies ETN and relative adjustments.
- PASS — Original pointer press/release/cancel and keyboard press/release restore the selected comparison state.
- PASS — Before/After boundary responds to pointer/range input and keyboard arrows.
- PASS — All 12 Adjust controls update their values and redraw.
- PASS — 4000×6000 source exports a measured 4000×6000 JPEG at ETN Strength 100 in the desktop capability case.
- PASS — 8064×6048 source is explicitly reduced within the 24MP mobile budget, exports successfully, and keeps a 4:3 aspect ratio.
- PASS — JPEG 90/95/100 options exist; default is 95; download naming uses `_ETN.jpg`.
- PASS — Halo tile output is byte-identical to a single-pass clarity result at boundaries.
- PASS — Allocation failure performs one disclosed lower-resolution retry without changing the source.
- PASS — GitHub Pages runtime paths, manifest start/scope, worker imports, and app-shell paths are relative.
- PASS — Service Worker caches the local HEIC decoder and reloads the application shell offline.
- PASS — Replacing/unloading closes decoded bitmaps; worker termination and download URL revocation are implemented.
- PASS — Node and Playwright runs report no JavaScript page errors in the tested workflows.

Native HEIC decode availability remains browser/OS dependent. The native route is covered by the shared decode-contract test; Chromium exercises the actual worker fallback because it does not natively decode the test HEIC.
