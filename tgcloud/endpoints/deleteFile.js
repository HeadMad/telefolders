import { db } from 'sdk';
import { and, eq } from 'sdk/db';
import { fileChunks, files } from '../schema.js';
import { requireAuth, requireFile } from '../lib/endpoints.js';

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const file = await requireFile(userId, input?.id);
  await db
    .delete(fileChunks)
    .where(and(eq(fileChunks.userId, userId), eq(fileChunks.fileId, file.id)))
    .run();
  await db.delete(files).where(and(eq(files.id, file.id), eq(files.userId, userId))).run();
  return { ok: true };
}
