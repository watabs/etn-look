import { test, expect } from '@playwright/test';

async function createPng(page) {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1200;
    const context = canvas.getContext('2d');
    context.fillStyle = '#b83555';
    context.fillRect(0, 0, 450, 1200);
    context.fillStyle = '#287fa4';
    context.fillRect(450, 0, 450, 1200);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  return Buffer.from(bytes);
}

async function loadPhoto(page, name = 'daily-photo.png') {
  await page.locator('#file-input').setInputFiles({ name, mimeType: 'image/png', buffer: await createPng(page) });
  await expect(page.locator('#editor')).toBeVisible();
  await expect(page.locator('#export-button')).toBeEnabled();
}

test('mobile and desktop opening screen has no horizontal overflow', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'ETN LOOK' })).toBeVisible();
  await expect(page.getByText('Select photo')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
});

test('photo workflow updates strength, comparison, adjustment, and JPEG export', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto('./');
  await loadPhoto(page);
  await expect(page.locator('#export-button')).toBeInViewport();

  const processedPixels = () => page.locator('#processed-canvas').evaluate((canvas) => (
    [...canvas.getContext('2d').getImageData(0, 0, 1, 1).data]
  ));
  const original = await page.locator('#original-canvas').evaluate((canvas) => (
    [...canvas.getContext('2d').getImageData(0, 0, 1, 1).data]
  ));
  const [originalBox, processedBox] = await Promise.all([
    page.locator('#original-canvas').boundingBox(),
    page.locator('#processed-canvas').boundingBox(),
  ]);
  expect(processedBox).toEqual(originalBox);

  await page.locator('#strength').fill('0');
  await expect.poll(processedPixels).toEqual(original);
  await page.locator('#strength').fill('100');
  await expect.poll(processedPixels).not.toEqual(original);

  await page.locator('#compare-slider').fill('43');
  await expect(page.locator('#processed-clip')).toHaveAttribute('style', /inset\(0px 57% 0px 0px\)/);
  await page.locator('#original-button').dispatchEvent('pointerdown', { pointerId: 1 });
  await expect(page.locator('#processed-clip')).toHaveCSS('visibility', 'hidden');
  await page.locator('#original-button').dispatchEvent('pointerup', { pointerId: 1 });
  await expect(page.locator('#processed-clip')).not.toHaveCSS('visibility', 'hidden');

  await page.locator('#adjust-panel').evaluate((details) => { details.open = true; });
  await page.locator('#magenta').fill('20');
  await expect(page.locator('output[for="magenta"]')).toHaveText('20');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export-button').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('daily-photo_ETN.jpg');
  await expect(page.locator('#status')).toContainText('保存しました');
  expect(pageErrors).toEqual([]);
});

test('drag and drop loads a supported photo', async ({ page }) => {
  await page.goto('./');
  const png = await createPng(page);
  const dataTransfer = await page.evaluateHandle(({ bytes }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)], 'drop.png', { type: 'image/png' }));
    return transfer;
  }, { bytes: [...png] });
  await page.locator('#drop-zone').dispatchEvent('drop', { dataTransfer });
  await expect(page.locator('#editor')).toBeVisible();
});

test('browser-native JPEG, PNG, and WebP inputs share the editor pipeline', async ({ page }) => {
  await page.goto('./');
  for (const [extension, mimeType] of [['jpg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']]) {
    const bytes = await page.evaluate(async (type) => {
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 24;
      const context = canvas.getContext('2d');
      context.fillStyle = '#a82d50';
      context.fillRect(0, 0, 16, 24);
      context.fillStyle = '#2b7b9d';
      context.fillRect(16, 0, 16, 24);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.95));
      return [...new Uint8Array(await blob.arrayBuffer())];
    }, mimeType);
    await page.locator('#file-input').setInputFiles({
      name: `native.${extension}`,
      mimeType,
      buffer: Buffer.from(bytes),
    });
    await expect(page.locator('#editor')).toBeVisible();
    await expect(page.locator('#export-size')).toContainText('32 × 24');
  }
});

test('keyboard comparison never leaves Original mode stuck', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto('./');
  await loadPhoto(page);
  await page.locator('#original-button').focus();
  await page.keyboard.down('Space');
  await expect(page.locator('#processed-clip')).toHaveCSS('visibility', 'hidden');
  await page.keyboard.up('Space');
  await expect(page.locator('#processed-clip')).not.toHaveCSS('visibility', 'hidden');
  await page.locator('#compare-slider').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#compare-slider')).toHaveValue('99');
  expect(pageErrors).toEqual([]);
});
