import { heicTo } from '../vendor/heic-to.js';

self.addEventListener('message', async (event) => {
  const { id, buffer, type } = event.data;
  try {
    const bitmap = await heicTo({
      blob: new Blob([buffer], { type: type || 'image/heic' }),
      type: 'bitmap',
      options: { imageOrientation: 'none' },
    });
    self.postMessage({ id, ok: true, bitmap, width: bitmap.width, height: bitmap.height }, [bitmap]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    self.postMessage({ id, ok: false, message });
  }
});
