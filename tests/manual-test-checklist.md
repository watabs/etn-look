# Version 0.2 QA checklist

Date: 2026-08-12  
Release environment: macOS 26.6.1 (25G76), Node 22.22.3, Playwright 1.62.1, bundled Chromium desktop and Pixel 7/mobile-Chrome projects.

## Automated release gate

- PASS — `rtk npm test`: 41 passed, 0 failed, 0 skipped in 126.9 ms TAP duration (fresh full run).
- PASS — `rtk npx playwright test`: 23 passed, 0 failed, 3 intentional cross-project skips in 29.6 s. Both `chromium-desktop` (1440×1000) and `mobile-chrome` (Pixel 7, 390×844) executed; the three skips are the desktop-only 24MP case, mobile-only 48MP case, and desktop-only PWA case in the opposite project.
- PASS — JPEG/PNG/WebP routing is covered by signature tests; PNG is loaded in both Chromium projects.
- PASS — HEIF signature, unsupported variant, corruption/decoder, and memory error paths are mapped explicitly.
- PASS — ETN processing changes representative neutral, red, blue, and highlight pixels; Strength 0 is byte-identical to the decoded original and Strength 100 applies ETN plus relative adjustments.
- PASS — Strength changes only compositor opacity: a 101-value sweep retained one ETN100 preview draw; Adjust then increased the draw count from 1 to 2.
- PASS — Original pointer press/release/cancel and keyboard press/release restore the selected comparison state; comparison range/keyboard behavior is exercised. The UI contract verifies that all 12 Adjust controls are present; browser behavior changes Magenta to +20 and verifies Contrast +35 redraws the processed preview.
- PASS — Halo tile output is byte-identical to a single-pass clarity result at boundaries; allocation failure performs one disclosed reduced-size retry without changing the source.
- PASS — Node and Playwright runs reported no JavaScript page errors in tested workflows.

## Preview, export, and large-image evidence

- PASS — Strength 40 preview/export comparison used 900 RGB region samples. Desktop mean absolute RGB difference 2.7929, p95 6.3542 (limits 7.0/12.0); mobile mean 1.7200, p95 4.0625 (limits 4.5/7.5). The correct one-pass Clarity oracle measured mean 0.3778/p95 1.0, while the double-Clarity regression control exceeded its 0.43/1.25 guardrail at mean 0.4667/p95 1.5.
- PASS — Real portrait export at Strength 40/Contrast +20 produced 1800×2701 JPEGs on desktop and mobile. Recorded export times were 4.51 s and 4.54 s respectively in headless Chromium; no page errors.
- PASS — 24MP desktop: a 4000×6000 source at Strength 40 remained full resolution and exported a measured 4000×6000 JPEG in 22.65 s with status `保存しました · 4000 × 6000`.
- PASS — 48MP mobile: an 8064×6048 source at Strength 40 disclosed `端末上限のため 5656 × 4242 で保存`, exported a measured 5656×4242 JPEG in 22.62 s, stayed below 24MP, and retained the 4:3 aspect ratio.
- PASS — JPEG 90/95/100 options exist; default is 95; download naming uses `_ETN.jpg`.
- CHECK — Adjust still reprocesses the max-approximately-1200px preview on the main thread. Contrast +20 caused exactly one new processed-canvas draw and settled in approximately 0.88 s on both tested headless profiles. This is an environment observation, not a cross-device 60fps guarantee.

## HEIC and orientation

- PASS — Real iPhone 11 Pro Max HEIC `IMG_5195.HEIC` (ianare/exif-samples, user-contributed samples released CC BY-SA 4.0; SHA-256 `d9b9ebe21c4127080414f2b86f6ecb900dc2ca902be82b39be93b61ccb622680`) used the local `heic-to` Worker fallback in Chromium. The UI reported `HEICを端末内で変換しました`, displayed portrait at a 929×1200 preview, and exported 2566×3313 at Strength 40 in 8.03 s with no page error.
- LIMIT — Direct Chromium `createImageBitmap` native decode of that fixture returned `The source image could not be decoded.` Native HEIC was therefore unavailable in this browser/environment; the actual Worker fallback is the verified release route here.
- PASS — Synthetic shared-contract tests verify native and Worker results already marked upright are not normalized again, while explicitly raw output is normalized once. Structural checks cover orientations 1–8 (six-element matrices and dimension swaps for 5–8), with the exact matrix asserted for orientation 6. The actual `IMG_5195.HEIC` fixture has identity/no nontrivial orientation; its Worker preview/export stayed upright and portrait (2566×3313) with no observed double rotation, but it does not exercise a real nonzero-orientation rotation.

## Six-photo visual calibration at identical Strength 100

Each comparison used the same decoded pixels for Original, the committed v0.1 preset fixture, and current v0.2. Test photos stayed in `/tmp/etn-look-task7.Sr9BMl` and are not committed. All six are free under the Unsplash License.

- PASS — Blue sky/sea — Pagie Page, `https://unsplash.com/photos/zUGDdxEFHxI`: v0.2 visibly restrains v0.1's bright cyan/turquoise push, retaining blue-to-teal separation and a smoother warm horizon transition.
- PASS — Green forest — Diogo Nunes, `https://unsplash.com/photos/UOkZT4JT8fw`: v0.2 reduces fluorescent yellow-green foliage versus v0.1 while retaining sunlit leaf separation; dark trunks and ground texture remain readable.
- PASS — Red subject — Tory Bishop, `https://unsplash.com/photos/QzH-UGjKN8g`: car red remains deep and distinct, with slightly denser blacks and less magenta spill into the concrete/cloth than v0.1; exhaust and tire shadow detail remains visible.
- PASS — Night neon — masahiro miyagi, `https://unsplash.com/photos/hi9ZNs7EY3c`: red/magenta signs retain depth without clipping into a single hue, cool signage is less electric than v0.1, and street/taxi blacks retain visible structure.
- PASS — Brick architecture — Brett Wharton, `https://unsplash.com/photos/xr-V7_GwyVg`: brick and soil/brown tones keep red-brown depth rather than turning into protected skin orange; v0.2 is denser than v0.1 without losing window/foliage shadow separation.
- PASS — Portrait — Karoline Soares, `https://unsplash.com/photos/nCGA6m-Yl70`: facial skin is stable and less orange/magenta than v0.1 while eyes, hair, and pink flowers retain separation; no visible hue discontinuity appears across the face.
- PASS — Automated swatches all passed, and no defect was corroborated by both swatches and at least two relevant real photographs. No preset or characterization threshold tuning was justified or made.
- NOTE — The five local Leica Eternal screenshots were viewed only as qualitative direction references, never as LUT/pixel-transform inputs. They support the target traits of strong contrast, deep-but-readable blacks, vivid red/magenta, warm brick/soil, and stable portrait skin; the v0.2 comparisons follow that direction while remaining an independent inspired look rather than a pixel match.

## UI, PWA, and repository integrity

- PASS — 390×844 editor: horizontal overflow 0; aligned canvases; photo region 390×523; Original control 84×44 and Export 224×50; controls remain thumb-accessible below the large photo region.
- PASS — 1440×1000 editor: horizontal overflow 0; aligned canvases; photo region 778×910, larger than the 320×227 control deck. Screenshots show no styling/layout change from the committed interface.
- PASS — Desktop and mobile manually exercised Strength 40 (`opacity: 0.4`), boundary 43 (`clip-path: inset(0px 57% 0px 0px)`), Original pointer/keyboard holds, Adjust Contrast +20, and Export. All states restored correctly and downloads completed.
- PASS — GitHub Pages runtime paths, manifest `start_url`/`scope`, Worker URL, scripts, stylesheet, icons, and service-worker app-shell entries are relative. Service Worker cache `etn-look-v0.2.0` includes local HEIC decoder and `js/previewRenderer.js`; the desktop PWA project reloaded offline.
- PASS — `docs/reference/etn/` remains untracked and unstaged; `node_modules/`, `test-results/`, `playwright-report/`, `.superpowers/`, test photos, comparison harness, contact sheets, and screenshots are ignored or outside tracked source and absent from commits. `rtk git diff --check` is clean.

Browser comparison is empirical. The recorded Chromium metrics are fixture- and version-specific regression guardrails, not a universal fixed CSS/Canvas per-channel guarantee.
