export const clamp = (value, minimum = 0, maximum = 1) => Math.min(maximum, Math.max(minimum, value));

export function applyToneCurve(value, points) {
  const input = clamp(value);
  if (input <= points[0][0]) return points[0][1];
  for (let index = 1; index < points.length; index += 1) {
    const [x1, y1] = points[index];
    const [x0, y0] = points[index - 1];
    if (input <= x1) {
      const progress = (input - x0) / (x1 - x0 || 1);
      return y0 + (y1 - y0) * progress;
    }
  }
  return points.at(-1)[1];
}

export function rgbToHsl(red, green, blue) {
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const luminance = (maximum + minimum) / 2;
  if (maximum === minimum) return [0, 0, luminance];

  const difference = maximum - minimum;
  const saturation = luminance > 0.5
    ? difference / (2 - maximum - minimum)
    : difference / (maximum + minimum);
  let hue;
  if (maximum === red) hue = (green - blue) / difference + (green < blue ? 6 : 0);
  else if (maximum === green) hue = (blue - red) / difference + 2;
  else hue = (red - green) / difference + 4;
  return [hue * 60, saturation, luminance];
}

export function hslToRgb(hue, saturation, luminance) {
  const normalizedHue = ((hue % 360) + 360) % 360 / 360;
  if (saturation === 0) return [luminance, luminance, luminance];
  const q = luminance < 0.5
    ? luminance * (1 + saturation)
    : luminance + saturation - luminance * saturation;
  const p = 2 * luminance - q;
  const channel = (offset) => {
    let value = normalizedHue + offset;
    if (value < 0) value += 1;
    if (value > 1) value -= 1;
    if (value < 1 / 6) return p + (q - p) * 6 * value;
    if (value < 1 / 2) return q;
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
    return p;
  };
  return [channel(1 / 3), channel(0), channel(-1 / 3)];
}

export function hueWeight(hue, center, width) {
  const distance = Math.abs(((hue - center + 540) % 360) - 180);
  if (distance >= width) return 0;
  return 0.5 + 0.5 * Math.cos(Math.PI * distance / width);
}

export function smoothRangeWeight(value, outerLow, innerLow, innerHigh, outerHigh) {
  if (value <= outerLow || value >= outerHigh) return 0;
  if (value >= innerLow && value <= innerHigh) return 1;
  const progress = value < innerLow
    ? clamp((value - outerLow) / (innerLow - outerLow))
    : clamp((outerHigh - value) / (outerHigh - innerHigh));
  return progress * progress * (3 - 2 * progress);
}

export function skinProtectionWeight(hue, saturation, lightness) {
  const hueGate = hueWeight(hue, 32, 46);
  const saturationGate = smoothRangeWeight(saturation, 0.04, 0.1, 0.55, 0.72);
  const ordinaryLightnessGate = smoothRangeWeight(lightness, 0.08, 0.28, 0.78, 0.9);
  const lowChromaShadowRescue = smoothRangeWeight(saturation, 0.04, 0.08, 0.18, 0.38);
  const lightnessGate = Math.max(ordinaryLightnessGate, lowChromaShadowRescue);
  return hueGate * saturationGate * lightnessGate;
}

export function luminance(red, green, blue) {
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}
