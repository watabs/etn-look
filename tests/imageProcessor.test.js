import test from 'node:test';
import assert from 'node:assert/strict';

import { processImageData } from '../js/imageProcessor.js';

const image = (...bytes) => ({
  data: new Uint8ClampedArray(bytes),
  width: bytes.length / 4,
  height: 1,
});

test('strength zero preserves every channel exactly', () => {
  const source = image(12, 34, 56, 78, 240, 220, 200, 255);
  const output = processImageData(source, { strength: 0 });
  assert.deepEqual([...output.data], [...source.data]);
  assert.notEqual(output.data, source.data);
});

test('strength 100 changes neutral, red, and blue while retaining highlight detail', () => {
  const source = image(110, 110, 110, 255, 170, 50, 60, 255, 45, 100, 180, 255, 246, 244, 242, 255);
  const output = processImageData(source, { strength: 100 });
  assert.notDeepEqual([...output.data], [...source.data]);
  assert.ok(output.data[12] < 255 && output.data[13] < 255 && output.data[14] < 255);
  assert.equal(output.data[3], 255);
});

test('vibrance gives a larger saturation lift to muted colors than saturated colors', () => {
  const muted = image(130, 100, 105, 255);
  const saturated = image(220, 30, 60, 255);
  const options = { strength: 100, preset: { saturation: 0, vibrance: 35 } };
  const mutedOut = processImageData(muted, options).data;
  const saturatedOut = processImageData(saturated, options).data;
  const spread = (pixels) => Math.max(...pixels.slice(0, 3)) - Math.min(...pixels.slice(0, 3));
  assert.ok(spread(mutedOut) - spread(muted.data) > spread(saturatedOut) - spread(saturated.data));
});

test('adjustments are applied relative to the ETN preset', () => {
  const source = image(100, 110, 120, 255);
  const base = processImageData(source, { strength: 100 });
  const adjusted = processImageData(source, { strength: 100, adjustments: { exposure: 20 } });
  assert.ok(adjusted.data[0] > base.data[0]);
  assert.ok(adjusted.data[1] > base.data[1]);
  assert.ok(adjusted.data[2] > base.data[2]);
});
