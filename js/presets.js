export const DEFAULT_ADJUSTMENTS = Object.freeze({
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
  clarity: 0,
});

export const ETN_INSPIRED = Object.freeze({
  name: 'ETN Inspired',
  exposure: 0,
  contrast: 18,
  highlights: -18,
  shadows: -8,
  whites: 4,
  blacks: -16,
  saturation: 9,
  vibrance: 22,
  temperature: 2,
  tint: 3,
  magenta: 5,
  clarity: 9,
  toneCurve: Object.freeze({
    red: Object.freeze([[0, 0.008], [0.18, 0.135], [0.48, 0.51], [0.78, 0.82], [1, 0.985]]),
    green: Object.freeze([[0, 0.012], [0.18, 0.14], [0.5, 0.495], [0.8, 0.805], [1, 0.98]]),
    blue: Object.freeze([[0, 0.02], [0.2, 0.18], [0.5, 0.49], [0.8, 0.79], [1, 0.965]]),
  }),
  hueBands: Object.freeze([
    Object.freeze({ center: 355, width: 54, hue: -3, saturation: 13, luminance: 1 }),
    Object.freeze({ center: 315, width: 50, hue: 4, saturation: 11, luminance: 0 }),
    Object.freeze({ center: 190, width: 48, hue: -4, saturation: 8, luminance: 1 }),
    Object.freeze({ center: 220, width: 58, hue: -5, saturation: 10, luminance: -1 }),
  ]),
  grading: Object.freeze({
    shadows: Object.freeze({ color: [0.08, 0.28, 0.42], amount: 0.035 }),
    midtones: Object.freeze({ color: [0.62, 0.16, 0.48], amount: 0.026 }),
    highlights: Object.freeze({ color: [0.92, 0.52, 0.2], amount: 0.028 }),
  }),
});

export function mergeAdjustments(adjustments = {}) {
  return { ...DEFAULT_ADJUSTMENTS, ...adjustments };
}
