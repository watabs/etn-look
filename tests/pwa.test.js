import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

test('manifest is scoped to a GitHub Pages subpath and has install icons', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'));
  assert.ok(manifest.icons.every((icon) => !icon.src.startsWith('/')));
});

test('every service-worker app-shell entry is relative and exists', async () => {
  const source = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  const match = source.match(/const APP_SHELL = (\[[\s\S]*?\]);/);
  assert.ok(match, 'APP_SHELL array is missing');
  const assets = JSON.parse(match[1].replaceAll("'", '"'));
  for (const asset of assets) {
    assert.ok(asset.startsWith('./'), `${asset} must be scope-relative`);
    await access(new URL(`../${asset.slice(2)}`, import.meta.url));
  }
  assert.doesNotMatch(source, /fetch\(['"]https?:\/\//);
});

test('Pages workflow deploys the static repository artifact', async () => {
  const workflow = await readFile(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
  assert.match(workflow, /actions\/upload-pages-artifact@v3/);
  assert.match(workflow, /path:\s*\./);
  assert.match(workflow, /actions\/deploy-pages@v4/);
});
