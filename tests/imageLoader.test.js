import test from 'node:test';
import assert from 'node:assert/strict';

import { decodeImage, detectImageFormat, disposeDecodedImage, orientationTransform, workerResultToDecoded } from '../js/imageLoader.js';

const file = (bytes, name, type = '') => new File([new Uint8Array(bytes)], name, { type });

test('format detection uses signatures and accepts MIME-less HEIC and HEIF', async () => {
  assert.equal(await detectImageFormat(file([0xff, 0xd8, 0xff], 'photo.bin')), 'jpeg');
  assert.equal(await detectImageFormat(file([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'photo.bin')), 'png');
  assert.equal(await detectImageFormat(file([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 'photo.bin')), 'webp');
  assert.equal(await detectImageFormat(file([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63], 'IMG.HEIC')), 'heic');
  assert.equal(await detectImageFormat(file([], 'IMG.heif')), 'heif');
});

test('orientation transforms cover all EXIF orientations and swap dimensions for 5-8', () => {
  for (let orientation = 1; orientation <= 8; orientation += 1) {
    const result = orientationTransform(orientation, 4, 3);
    assert.equal(result.matrix.length, 6);
    assert.equal(result.width, orientation >= 5 ? 3 : 4);
    assert.equal(result.height, orientation >= 5 ? 4 : 3);
  }
  assert.deepEqual(orientationTransform(6, 4, 3), {
    width: 3,
    height: 4,
    matrix: [0, 1, -1, 0, 3, 0],
  });
});

test('native and fallback decode paths normalize orientation exactly once', async () => {
  const input = file([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63], 'portrait.heic');
  const metadata = { Orientation: 6, DateTimeOriginal: new Date('2024-01-02T03:04:05Z') };
  const upright = { marker: 'upright', width: 3, height: 4, close() {} };
  let normalizeCalls = 0;
  const normalizeOrientation = (source) => {
    normalizeCalls += 1;
    return { source: upright, width: 3, height: 4 };
  };

  const native = await decodeImage(input, {
    readMetadata: async () => metadata,
    nativeDecode: async () => ({ source: upright, width: 3, height: 4, orientationApplied: true }),
    fallbackDecode: async () => { throw new Error('fallback must not run'); },
    normalizeOrientation,
  });
  assert.equal(native.source.marker, 'upright');
  assert.equal(native.decoder, 'native');
  assert.equal(normalizeCalls, 0);

  const fallback = await decodeImage(input, {
    readMetadata: async () => metadata,
    nativeDecode: async () => { throw new Error('native unavailable'); },
    fallbackDecode: async () => ({ source: upright, width: 3, height: 4, orientationApplied: true }),
    normalizeOrientation,
  });
  assert.equal(fallback.source.marker, 'upright');
  assert.equal(fallback.decoder, 'heic-worker');
  assert.equal(normalizeCalls, 0);
  assert.equal(fallback.orientationApplied, true);
});

test('a decoder that explicitly returns raw pixels is normalized once', async () => {
  const input = file([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63], 'raw.heic');
  let normalizeCalls = 0;
  const result = await decodeImage(input, {
    readMetadata: async () => ({ Orientation: 6 }),
    nativeDecode: async () => { throw new Error('native unavailable'); },
    fallbackDecode: async () => ({ source: { marker: 'raw' }, width: 4, height: 3, orientationApplied: false }),
    normalizeOrientation: async () => {
      normalizeCalls += 1;
      return { source: { marker: 'upright' }, width: 3, height: 4 };
    },
  });
  assert.equal(normalizeCalls, 1);
  assert.equal(result.source.marker, 'upright');
});

test('libheif worker results are marked as orientation-applied to prevent double rotation', () => {
  const bitmap = { width: 3024, height: 4032 };
  assert.deepEqual(workerResultToDecoded({ bitmap, width: 3024, height: 4032 }), {
    source: bitmap,
    width: 3024,
    height: 4032,
    orientationApplied: true,
  });
});

test('unsupported HEIF decoder errors are mapped to an explicit code', async () => {
  const input = file([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x69, 0x66, 0x31], 'variant.heif');
  await assert.rejects(() => decodeImage(input, {
    readMetadata: async () => ({}),
    nativeDecode: async () => { throw new Error('native unavailable'); },
    fallbackDecode: async () => { throw new Error('No decoder for this image format'); },
  }), (error) => error.code === 'UNSUPPORTED_HEIF_VARIANT' && /静止画/.test(error.message));
});

test('decoded bitmap resources are closed when released', () => {
  let closed = 0;
  disposeDecodedImage({ source: { close: () => { closed += 1; } } });
  assert.equal(closed, 1);
});
