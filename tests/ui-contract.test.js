import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('editor shell exposes the complete accessible control contract', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of [
    'file-input', 'drop-zone', 'original-canvas', 'processed-canvas', 'compare-slider',
    'original-button', 'strength', 'adjust-panel', 'quality', 'export-button', 'status',
    'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks',
    'saturation', 'vibrance', 'temperature', 'tint', 'magenta', 'clarity',
  ]) {
    assert.match(html, new RegExp(`id=["']${id}["']`), `missing #${id}`);
  }
  assert.match(html, /id="strength"[^>]*min="0"[^>]*max="100"[^>]*value="100"/);
  assert.match(html, /<option value="95" selected>/);
  assert.match(html, /type="module" src="\.\/js\/app\.js"/);
  assert.match(html, /src="\.\/vendor\/exifr-lite\.umd\.js"/);
});
