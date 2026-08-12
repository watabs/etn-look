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

test('Version 0.2 metadata identifies the current release without adding visible UI', async () => {
  const packageMetadata = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(packageMetadata.version, '0.2.0');
  assert.match(html, /<meta name="application-version" content="0\.2\.0">/);
});

test('every service-worker app-shell entry is relative and exists', async () => {
  const source = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(source, /const CACHE_NAME = 'etn-look-v0\.2\.0';/);
  const match = source.match(/const APP_SHELL = (\[[\s\S]*?\]);/);
  assert.ok(match, 'APP_SHELL array is missing');
  const assets = JSON.parse(match[1].replaceAll("'", '"'));
  for (const asset of assets) {
    assert.ok(asset.startsWith('./'), `${asset} must be scope-relative`);
    await access(new URL(`../${asset.slice(2)}`, import.meta.url));
  }
  assert.ok(assets.includes('./js/previewRenderer.js'));
  assert.doesNotMatch(source, /fetch\(['"]https?:\/\//);
});

test('Pages workflow deploys the static repository artifact', async () => {
  const workflow = await readFile(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
  assert.match(workflow, /actions\/upload-pages-artifact@v3/);
  assert.match(workflow, /path:\s*\./);
  assert.match(workflow, /actions\/deploy-pages@v4/);
});

test('pull requests to main run Node and Chromium checks without deploying Pages', async () => {
  const workflow = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(workflow, /pull_request:\s*\n\s*branches:\s*\[main\]/);
  assert.match(workflow, /npm ci/);
  assert.match(workflow, /npm test/);
  assert.match(workflow, /playwright install --with-deps chromium/);
  assert.match(workflow, /playwright test tests\/e2e\/app\.spec\.js tests\/e2e\/pwa\.spec\.js/);
  assert.doesNotMatch(workflow, /deploy-pages|upload-pages-artifact|pages:\s*write/);
});

test('local Leica reference images are excluded from commits', async () => {
  const gitignore = await readFile(new URL('../.gitignore', import.meta.url), 'utf8');
  assert.match(gitignore, /^docs\/reference\/$/m);
});
