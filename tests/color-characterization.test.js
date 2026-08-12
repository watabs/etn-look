import test from 'node:test';
import assert from 'node:assert/strict';

import { rgbToHsl, skinProtectionWeight, smoothRangeWeight } from '../js/colorMath.js';
import { processImageData } from '../js/imageProcessor.js';

const image = (red, green, blue) => ({
  data: new Uint8ClampedArray([red, green, blue, 255]),
  width: 1,
  height: 1,
});

const parseHex = (hex) => hex.match(/[0-9a-f]{2}/gi).map((channel) => Number.parseInt(channel, 16));

const chromaOf = (channels) => (Math.max(...channels) - Math.min(...channels)) / 255;
const relativeLuminanceOf = ([red, green, blue]) => (
  red * 0.2126 + green * 0.7152 + blue * 0.0722
) / 255;

function processSwatches(swatches) {
  return Object.fromEntries(Object.entries(swatches).map(([name, hex]) => {
    const input = parseHex(hex);
    const output = [...processImageData(image(...input), { strength: 100, clarityRadius: 0 }).data].slice(0, 3);
    return [name, {
      input,
      output,
      chromaDelta: chromaOf(output) - chromaOf(input),
      outputHue: rgbToHsl(...output.map((channel) => channel / 255))[0],
      outputLuminance: relativeLuminanceOf(output),
    }];
  }));
}

test('smooth range gates fade at both boundaries without exceeding their normalized range', () => {
  assert.equal(smoothRangeWeight(0.08, 0.08, 0.18, 0.55, 0.72), 0);
  assert.equal(smoothRangeWeight(0.18, 0.08, 0.18, 0.55, 0.72), 1);
  assert.equal(smoothRangeWeight(0.55, 0.08, 0.18, 0.55, 0.72), 1);
  assert.equal(smoothRangeWeight(0.72, 0.08, 0.18, 0.55, 0.72), 0);
  assert.ok(smoothRangeWeight(0.13, 0.08, 0.18, 0.55, 0.72) > 0);
  assert.ok(smoothRangeWeight(0.13, 0.08, 0.18, 0.55, 0.72) < 1);
  assert.ok(smoothRangeWeight(0.63, 0.08, 0.18, 0.55, 0.72) > 0);
  assert.ok(smoothRangeWeight(0.63, 0.08, 0.18, 0.55, 0.72) < 1);
});

test('skin protection prefers skin-like chroma and lightness over brick, wood, and soil colors', () => {
  const skin = skinProtectionWeight(30, 0.35, 0.62);
  const saturatedBrick = skinProtectionWeight(30, 0.78, 0.35);
  const darkWood = skinProtectionWeight(30, 0.42, 0.12);

  assert.ok(skin > 0.5);
  assert.ok(saturatedBrick < 0.2);
  assert.ok(darkWood < 0.2);
  assert.ok(skin > saturatedBrick);
  assert.ok(skin > darkWood);
});

test('skin protection covers complexion ranges without using darkness as an exclusion', () => {
  const complexionWeights = [
    skinProtectionWeight(26, 0.16, 0.196),
    skinProtectionWeight(28, 0.29, 0.22),
    skinProtectionWeight(30, 0.34, 0.37),
    skinProtectionWeight(31, 0.35, 0.62),
  ];
  const saturatedBrick = skinProtectionWeight(29, 0.76, 0.32);
  const darkWood = skinProtectionWeight(27, 0.5, 0.12);
  const darkSoil = skinProtectionWeight(34, 0.58, 0.1);

  assert.ok(complexionWeights[0] >= 0.7);
  assert.ok(complexionWeights[1] >= 0.45);
  assert.ok(complexionWeights[2] >= 0.65);
  assert.ok(complexionWeights[3] >= 0.65);
  assert.ok(saturatedBrick <= 0.1);
  assert.ok(darkWood <= 0.2);
  assert.ok(darkSoil <= 0.15);
  assert.ok(complexionWeights[0] > darkWood * 3);
});

test('cyan and green receive less chroma expansion than red and magenta', () => {
  const results = processSwatches({
    red: '#b83242',
    magenta: '#a53a83',
    cyan: '#3194a5',
    green: '#4f9849',
  });

  assert.ok(results.red.chromaDelta > results.cyan.chromaDelta);
  assert.ok(results.magenta.chromaDelta > results.green.chromaDelta);
  assert.ok(results.red.chromaDelta >= 0.24);
  assert.ok(results.magenta.chromaDelta >= 0.24);
  assert.ok(results.cyan.chromaDelta <= 0.15);
  assert.ok(results.green.chromaDelta <= 0.04);
  assert.ok(results.red.outputHue >= 345 || results.red.outputHue <= 5);
  assert.ok(results.magenta.outputHue >= 300 && results.magenta.outputHue <= 335);
  assert.ok(results.green.outputHue >= 105 && results.green.outputHue <= 125);
  assert.ok(results.green.outputLuminance >= 0.4 && results.green.outputLuminance <= 0.48);
});
