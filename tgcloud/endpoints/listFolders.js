import { db } from 'sdk';
import { asc, eq } from 'sdk/db';
import { folders } from '../schema.js';
import { requireAuth } from '../lib/endpoints.js';

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const rows = await db
    .select()
    .from(folders)
    .where(eq(folders.userId, userId))
    .orderBy(asc(folders.parentId), asc(folders.name), asc(folders.id))
    .all();
  return { folders: rows };
}
