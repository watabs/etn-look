import { copyFile, mkdir } from 'node:fs/promises';

await mkdir(new URL('../vendor/', import.meta.url), { recursive: true });
await Promise.all([
  copyFile(
    new URL('../node_modules/heic-to/dist/heic-to.js', import.meta.url),
    new URL('../vendor/heic-to.js', import.meta.url),
  ),
  copyFile(
    new URL('../node_modules/exifr/dist/lite.umd.js', import.meta.url),
    new URL('../vendor/exifr-lite.umd.js', import.meta.url),
  ),
]);
