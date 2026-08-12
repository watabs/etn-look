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

async function measurePreviewExportDifference(page, stageScreenshot, jpeg, geometry) {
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

  return page.evaluate(async ({ boxes, swatches, sourceWidth, sourceHeight }) => {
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
    const stagePixelsPerSourceX = canvasRasterWidth / sourceWidth;
    const stagePixelsPerSourceY = canvasRasterHeight / sourceHeight;
    const exportPixelsPerSourceX = exported.width / sourceWidth;
    const exportPixelsPerSourceY = exported.height / sourceHeight;
    const xOffsets = [-59, -47, -35, -23, -11, 1, 13, 25, 37, 49];
    const yOffsets = [-36, -18, 0, 18, 36];
    const differences = [];
    const perSwatch = [];

    for (const swatch of swatches) {
      const swatchDifferences = [];
      for (const offsetY of yOffsets) {
        for (const offsetX of xOffsets) {
          const sourceX = swatch.x * sourceWidth + offsetX;
          const sourceY = swatch.y * sourceHeight + offsetY;
          const previewRgb = averageRgb(
            stage,
            canvasOriginX + sourceX * stagePixelsPerSourceX,
            canvasOriginY + sourceY * stagePixelsPerSourceY,
            Math.max(1, stagePixelsPerSourceX),
            Math.max(1, stagePixelsPerSourceY),
          );
          const exportRgb = averageRgb(
            exported,
            sourceX * exportPixelsPerSourceX,
            sourceY * exportPixelsPerSourceY,
            Math.max(1, exportPixelsPerSourceX),
            Math.max(1, exportPixelsPerSourceY),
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
    swatches: PREVIEW_EXPORT_SWATCHES,
    sourceWidth: GRADIENT_WIDTH,
    sourceHeight: GRADIENT_HEIGHT,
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

test('rapid Strength sweep preserves ETN100 pixels and only updates compositor opacity', async ({ page }, testInfo) => {
  await page.goto('./');
  await loadPhoto(page);
  const before = await processedPixelSignature(page);
  const durationMs = await page.locator('#strength').evaluate((input) => {
    const started = performance.now();
    for (let value = 0; value <= 100; value += 1) {
      input.value = String(value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return performance.now() - started;
  });

  expect(await processedPixelSignature(page)).toBe(before);
  await expect(page.locator('#processed-clip')).toHaveCSS('opacity', '1');
  await expect(page.locator('#strength-value')).toHaveText('100');
  await testInfo.attach('strength-input-metrics', {
    body: JSON.stringify({ project: testInfo.project.name, updates: 101, durationMs }, null, 2),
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

test('rapid Adjust updates settle on the same pixels as a clean final-only render', async ({ page }) => {
  await page.goto('./');
  const fixture = await createPng(page);
  await loadPhoto(page, 'rapid-adjust.png', fixture);
  const initial = await processedPixelSignature(page);
  await setRangeValue(page, '#contrast', 42);
  await expect.poll(() => processedPixelSignature(page)).not.toBe(initial);
  const cleanFinal = await processedPixelSignature(page);

  await page.reload();
  await loadPhoto(page, 'rapid-adjust.png', fixture);
  await page.locator('#contrast').evaluate((input) => {
    for (const value of [-70, 42]) {
      input.value = String(value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });

  await expect.poll(() => processedPixelSignature(page)).toBe(cleanFinal);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await processedPixelSignature(page)).toBe(cleanFinal);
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

  await setRangeValue(page, '#strength', 100);
  const wrongStrengthJpeg = await downloadJpeg(page);
  const wrongStrength = await measurePreviewExportDifference(page, stageScreenshot, wrongStrengthJpeg, geometry);

  await setRangeValue(page, '#strength', 40);
  await setRangeValue(page, '#clarity', 100);
  const excessClarityJpeg = await downloadJpeg(page);
  const excessClarity = await measurePreviewExportDifference(page, stageScreenshot, excessClarityJpeg, geometry);
  const tolerance = PREVIEW_EXPORT_TOLERANCES[testInfo.project.name];
  const metrics = {
    project: testInfo.project.name,
    tolerance,
    baseline,
    regressionControls: { wrongStrength, excessClarity },
    note: 'Fixture-specific Chromium screenshot/JPEG regional metric; not a universal per-channel guarantee.',
  };
  console.log(`[preview-export-metrics] ${JSON.stringify(metrics)}`);
  await testInfo.attach('preview-export-metrics', {
    body: JSON.stringify(metrics, null, 2),
    contentType: 'application/json',
  });

  expect(baseline.meanAbsoluteRgb).toBeLessThanOrEqual(tolerance.meanAbsoluteRgb);
  expect(baseline.percentile95).toBeLessThanOrEqual(tolerance.percentile95);
  for (const regressionControl of [wrongStrength, excessClarity]) {
    expect(
      regressionControl.meanAbsoluteRgb > tolerance.meanAbsoluteRgb
        || regressionControl.percentile95 > tolerance.percentile95,
    ).toBe(true);
  }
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
