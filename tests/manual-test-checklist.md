# Version 0.2 QA checklist

Date: 2026-08-12  
Release environment: macOS 26.6.1 (25G76), Node 22.22.3, Playwright 1.62.1, bundled Chromium desktop and Pixel 7/mobile-Chrome projects.

## Automated release gate

- PASS — `rtk npm test`: 53 passed, 0 failed, 0 skipped in 96.7 ms TAP duration (fresh final-fix full run after the final Vibrance-order correction).
- PASS — `rtk npx playwright test`: 25 passed, 0 failed, 3 intentional cross-project skips in 27.0 s. Both `chromium-desktop` (1440×1000) and `mobile-chrome` (Pixel 7, 390×844) executed; the three skips are the desktop-only 24MP case, mobile-only 48MP case, and desktop-only PWA case in the opposite project.
- PASS — JPEG/PNG/WebP routing is covered by signature tests; PNG is loaded in both Chromium projects.
- PASS — HEIF signature, unsupported variant, corruption/decoder, and memory error paths are mapped explicitly.
- PASS — ETN processing changes representative neutral, red, blue, and highlight pixels; Strength 0 is byte-identical to the decoded original and Strength 100 applies ETN plus relative adjustments.
- PASS — Processing order is fixed as Hue Bands → global Saturation → Vibrance. An identity-preset regression proves global Saturation `-100` remains achromatic even when an overlapping Hue Band adds `+100` saturation.
- PASS — Strength changes only compositor opacity: a 101-value sweep retained one ETN100 preview draw; Adjust then increased the draw count from 1 to 2.
- PASS — Original pointer press/release/cancel and keyboard press/release restore the selected comparison state; comparison range/keyboard behavior is exercised. The UI contract verifies that all 12 Adjust controls are present; browser behavior changes Magenta to +20 and verifies Contrast +35 redraws the processed preview.
- PASS — Halo tile output is byte-identical to a single-pass clarity result at boundaries; allocation failure performs one disclosed reduced-size retry without changing the source.
- PASS — `processImageDataInTiles()` now derives an omitted Clarity radius from full-image dimensions exactly like the full API, while explicit radius `0` remains honored. Portrait/landscape retry equivalents both use 80% of the initial long edge and 64% of the initial area.
- PASS — Node and Playwright runs reported no JavaScript page errors in tested workflows.

## Preview, export, and large-image evidence

- PASS — Corrected Strength 40 opaque preview/export comparison used 900 RGB region samples. Desktop mean absolute RGB difference 2.7862, p95 6.4028 (limits 7.0/12.0); mobile mean 1.7125, p95 4.0 (limits 4.5/7.5). The correct one-pass Clarity oracle measured mean 0.3389/p95 1.0, while the double-Clarity regression control exceeded its mean guardrail at 0.4417 (limit 0.43).
- PASS — Real alpha-bearing PNG/WebP regression uses half-alpha red, quarter-alpha blue, fully transparent, and opaque regions at Strength 40. Original Preview samples are all alpha 255 after black matte; transparent pixels become `[0,0,0,255]`. Desktop PNG mean/p95/max 0.5833/2/2, WebP 0.4167/1/1; mobile PNG and WebP each 0.3333/1/1. Opaque control pixels remain within the same empirical codec tolerance.
- PASS — Real portrait export at Strength 40/Contrast +20 produced 1800×2701 JPEGs on desktop and mobile. Final corrected-engine export times were 4.33 s and 4.25 s respectively in headless Chromium; no page errors.
- PASS — 24MP desktop: a 4000×6000 source at Strength 40 remained full resolution and exported a measured 4000×6000 JPEG in 21.41 s with status `保存しました · 4000 × 6000`.
- PASS — 48MP mobile: an 8064×6048 source at Strength 40 disclosed `端末上限のため 5656 × 4242 で保存`, exported a measured 5656×4242 JPEG in 21.51 s, stayed below 24MP, and retained the 4:3 aspect ratio.
- PASS — JPEG 90/95/100 options exist; default is 95; download naming uses `_ETN.jpg`.
- CHECK — Adjust still reprocesses the max-approximately-1200px preview on the main thread. Contrast +20 caused exactly one new processed-canvas draw and settled in approximately 0.84 s on both final corrected desktop/mobile runs. This is an environment observation, not a cross-device 60fps guarantee.

## HEIC and orientation

- PASS — Real iPhone 11 Pro Max HEIC `IMG_5195.HEIC` (ianare/exif-samples, user-contributed samples released CC BY-SA 4.0; SHA-256 `d9b9ebe21c4127080414f2b86f6ecb900dc2ca902be82b39be93b61ccb622680`) used the local `heic-to` Worker fallback in final corrected Chromium. The UI reported `HEICを端末内で変換しました`, displayed portrait at a 929×1200 preview, and exported 2566×3313 at Strength 40 in 7.47 s with no page error.
- LIMIT — Direct Chromium `createImageBitmap` native decode of that fixture returned `The source image could not be decoded.` Native HEIC was therefore unavailable in this browser/environment; the actual Worker fallback is the verified release route here.
- PASS — Synthetic shared-contract tests verify native and Worker results already marked upright are not normalized again, while explicitly raw output is normalized once. Structural checks cover orientations 1–8 (six-element matrices and dimension swaps for 5–8), with the exact matrix asserted for orientation 6. The actual `IMG_5195.HEIC` fixture has identity/no nontrivial orientation; its Worker preview/export stayed upright and portrait (2566×3313) with no observed double rotation, but it does not exercise a real nonzero-orientation rotation.

## Six-category visual calibration at identical Strength 100, plus a second complexion portrait

True v0.1 is base commit `60ac939f33a030e0f2449e40166d2924210bf471`. Its complete `js/imageProcessor.js`, `js/presets.js`, and `js/colorMath.js` were exported with `git archive` into `/tmp/etn-look-final-fix.74qVyB/v01-engine`; current corrected v0.2 was loaded from the worktree. Each comparison decoded the JPEG once in Chromium, passed the identical ImageData and Strength 100 to the two complete engines, and did not inject v0.1 constants into the v0.2 processor. The engine export, inputs, scripts, metrics, contact sheets, and portraits remain temporary and uncommitted.

- PASS — Blue sky/sea — Pagie Page, `https://unsplash.com/photos/zUGDdxEFHxI`: corrected v0.2 visibly restrains true v0.1's cyan/turquoise push, retaining blue-to-teal separation and a smoother warm horizon transition. v0.1/v0.2 mean absolute RGB difference 8.3333.
- PASS — Green forest — Diogo Nunes, `https://unsplash.com/photos/UOkZT4JT8fw`: corrected v0.2 reduces fluorescent yellow-green versus true v0.1 and retains trunks/ground structure. True v0.1 near-black incidence was 0.2441% versus v0.2 0.0043%; mean RGB difference 4.8443.
- PASS — Red subject — Tory Bishop, `https://unsplash.com/photos/QzH-UGjKN8g`: red remains deep and distinct, with less spill and materially more tire/exhaust/garage shadow detail than true v0.1. Near-black incidence 0.2421% versus 0.0008%; mean difference 5.9551.
- PASS — Night neon — masahiro miyagi, `https://unsplash.com/photos/hi9ZNs7EY3c`: red/magenta signs retain depth, cool signage is less electric, and corrected v0.2 preserves street/taxi structure that true v0.1 clips. Mean difference 6.5622.
- PASS — Brick architecture — Brett Wharton, `https://unsplash.com/photos/xr-V7_GwyVg`: brick stays red-brown rather than becoming protected-skin orange; corrected v0.2 retains windows/mortar/foliage shadow structure. Mean difference 8.3431.
- PASS — Light-complexion portrait — Karoline Soares, `https://unsplash.com/photos/nCGA6m-Yl70`: skin is less orange/magenta than true v0.1 while eyes, hair, lips, and flowers remain separated. Mean difference 6.6876.
- PASS — Dark-complexion portrait — Prince Akachi, `https://unsplash.com/photos/portrait-photography-of-woman-RcqKOjX0ZHE`, Unsplash License, downloaded 1800×2700, SHA-256 `ebcbe95a6b95d8ae04c230a8f49f3f272cdd28f7bfe53310be5912698c23920a`: corrected v0.2 avoids true v0.1's severe red-magenta cast and broad black collapse while preserving facial sheen, lips, eyes, braids, and neck/hand contour. True v0.1 near-black incidence 0.0196% versus v0.2 0%; mean difference 4.2677.
- PASS — Synthetic complexion weights cover multiple hue/saturation/lightness combinations, including `[58,49,42]`; its corrected output is `[34,29,26]`, HSL approximately `22.5°/0.133/0.118`, versus the reviewed failure `347.4°/0.333/0.112`. High-chroma brick and low-light wood/soil remain weakly protected.
- PASS — Mutation checks in temporary copied modules verified each isolated test fails if Tint, Magenta, midtone grading, Vibrance, or red/magenta Hue Band retention is changed to `1` (attenuation removed); setting shadow hue restore to `0` also fails the dark-complexion regression.
- PASS — Automated swatches and both complexion portraits support the final skin strategy. Hue Band/Saturation order changed output as specified; no ETN preset constants were changed.
- NOTE — The five local Leica Eternal screenshots were viewed only as qualitative direction references, never as LUT/pixel-transform inputs. They support the target traits of strong contrast, deep-but-readable blacks, vivid red/magenta, warm brick/soil, and stable portrait skin; the v0.2 comparisons follow that direction while remaining an independent inspired look rather than a pixel match.

## UI, PWA, and repository integrity

- PASS — 390×844 editor: horizontal overflow 0; aligned canvases; photo region 390×523; Original control 84×44 and Export 224×50; controls remain thumb-accessible below the large photo region.
- PASS — 1440×1000 editor: horizontal overflow 0; aligned canvases; photo region 778×910, larger than the 320×227 control deck. Screenshots show no styling/layout change from the committed interface.
- PASS — Desktop and mobile manually exercised Strength 40 (`opacity: 0.4`), boundary 43 (`clip-path: inset(0px 57% 0px 0px)`), Original pointer/keyboard holds, Adjust Contrast +20, and Export. All states restored correctly and downloads completed.
- PASS — GitHub Pages runtime paths, manifest `start_url`/`scope`, Worker URL, scripts, stylesheet, icons, and service-worker app-shell entries are relative. Service Worker cache `etn-look-v0.2.0` includes local HEIC decoder and `js/previewRenderer.js`; the desktop PWA project reloaded offline.
- PASS — `docs/reference/etn/` remains untracked and unstaged; `node_modules/`, `test-results/`, `playwright-report/`, `.superpowers/`, test photos, exported base engine, comparison harness, contact sheets, and screenshots are ignored or outside tracked source and absent from commits. `rtk git diff --check` is clean.

Browser comparison is empirical. The recorded Chromium metrics are fixture- and version-specific regression guardrails, not a universal fixed CSS/Canvas per-channel guarantee.

Final-fix artifacts: `/tmp/etn-look-final-fix.74qVyB/true-v01-v02-contact-sheet.png`, per-category `*-true-v01-v02.png`, `true-v01-v02-metrics.json`, temporary `v01-engine/`, and the dark-complexion source. The earlier `/tmp/etn-look-task7.Sr9BMl` evidence is superseded for v0.1 comparison claims.
