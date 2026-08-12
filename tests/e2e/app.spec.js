import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const GRADIENT_WIDTH = 900;
const GRADIENT_HEIGHT = 600;
const PREVIEW_EXPORT_SWATCHES = [
  { name: 'shadow-purple', x: 0.17, y: 0.28, color: [52, 42, 76] },
  { name: 'deep-red', x: 0.5, y: 0.28, color: [170, 55, 83] },
  { name: 'sky-blue', x: 0.83, y: 0.28, color: [41, 119, 158] },
  { name: 'skin', x: 0.17, y: 0.72, color: [194, 132, 108] },
  { name: 'forest-green', x: 0.5, y: 0.72, color: [66, 116, 70] },
  { name: 'warm-highlight', x: 0.83, y: 0.72, color: [218, 201, 161] },
];

// Fixture-specific Chromium guardrails derived from the initial desktop/mobile
// screenshot baselines. Screenshot scaling differs by project, so these are not
// a browser-independent promise about any individual RGB channel.
const PREVIEW_EXPORT_TOLERANCES = {
  'chromium-desktop': { meanAbsoluteRgb: 7, percentile95: 12 },
  'mobile-chrome': { meanAbsoluteRgb: 4.5, percentile95: 7.5 },
};
const CLARITY_ORACLE_TOLERANCE = { meanAbsoluteRgb: 0.43, percentile95: 1.25 };

async function createPng(page) {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 180;
    const context = canvas.getContext('2d');
    context.fillStyle = '#b83555';
    context.fillRect(0, 0, 120, 180);
    context.fillStyle = '#287fa4';
    context.fillRect(120, 0, 120, 180);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  return Buffer.from(bytes);
}

async function createGradientSwatchPng(page) {
  const bytes = await page.evaluate(async ({ width, height, swatches }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    const gradient = context.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#121725');
    gradient.addColorStop(0.45, '#697986');
    gradient.addColorStop(1, '#ead7b3');
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);

    for (const swatch of swatches) {
      const centerX = Math.round(swatch.x * width);
      const centerY = Math.round(swatch.y * height);
      const left = centerX - 72;
      const top = centerY - 60;
      for (let offset = 0; offset < 144; offset += 12) {
        const delta = offset / 12 % 2 === 0 ? -18 : 18;
        const channel = (value) => Math.max(0, Math.min(255, value + delta));
        context.fillStyle = `rgb(${swatch.color.map(channel).join(',')})`;
        context.fillRect(left + offset, top, 12, 120);
      }
      const verticalLight = context.createLinearGradient(0, top, 0, top + 120);
      verticalLight.addColorStop(0, 'rgba(255,255,255,0.14)');
      verticalLight.addColorStop(0.5, 'rgba(255,255,255,0)');
      verticalLight.addColorStop(1, 'rgba(0,0,0,0.16)');
      context.fillStyle = verticalLight;
      context.fillRect(left, top, 144, 120);
    }

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return [...new Uint8Array(await blob.arrayBuffer())];
  }, { width: GRADIENT_WIDTH, height: GRADIENT_HEIGHT, swatches: PREVIEW_EXPORT_SWATCHES });
  return Buffer.from(bytes);
}

async function createTransparentImage(page, mimeType) {
  const bytes = await page.evaluate(async ({ type }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 180;
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = 'rgba(220, 80, 50, 0.5)';
    context.fillRect(0, 0, 120, 90);
    context.fillStyle = 'rgba(45, 125, 210, 0.25)';
    context.fillRect(120, 0, 120, 90);
    context.fillStyle = 'rgb(72, 118, 76)';
    context.fillRect(120, 90, 120, 90);
    context.fillStyle = 'rgb(96, 96, 96)';
    context.fillRect(116, 86, 8, 8);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.95));
    if (!blob) throw new Error(`${type} encoding unavailable`);
    return [...new Uint8Array(await blob.arrayBuffer())];
  }, { type: mimeType });
  return Buffer.from(bytes);
}

async function waitForProcessedPreview(page) {
  await expect.poll(() => page.locator('#processed-canvas').evaluate((canvas) => (
    canvas.getContext('2d').getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data[3]
  ))).toBe(255);
}

async function loadPhoto(page, name = 'daily-photo.png', buffer) {
  await page.locator('#file-input').setInputFiles({
    name,
    mimeType: 'image/png',
    buffer: buffer ?? await createPng(page),
  });
  await expect(page.locator('#editor')).toBeVisible();
  await expect(page.locator('#export-button')).toBeEnabled();
  await waitForProcessedPreview(page);
}

async function installProcessedPreviewDrawCounter(page) {
  await page.addInitScript(() => {
    const originalPutImageData = CanvasRenderingContext2D.prototype.putImageData;
    window.__processedPreviewDrawCount = 0;
    CanvasRenderingContext2D.prototype.putImageData = function countedPutImageData(...args) {
      if (this.canvas?.id === 'processed-canvas') window.__processedPreviewDrawCount += 1;
      return originalPutImageData.apply(this, args);
    };
  });
}

async function processedPreviewDrawCount(page) {
  return page.evaluate(() => window.__processedPreviewDrawCount);
}

async function waitForAnimationFrames(page, count = 2) {
  await page.evaluate(async (frameCount) => {
    for (let frame = 0; frame < frameCount; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }, count);
}

async function processedPixelSignature(page) {
  return page.locator('#processed-canvas').evaluate(async (canvas) => {
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const digest = await crypto.subtle.digest('SHA-256', pixels);
    const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${canvas.width}x${canvas.height}:${hash}`;
  });
}

async function setRangeValue(page, selector, value) {
  await page.locator(selector).evaluate((input, next) => {
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

async function expectCompositorState(page, visibility) {
  const layer = page.locator('#processed-clip');
  await expect(layer).toHaveCSS('opacity', '0.4');
  await expect(layer).toHaveCSS('clip-path', 'inset(0px 57% 0px 0px)');
  await expect(layer).toHaveCSS('visibility', visibility);
}

async function downloadJpeg(page) {
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export-button').click();
  const download = await downloadPromise;
  return readFile(await download.path());
}

async function createClarityOraclePngs(page) {
  const result = await page.evaluate(async () => {
    const { blendImageData, processEtn100ImageData, processImageData } = await import('./js/imageProcessor.js');
    const sourceCanvas = document.querySelector('#original-canvas');
    const sourceImageData = sourceCanvas.getContext('2d', { willReadFrequently: true })
      .getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
    const source = {
      data: new Uint8ClampedArray(sourceImageData.data),
      width: sourceImageData.width,
      height: sourceImageData.height,
    };
    const clarityRadius = Math.max(1, Math.min(8, Math.round(Math.max(source.width, source.height) / 1200 * 2)));
    const correct = processImageData(source, { strength: 40, clarityRadius });
    const etn100 = processEtn100ImageData(source, { clarityRadius });
    const identityCurve = [[0, 0], [1, 1]];
    const clarityOnlyPreset = {
      exposure: 0,
      contrast: 0,
      highlights: 0,
      shadows: 0,
      whites: 0,
      blacks: 0,
      saturation: 0,
      vibrance: 0,
      temperature: 0,
      tint: 0,
      magenta: 0,
      clarity: 5,
      toneCurve: { red: identityCurve, green: identityCurve, blue: identityCurve },
      hueBands: [],
      grading: null,
    };
    const clarityAppliedTwice = processEtn100ImageData(etn100, {
      preset: clarityOnlyPreset,
      clarityRadius,
    });
    const doubleClarity = blendImageData(source, clarityAppliedTwice, 40);

    async function encode(imageData) {
      const canvas = document.createElement('canvas');
      canvas.width = imageData.width;
      canvas.height = imageData.height;
      canvas.getContext('2d').putImageData(new ImageData(imageData.data, imageData.width, imageData.height), 0, 0);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      return [...new Uint8Array(await blob.arrayBuffer())];
    }

    return {
      correct: await encode(correct),
      doubleClarity: await encode(doubleClarity),
    };
  });
  return {
    correct: Buffer.from(result.correct),
    doubleClarity: Buffer.from(result.doubleClarity),
  };
}

async function measurePreviewExportDifference(
  page,
  stageScreenshot,
  jpeg,
  geometry,
  minimumSampleRadius = 1,
  fixture = {},
) {
  const {
    swatches = PREVIEW_EXPORT_SWATCHES,
    sourceWidth = GRADIENT_WIDTH,
    sourceHeight = GRADIENT_HEIGHT,
    xOffsets = [-60, -48, -36, -24, -12, 0, 12, 24, 36, 48],
    yOffsets = [-36, -18, 0, 18, 36],
  } = fixture;
  await page.evaluate(() => {
    for (const id of ['qa-stage-screenshot', 'qa-export-jpeg']) {
      document.querySelector(`#${id}`)?.remove();
      const input = document.createElement('input');
      input.type = 'file';
      input.id = id;
      input.hidden = true;
      document.body.append(input);
    }
  });
  await page.locator('#qa-stage-screenshot').setInputFiles({
    name: 'stage.png',
    mimeType: 'image/png',
    buffer: stageScreenshot,
  });
  await page.locator('#qa-export-jpeg').setInputFiles({
    name: 'export.jpg',
    mimeType: 'image/jpeg',
    buffer: jpeg,
  });

  return page.evaluate(async ({ boxes, swatches: sampleSwatches, sourceWidth: width, sourceHeight: height, sampleRadius, xOffsets: xSamples, yOffsets: ySamples }) => {
    async function raster(inputId) {
      const bitmap = await createImageBitmap(document.querySelector(`#${inputId}`).files[0]);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      return {
        width: canvas.width,
        height: canvas.height,
        pixels: context.getImageData(0, 0, canvas.width, canvas.height).data,
      };
    }

    function averageRgb(image, centerX, centerY, radiusX, radiusY) {
      const left = Math.max(0, Math.floor(centerX - radiusX));
      const right = Math.min(image.width - 1, Math.ceil(centerX + radiusX));
      const top = Math.max(0, Math.floor(centerY - radiusY));
      const bottom = Math.min(image.height - 1, Math.ceil(centerY + radiusY));
      const totals = [0, 0, 0];
      let count = 0;
      for (let y = top; y <= bottom; y += 1) {
        for (let x = left; x <= right; x += 1) {
          const index = (y * image.width + x) * 4;
          totals[0] += image.pixels[index];
          totals[1] += image.pixels[index + 1];
          totals[2] += image.pixels[index + 2];
          count += 1;
        }
      }
      return totals.map((total) => total / count);
    }

    const [stage, exported] = await Promise.all([
      raster('qa-stage-screenshot'),
      raster('qa-export-jpeg'),
    ]);
    const stageScaleX = stage.width / boxes.stage.width;
    const stageScaleY = stage.height / boxes.stage.height;
    const canvasOriginX = (boxes.canvas.x - boxes.stage.x) * stageScaleX;
    const canvasOriginY = (boxes.canvas.y - boxes.stage.y) * stageScaleY;
    const canvasRasterWidth = boxes.canvas.width * stageScaleX;
    const canvasRasterHeight = boxes.canvas.height * stageScaleY;
    const stagePixelsPerSourceX = canvasRasterWidth / width;
    const stagePixelsPerSourceY = canvasRasterHeight / height;
    const exportPixelsPerSourceX = exported.width / width;
    const exportPixelsPerSourceY = exported.height / height;
    const differences = [];
    const perSwatch = [];

    for (const swatch of sampleSwatches) {
      const swatchDifferences = [];
      for (const offsetY of ySamples) {
        for (const offsetX of xSamples) {
          const sourceX = swatch.x * width + offsetX;
          const sourceY = swatch.y * height + offsetY;
          const previewRgb = averageRgb(
            stage,
            canvasOriginX + sourceX * stagePixelsPerSourceX,
            canvasOriginY + sourceY * stagePixelsPerSourceY,
            sampleRadius === 0 ? 0 : Math.max(sampleRadius, stagePixelsPerSourceX),
            sampleRadius === 0 ? 0 : Math.max(sampleRadius, stagePixelsPerSourceY),
          );
          const exportRgb = averageRgb(
            exported,
            sourceX * exportPixelsPerSourceX,
            sourceY * exportPixelsPerSourceY,
            sampleRadius === 0 ? 0 : Math.max(sampleRadius, exportPixelsPerSourceX),
            sampleRadius === 0 ? 0 : Math.max(sampleRadius, exportPixelsPerSourceY),
          );
          for (let channel = 0; channel < 3; channel += 1) {
            const difference = Math.abs(previewRgb[channel] - exportRgb[channel]);
            differences.push(difference);
            swatchDifferences.push(difference);
          }
        }
      }
      perSwatch.push({
        name: swatch.name,
        meanAbsoluteRgb: swatchDifferences.reduce((sum, value) => sum + value, 0) / swatchDifferences.length,
      });
    }

    differences.sort((left, right) => left - right);
    return {
      meanAbsoluteRgb: differences.reduce((sum, value) => sum + value, 0) / differences.length,
      percentile95: differences[Math.ceil(differences.length * 0.95) - 1],
      maxDifference: differences.at(-1),
      sampleCount: differences.length,
      stageRaster: { width: stage.width, height: stage.height },
      exportRaster: { width: exported.width, height: exported.height },
      perSwatch,
    };
  }, {
    boxes: geometry,
    swatches,
    sourceWidth,
    sourceHeight,
    sampleRadius: minimumSampleRadius,
    xOffsets,
    yOffsets,
  });
}

test('mobile and desktop opening screen has no horizontal overflow', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'ETN LOOK' })).toBeVisible();
  await expect(page.getByText('Select photo')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
});

test('photo workflow updates strength, comparison, adjustment, and JPEG export', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto('./');
  await loadPhoto(page);
  await expect(page.locator('#export-button')).toBeInViewport();

  const etn100Signature = await processedPixelSignature(page);
  const [originalBox, processedBox] = await Promise.all([
    page.locator('#original-canvas').boundingBox(),
    page.locator('#processed-canvas').boundingBox(),
  ]);
  expect(processedBox).toEqual(originalBox);

  await page.locator('#strength').fill('0');
  await expect(page.locator('#processed-clip')).toHaveCSS('opacity', '0');
  expect(await processedPixelSignature(page)).toBe(etn100Signature);
  await page.locator('#strength').fill('100');
  await expect(page.locator('#processed-clip')).toHaveCSS('opacity', '1');
  expect(await processedPixelSignature(page)).toBe(etn100Signature);

  await page.locator('#compare-slider').fill('43');
  await expect(page.locator('#processed-clip')).toHaveAttribute('style', /inset\(0px 57% 0px 0px\)/);
  await page.locator('#original-button').dispatchEvent('pointerdown', { pointerId: 1 });
  await expect(page.locator('#processed-clip')).toHaveCSS('visibility', 'hidden');
  await page.locator('#original-button').dispatchEvent('pointerup', { pointerId: 1 });
  await expect(page.locator('#processed-clip')).not.toHaveCSS('visibility', 'hidden');

  await page.locator('#adjust-panel').evaluate((details) => { details.open = true; });
  await page.locator('#magenta').fill('20');
  await expect(page.locator('output[for="magenta"]')).toHaveText('20');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export-button').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('daily-photo_ETN.jpg');
  await expect(page.locator('#status')).toContainText('保存しました');
  expect(pageErrors).toEqual([]);
});

test('rapid Strength sweep changes opacity without redrawing ETN100, while Adjust redraws it', async ({ page }, testInfo) => {
  await installProcessedPreviewDrawCounter(page);
  await page.goto('./');
  await loadPhoto(page);
  await waitForAnimationFrames(page);
  const before = await processedPixelSignature(page);
  const drawsBeforeStrength = await processedPreviewDrawCount(page);
  const durationMs = await page.locator('#strength').evaluate((input) => {
    const started = performance.now();
    for (let value = 0; value <= 100; value += 1) {
      input.value = String(value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return performance.now() - started;
  });
  await waitForAnimationFrames(page);
  const drawsAfterStrength = await processedPreviewDrawCount(page);

  expect(await processedPixelSignature(page)).toBe(before);
  expect(drawsAfterStrength).toBe(drawsBeforeStrength);
  await expect(page.locator('#processed-clip')).toHaveCSS('opacity', '1');
  await expect(page.locator('#strength-value')).toHaveText('100');
  await setRangeValue(page, '#contrast', 35);
  await expect.poll(() => processedPreviewDrawCount(page)).toBeGreaterThan(drawsBeforeStrength);
  await testInfo.attach('strength-input-metrics', {
    body: JSON.stringify({
      project: testInfo.project.name,
      updates: 101,
      durationMs,
      drawsBeforeStrength,
      drawsAfterStrength,
      drawsAfterAdjust: await processedPreviewDrawCount(page),
    }, null, 2),
    contentType: 'application/json',
  });
});

test('Contrast adjustment regenerates ETN100 canvas pixels', async ({ page }) => {
  await page.goto('./');
  await loadPhoto(page);
  const before = await processedPixelSignature(page);

  await setRangeValue(page, '#contrast', 35);

  await expect.poll(() => processedPixelSignature(page)).not.toBe(before);
  await expect(page.locator('output[for="contrast"]')).toHaveText('35');
});

test('preview renderer ignores a stale callback forced to run after the newest callback', async ({ page }) => {
  await page.goto('./');
  const result = await page.evaluate(async () => {
    const { createPreviewRenderer } = await import('./js/previewRenderer.js');
    const frames = new Map();
    const canceledFrames = [];
    let nextFrame = 0;
    let drawCount = 0;
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const renderer = createPreviewRenderer({
      process: (_source, { adjustments }) => new ImageData(
        new Uint8ClampedArray([adjustments.contrast, 0, 0, 255]),
        1,
        1,
      ),
      draw: (processed) => {
        drawCount += 1;
        context.putImageData(processed, 0, 0);
      },
      requestFrame: (callback) => {
        const id = ++nextFrame;
        frames.set(id, callback);
        return id;
      },
      cancelFrame: (id) => canceledFrames.push(id),
    });
    renderer.setSource(new ImageData(new Uint8ClampedArray([1, 2, 3, 255]), 1, 1));
    renderer.schedule({ contrast: 20 });
    renderer.schedule({ contrast: 80 });
    for (const callback of [...frames.values()].reverse()) callback();
    return {
      drawCount,
      finalPixel: [...context.getImageData(0, 0, 1, 1).data],
      canceledFrames,
    };
  });

  expect(result.finalPixel).toEqual([80, 0, 0, 255]);
  expect(result.drawCount).toBe(1);
  expect(result.canceledFrames).toEqual([1]);
});

test('Original hold restores Strength opacity and Before/After boundary for pointer and keyboard exits', async ({ page }) => {
  await page.goto('./');
  await loadPhoto(page);
  await setRangeValue(page, '#strength', 40);
  await setRangeValue(page, '#compare-slider', 43);
  const etn100Signature = await processedPixelSignature(page);
  await expectCompositorState(page, 'visible');

  const originalButton = page.locator('#original-button');
  const buttonBox = await originalButton.boundingBox();
  await page.mouse.move(buttonBox.x + buttonBox.width / 2, buttonBox.y + buttonBox.height / 2);
  await page.mouse.down();
  await expectCompositorState(page, 'hidden');
  await page.mouse.up();
  await expectCompositorState(page, 'visible');

  await page.mouse.down();
  await expectCompositorState(page, 'hidden');
  await originalButton.dispatchEvent('pointercancel', { pointerId: 1, pointerType: 'mouse', isPrimary: true });
  await expectCompositorState(page, 'visible');
  await page.mouse.up();

  await originalButton.focus();
  await page.keyboard.down('Space');
  await expectCompositorState(page, 'hidden');
  await page.keyboard.up('Space');
  await expectCompositorState(page, 'visible');
  expect(await processedPixelSignature(page)).toBe(etn100Signature);
});

test('Strength 40 composited preview stays within empirical Chromium tolerance of JPEG export', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.goto('./');
  const fixture = await createGradientSwatchPng(page);
  await loadPhoto(page, 'gradient-swatches.png', fixture);
  await setRangeValue(page, '#strength', 40);
  await expect(page.locator('#processed-clip')).toHaveCSS('opacity', '0.4');
  await setRangeValue(page, '#compare-slider', 100);
  await page.locator('#quality').selectOption('100');

  const [stageBox, canvasBox] = await Promise.all([
    page.locator('#photo-stage').boundingBox(),
    page.locator('#original-canvas').boundingBox(),
  ]);
  const geometry = { stage: stageBox, canvas: canvasBox };
  const stageScreenshot = await page.locator('#photo-stage').screenshot({ type: 'png', animations: 'disabled' });
  const baselineJpeg = await downloadJpeg(page);
  const baseline = await measurePreviewExportDifference(page, stageScreenshot, baselineJpeg, geometry);
  const oraclePngs = await createClarityOraclePngs(page);
  const fullResolutionGeometry = {
    stage: { x: 0, y: 0, width: GRADIENT_WIDTH, height: GRADIENT_HEIGHT },
    canvas: { x: 0, y: 0, width: GRADIENT_WIDTH, height: GRADIENT_HEIGHT },
  };
  const correctOnePass = await measurePreviewExportDifference(
    page,
    oraclePngs.correct,
    baselineJpeg,
    fullResolutionGeometry,
    0,
  );
  const doubleClarity = await measurePreviewExportDifference(
    page,
    oraclePngs.doubleClarity,
    baselineJpeg,
    fullResolutionGeometry,
    0,
  );

  await setRangeValue(page, '#strength', 100);
  const wrongStrengthJpeg = await downloadJpeg(page);
  const wrongStrength = await measurePreviewExportDifference(page, stageScreenshot, wrongStrengthJpeg, geometry);

  const tolerance = PREVIEW_EXPORT_TOLERANCES[testInfo.project.name];
  const metrics = {
    project: testInfo.project.name,
    tolerance,
    clarityOracleTolerance: CLARITY_ORACLE_TOLERANCE,
    baseline,
    processingOracle: { correctOnePass, doubleClarity },
    regressionControls: { wrongStrength, doubleClarity },
    note: 'Fixture-specific Chromium screenshot/JPEG regional metric; not a universal per-channel guarantee.',
  };
  console.log(`[preview-export-metrics] ${JSON.stringify(metrics)}`);
  await testInfo.attach('preview-export-metrics', {
    body: JSON.stringify(metrics, null, 2),
    contentType: 'application/json',
  });

  expect(baseline.meanAbsoluteRgb).toBeLessThanOrEqual(tolerance.meanAbsoluteRgb);
  expect(baseline.percentile95).toBeLessThanOrEqual(tolerance.percentile95);
  expect(correctOnePass.meanAbsoluteRgb).toBeLessThanOrEqual(CLARITY_ORACLE_TOLERANCE.meanAbsoluteRgb);
  expect(correctOnePass.percentile95).toBeLessThanOrEqual(CLARITY_ORACLE_TOLERANCE.percentile95);
  expect(
    wrongStrength.meanAbsoluteRgb > tolerance.meanAbsoluteRgb
      || wrongStrength.percentile95 > tolerance.percentile95,
  ).toBe(true);
  expect(
    doubleClarity.meanAbsoluteRgb > CLARITY_ORACLE_TOLERANCE.meanAbsoluteRgb
      || doubleClarity.percentile95 > CLARITY_ORACLE_TOLERANCE.percentile95,
  ).toBe(true);
});

test('transparent PNG and WebP use the same opaque black matte in Preview and JPEG export', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.goto('./');
  const results = [];
  const samples = [
    { name: 'half-alpha-red', x: 0.25, y: 0.25 },
    { name: 'quarter-alpha-blue', x: 0.75, y: 0.25 },
    { name: 'fully-transparent', x: 0.25, y: 0.75 },
    { name: 'opaque-green', x: 0.75, y: 0.75 },
  ];

  for (const [extension, mimeType] of [['png', 'image/png'], ['webp', 'image/webp']]) {
    const input = await createTransparentImage(page, mimeType);
    await loadPhoto(page, `transparent.${extension}`, input);
    const originalSamples = await page.locator('#original-canvas').evaluate((canvas) => {
      const context = canvas.getContext('2d', { willReadFrequently: true });
      return [[60, 45], [180, 45], [60, 135], [180, 135]].map(([x, y]) => (
        [...context.getImageData(x, y, 1, 1).data]
      ));
    });
    for (const sample of originalSamples) expect(sample[3]).toBe(255);
    expect(originalSamples[2].slice(0, 3).every((channel) => channel <= 2)).toBe(true);

    await setRangeValue(page, '#strength', 40);
    await setRangeValue(page, '#compare-slider', 100);
    await page.locator('#quality').selectOption('100');
    const [stageBox, canvasBox] = await Promise.all([
      page.locator('#photo-stage').boundingBox(),
      page.locator('#original-canvas').boundingBox(),
    ]);
    const screenshot = await page.locator('#photo-stage').screenshot({ type: 'png', animations: 'disabled' });
    const jpeg = await downloadJpeg(page);
    const metrics = await measurePreviewExportDifference(
      page,
      screenshot,
      jpeg,
      { stage: stageBox, canvas: canvasBox },
      3,
      {
        swatches: samples,
        sourceWidth: 240,
        sourceHeight: 180,
        xOffsets: [0],
        yOffsets: [0],
      },
    );
    results.push({ extension, metrics, originalSamples });
    expect(metrics.meanAbsoluteRgb).toBeLessThanOrEqual(6);
    expect(metrics.percentile95).toBeLessThanOrEqual(12);
  }

  console.log(`[transparent-preview-export-metrics] ${JSON.stringify({ project: testInfo.project.name, results })}`);
  await testInfo.attach('transparent-preview-export-metrics', {
    body: JSON.stringify({ project: testInfo.project.name, results }, null, 2),
    contentType: 'application/json',
  });
});

test('drag and drop loads a supported photo', async ({ page }) => {
  await page.goto('./');
  const png = await createPng(page);
  const dataTransfer = await page.evaluateHandle(({ bytes }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)], 'drop.png', { type: 'image/png' }));
    return transfer;
  }, { bytes: [...png] });
  await page.locator('#drop-zone').dispatchEvent('drop', { dataTransfer });
  await expect(page.locator('#editor')).toBeVisible();
});

test('browser-native JPEG, PNG, and WebP inputs share the editor pipeline', async ({ page }) => {
  await page.goto('./');
  for (const [extension, mimeType] of [['jpg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']]) {
    const bytes = await page.evaluate(async (type) => {
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 24;
      const context = canvas.getContext('2d');
      context.fillStyle = '#a82d50';
      context.fillRect(0, 0, 16, 24);
      context.fillStyle = '#2b7b9d';
      context.fillRect(16, 0, 16, 24);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.95));
      return [...new Uint8Array(await blob.arrayBuffer())];
    }, mimeType);
    await page.locator('#file-input').setInputFiles({
      name: `native.${extension}`,
      mimeType,
      buffer: Buffer.from(bytes),
    });
    await expect(page.locator('#editor')).toBeVisible();
    await expect(page.locator('#export-size')).toContainText('32 × 24');
  }
});

test('keyboard comparison never leaves Original mode stuck', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto('./');
  await loadPhoto(page);
  await page.locator('#original-button').focus();
  await page.keyboard.down('Space');
  await expect(page.locator('#processed-clip')).toHaveCSS('visibility', 'hidden');
  await page.keyboard.up('Space');
  await expect(page.locator('#processed-clip')).not.toHaveCSS('visibility', 'hidden');
  await page.locator('#compare-slider').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#compare-slider')).toHaveValue('99');
  expect(pageErrors).toEqual([]);
});
