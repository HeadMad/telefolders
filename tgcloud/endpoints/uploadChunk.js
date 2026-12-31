// Uploads one file/chunk (base64 or byte array) to the user's private chat via
// the bot's sendDocument, optionally inside a forum topic (message_thread_id).

import { api, EndpointError, InputFile } from 'sdk';
import { LIMITS } from '../lib/config.js';
import { invalid, parseName, requireAuth } from '../lib/endpoints.js';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64.length; i++) LOOKUP[B64.charCodeAt(i)] = i;

function decodeBase64(value) {
  let s = value.trim();
  if (s.startsWith('data:')) {
    const comma = s.indexOf(',');
    if (comma < 0) throw invalid('Invalid base64 payload');
    s = s.slice(comma + 1);
  }
  s = s.replace(/\s+/g, '');
  if (!s || s.length % 4 !== 0) throw invalid('Invalid base64 payload');
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((s.length / 4) * 3 - pad);
  const last = s.length - 4;
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const c0 = s.charCodeAt(i);
    const c1 = s.charCodeAt(i + 1);
    const c2 = s.charCodeAt(i + 2);
    const c3 = s.charCodeAt(i + 3);
    const v0 = c0 < 128 ? LOOKUP[c0] : -1;
    const v1 = c1 < 128 ? LOOKUP[c1] : -1;
    const v2 = c2 === 61 ? 0 : c2 < 128 ? LOOKUP[c2] : -1;
    const v3 = c3 === 61 ? 0 : c3 < 128 ? LOOKUP[c3] : -1;
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) throw invalid('Invalid base64 payload');
    if (c2 === 61 && (i !== last || c3 !== 61)) throw invalid('Invalid base64 payload');
    if (c3 === 61 && i !== last) throw invalid('Invalid base64 payload');
    const n = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

function payloadBytes(input) {
  if (typeof input?.base64 === 'string') return decodeBase64(input.base64);
  if (typeof input?.data === 'string') return decodeBase64(input.data);
  const raw = input?.bytes ?? input?.data;
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (
    Array.isArray(raw) &&
    raw.length > 0 &&
    raw.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  ) {
    return Uint8Array.from(raw);
  }
  throw invalid('base64 or bytes payload is required');
}

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const bytes = payloadBytes(input);
  if (!bytes.length || bytes.length > LIMITS.maxChunkBytes) {
    throw invalid(`chunk size must be 1-${LIMITS.maxChunkBytes} bytes`);
  }

  const fileName = parseName(input?.fileName, 'fileName');
  let mimeType = null;
  if (input?.mimeType !== undefined && input?.mimeType !== null && input?.mimeType !== '') {
    mimeType = parseName(input.mimeType, 'mimeType');
  }

  let threadId = null;
  if (input?.threadId !== undefined && input?.threadId !== null && input?.threadId !== '') {
    if (!Number.isInteger(input.threadId) || input.threadId <= 0) {
      throw invalid('threadId must be a positive integer');
    }
    threadId = input.threadId;
  }

  const document = mimeType
    ? new InputFile(bytes, fileName, { type: mimeType })
    : new InputFile(bytes, fileName);
  const params = { chat_id: userId, document };
  if (threadId) params.message_thread_id = threadId;

  let message;
  try {
    message = await api.sendDocument(params);
  } catch (err) {
    throw new EndpointError(err?.description || 'Telegram upload failed', {
      code: 'UPLOAD_FAILED',
    });
  }

  const tgFileId =
    message?.document?.file_id ??
    message?.photo?.[message.photo.length - 1]?.file_id ??
    message?.video?.file_id ??
    message?.audio?.file_id ??
    null;
  if (!tgFileId) {
    throw new EndpointError('Telegram returned no file id', { code: 'UPLOAD_FAILED' });
  }
  return { tgFileId, messageId: message.message_id ?? null };
}
