const SUPPORTED_FORMATS = new Set(['jpeg', 'png', 'webp', 'heic', 'heif']);
const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1']);

export class ImageLoadError extends Error {
  constructor(code, message, cause) {
    super(message, cause ? { cause } : undefined);
    this.name = 'ImageLoadError';
    this.code = code;
  }
}

export async function detectImageFormat(file) {
  const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return 'jpeg';
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => header[index] === byte)) return 'png';
  if (String.fromCharCode(...header.slice(0, 4)) === 'RIFF' && String.fromCharCode(...header.slice(8, 12)) === 'WEBP') return 'webp';
  if (String.fromCharCode(...header.slice(4, 8)) === 'ftyp') {
    const brand = String.fromCharCode(...header.slice(8, 12));
    if (HEIF_BRANDS.has(brand)) return brand.startsWith('hei') || brand.startsWith('hev') ? 'heic' : 'heif';
  }

  const mime = file.type.toLowerCase();
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpeg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/heic') return 'heic';
  if (mime === 'image/heif') return 'heif';
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'jpg' || extension === 'jpeg') return 'jpeg';
  if (SUPPORTED_FORMATS.has(extension)) return extension;
  throw new ImageLoadError('UNSUPPORTED_FORMAT', 'JPEG、PNG、WebP、HEIC、HEIFの写真を選択してください。');
}

export function orientationTransform(orientation = 1, width, height) {
  const swapped = orientation >= 5 && orientation <= 8;
  const dimensions = { width: swapped ? height : width, height: swapped ? width : height };
  const matrices = {
    1: [1, 0, 0, 1, 0, 0],
    2: [-1, 0, 0, 1, width, 0],
    3: [-1, 0, 0, -1, width, height],
    4: [1, 0, 0, -1, 0, height],
    5: [0, 1, 1, 0, 0, 0],
    6: [0, 1, -1, 0, height, 0],
    7: [0, -1, -1, 0, height, width],
    8: [0, -1, 1, 0, 0, width],
  };
  return { ...dimensions, matrix: matrices[orientation] ?? matrices[1] };
}

export async function readMetadata(file, parser = globalThis.exifr) {
  if (!parser?.parse) return {};
  try {
    return await parser.parse(file, [
      'Orientation',
      'DateTimeOriginal',
      'Make',
      'Model',
      'ExifImageWidth',
      'ExifImageHeight',
    ]) ?? {};
  } catch {
    return {};
  }
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export async function normalizeOrientation(source, orientation, width, height) {
  if (!orientation || orientation === 1) return { source, width, height };
  const transform = orientationTransform(orientation, width, height);
  const canvas = createCanvas(transform.width, transform.height);
  const context = canvas.getContext('2d');
  context.setTransform(...transform.matrix);
  context.drawImage(source, 0, 0, width, height);
  const bitmap = typeof createImageBitmap === 'function' ? await createImageBitmap(canvas) : canvas;
  source.close?.();
  return { source: bitmap, width: transform.width, height: transform.height };
}

async function nativeDecode(file) {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, orientationApplied: true };
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, orientationApplied: true };
  } finally {
    URL.revokeObjectURL(url);
  }
}

let workerSequence = 0;
export function workerResultToDecoded(result) {
  return {
    source: result.bitmap,
    width: result.width,
    height: result.height,
    // libheif applies HEIF irot/imir transforms while decoding.
    orientationApplied: true,
  };
}

async function fallbackDecode(file, options = {}) {
  const worker = options.workerFactory
    ? options.workerFactory()
    : new Worker(new URL('./heic-worker.js', import.meta.url), { type: 'module', name: 'etn-heic-decoder' });
  const id = ++workerSequence;
  try {
    const buffer = await file.arrayBuffer();
    return await new Promise((resolve, reject) => {
      const onAbort = () => reject(new DOMException('Decode aborted', 'AbortError'));
      options.signal?.addEventListener('abort', onAbort, { once: true });
      worker.addEventListener('message', (event) => {
        if (event.data.id !== id) return;
        options.signal?.removeEventListener('abort', onAbort);
        if (!event.data.ok) reject(new Error(event.data.message));
        else resolve(workerResultToDecoded(event.data));
      }, { once: true });
      worker.addEventListener('error', (event) => reject(event.error ?? new Error(event.message)), { once: true });
      worker.postMessage({ id, buffer, type: file.type }, [buffer]);
    });
  } finally {
    worker.terminate();
  }
}

function mapHeifError(error) {
  const raw = String(error?.message ?? error);
  if (/memory|allocation|resolution too high/i.test(raw)) {
    return new ImageLoadError('OUT_OF_MEMORY', 'HEIC/HEIFの展開に必要なメモリを確保できませんでした。より小さい写真をお試しください。', error);
  }
  if (/decoder|unsupported|not found|format/i.test(raw)) {
    return new ImageLoadError(
      'UNSUPPORTED_HEIF_VARIANT',
      'このHEIC/HEIF静止画の圧縮方式またはバリアントには対応していません。Live Photosの動画部分や深度情報も対象外です。',
      error,
    );
  }
  return new ImageLoadError('DECODE_FAILED', 'HEIC/HEIF静止画を読み込めませんでした。ファイルが破損していないか確認してください。', error);
}

export async function decodeImage(file, dependencies = {}) {
  const format = await detectImageFormat(file);
  const metadataReader = dependencies.readMetadata ?? readMetadata;
  const metadata = await metadataReader(file);
  const nativeDecoder = dependencies.nativeDecode ?? nativeDecode;
  const workerDecoder = dependencies.fallbackDecode ?? ((input) => fallbackDecode(input, dependencies));
  const orientationNormalizer = dependencies.normalizeOrientation ?? normalizeOrientation;
  let decoded;
  let decoder = 'native';
  try {
    decoded = await nativeDecoder(file);
  } catch (nativeError) {
    if (format !== 'heic' && format !== 'heif') {
      throw new ImageLoadError('DECODE_FAILED', '画像を読み込めませんでした。ファイルが破損していないか確認してください。', nativeError);
    }
    decoder = 'heic-worker';
    try {
      decoded = await workerDecoder(file);
    } catch (fallbackError) {
      throw mapHeifError(fallbackError);
    }
  }

  if (!decoded.orientationApplied && metadata.Orientation && metadata.Orientation !== 1) {
    decoded = {
      ...decoded,
      ...await orientationNormalizer(decoded.source, metadata.Orientation, decoded.width, decoded.height),
      orientationApplied: true,
    };
  }
  return {
    ...decoded,
    name: file.name,
    format,
    metadata,
    decoder,
    orientationApplied: true,
  };
}

export function disposeDecodedImage(decoded) {
  decoded?.source?.close?.();
}
