// Bootstraps the Mini App: user profile, folders, Inbox (root) files, stats, limits.

import { db } from 'sdk';
import { asc, desc, and, eq } from 'sdk/db';
import { folders, files } from '../schema.js';
import { requireAuth } from '../lib/endpoints.js';
import { ensureUser, ensureInbox, statsForUser } from '../lib/store.js';
import { LIMITS } from '../lib/config.js';

export default async function (input, ctx) {
  const { user: tgUser, userId } = requireAuth(ctx);
  const user = await ensureUser(tgUser);
  const inbox = await ensureInbox(userId);

  const folderRows = await db
    .select()
    .from(folders)
    .where(eq(folders.userId, userId))
    .orderBy(asc(folders.parentId), asc(folders.name), asc(folders.id))
    .all();

  const rootFiles = await db
    .select()
    .from(files)
    .where(and(eq(files.userId, userId), eq(files.folderId, inbox.id)))
    .orderBy(desc(files.id))
    .all();

  return {
    user: {
      id: user.tgId,
      username: user.username,
      firstName: tgUser.first_name ?? null,
      lastName: tgUser.last_name ?? null,
    },
    folders: folderRows,
    rootFiles,
    defaultFolderId: inbox.id,
    stats: await statsForUser(userId),
    limits: LIMITS,
  };
}
