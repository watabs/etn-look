import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function createLargePng(page, width, height) {
  const bytes = await page.evaluate(async ({ width, height }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#9f3456';
    context.fillRect(0, 0, width / 2, height);
    context.fillStyle = '#277ca0';
    context.fillRect(width / 2, 0, width / 2, height);
    context.fillStyle = 'rgba(245, 222, 175, 0.35)';
    context.fillRect(0, height / 3, width, height / 3);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return [...new Uint8Array(await blob.arrayBuffer())];
  }, { width, height });
  return Buffer.from(bytes);
}

function jpegDimensions(buffer) {
  let offset = 2;
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) { offset += 1; continue; }
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  throw new Error('JPEG dimensions not found');
}

test('4000x6000 export preserves full resolution at Strength 40', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'desktop stress case');
  test.setTimeout(180_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('./');
  const png = await createLargePng(page, 4000, 6000);
  await page.locator('#file-input').setInputFiles({ name: 'photo-24mp.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('#editor')).toBeVisible();
  await expect(page.locator('#export-size')).toContainText('4000 × 6000');
  await page.locator('#strength').fill('40');
  await expect(page.locator('#processed-clip')).toHaveCSS('opacity', '0.4');
  await page.locator('#quality').selectOption('90');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export-button').click();
  const download = await downloadPromise;
  const dimensions = jpegDimensions(await readFile(await download.path()));
  expect(dimensions).toEqual({ width: 4000, height: 6000 });
  await expect(page.locator('#status')).toContainText('保存しました · 4000 × 6000');
  expect(errors).toEqual([]);
});

test('8064x6048 mobile export at Strength 40 reduces explicitly and completes without a crash', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-chrome', 'mobile stress case');
  test.setTimeout(180_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('./');
  const png = await createLargePng(page, 8064, 6048);
  await page.locator('#file-input').setInputFiles({ name: 'photo-48mp.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('#editor')).toBeVisible();
  await expect(page.locator('#export-size')).toContainText('端末上限のため');
  await page.locator('#strength').fill('40');
  await expect(page.locator('#processed-clip')).toHaveCSS('opacity', '0.4');
  await page.locator('#quality').selectOption('90');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export-button').click();
  const download = await downloadPromise;
  const dimensions = jpegDimensions(await readFile(await download.path()));
  expect(dimensions.width * dimensions.height).toBeLessThanOrEqual(24_000_000);
  expect(Math.abs(dimensions.width / dimensions.height - 4 / 3)).toBeLessThan(0.001);
  await expect(page.locator('#status')).toContainText(`保存しました · ${dimensions.width} × ${dimensions.height}`);
  expect(errors).toEqual([]);
});
