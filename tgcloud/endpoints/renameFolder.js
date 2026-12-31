import { db, EndpointError } from 'sdk';
import { and, eq, ne } from 'sdk/db';
import { folders } from '../schema.js';
import { parseName, requireAuth, requireFolder } from '../lib/endpoints.js';

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const folder = await requireFolder(userId, input?.id);
  const name = parseName(input?.name);
  if (name !== folder.name) {
    const clash = await db
      .select({ id: folders.id })
      .from(folders)
      .where(
        and(
          eq(folders.userId, userId),
          eq(folders.parentId, folder.parentId),
          eq(folders.name, name),
          ne(folders.id, folder.id),
        ),
      )
      .get();
    if (clash) throw new EndpointError('Folder already exists', { code: 'CONFLICT' });
    await db
      .update(folders)
      .set({ name })
      .where(and(eq(folders.id, folder.id), eq(folders.userId, userId)))
      .run();
  }
  return { folder: { ...folder, name } };
}
