import test from 'node:test';
import assert from 'node:assert/strict';

import { createTilePlan, processImageData, processImageDataInTiles } from '../js/imageProcessor.js';

function makeBoundaryImage(width, height) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const value = y < Math.floor(height / 2) ? 35 + x * 3 : 195 - x * 2;
      data.set([value, value + 4, value + 8, 255], index);
    }
  }
  return { data, width, height };
}

test('middle tiles include a halo but write only their center', () => {
  const tiles = createTilePlan(6000, 4000, 256, 8);
  assert.deepEqual(tiles[0], { readY: 0, readHeight: 264, writeY: 0, writeHeight: 256, cropTop: 0 });
  assert.equal(tiles[1].readY, 248);
  assert.equal(tiles[1].cropTop, 8);
  assert.equal(tiles[1].writeHeight, 256);
  assert.equal(tiles.at(-1).readY + tiles.at(-1).readHeight, 4000);
});

test('tile plan writes every output row exactly once', () => {
  const height = 1031;
  const coverage = new Uint8Array(height);
  for (const tile of createTilePlan(1200, height, 128, 5)) {
    for (let y = tile.writeY; y < tile.writeY + tile.writeHeight; y += 1) coverage[y] += 1;
  }
  assert.ok(coverage.every((count) => count === 1));
});

test('haloed tiled clarity matches a single pass at tile boundaries', () => {
  const source = makeBoundaryImage(17, 23);
  const options = { strength: 100, preset: { clarity: 30 }, clarityRadius: 2 };
  const full = processImageData(source, options);
  const tiled = processImageDataInTiles(source, { ...options, tileHeight: 6 });
  assert.deepEqual([...tiled.data], [...full.data]);
});

test('omitted Clarity radius uses the full-image default for tiled processing', () => {
  const source = makeBoundaryImage(17, 23);
  const options = { strength: 100, preset: { clarity: 30 } };

  assert.deepEqual(
    [...processImageDataInTiles(source, { ...options, tileHeight: 6 }).data],
    [...processImageData(source, options).data],
  );
});

test('haloed tiles match a full pass at Strength 1 and 50', () => {
  const source = makeBoundaryImage(17, 23);
  for (const strength of [1, 50]) {
    const options = { strength, preset: { clarity: 45 }, clarityRadius: 2 };
    assert.deepEqual(
      [...processImageDataInTiles(source, { ...options, tileHeight: 6 }).data],
      [...processImageData(source, options).data],
    );
  }
});
