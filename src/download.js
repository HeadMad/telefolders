// Assembles a file from its Telegram chunks via getChunkUrl (no bot token).

import { call, withRetry } from './api.js';

export async function fetchChunkBlob(tgFileId, mimeType) {
  const { url } = await withRetry(() =>
    call('getChunkUrl', { tgFileId, mimeType: mimeType || undefined }),
  );
  if (typeof url !== 'string' || !url) throw new Error('Download URL missing');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  return await res.blob();
}

export async function downloadFileBlob(file, onProgress) {
  const { chunks } = await call('listChunks', { fileId: file.id });
  if (!chunks?.length) throw new Error('File has no stored chunks');
  const ordered = [...chunks].sort((a, b) => a.idx - b.idx);
  const parts = [];
  for (let i = 0; i < ordered.length; i++) {
    onProgress?.(i, ordered.length);
    const part = await fetchChunkBlob(ordered[i].tgFileId, file.mime);
    parts.push(part);
  }
  onProgress?.(ordered.length, ordered.length);
  return new Blob(parts, { type: file.mime || 'application/octet-stream' });
}

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
