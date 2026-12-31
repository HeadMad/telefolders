import { db, EndpointError } from 'sdk';
import { and, eq } from 'sdk/db';
import { files, folders } from '../schema.js';
import { invalid, requireAuth, requireFolder } from '../lib/endpoints.js';

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const folder = await requireFolder(userId, input?.id);

  const childCount = await db.$count(
    folders,
    and(eq(folders.userId, userId), eq(folders.parentId, folder.id)),
  );
  if (childCount > 0) {
    throw new EndpointError('Folder has subfolders; delete them first', { code: 'NOT_EMPTY' });
  }

  const fileCount = await db.$count(
    files,
    and(eq(files.userId, userId), eq(files.folderId, folder.id)),
  );
  let movedFiles = 0;
  if (fileCount > 0) {
    if (input?.moveFilesTo === undefined || input?.moveFilesTo === null) {
      throw new EndpointError('Folder is not empty; provide moveFilesTo', { code: 'NOT_EMPTY' });
    }
    const target = await requireFolder(userId, input.moveFilesTo);
    if (target.id === folder.id) throw invalid('moveFilesTo must be another folder');
    const res = await db
      .update(files)
      .set({ folderId: target.id })
      .where(and(eq(files.userId, userId), eq(files.folderId, folder.id)))
      .run();
    movedFiles = res.rowsAffected;
  }

  await db
    .delete(folders)
    .where(and(eq(folders.id, folder.id), eq(folders.userId, userId)))
    .run();
  return { ok: true, movedFiles };
}
