import { processCanvasInTiles } from './imageProcessor.js';

export function estimateSafeDimensions(width, height, capabilities) {
  const maxDimension = capabilities.maxDimension;
  const maxPixels = capabilities.maxPixels;
  const dimensionScale = Math.min(1, maxDimension / Math.max(width, height));
  const areaScale = Math.min(1, Math.sqrt(maxPixels / (width * height)));
  const scale = Math.min(dimensionScale, areaScale);
  const reason = scale === 1 ? null : dimensionScale <= areaScale ? 'canvas-dimension' : 'memory-budget';
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
    originalWidth: width,
    originalHeight: height,
    wasReduced: scale < 1,
    reason,
  };
}

export function getConservativeCapabilities(environment = globalThis) {
  const deviceMemory = environment.navigator?.deviceMemory;
  const userAgent = environment.navigator?.userAgent ?? '';
  const isMobile = /iPhone|iPad|iPod|Android/i.test(userAgent);
  let maxPixels = 24_000_000;
  if (deviceMemory && deviceMemory <= 2) maxPixels = 12_000_000;
  else if (deviceMemory && deviceMemory <= 4) maxPixels = 18_000_000;
  else if (!isMobile && (!deviceMemory || deviceMemory >= 8)) maxPixels = 32_000_000;
  return { maxDimension: isMobile ? 8192 : 12_000, maxPixels };
}

export function makeExportFilename(name) {
  const base = name.replace(/\.[^.]+$/, '') || 'photo';
  return `${base}_ETN.jpg`;
}

function canvasToBlob(canvas, quality) {
  if (typeof canvas.convertToBlob === 'function') {
    return canvas.convertToBlob({ type: 'image/jpeg', quality });
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('JPEG encoding failed')), 'image/jpeg', quality);
  });
}

function defaultCanvasFactory(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  if (canvas.width !== width || canvas.height !== height) throw new Error('Canvas allocation failed');
  return canvas;
}

export async function exportJpeg(decodedImage, settings = {}, callbacks = {}) {
  const capabilities = settings.capabilities ?? getConservativeCapabilities();
  const initialPlan = estimateSafeDimensions(decodedImage.width, decodedImage.height, capabilities);
  callbacks.onPlan?.(initialPlan);
  const canvasFactory = settings.canvasFactory ?? defaultCanvasFactory;
  const retryPlan = estimateSafeDimensions(decodedImage.width, decodedImage.height, {
    maxDimension: Math.max(1, Math.floor(Math.max(initialPlan.width, initialPlan.height) * 0.8)),
    maxPixels: Math.max(1, Math.floor(initialPlan.width * initialPlan.height * 0.64)),
  });
  const plans = [initialPlan, retryPlan];
  let firstError;
  for (let attempt = 0; attempt < plans.length; attempt += 1) {
    const planned = plans[attempt];
    if (attempt === 1) callbacks.onRetry?.(planned, firstError);
    try {
      const canvas = canvasFactory(planned.width, planned.height);
      const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      if (!context) throw new Error('Canvas 2D is unavailable');
      await processCanvasInTiles(decodedImage.source, context, {
        width: planned.width,
        height: planned.height,
        sourceWidth: decodedImage.width,
        sourceHeight: decodedImage.height,
      }, {
        strength: settings.strength,
        adjustments: settings.adjustments,
        tileHeight: settings.tileHeight ?? 256,
        createCanvas: settings.scratchCanvasFactory,
        yieldToMain: settings.yieldToMain,
        onProgress: callbacks.onProgress,
      });
      const blob = await canvasToBlob(canvas, (settings.quality ?? 95) / 100);
      return { blob, filename: makeExportFilename(decodedImage.name), dimensions: planned };
    } catch (error) {
      firstError ??= error;
      if (attempt === plans.length - 1) throw error;
    }
  }
  throw firstError;
}
