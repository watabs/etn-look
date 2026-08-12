import test from 'node:test';
import assert from 'node:assert/strict';

import { estimateSafeDimensions, exportJpeg, makeExportFilename } from '../js/exporter.js';

test('24MP remains full resolution when canvas and memory budgets permit it', () => {
  assert.deepEqual(estimateSafeDimensions(4000, 6000, {
    maxDimension: 8192,
    maxPixels: 32_000_000,
  }), {
    width: 4000,
    height: 6000,
    originalWidth: 4000,
    originalHeight: 6000,
    wasReduced: false,
    reason: null,
  });
});

test('48MP is proportionally reduced under a mobile memory budget', () => {
  const result = estimateSafeDimensions(8064, 6048, {
    maxDimension: 8192,
    maxPixels: 24_000_000,
  });
  assert.equal(result.wasReduced, true);
  assert.equal(result.reason, 'memory-budget');
  assert.ok(result.width * result.height <= 24_000_000);
  assert.ok(Math.abs(result.width / result.height - 4 / 3) < 0.001);
});

test('48MP remains intact only when the measured budget permits it', () => {
  const result = estimateSafeDimensions(8064, 6048, {
    maxDimension: 9000,
    maxPixels: 64_000_000,
  });
  assert.equal(result.wasReduced, false);
  assert.equal(result.width, 8064);
  assert.equal(result.height, 6048);
});

test('export filename removes the original extension safely', () => {
  assert.equal(makeExportFilename('IMG.1234.HEIC'), 'IMG.1234_ETN.jpg');
  assert.equal(makeExportFilename('portrait'), 'portrait_ETN.jpg');
});

test('allocation failure triggers one disclosed reduced-size retry', async () => {
  let allocations = 0;
  const context = {
    drawImage() {},
    getImageData(x, y, width, height) {
      return { data: new Uint8ClampedArray(width * height * 4), width, height };
    },
    createImageData(width, height) {
      return { data: new Uint8ClampedArray(width * height * 4), width, height };
    },
    putImageData() {},
  };
  const canvasFactory = (width, height) => {
    allocations += 1;
    if (allocations === 1) throw new Error('allocation failed');
    return { width, height, getContext: () => context, toBlob: (callback) => callback(new Blob(['jpeg'])) };
  };
  const retries = [];
  const result = await exportJpeg({ source: {}, width: 8, height: 8, name: 'test.heic' }, {
    strength: 0,
    canvasFactory,
    scratchCanvasFactory: (width, height) => ({ width, height, getContext: () => context }),
    capabilities: { maxDimension: 20, maxPixels: 100 },
  }, { onRetry: (plan) => retries.push(plan) });

  assert.equal(allocations, 2);
  assert.equal(retries.length, 1);
  assert.equal(result.dimensions.wasReduced, true);
  assert.ok(result.dimensions.width < 8);
});
