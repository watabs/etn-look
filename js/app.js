import { estimateSafeDimensions, exportJpeg, getConservativeCapabilities } from './exporter.js';
import { decodeImage, disposeDecodedImage } from './imageLoader.js';
import { paintJpegMatte, processEtn100ImageData } from './imageProcessor.js';
import { createPreviewRenderer } from './previewRenderer.js';

const adjustmentNames = [
  'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks',
  'saturation', 'vibrance', 'temperature', 'tint', 'magenta', 'clarity',
];

const elements = {
  fileInput: document.querySelector('#file-input'),
  dropZone: document.querySelector('#drop-zone'),
  editor: document.querySelector('#editor'),
  chooseAnother: document.querySelector('#choose-another'),
  stage: document.querySelector('#photo-stage'),
  originalCanvas: document.querySelector('#original-canvas'),
  processedCanvas: document.querySelector('#processed-canvas'),
  processedClip: document.querySelector('#processed-clip'),
  compareHandle: document.querySelector('#compare-handle'),
  compareSlider: document.querySelector('#compare-slider'),
  originalButton: document.querySelector('#original-button'),
  strength: document.querySelector('#strength'),
  strengthValue: document.querySelector('#strength-value'),
  quality: document.querySelector('#quality'),
  exportButton: document.querySelector('#export-button'),
  exportSize: document.querySelector('#export-size'),
  status: document.querySelector('#status'),
};

const state = {
  decoded: null,
  previewData: null,
  loadGeneration: 0,
  compareValue: 100,
  isBusy: false,
};

function adjustments() {
  return Object.fromEntries(adjustmentNames.map((name) => [name, Number(document.querySelector(`#${name}`).value)]));
}

const previewRenderer = createPreviewRenderer({
  process: (source, { adjustments: renderAdjustments }) => processEtn100ImageData(source, {
    adjustments: renderAdjustments,
  }),
  draw: (processed) => {
    const context = elements.processedCanvas.getContext('2d');
    context.putImageData(new ImageData(processed.data, processed.width, processed.height), 0, 0);
  },
});

function setStatus(message = '', isError = false) {
  elements.status.textContent = message;
  elements.status.classList.toggle('is-error', isError);
}

function setBusy(busy) {
  state.isBusy = busy;
  elements.exportButton.disabled = busy || !state.decoded;
  elements.fileInput.disabled = busy;
}

function updateCompare(value = state.compareValue) {
  state.compareValue = Number(value);
  elements.processedClip.style.clipPath = `inset(0 ${100 - state.compareValue}% 0 0)`;
  elements.compareHandle.style.left = `${state.compareValue}%`;
  elements.compareHandle.hidden = state.compareValue === 0 || state.compareValue === 100;
}

function updateExportPlan() {
  if (!state.decoded) return;
  const plan = estimateSafeDimensions(state.decoded.width, state.decoded.height, getConservativeCapabilities());
  elements.exportSize.textContent = plan.wasReduced
    ? `端末上限のため ${plan.width} × ${plan.height} で保存`
    : `${plan.width} × ${plan.height} · Original size`;
  elements.exportSize.classList.toggle('is-warning', plan.wasReduced);
}

function fitPreview(width, height) {
  const maxLongEdge = 1200;
  const scale = Math.min(1, maxLongEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function drawOriginalPreview(decoded) {
  const size = fitPreview(decoded.width, decoded.height);
  for (const canvas of [elements.originalCanvas, elements.processedCanvas]) {
    canvas.width = size.width;
    canvas.height = size.height;
  }
  const context = elements.originalCanvas.getContext('2d', { willReadFrequently: true });
  paintJpegMatte(context, size.width, size.height);
  context.drawImage(decoded.source, 0, 0, decoded.width, decoded.height, 0, 0, size.width, size.height);
  state.previewData = context.getImageData(0, 0, size.width, size.height);
  previewRenderer.setSource(state.previewData);
  previewRenderer.setStrength(elements.processedClip, elements.strength.value);
  previewRenderer.schedule(adjustments());
}

async function loadFile(file) {
  if (!file) return;
  const generation = ++state.loadGeneration;
  previewRenderer.invalidate();
  setBusy(true);
  setStatus('写真を読み込んでいます…');
  try {
    const decoded = await decodeImage(file);
    if (generation !== state.loadGeneration) {
      disposeDecodedImage(decoded);
      return;
    }
    disposeDecodedImage(state.decoded);
    state.decoded = decoded;
    drawOriginalPreview(decoded);
    elements.dropZone.hidden = true;
    elements.editor.hidden = false;
    elements.chooseAnother.hidden = false;
    elements.fileInput.value = '';
    updateCompare(100);
    updateExportPlan();
    setStatus(decoded.decoder === 'heic-worker' ? 'HEICを端末内で変換しました' : '');
    if (decoded.decoder !== 'heic-worker') setStatus('');
  } catch (error) {
    setStatus(error.message ?? '写真を読み込めませんでした。', true);
  } finally {
    if (generation === state.loadGeneration) setBusy(false);
  }
}

function showFilePicker() {
  if (!state.isBusy) elements.fileInput.click();
}

elements.fileInput.addEventListener('change', () => loadFile(elements.fileInput.files[0]));
elements.chooseAnother.addEventListener('click', showFilePicker);

for (const eventName of ['dragenter', 'dragover']) {
  elements.dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    elements.dropZone.classList.add('is-dragging');
  });
}
for (const eventName of ['dragleave', 'drop']) {
  elements.dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    elements.dropZone.classList.remove('is-dragging');
  });
}
elements.dropZone.addEventListener('drop', (event) => loadFile(event.dataTransfer.files[0]));

elements.strength.addEventListener('input', () => {
  elements.strengthValue.value = elements.strength.value;
  previewRenderer.setStrength(elements.processedClip, elements.strength.value);
});

for (const name of adjustmentNames) {
  const input = document.querySelector(`#${name}`);
  const output = document.querySelector(`output[for="${name}"]`);
  input.addEventListener('input', () => {
    output.value = input.value;
    previewRenderer.schedule(adjustments());
  });
}

elements.compareSlider.addEventListener('input', () => updateCompare(elements.compareSlider.value));
const showOriginal = (event) => {
  event.preventDefault();
  if (Number.isInteger(event.pointerId)) elements.originalButton.setPointerCapture?.(event.pointerId);
  elements.processedClip.style.visibility = 'hidden';
  elements.compareHandle.style.visibility = 'hidden';
};
const restoreComparison = () => {
  elements.processedClip.style.visibility = '';
  elements.compareHandle.style.visibility = '';
};
elements.originalButton.addEventListener('pointerdown', showOriginal);
for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave']) {
  elements.originalButton.addEventListener(eventName, restoreComparison);
}
elements.originalButton.addEventListener('keydown', (event) => {
  if (event.code === 'Space' || event.code === 'Enter') showOriginal(event);
});
elements.originalButton.addEventListener('keyup', restoreComparison);
elements.originalButton.addEventListener('blur', restoreComparison);

elements.exportButton.addEventListener('click', async () => {
  if (!state.decoded || state.isBusy) return;
  setBusy(true);
  setStatus('Exportを準備しています…');
  try {
    const result = await exportJpeg(state.decoded, {
      strength: Number(elements.strength.value),
      adjustments: adjustments(),
      quality: Number(elements.quality.value),
    }, {
      onPlan: (plan) => {
        elements.exportSize.textContent = plan.wasReduced
          ? `端末上限のため ${plan.width} × ${plan.height} で保存`
          : `${plan.width} × ${plan.height} · Original size`;
      },
      onRetry: (plan) => {
        elements.exportSize.textContent = `メモリ制限のため ${plan.width} × ${plan.height} で再試行`;
        elements.exportSize.classList.add('is-warning');
      },
      onProgress: (progress) => setStatus(`Export ${Math.round(progress * 100)}%`),
    });
    const url = URL.createObjectURL(result.blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = result.filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`保存しました · ${result.dimensions.width} × ${result.dimensions.height}`);
  } catch (error) {
    setStatus(`Exportできませんでした: ${error.message}`, true);
  } finally {
    setBusy(false);
  }
});

window.addEventListener('beforeunload', () => {
  previewRenderer.invalidate();
  disposeDecodedImage(state.decoded);
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
