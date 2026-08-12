import test from 'node:test';
import assert from 'node:assert/strict';

import { applyToneCurve, hslToRgb, rgbToHsl } from '../js/colorMath.js';

test('tone curve preserves endpoints and interpolates between control points', () => {
  const points = [[0, 0], [0.5, 0.6], [1, 1]];
  assert.equal(applyToneCurve(0, points), 0);
  assert.equal(applyToneCurve(1, points), 1);
  assert.ok(Math.abs(applyToneCurve(0.25, points) - 0.3) < 1e-9);
});

test('HSL conversion round-trips representative RGB colors', () => {
  for (const rgb of [[0.8, 0.2, 0.4], [0.1, 0.7, 0.8], [0.4, 0.4, 0.4]]) {
    const converted = hslToRgb(...rgbToHsl(...rgb));
    converted.forEach((value, index) => assert.ok(Math.abs(value - rgb[index]) < 1e-9));
  }
});
