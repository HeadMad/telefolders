// Client-side preview (HEIC -> bitmap via heic-to/csp, canvas -> WebP),
// File.slice chunked upload through uploadChunk, then metadata endpoints.

import { call, withRetry } from './api.js';

const PREVIEW_MAX = 512;

function uploadName(name, suffix) {
  const base = name || 'file';
  const max = 255 - suffix.length;
  return (base.length > max ? base.slice(0, max) : base) + suffix;
}

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

async function drawPreview(bitmap) {
  const scale = Math.min(1, PREVIEW_MAX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (bitmap.close) bitmap.close();
  let blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82));
  if (!blob) blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  return blob;
}

export function kindOf(file) {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('image/')) return 'photo';
  if (/\.(heic|heif|jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name || '')) return 'photo';
  return 'document';
}

// Returns a small preview blob (WebP when the browser can encode it, else JPEG).
export async function makePreview(file) {
  const isHeic =
    /\.(heic|heif)$/i.test(file.name || '') || /^image\/hei[cf]/i.test(file.type || '');
  const isImage = (file.type || '').startsWith('image/') || isHeic;
  if (!isImage) return null;

  let bitmap;
  if (isHeic) {
    // Dynamic import keeps the ~3 MB decoder out of the initial bundle; the
    // /csp build avoids eval so it works under the static CSP header.
    const { heicTo, isHeic: sniffHeic } = await import('heic-to/csp');
    if (await sniffHeic(file)) {
      bitmap = await heicTo({ blob: file, type: 'bitmap' });
    } else {
      bitmap = await createImageBitmap(file);
    }
  } else {
    bitmap = await createImageBitmap(file);
  }
  return drawPreview(bitmap);
}

export async function uploadItem(item, profile) {
  const limits = profile?.limits;
  const chunkSize = Math.max(
    1,
    Math.min(
      limits?.defaultChunkBytes || 8 * 1024 * 1024,
      limits?.maxChunkBytes || 18 * 1024 * 1024,
    ),
  );
  const threadId = Number.isInteger(item.threadId) && item.threadId > 0 ? item.threadId : undefined;

  item.status = 'uploading';
  item.error = null;
  item.onUpdate?.();

  try {
    if (item.previewFileId === undefined) {
      let previewFileId = null;
      try {
        const preview = await makePreview(item.file);
        if (preview) {
          const base64 = await blobToBase64(preview);
          const res = await withRetry(() =>
            call('uploadChunk', {
              base64,
              fileName: uploadName(item.name, '.preview.webp'),
              mimeType: preview.type || 'image/webp',
              threadId,
            }),
          );
          previewFileId = res?.tgFileId || null;
        }
      } catch (err) {
        console.warn('preview failed', err);
      }
      item.previewFileId = previewFileId;
    }

    if (!item.fileId) {
      const reg = await call('registerFile', {
        folderId: item.folderId,
        name: item.name,
        kind: item.kind,
        mime: item.mime,
        size: item.size,
        tags: [],
        previewFileId: item.previewFileId,
      });
      item.fileId = reg.file.id;
    }

    const total = Math.ceil(item.size / chunkSize);
    for (let idx = 0; idx < total; idx++) {
      const start = idx * chunkSize;
      const end = Math.min(item.size, start + chunkSize);
      const size = end - start;
      let tgFileId = item.uploaded.get(idx);
      if (!tgFileId) {
        const chunk = item.file.slice(start, end);
        const base64 = await blobToBase64(chunk);
        const res = await withRetry(() =>
          call('uploadChunk', {
            base64,
            fileName: uploadName(item.name, `.part${idx}`),
            mimeType: item.mime || undefined,
            threadId,
          }),
        );
        tgFileId = res?.tgFileId;
        if (!tgFileId) throw new Error('Telegram returned no file id');
        item.uploaded.set(idx, tgFileId);
      }
      await withRetry(() =>
        call('registerChunk', { fileId: item.fileId, idx, tgFileId, size }),
      );
      item.progress = Math.round(((idx + 1) / total) * 100);
      item.onUpdate?.();
    }

    await call('completeUpload', { fileId: item.fileId });
    item.status = 'done';
    item.progress = 100;
  } catch (err) {
    item.status = 'error';
    item.error = err?.message || String(err);
  }
  item.onUpdate?.();
}
