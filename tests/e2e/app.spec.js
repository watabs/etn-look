import { test, expect } from '@playwright/test';

async function createPng(page) {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    const context = canvas.getContext('2d');
    context.fillStyle = '#b83555';
    context.fillRect(0, 0, 1, 2);
    context.fillStyle = '#287fa4';
    context.fillRect(1, 0, 1, 2);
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

  const processedPixels = () => page.locator('#processed-canvas').evaluate((canvas) => (
    [...canvas.getContext('2d').getImageData(0, 0, 1, 1).data]
  ));
  const original = await page.locator('#original-canvas').evaluate((canvas) => (
    [...canvas.getContext('2d').getImageData(0, 0, 1, 1).data]
  ));

  await page.locator('#strength').fill('0');
  await expect.poll(processedPixels).toEqual(original);
  await page.locator('#strength').fill('100');
  await expect.poll(processedPixels).not.toEqual(original);

  await page.locator('#compare-slider').fill('43');
  await expect(page.locator('#processed-clip')).toHaveAttribute('style', /width: 43%/);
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
