import { db, EndpointError } from 'sdk';
import { and, eq } from 'sdk/db';
import { fileChunks } from '../schema.js';
import { LIMITS } from '../lib/config.js';
import { invalid, requireAuth, requireFile } from '../lib/endpoints.js';

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const file = await requireFile(userId, input?.fileId);

  const idx = input?.idx;
  if (!Number.isInteger(idx) || idx < 0 || idx > 100000) {
    throw invalid('idx must be a non-negative integer');
  }
  const tgFileId = input?.tgFileId;
  if (typeof tgFileId !== 'string' || !tgFileId || tgFileId.length > 512) {
    throw invalid('tgFileId is required');
  }
  const size = input?.size;
  if (!Number.isInteger(size) || size <= 0 || size > LIMITS.maxChunkBytes) {
    throw invalid(`size must be 1-${LIMITS.maxChunkBytes} bytes`);
  }

  const inserted = await db
    .insert(fileChunks)
    .values({ userId, fileId: file.id, idx, tgFileId, size })
    .onConflictDoNothing()
    .returning();
  if (inserted.length) return { chunk: inserted[0] };

  // Retry of the same chunk is a no-op; different data for the same idx is a conflict.
  const existing = await db
    .select()
    .from(fileChunks)
    .where(
      and(
        eq(fileChunks.userId, userId),
        eq(fileChunks.fileId, file.id),
        eq(fileChunks.idx, idx),
      ),
    )
    .get();
  if (!existing || existing.tgFileId !== tgFileId || existing.size !== size) {
    throw new EndpointError('Chunk already registered with different data', { code: 'CONFLICT' });
  }
  return { chunk: existing };
}
