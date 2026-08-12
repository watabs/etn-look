import { test, expect } from '@playwright/test';

test('app shell reloads offline after service worker activation', async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'one PWA verification is sufficient');
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:4173/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cached = await page.evaluate(async () => {
    const cache = await caches.open('etn-look-v0.2.0');
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(cached).toContain('/vendor/heic-to.js');
  expect(cached).toContain('/js/previewRenderer.js');
  expect(cached).toContain('/index.html');
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'ETN LOOK' })).toBeVisible();
  await context.close();
});
