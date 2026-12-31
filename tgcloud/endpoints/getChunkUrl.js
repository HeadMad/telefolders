// Resolves a stored chunk/preview to a download URL the Mini App can use
// without ever holding the bot token. Telegram's file_path is stripped by the
// platform SDK, so the URL is a data: URL built from getFile + getFileContent.

import { api, EndpointError, db } from 'sdk';
import { and, eq } from 'sdk/db';
import { fileChunks, files } from '../schema.js';
import { invalid, parseName, requireAuth } from '../lib/endpoints.js';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function toBase64(bytes) {
  const parts = [];
  let part = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    part += B64[b0 >> 2];
    part += B64[((b0 & 3) << 4) | (b1 >> 4)];
    part += i + 1 < bytes.length ? B64[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    part += i + 2 < bytes.length ? B64[b2 & 63] : '=';
    if (part.length >= 0x10000) {
      parts.push(part);
      part = '';
    }
  }
  if (part) parts.push(part);
  return parts.join('');
}

function sniffMime(bytes) {
  const b = bytes;
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return 'image/png';
  }
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) {
    return 'application/pdf';
  }
  return 'application/octet-stream';
}

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const tgFileId = input?.tgFileId;
  if (typeof tgFileId !== 'string' || !tgFileId || tgFileId.length > 512) {
    throw invalid('tgFileId is required');
  }

  const chunk = await db
    .select({ id: fileChunks.id })
    .from(fileChunks)
    .where(and(eq(fileChunks.userId, userId), eq(fileChunks.tgFileId, tgFileId)))
    .get();
  if (!chunk) {
    const preview = await db
      .select({ id: files.id })
      .from(files)
      .where(and(eq(files.userId, userId), eq(files.previewFileId, tgFileId)))
      .get();
    if (!preview) throw new EndpointError('File not found', { code: 'NOT_FOUND' });
  }

  let info;
  let bytes;
  try {
    info = await api.getFile({ file_id: tgFileId });
    bytes = await api.getFileContent(tgFileId);
  } catch {
    throw new EndpointError('File is no longer available on Telegram', { code: 'NOT_FOUND' });
  }
  if (!bytes || !bytes.length) throw new EndpointError('Empty file', { code: 'NOT_FOUND' });

  const requested = input?.mimeType ? parseName(input.mimeType, 'mimeType') : null;
  const mimeType = requested || sniffMime(bytes);
  return {
    url: `data:${mimeType};base64,${toBase64(bytes)}`,
    size: info?.file_size ?? bytes.length,
  };
}
