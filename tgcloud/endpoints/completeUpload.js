import { db, EndpointError } from 'sdk';
import { and, asc, eq } from 'sdk/db';
import { fileChunks } from '../schema.js';
import { LIMITS } from '../lib/config.js';
import { requireAuth, requireFile } from '../lib/endpoints.js';

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const file = await requireFile(userId, input?.fileId);

  const chunks = await db
    .select()
    .from(fileChunks)
    .where(and(eq(fileChunks.userId, userId), eq(fileChunks.fileId, file.id)))
    .orderBy(asc(fileChunks.idx))
    .all();

  if (!chunks.length) {
    throw new EndpointError('No chunks registered yet', { code: 'UPLOAD_INCOMPLETE' });
  }
  let total = 0;
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    if (chunk.idx !== i) {
      throw new EndpointError('Chunks are missing or non-contiguous', { code: 'UPLOAD_INCOMPLETE' });
    }
    if (!Number.isInteger(chunk.size) || chunk.size <= 0 || chunk.size > LIMITS.maxChunkBytes) {
      throw new EndpointError('Chunk size out of range', { code: 'UPLOAD_INCOMPLETE' });
    }
    total += chunk.size;
  }
  if (total !== file.size) {
    throw new EndpointError('Chunk sizes do not match declared file size', {
      code: 'SIZE_MISMATCH',
    });
  }
  return { ok: true, file, chunkCount: chunks.length };
}
