import test from 'node:test';
import assert from 'node:assert/strict';

import { hslToRgb, rgbToHsl } from '../js/colorMath.js';
import { blendImageData, processEtn100ImageData, processImageData } from '../js/imageProcessor.js';

const image = (...bytes) => ({
  data: new Uint8ClampedArray(bytes),
  width: bytes.length / 4,
  height: 1,
});

const edgeImage = (width, height) => ({
  data: new Uint8ClampedArray(Array.from({ length: width * height * 4 }, (_, index) => {
    const channel = index % 4;
    if (channel === 3) return 255;
    const x = Math.floor(index / 4) % width;
    return x < Math.floor(width / 2) ? 45 : 205;
  })),
  width,
  height,
});

const clarityOnlyPreset = (clarity) => ({
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  temperature: 0,
  tint: 0,
  saturation: 0,
  vibrance: 0,
  clarity,
  hueBands: [],
});

const hslImage = (hue, saturation, lightness) => image(
  ...hslToRgb(hue, saturation, lightness).map((channel) => Math.round(channel * 255)),
  255,
);

const pixelHsl = (pixels, offset = 0) => rgbToHsl(
  ...[...pixels].slice(offset, offset + 3).map((channel) => channel / 255),
);

const average = (pixels, offset) => (
  pixels[offset] + pixels[offset + 1] + pixels[offset + 2]
) / 3;

const byteChroma = (pixels, offset) => (
  Math.max(pixels[offset], pixels[offset + 1], pixels[offset + 2])
  - Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2])
) / 255;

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
  assert.ok(output.data[12] > output.data[13]);
  assert.ok(output.data[13] > output.data[14]);
  assert.equal(output.data[3], 255);
});

test('v0.2 deepens blacks without crushing nearby shadows and preserves highlight separation', () => {
  const source = image(
    8, 8, 8, 255,
    18, 18, 18, 255,
    242, 238, 232, 255,
    250, 246, 240, 255,
  );
  const output = processEtn100ImageData(source, { clarityRadius: 0 }).data;

  assert.ok(average(output, 0) < 8);
  assert.ok(average(output, 4) < 18);
  assert.ok(output[4] > output[0] && output[5] > output[1] && output[6] > output[2]);
  assert.ok(average(output, 4) - average(output, 0) >= 4);

  assert.ok(output[8] < 255 && output[9] < 255 && output[10] < 255);
  assert.ok(output[12] < 255 && output[13] < 255 && output[14] < 255);
  assert.ok(output[8] > output[9] && output[9] > output[10]);
  assert.ok(output[12] > output[13] && output[13] > output[14]);
  assert.ok(average(output, 12) - average(output, 8) >= 3);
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

test('strength 1 blends one percent of the complete clarity result', () => {
  const source = edgeImage(9, 9);
  const etn100 = processEtn100ImageData(source, { preset: clarityOnlyPreset(70), clarityRadius: 2 });
  const expected = blendImageData(source, etn100, 1);
  const actual = processImageData(source, { strength: 1, preset: clarityOnlyPreset(70), clarityRadius: 2 });
  assert.deepEqual([...actual.data], [...expected.data]);
  assert.notDeepEqual([...actual.data], [...etn100.data]);
});

test('strength 50 is the exact midpoint of original and ETN100', () => {
  const source = image(30, 90, 160, 255, 220, 80, 50, 255);
  const etn100 = processEtn100ImageData(source);
  assert.deepEqual(
    [...processImageData(source, { strength: 50 }).data],
    [...blendImageData(source, etn100, 50).data],
  );
});

test('strength 100 equals the complete ETN100 result', () => {
  const source = edgeImage(9, 9);
  assert.deepEqual(
    [...processImageData(source, { strength: 100, clarityRadius: 2 }).data],
    [...processEtn100ImageData(source, { clarityRadius: 2 }).data],
  );
});

test('skin stays natural while high-chroma dark brick keeps red-brown depth', () => {
  const skin = hslImage(30, 0.35, 0.62);
  const brick = hslImage(30, 0.78, 0.35);
  const skinBefore = pixelHsl(skin.data);
  const brickBefore = pixelHsl(brick.data);
  const skinAfter = pixelHsl(processEtn100ImageData(skin, { clarityRadius: 0 }).data);
  const brickAfter = pixelHsl(processEtn100ImageData(brick, { clarityRadius: 0 }).data);

  const skinChromaLift = skinAfter[1] - skinBefore[1];
  const brickChromaLift = brickAfter[1] - brickBefore[1];
  assert.ok(skinAfter[0] >= 20 && skinAfter[0] <= 36);
  assert.ok(skinChromaLift <= 0.18);
  assert.ok(brickChromaLift >= 0.2);
  assert.ok(brickChromaLift > skinChromaLift);
  assert.ok(brickAfter[0] >= 8 && brickAfter[0] <= 35);
  assert.ok(brickAfter[2] <= brickBefore[2]);
});

test('dark high-chroma wood and soil remain red-brown instead of receiving full skin protection', () => {
  const source = image(127, 56, 24, 255, 91, 44, 24, 255);
  const output = processEtn100ImageData(source, { clarityRadius: 0 }).data;
  const wood = pixelHsl(output, 0);
  const soil = pixelHsl(output, 4);

  assert.ok(wood[0] >= 5 && wood[0] <= 32);
  assert.ok(wood[1] >= 0.72);
  assert.ok(wood[2] >= 0.2 && wood[2] <= 0.34);
  assert.ok(byteChroma(output, 0) >= 0.42);
  assert.ok(soil[0] >= 3 && soil[0] <= 30);
  assert.ok(soil[1] >= 0.65);
  assert.ok(soil[2] >= 0.12 && soil[2] <= 0.27);
  assert.ok(byteChroma(output, 4) >= 0.24);
});
