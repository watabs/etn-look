import { ETN_INSPIRED, mergeAdjustments } from './presets.js';
import {
  applyToneCurve,
  clamp,
  hslToRgb,
  hueWeight,
  luminance,
  rgbToHsl,
  skinProtectionWeight,
  smoothRangeWeight,
} from './colorMath.js';

const identityCurve = Object.freeze([[0, 0], [1, 1]]);
const SKIN_PROTECTION_RETAIN = Object.freeze({
  tint: 0.2,
  magenta: 0.15,
  midtoneGrade: 0.2,
  vibrance: 0.2,
  hueBand: 0.2,
});
const SHADOW_SKIN_HUE_RESTORE = 0.75;

export const JPEG_MATTE = '#000000';

export function paintJpegMatte(context, width, height) {
  context.fillStyle = JPEG_MATTE;
  context.fillRect(0, 0, width, height);
}

const protectionAttenuation = (weight, retainedAmount) => 1 - weight * (1 - retainedAmount);
const isRedOrMagentaBand = (center) => {
  const normalizedCenter = ((center % 360) + 360) % 360;
  return normalizedCenter >= 300 || normalizedCenter <= 40;
};

function combinedSettings(preset, adjustments) {
  const relative = mergeAdjustments(adjustments);
  const result = {};
  for (const key of Object.keys(relative)) result[key] = (preset[key] ?? 0) + relative[key];
  return result;
}

function tonalAdjust(value, light, settings) {
  const exposure = 2 ** (settings.exposure / 100 * 2);
  let output = value * exposure;
  const endpointWeight = clamp(4 * light * (1 - light));
  output += (output - 0.5) * settings.contrast / 100 * endpointWeight;
  const shadowWeight = (1 - light) ** 2;
  const highlightWeight = light ** 2;
  output += settings.shadows / 100 * shadowWeight * endpointWeight * 0.32;
  output += settings.highlights / 100 * highlightWeight * 0.28;
  output += settings.blacks / 100 * (1 - light) ** 4 * endpointWeight * 0.24;
  output += settings.whites / 100 * light ** 4 * 0.2;
  return output;
}

function mixGrade(channels, color, amount, weight) {
  return channels.map((channel, index) => channel + (color[index] - channel) * amount * weight);
}

function processPixel(redByte, greenByte, blueByte, preset, settings) {
  const original = [redByte / 255, greenByte / 255, blueByte / 255];
  const inputHsl = rgbToHsl(...original);
  const originalLight = luminance(...original);
  let channels = original.map((value) => tonalAdjust(value, originalLight, settings));

  const curves = preset.toneCurve ?? {};
  channels = channels.map((value, index) => applyToneCurve(value, curves[['red', 'green', 'blue'][index]] ?? identityCurve));

  const skinWeight = skinProtectionWeight(...inputHsl);

  const temperature = settings.temperature / 100 * 0.09;
  const tint = settings.tint / 100 * 0.065
    * protectionAttenuation(skinWeight, SKIN_PROTECTION_RETAIN.tint);
  const magenta = settings.magenta / 100 * 0.055
    * protectionAttenuation(skinWeight, SKIN_PROTECTION_RETAIN.magenta);
  channels[0] += temperature + tint + magenta;
  channels[1] -= tint + magenta * 0.65;
  channels[2] -= temperature;

  const light = clamp(luminance(...channels));
  const grading = preset.grading;
  if (grading) {
    channels = mixGrade(channels, grading.shadows.color, grading.shadows.amount, (1 - light) ** 2);
    const midtoneWeight = 1 - Math.min(1, Math.abs(light - 0.5) * 2);
    channels = mixGrade(
      channels,
      grading.midtones.color,
      grading.midtones.amount,
      midtoneWeight * protectionAttenuation(skinWeight, SKIN_PROTECTION_RETAIN.midtoneGrade),
    );
    channels = mixGrade(channels, grading.highlights.color, grading.highlights.amount, light ** 2);
  }

  let [hue, saturation, luminanceValue] = rgbToHsl(...channels.map((value) => clamp(value)));
  for (const band of preset.hueBands ?? []) {
    const bandProtection = isRedOrMagentaBand(band.center)
      ? protectionAttenuation(skinWeight, SKIN_PROTECTION_RETAIN.hueBand)
      : 1;
    const weight = hueWeight(hue, band.center, band.width) * bandProtection;
    hue += band.hue * weight;
    saturation += band.saturation / 100 * weight;
    luminanceValue += band.luminance / 100 * weight;
  }
  const saturationAmount = settings.saturation / 100;
  saturation += saturation * saturationAmount;
  const vibranceGuard = 1 - saturation;
  saturation += settings.vibrance / 100 * vibranceGuard * 0.34
    * protectionAttenuation(skinWeight, SKIN_PROTECTION_RETAIN.vibrance);
  const shadowHueWeight = skinWeight
    * smoothRangeWeight(inputHsl[2], -1, 0, 0.25, 0.5)
    * SHADOW_SKIN_HUE_RESTORE;
  const inputHueDifference = ((inputHsl[0] - hue + 540) % 360) - 180;
  hue += inputHueDifference * shadowHueWeight;
  return hslToRgb(hue, clamp(saturation), clamp(luminanceValue)).map((value) => clamp(value));
}

function applyClarity(data, width, height, amount, radius) {
  if (!amount || radius < 1) return data;
  const source = new Uint8ClampedArray(data);
  const lightness = new Float32Array(width * height);
  const integralWidth = width + 1;
  const integral = new Float64Array(integralWidth * (height + 1));
  for (let pixel = 0; pixel < lightness.length; pixel += 1) {
    const offset = pixel * 4;
    lightness[pixel] = luminance(source[offset], source[offset + 1], source[offset + 2]);
  }
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    for (let x = 0; x < width; x += 1) {
      rowSum += lightness[y * width + x];
      integral[(y + 1) * integralWidth + x + 1] = integral[y * integralWidth + x + 1] + rowSum;
    }
  }
  const strength = amount / 100 * 0.72;
  for (let y = 0; y < height; y += 1) {
    const top = Math.max(0, y - radius);
    const bottom = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x += 1) {
      const left = Math.max(0, x - radius);
      const right = Math.min(width - 1, x + radius);
      const sum = integral[(bottom + 1) * integralWidth + right + 1]
        - integral[top * integralWidth + right + 1]
        - integral[(bottom + 1) * integralWidth + left]
        + integral[top * integralWidth + left];
      const count = (right - left + 1) * (bottom - top + 1);
      const pixel = y * width + x;
      const offset = pixel * 4;
      let detail = (lightness[pixel] - sum / count) * strength;
      if (detail > 0) detail *= clamp((250 - lightness[pixel]) / 40);
      data[offset] = source[offset] + detail;
      data[offset + 1] = source[offset + 1] + detail;
      data[offset + 2] = source[offset + 2] + detail;
    }
  }
  return data;
}

function cloneImageData(imageData) {
  return {
    data: new Uint8ClampedArray(imageData.data),
    width: imageData.width,
    height: imageData.height,
  };
}

function resolveClarityRadius(imageData, options) {
  return options.clarityRadius
    ?? Math.max(1, Math.min(8, Math.round(Math.max(imageData.width, imageData.height) / 1200 * 2)));
}

export function processEtn100ImageData(imageData, options = {}) {
  const output = new Uint8ClampedArray(imageData.data);
  const preset = { ...ETN_INSPIRED, ...(options.preset ?? {}) };
  const settings = combinedSettings(preset, options.adjustments);
  for (let index = 0; index < output.length; index += 4) {
    const processed = processPixel(output[index], output[index + 1], output[index + 2], preset, settings);
    output[index] = processed[0] * 255;
    output[index + 1] = processed[1] * 255;
    output[index + 2] = processed[2] * 255;
  }
  applyClarity(output, imageData.width, imageData.height, settings.clarity, resolveClarityRadius(imageData, options));
  return { data: output, width: imageData.width, height: imageData.height };
}

export function blendImageData(originalImageData, etn100ImageData, strength = 100) {
  if (originalImageData.width !== etn100ImageData.width || originalImageData.height !== etn100ImageData.height) {
    throw new RangeError('Blend dimensions must match');
  }
  const amount = clamp(strength / 100);
  const output = new Uint8ClampedArray(originalImageData.data);
  if (amount === 0) return { data: output, width: originalImageData.width, height: originalImageData.height };
  for (let index = 0; index < output.length; index += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      output[index + channel] = originalImageData.data[index + channel]
        + (etn100ImageData.data[index + channel] - originalImageData.data[index + channel]) * amount;
    }
  }
  return { data: output, width: originalImageData.width, height: originalImageData.height };
}

export function processImageData(imageData, options = {}) {
  if ((options.strength ?? 100) === 0) return cloneImageData(imageData);
  return blendImageData(imageData, processEtn100ImageData(imageData, options), options.strength ?? 100);
}

export function createTilePlan(width, height, tileHeight = 256, radius = 0) {
  if (width < 1 || height < 1 || tileHeight < 1 || radius < 0) throw new RangeError('Invalid tile dimensions');
  const tiles = [];
  for (let writeY = 0; writeY < height; writeY += tileHeight) {
    const writeHeight = Math.min(tileHeight, height - writeY);
    const readY = Math.max(0, writeY - radius);
    const readBottom = Math.min(height, writeY + writeHeight + radius);
    tiles.push({
      readY,
      readHeight: readBottom - readY,
      writeY,
      writeHeight,
      cropTop: writeY - readY,
    });
  }
  return tiles;
}

export function processImageDataInTiles(imageData, options = {}) {
  const radius = resolveClarityRadius(imageData, options);
  const output = new Uint8ClampedArray(imageData.data.length);
  for (const tile of createTilePlan(imageData.width, imageData.height, options.tileHeight ?? 256, radius)) {
    const start = tile.readY * imageData.width * 4;
    const end = (tile.readY + tile.readHeight) * imageData.width * 4;
    const processed = processImageData({
      data: imageData.data.slice(start, end),
      width: imageData.width,
      height: tile.readHeight,
    }, { ...options, clarityRadius: radius });
    const cropStart = tile.cropTop * imageData.width * 4;
    const cropEnd = cropStart + tile.writeHeight * imageData.width * 4;
    output.set(processed.data.slice(cropStart, cropEnd), tile.writeY * imageData.width * 4);
  }
  return { data: output, width: imageData.width, height: imageData.height };
}

export async function processCanvasInTiles(source, destinationContext, dimensions, options = {}) {
  const { width, height, sourceWidth = width, sourceHeight = height } = dimensions;
  const radius = options.clarityRadius
    ?? Math.max(1, Math.min(8, Math.round(Math.max(width, height) / 1200 * 2)));
  const tiles = createTilePlan(width, height, options.tileHeight ?? 256, radius);
  const createCanvas = options.createCanvas ?? ((canvasWidth, canvasHeight) => {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(canvasWidth, canvasHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    return canvas;
  });
  const yieldToMain = options.yieldToMain ?? (() => new Promise((resolve) => setTimeout(resolve, 0)));

  for (let index = 0; index < tiles.length; index += 1) {
    const tile = tiles[index];
    const scratch = createCanvas(width, tile.readHeight);
    const context = scratch.getContext('2d', { willReadFrequently: true });
    paintJpegMatte(context, width, tile.readHeight);
    const sourceY = tile.readY / height * sourceHeight;
    const sourceTileHeight = tile.readHeight / height * sourceHeight;
    context.drawImage(source, 0, sourceY, sourceWidth, sourceTileHeight, 0, 0, width, tile.readHeight);
    const input = context.getImageData(0, 0, width, tile.readHeight);
    const processed = processImageData(input, { ...options, clarityRadius: radius });
    const cropped = context.createImageData(width, tile.writeHeight);
    const cropStart = tile.cropTop * width * 4;
    cropped.data.set(processed.data.subarray(cropStart, cropStart + cropped.data.length));
    destinationContext.putImageData(cropped, 0, tile.writeY);
    options.onProgress?.((index + 1) / tiles.length);
    await yieldToMain();
  }
}
