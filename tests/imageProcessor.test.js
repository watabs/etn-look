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

const identityPreset = (overrides = {}) => ({
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  temperature: 0,
  tint: 0,
  magenta: 0,
  saturation: 0,
  vibrance: 0,
  clarity: 0,
  toneCurve: {
    red: [[0, 0], [1, 1]],
    green: [[0, 0], [1, 1]],
    blue: [[0, 0], [1, 1]],
  },
  grading: null,
  hueBands: [],
  ...overrides,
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

const rgbDistance = (before, after) => Math.hypot(
  after[0] - before[0],
  after[1] - before[1],
  after[2] - before[2],
);

const isolatedEffect = (source, overrides, metric = rgbDistance) => {
  const before = processEtn100ImageData(source, {
    clarityRadius: 0,
    preset: identityPreset(),
  }).data;
  const after = processEtn100ImageData(source, {
    clarityRadius: 0,
    preset: identityPreset(overrides),
  }).data;
  return metric(before, after);
};

const skinLike = () => image(58, 49, 42, 255);
const brickLike = () => hslImage(28, 0.55, 0.12);

function assertSkinEffectAttenuated(overrides, metric = rgbDistance) {
  const skinEffect = isolatedEffect(skinLike(), overrides, metric);
  const brickEffect = isolatedEffect(brickLike(), overrides, metric);
  assert.ok(brickEffect > 0.02);
  assert.ok(skinEffect < brickEffect * 0.7, `skin ${skinEffect} must be below brick ${brickEffect}`);
}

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

test('global Saturation runs after Hue Bands so -100 remains achromatic', () => {
  const source = image(150, 90, 90, 255);
  const output = processEtn100ImageData(source, {
    clarityRadius: 0,
    preset: identityPreset({
      saturation: -100,
      hueBands: [{ center: 0, width: 60, hue: 0, saturation: 100, luminance: 0 }],
    }),
  }).data;

  assert.equal(output[0], output[1]);
  assert.equal(output[1], output[2]);
});

test('Vibrance guard is computed after global Saturation', () => {
  const source = hslImage(200, 0.4, 0.5);
  const inputSaturation = pixelHsl(source.data)[1];
  const output = processEtn100ImageData(source, {
    clarityRadius: 0,
    preset: identityPreset({ saturation: -50, vibrance: 100 }),
  }).data;
  const globallyDesaturated = inputSaturation * 0.5;
  const expected = globallyDesaturated + (1 - globallyDesaturated) * 0.34;

  assert.ok(Math.abs(pixelHsl(output)[1] - expected) <= 0.01);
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

test('shadowed low-chroma complexion stays warm and avoids a magenta collapse', () => {
  const source = image(58, 49, 42, 255);
  const before = pixelHsl(source.data);
  const after = pixelHsl(processEtn100ImageData(source, { clarityRadius: 0 }).data);

  assert.ok(after[0] >= 15 && after[0] <= 42);
  assert.ok(after[1] <= 0.28);
  assert.ok(after[2] >= 0.115);
  assert.ok(Math.abs(after[0] - before[0]) <= 15);
});

test('skin protection attenuates isolated Tint more than dark brick', () => {
  assertSkinEffectAttenuated({ tint: 100 });
});

test('skin protection attenuates isolated Magenta more than dark brick', () => {
  assertSkinEffectAttenuated({ magenta: 100 });
});

test('skin protection attenuates isolated midtone grading more than dark brick', () => {
  assertSkinEffectAttenuated({
    grading: {
      shadows: { color: [0, 0, 0], amount: 0 },
      midtones: { color: [1, 0, 1], amount: 0.8 },
      highlights: { color: [1, 1, 1], amount: 0 },
    },
  });
});

test('skin protection attenuates isolated Vibrance more than dark brick', () => {
  const saturationLift = (before, after) => pixelHsl(after)[1] - pixelHsl(before)[1];
  assertSkinEffectAttenuated({ vibrance: 100 }, saturationLift);
});

test('skin protection attenuates an isolated Red Hue Band more than dark brick', () => {
  const saturationLift = (before, after) => pixelHsl(after)[1] - pixelHsl(before)[1];
  assertSkinEffectAttenuated({
    hueBands: [{ center: 355, width: 90, hue: 0, saturation: 100, luminance: 0 }],
  }, saturationLift);
});

test('skin protection attenuates an isolated Magenta Hue Band more than dark brick', () => {
  const saturationLift = (before, after) => pixelHsl(after)[1] - pixelHsl(before)[1];
  assertSkinEffectAttenuated({
    hueBands: [{ center: 315, width: 140, hue: 0, saturation: 100, luminance: 0 }],
  }, saturationLift);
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
