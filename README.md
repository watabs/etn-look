# ETN Look Web App

`ETN Inspired`という独自のカラーグレーディングを、スマートフォンまたはPCのブラウザ内だけで写真へ適用する静的Webアプリです。Leicaの内部LUT、カメラプロファイル、プログラムコードは使用していません。

Version 0.2では、高コントラストを軸に、グローバルな彩度の持ち上げを控え、Hue Bandごとの選択補正で色を整える方向を選びました。v0.1からは、グローバル彩度と併せてcyan/blueの冷色ブーストも意図的に抑えています。写真を選ぶ、ETN Inspiredを確認する、Strengthや詳細項目を調整する、可能な限り元解像度のJPEGを保存する、という流れは維持しています。

## ローカル起動

ES Modules、Web Worker、Service Workerを使うため、`index.html`を直接開かずHTTPサーバーから起動してください。

```bash
npm install
npm run build:vendor
python3 -m http.server 8080
```

ブラウザで `http://localhost:8080/` を開きます。自動テストは次のコマンドです。

```bash
npm test
npx playwright install chromium
npx playwright test
```

## GitHub Pages公開

リポジトリのSettings → PagesでSourceを「GitHub Actions」に設定し、`main`へpushします。`.github/workflows/pages.yml`が静的ファイルを公開します。すべての実行時パスは相対指定なので、`https://username.github.io/repository-name/`のようなサブパスで動作します。

## 対応形式

- JPEG
- PNG
- WebP
- HEIC / HEIF静止画

HEIC/HEIFは最初にブラウザのネイティブデコードを試します。失敗した場合だけ、ローカルに同梱した`heic-to 1.5.2`（libheif 1.22.2ベース）を専用Web Worker内で実行します。デコード中に写真を外部サービスへ送ることはありません。成功後は他形式と同じCanvas画像処理へ合流します。

EXIF orientationは`exifr 7.1.3`で読みます。ネイティブデコーダとlibheif fallbackはどちらも適用済みとして扱い、再回転しません。将来別のデコーダを追加し、そのデコーダが未適用を明示した場合だけ一度正規化します。この境界を両経路のテストで固定し、二重回転を防いでいます。非対応コーデック、補助画像だけのコンテナ、破損ファイル、メモリ不足は区別したエラーとして表示します。

Live Photosの動画部分、バーストやアニメーション、深度情報、補助画像は対象外です。静止画の主画像だけを扱います。HEIFは幅広いコンテナなので、HEVC以外の一部コーデックや特殊な派生形式を読み込めない場合があります。

## ETN Inspiredの画像処理（v0.2）

CSS filterではなく、Canvas 2Dで画素を処理します。

1. Original
2. ETN tone/color（Exposure、コントラスト、RGB tone curve、Highlights/Shadows/Whites/Blacks、Temperature/Tint/Magenta、3-way grading、Hue Bands、Saturation、Vibrance）
3. Clarity
4. ETN100
5. Strength blend（OriginalとETN100の合成）

Strength 0%は入力画素をそのまま表示し、100%はETN100です。詳細調整はETN Inspired標準値への相対値です。

## v0.2プリセット値

`js/presets.js`の`ETN_INSPIRED`が正本です。標準値は Exposure `0`、Contrast `+15`、Highlights `-20`、Shadows `-10`、Whites `+2`、Blacks `-20`、Saturation `+6`、Vibrance `+12`、Temperature `0`、Tint `+5`、Magenta `+8`、Clarity `+5` です。ここでの抑制されたグローバル彩度は、過度な一律増彩を避ける設計意図を指し、最終標準値そのものは `+6` です。

RGB tone curveは Red `[[0,0.008],[0.18,0.135],[0.48,0.51],[0.78,0.82],[1,0.985]]`、Green `[[0,0.012],[0.18,0.14],[0.5,0.495],[0.8,0.805],[1,0.98]]`、Blue `[[0,0.02],[0.2,0.18],[0.5,0.49],[0.8,0.79],[1,0.965]]`です。3-way gradingは Shadows `#14476B / 0.035`、Midtones `#9E297A / 0.026`、Highlights `#EB8533 / 0.028`（各RGB値は `[0.08,0.28,0.42]`、`[0.62,0.16,0.48]`、`[0.92,0.52,0.2]`）です。

五つのHue Bandsは、Hue中心 / 幅 / Hue / Saturation / Luminance の順に、`355 / 54 / -2 / +14 / -1`、`315 / 50 / +3 / +10 / -1`、`190 / 48 / -2 / +3 / 0`、`220 / 58 / -3 / +5 / -1`、`120 / 70 / -2 / -6 / -2`です。処理順はHue Bands → global Saturation → Vibranceで、global Saturationは帯域補正後の全色へ適用されます。肌の保護は入力画素の色相・彩度・明度を合わせて重み付けし、Tint、Magenta、midtone grading、Vibrance、赤〜マゼンタHue Bandを減衰します。暗いという理由だけでは肌候補から外さず、低彩度のshadow complexionには滑らかな保護と入力色相への部分復元を適用します。一方、高彩度または極低輝度かつ中彩度以上のレンガ、木、土は保護を弱め、赤茶の深みを維持します。これは画素単位の色分類であり、人物検出ではありません。

UIの初期相対値は`DEFAULT_ADJUSTMENTS`です。値を変えたら、特に肌色、赤、青空、暗部、白い被写体を含む複数の写真で確認し、`npm test`を実行してください。

CSS filterとの固定のpixel-error保証は設けません。対象ブラウザで同じ写真を実際に比較し、プレビューとExportの見え方・差分を経験的に確認します。

## プレビューと高解像度Export

プレビューは操作応答性を優先し、長辺を最大約1200pxへ縮小します。ETN100のプレビューをキャッシュし、Strengthは処理済みレイヤーのCSS opacityでOriginalとの見え方を連続的に変えます。Strength操作はこの経路で滑らかに追従することを保証します。Export時はプレビューを拡大せず、デコード済みの元画像へ同じ処理を再適用します。

透過を含むPNG/WebPは、JPEGにalphaを保持できないため、PreviewのOriginal/ETNキャンバスとJPEG Exportの両方で不透明な黒（`#000000`）へflattenしてから処理します。これにより黒いphoto stage上のPreviewとExportで同じOriginal、ETN100、Strength意味論になります。不透明なJPEG/PNG/WebPの画素はこのmatte処理で変わりません。

Adjustは最大約1200pxのプレビューをメインスレッドで再処理します。すべての端末で60fpsを保証するものではありません。v0.3の候補として、画素処理のWorker移行を検討します。

JPEG生成には最終サイズのCanvasが必要ですが、画素の読み書きは横長のタイルへ分割して一時メモリを抑えます。Clarityなど近傍を参照する処理では、各タイルへ処理半径分のhaloを追加し、中央の有効行だけを書き戻すため、境界の継ぎ目を防ぎます。タイル間でメインスレッドへ制御を返し、進捗を表示します。

端末の推定メモリ、モバイル判定、Canvas寸法・面積の保守的上限から、Export前に予定寸法を表示します。4000×6000（約24MP）は能力が許せば元寸法を維持します。8064×6048前後（約48MP）は高能力環境でのみ元寸法を試し、スマートフォンなどでは縦横比を保って安全な寸法へ縮小します。割り当て失敗時は、縦横に関係なく最初の予定長辺を80%、面積を64%とする一段階小さな寸法を明示して一度だけ再試行します。写真を黙って縮小しません。

JPEG qualityは90%、95%、100%から選べ、既定は95%です。出力名は`originalname_ETN.jpg`です。

## 色域とHDR

Version 0.2の処理対象はSDR / sRGB相当の8-bit RGBです。Canvasへデコードした時点の画素を処理するため、Display P3の完全な色域維持、HDR、10-bit以上の階調、Ultra HDRやHEICのHDR gain map、元ICCプロファイルの保持には対応しません。これらは将来のWeb Color Management / WebGLまたはWebGPU処理の改善項目です。

## メタデータ方針

入力時にはorientationに加え、取得できる場合は撮影日時、メーカー、機種名を処理中の状態へ読み込みます。ただしCanvasのJPEGエンコーダは元EXIFを継承しないため、Version 0.2の出力JPEGへ撮影日時やカメラ情報を再埋め込みしません。位置情報を含む元メタデータも出力されません。メタデータ保持が必要な用途では元写真を保存してください。

## PWAとオフライン利用

初回アクセス後、アプリシェルとローカルデコーダをService Workerへキャッシュします。ホーム画面へ追加するとstandalone表示で起動できます。新しい写真の読み込みと処理にネット接続は不要です。ブラウザのストレージ削除やプライベートモードではキャッシュが消える場合があります。

## プライバシー

画像処理は端末内で行われ、写真はサーバーへ送信されません。アップロードAPI、解析サービス、外部変換サービス、実行時CDN、アクセス解析は実装していません。GitHub Pagesはアプリの静的ファイルだけを配信します。

## ファイル構造

```text
index.html                 UI
css/style.css              モバイル優先スタイル
js/app.js                  UI状態と操作
js/imageLoader.js          形式判定、EXIF、デコード、向き
js/heic-worker.js          HEIC fallback Worker
js/imageProcessor.js       画素処理とhalo付きタイル処理
js/colorMath.js            色計算
js/exporter.js             寸法計画とJPEG出力
js/presets.js              ETN Inspiredパラメータ
js/previewRenderer.js      ETN100プレビューの描画集約とStrength opacity
vendor/                    ローカル実行時依存
manifest.json / sw.js      PWA
tests/                     Node / Playwrightテスト
```

## Canvas 2Dを選んだ理由

Version 0.2では、プレビューとExportで同一の演算を共有しやすく、ブラウザ間のシェーダー差やGPUテクスチャ上限を避けられ、調整値をJavaScriptだけで理解・保守できるCanvas 2Dを選びました。プレビュー縮小、`requestAnimationFrame`による描画集約、Exportのタイル処理で実用的な応答性を狙っています。将来、より大きなClarity半径やP3/HDR処理を追加する場合はWebGL/WebGPUを再評価します。

## 既知の制限と次の改善候補

- 端末、OS、ブラウザによってCanvas上限とHEICデコード速度が異なります。
- 48MP HEICはデコード自体にも大きなメモリが必要で、Export前にブラウザが終了する端末があります。
- 一部の特殊HEIFコーデック、Live Photos動画、深度、複数フレームは扱いません。
- JPEG ExportではEXIF、ICC、P3、HDR情報を保持しません。
- Canvas標準JPEGエンコーダの品質特性はブラウザごとにわずかに異なります。
- 今後はv0.3候補のWorker内画素処理、WebGL/WebGPUプレビュー、P3/HDR対応、メタデータの選択的再埋め込み、より精密な端末別Canvas probeを検討します。

第三者ライブラリのライセンスは`THIRD_PARTY_NOTICES.md`を参照してください。
