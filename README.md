# ETN Look Web App

`ETN Inspired`という独自のカラーグレーディングを、スマートフォンまたはPCのブラウザ内だけで写真へ適用する静的Webアプリです。Leicaの内部LUT、カメラプロファイル、プログラムコードは使用していません。

Version 0.1では、写真を選ぶ、ETN Inspiredを確認する、Strengthや詳細項目を調整する、可能な限り元解像度のJPEGを保存する、という日常的な流れを実装しています。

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

## ETN Inspiredの画像処理

CSS filterではなく、Canvas 2Dで画素を処理します。

1. Exposureとコントラスト
2. RGB別tone curve
3. Highlights、Shadows、Whites、Blacks
4. Temperature、Tint、Magenta
5. shadow / midtone / highlightの3-way color grading
6. 赤〜マゼンタ、青〜シアンの滑らかなHSL選択補正
7. Saturationと、低彩度色を優先するVibrance
8. ハイライトを保護した局所Clarity
9. OriginalとのStrength合成

Strength 0%は処理を短絡し、入力画素をそのまま複製します。詳細調整はETN Inspired標準値への相対値です。100%が標準Lookです。

## パラメータの変更

`js/presets.js`の`ETN_INSPIRED`に全プリセット値があります。コントラスト、彩度、Vibrance、色温度、Tint、Magenta、各色相帯、3-way grading、RGB curveを一箇所で変更できます。UIの初期相対値は`DEFAULT_ADJUSTMENTS`です。

値を変えたら、特に肌色、赤、青空、暗部、白い被写体を含む複数の写真で確認し、`npm test`を実行してください。

## プレビューと高解像度Export

プレビューは操作応答性を優先し、長辺を最大約1200pxへ縮小します。Export時はプレビューを拡大せず、デコード済みの元画像へ同じ処理を再適用します。

JPEG生成には最終サイズのCanvasが必要ですが、画素の読み書きは横長のタイルへ分割して一時メモリを抑えます。Clarityなど近傍を参照する処理では、各タイルへ処理半径分のhaloを追加し、中央の有効行だけを書き戻すため、境界の継ぎ目を防ぎます。タイル間でメインスレッドへ制御を返し、進捗を表示します。

端末の推定メモリ、モバイル判定、Canvas寸法・面積の保守的上限から、Export前に予定寸法を表示します。4000×6000（約24MP）は能力が許せば元寸法を維持します。8064×6048前後（約48MP）は高能力環境でのみ元寸法を試し、スマートフォンなどでは縦横比を保って安全な寸法へ縮小します。割り当て失敗時は一段階小さな寸法を明示して一度だけ再試行します。写真を黙って縮小しません。

JPEG qualityは90%、95%、100%から選べ、既定は95%です。出力名は`originalname_ETN.jpg`です。

## 色域とHDR

Version 0.1の処理対象はSDR / sRGB相当の8-bit RGBです。Canvasへデコードした時点の画素を処理するため、Display P3の完全な色域維持、HDR、10-bit以上の階調、Ultra HDRやHEICのHDR gain map、元ICCプロファイルの保持には対応しません。これらは将来のWeb Color Management / WebGLまたはWebGPU処理の改善項目です。

## メタデータ方針

入力時にはorientationに加え、取得できる場合は撮影日時、メーカー、機種名を処理中の状態へ読み込みます。ただしCanvasのJPEGエンコーダは元EXIFを継承しないため、Version 0.1の出力JPEGへ撮影日時やカメラ情報を再埋め込みしません。位置情報を含む元メタデータも出力されません。メタデータ保持が必要な用途では元写真を保存してください。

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
vendor/                    ローカル実行時依存
manifest.json / sw.js      PWA
tests/                     Node / Playwrightテスト
```

## Canvas 2Dを選んだ理由

Version 0.1では、プレビューとExportで同一の演算を共有しやすく、ブラウザ間のシェーダー差やGPUテクスチャ上限を避けられ、調整値をJavaScriptだけで理解・保守できるCanvas 2Dを選びました。プレビュー縮小、`requestAnimationFrame`による描画集約、Exportのタイル処理で実用的な応答性を狙っています。将来、より大きなClarity半径やP3/HDR処理を追加する場合はWebGL/WebGPUを再評価します。

## 既知の制限と次の改善候補

- 端末、OS、ブラウザによってCanvas上限とHEICデコード速度が異なります。
- 48MP HEICはデコード自体にも大きなメモリが必要で、Export前にブラウザが終了する端末があります。
- 一部の特殊HEIFコーデック、Live Photos動画、深度、複数フレームは扱いません。
- JPEG ExportではEXIF、ICC、P3、HDR情報を保持しません。
- Canvas標準JPEGエンコーダの品質特性はブラウザごとにわずかに異なります。
- 今後はWorker内の画素処理、WebGL/WebGPUプレビュー、P3/HDR対応、メタデータの選択的再埋め込み、より精密な端末別Canvas probeを検討します。

第三者ライブラリのライセンスは`THIRD_PARTY_NOTICES.md`を参照してください。
