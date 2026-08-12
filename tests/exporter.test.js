import test from 'node:test';
import assert from 'node:assert/strict';

import { processEtn100ImageData } from '../js/imageProcessor.js';
import { estimateSafeDimensions, exportJpeg, makeExportFilename } from '../js/exporter.js';

function makeHardEdgeImage(width, height) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const value = y < Math.floor(height / 2) ? 24 : 216;
      data.set([value, value, value, 255], index);
    }
  }
  return { data, width, height };
}

function copyRegion(source, sourceX, sourceY, width, height, destination, destinationX, destinationY) {
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sourceOffset = ((sourceY + y) * source.width + sourceX + x) * 4;
      const destinationOffset = ((destinationY + y) * destination.width + destinationX + x) * 4;
      destination.data.set(source.data.subarray(sourceOffset, sourceOffset + 4), destinationOffset);
    }
  }
}

function makeCanvas(width, height) {
  const imageData = { data: new Uint8ClampedArray(width * height * 4), width, height };
  const context = {
    fillRect() {},
    drawImage(source, sourceX, sourceY, sourceWidth, sourceHeight, destinationX, destinationY, destinationWidth, destinationHeight) {
      assert.equal(sourceWidth, destinationWidth);
      assert.equal(sourceHeight, destinationHeight);
      copyRegion(source, sourceX, sourceY, sourceWidth, sourceHeight, imageData, destinationX, destinationY);
    },
    getImageData(x, y, regionWidth, regionHeight) {
      const result = { data: new Uint8ClampedArray(regionWidth * regionHeight * 4), width: regionWidth, height: regionHeight };
      copyRegion(imageData, x, y, regionWidth, regionHeight, result, 0, 0);
      return result;
    },
    createImageData(regionWidth, regionHeight) {
      return { data: new Uint8ClampedArray(regionWidth * regionHeight * 4), width: regionWidth, height: regionHeight };
    },
    putImageData(input, x, y) {
      copyRegion(input, 0, 0, input.width, input.height, imageData, x, y);
    },
  };
  return {
    width,
    height,
    imageData,
    getContext: () => context,
    toBlob: (callback) => callback(new Blob(['jpeg'])),
  };
}

function midpoint(original, etn100) {
  const output = new Uint8ClampedArray(original.data);
  for (let index = 0; index < output.length; index += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      output[index + channel] = original.data[index + channel]
        + (etn100.data[index + channel] - original.data[index + channel]) * 0.5;
    }
  }
  return output;
}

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
    fillRect() {},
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

test('retry reduction is orientation-independent for portrait and landscape equivalents', async () => {
  const context = {
    fillRect() {},
    drawImage() {},
    getImageData(x, y, width, height) {
      return { data: new Uint8ClampedArray(width * height * 4), width, height };
    },
    createImageData(width, height) {
      return { data: new Uint8ClampedArray(width * height * 4), width, height };
    },
    putImageData() {},
  };

  async function retryDimensions(width, height) {
    let allocations = 0;
    const retries = [];
    const result = await exportJpeg({ source: {}, width, height, name: 'retry.png' }, {
      strength: 0,
      tileHeight: height,
      canvasFactory: (canvasWidth, canvasHeight) => {
        allocations += 1;
        if (allocations === 1) throw new Error('allocation failed');
        return {
          width: canvasWidth,
          height: canvasHeight,
          getContext: () => context,
          toBlob: (callback) => callback(new Blob(['jpeg'])),
        };
      },
      scratchCanvasFactory: (canvasWidth, canvasHeight) => ({
        width: canvasWidth,
        height: canvasHeight,
        getContext: () => context,
      }),
      capabilities: { maxDimension: 1000, maxPixels: 1_000_000 },
      yieldToMain: async () => {},
    }, { onRetry: (plan) => retries.push(plan) });
    assert.equal(retries.length, 1);
    return result.dimensions;
  }

  const portrait = await retryDimensions(400, 600);
  const landscape = await retryDimensions(600, 400);

  assert.deepEqual([portrait.width, portrait.height], [320, 480]);
  assert.deepEqual([landscape.width, landscape.height], [480, 320]);
  assert.equal(portrait.width * portrait.height, 400 * 600 * 0.64);
  assert.equal(landscape.width * landscape.height, 600 * 400 * 0.64);
});

test('export tiles preserve Strength 0 and use the ETN100 midpoint at Strength 50', async () => {
  const source = makeHardEdgeImage(17, 23);
  const outputCanvases = [];
  const canvasFactory = (width, height) => {
    const canvas = makeCanvas(width, height);
    outputCanvases.push(canvas);
    return canvas;
  };
  const settings = {
    canvasFactory,
    scratchCanvasFactory: makeCanvas,
    capabilities: { maxDimension: 30, maxPixels: 600 },
    tileHeight: 6,
  };

  await exportJpeg({ source, width: source.width, height: source.height, name: 'edge.heic' }, {
    ...settings,
    strength: 0,
  });
  assert.deepEqual([...outputCanvases[0].imageData.data], [...source.data]);

  await exportJpeg({ source, width: source.width, height: source.height, name: 'edge.heic' }, {
    ...settings,
    strength: 50,
  });
  const etn100 = processEtn100ImageData(source, { clarityRadius: 1 });
  assert.deepEqual([...outputCanvases[1].imageData.data], [...midpoint(source, etn100)]);
});
