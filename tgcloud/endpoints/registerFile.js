import { db } from 'sdk';
import { files } from '../schema.js';
import { LIMITS } from '../lib/config.js';
import { invalid, parseName, requireAuth, requireFolder } from '../lib/endpoints.js';

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const folder = await requireFolder(userId, input?.folderId);
  const name = parseName(input?.name);
  const kind = parseName(input?.kind, 'kind', 32);

  const size = input?.size;
  if (!Number.isInteger(size) || size <= 0 || size > LIMITS.maxFileBytes) {
    throw invalid(`size must be 1-${LIMITS.maxFileBytes} bytes`);
  }

  const mime =
    input?.mime === undefined || input?.mime === null ? null : parseName(input.mime, 'mime', 255);

  const tags = [];
  if (input?.tags !== undefined && input?.tags !== null) {
    if (!Array.isArray(input.tags) || input.tags.length > 32) {
      throw invalid('tags must be an array of at most 32 strings');
    }
    for (const raw of input.tags) {
      if (typeof raw !== 'string') throw invalid('tags must contain strings');
      const tag = raw.trim();
      if (!tag || tag.length > 64) throw invalid('each tag must be 1-64 characters');
      if (!tags.includes(tag)) tags.push(tag);
    }
  }

  let previewFileId = null;
  if (input?.previewFileId !== undefined && input?.previewFileId !== null) {
    if (
      typeof input.previewFileId !== 'string' ||
      !input.previewFileId ||
      input.previewFileId.length > 512
    ) {
      throw invalid('previewFileId must be a non-empty string');
    }
    previewFileId = input.previewFileId;
  }

  const rows = await db
    .insert(files)
    .values({
      userId,
      folderId: folder.id,
      chatId: userId,
      name,
      kind,
      mime,
      size,
      tags,
      previewFileId,
    })
    .returning();
  return { file: rows[0] };
}
