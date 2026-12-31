// Returns a file's chunks (idx, tgFileId, size) in order, scoped by user_id.

import { db } from 'sdk';
import { and, asc, eq } from 'sdk/db';
import { fileChunks } from '../schema.js';
import { requireAuth, requireFile } from '../lib/endpoints.js';

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const file = await requireFile(userId, input?.fileId);
  const rows = await db
    .select()
    .from(fileChunks)
    .where(and(eq(fileChunks.userId, userId), eq(fileChunks.fileId, file.id)))
    .orderBy(asc(fileChunks.idx))
    .all();
  return {
    chunks: rows.map((row) => ({ idx: row.idx, tgFileId: row.tgFileId, size: row.size })),
  };
}
