import { db } from 'sdk';
import { and, desc, eq } from 'sdk/db';
import { files } from '../schema.js';
import { requireAuth, requireFolder } from '../lib/endpoints.js';

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const folder = await requireFolder(userId, input?.folderId);
  const rows = await db
    .select()
    .from(files)
    .where(and(eq(files.userId, userId), eq(files.folderId, folder.id)))
    .orderBy(desc(files.id))
    .all();
  return { files: rows };
}
