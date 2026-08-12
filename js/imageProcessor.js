import { ETN_INSPIRED, mergeAdjustments } from './presets.js';
import { applyToneCurve, clamp, hslToRgb, hueWeight, luminance, rgbToHsl } from './colorMath.js';

const identityCurve = Object.freeze([[0, 0], [1, 1]]);

function combinedSettings(preset, adjustments) {
  const relative = mergeAdjustments(adjustments);
  const result = {};
  for (const key of Object.keys(relative)) result[key] = (preset[key] ?? 0) + relative[key];
  return result;
}

function tonalAdjust(value, light, settings) {
  const exposure = 2 ** (settings.exposure / 100 * 2);
  let output = value * exposure;
  output = (output - 0.5) * (1 + settings.contrast / 100) + 0.5;
  const shadowWeight = (1 - light) ** 2;
  const highlightWeight = light ** 2;
  output += settings.shadows / 100 * shadowWeight * 0.32;
  output += settings.highlights / 100 * highlightWeight * 0.28;
  output += settings.blacks / 100 * (1 - light) ** 4 * 0.24;
  output += settings.whites / 100 * light ** 4 * 0.2;
  return output;
}

function mixGrade(channels, color, amount, weight) {
  return channels.map((channel, index) => channel + (color[index] - channel) * amount * weight);
}

function processPixel(redByte, greenByte, blueByte, preset, settings) {
  const original = [redByte / 255, greenByte / 255, blueByte / 255];
  const originalLight = luminance(...original);
  let channels = original.map((value) => tonalAdjust(value, originalLight, settings));

  const curves = preset.toneCurve ?? {};
  channels = channels.map((value, index) => applyToneCurve(value, curves[['red', 'green', 'blue'][index]] ?? identityCurve));

  const temperature = settings.temperature / 100 * 0.09;
  const tint = settings.tint / 100 * 0.065;
  const magenta = settings.magenta / 100 * 0.055;
  channels[0] += temperature + tint + magenta;
  channels[1] -= tint + magenta * 0.65;
  channels[2] -= temperature;

  const light = clamp(luminance(...channels));
  const grading = preset.grading;
  if (grading) {
    channels = mixGrade(channels, grading.shadows.color, grading.shadows.amount, (1 - light) ** 2);
    channels = mixGrade(channels, grading.midtones.color, grading.midtones.amount, 1 - Math.min(1, Math.abs(light - 0.5) * 2));
    channels = mixGrade(channels, grading.highlights.color, grading.highlights.amount, light ** 2);
  }

  let [hue, saturation, luminanceValue] = rgbToHsl(...channels.map((value) => clamp(value)));
  for (const band of preset.hueBands ?? []) {
    const weight = hueWeight(hue, band.center, band.width);
    hue += band.hue * weight;
    saturation += band.saturation / 100 * weight;
    luminanceValue += band.luminance / 100 * weight;
  }

  const saturationAmount = settings.saturation / 100;
  const skinWeight = hueWeight(hue, 32, 38);
  const vibranceGuard = 1 - saturation;
  saturation += saturation * saturationAmount;
  saturation += settings.vibrance / 100 * vibranceGuard * (0.34 - skinWeight * 0.12);
  return hslToRgb(hue, clamp(saturation), clamp(luminanceValue)).map((value) => clamp(value));
}

export function processImageData(imageData, options = {}) {
  const strength = clamp((options.strength ?? 100) / 100);
  const output = new Uint8ClampedArray(imageData.data);
  if (strength === 0) return { data: output, width: imageData.width, height: imageData.height };

  const preset = { ...ETN_INSPIRED, ...(options.preset ?? {}) };
  const settings = combinedSettings(preset, options.adjustments);
  for (let index = 0; index < output.length; index += 4) {
    const processed = processPixel(output[index], output[index + 1], output[index + 2], preset, settings);
    output[index] = output[index] + (processed[0] * 255 - output[index]) * strength;
    output[index + 1] = output[index + 1] + (processed[1] * 255 - output[index + 1]) * strength;
    output[index + 2] = output[index + 2] + (processed[2] * 255 - output[index + 2]) * strength;
  }
  return { data: output, width: imageData.width, height: imageData.height };
}
