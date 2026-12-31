// Shared user/folder/stat helpers for the single-bot architecture.

import { db } from 'sdk';
import { and, eq, sql } from 'sdk/db';
import { users, folders, files } from '../schema.js';

export async function ensureUser(tgUser) {
  const tgId = tgUser.id;
  const username =
    typeof tgUser.username === 'string' && tgUser.username ? tgUser.username : null;
  const rows = await db
    .insert(users)
    .values({ tgId, username })
    .onConflictDoUpdate({ target: users.tgId, set: { username } })
    .returning();
  return rows[0];
}

export async function ensureInbox(userId) {
  await db
    .insert(folders)
    .values({ userId, parentId: 0, name: 'Inbox' })
    .onConflictDoNothing()
    .run();
  return db
    .select()
    .from(folders)
    .where(
      and(eq(folders.userId, userId), eq(folders.parentId, 0), eq(folders.name, 'Inbox')),
    )
    .get();
}

export async function statsForUser(userId) {
  const rows = await db
    .select({
      kind: files.kind,
      count: sql`count(*)`,
      bytes: sql`coalesce(sum(${files.size}), 0)`,
    })
    .from(files)
    .where(eq(files.userId, userId))
    .groupBy(files.kind)
    .all();

  let totalFiles = 0;
  let totalBytes = 0;
  const byKind = rows.map((row) => {
    const count = Number(row.count);
    const bytes = Number(row.bytes);
    totalFiles += count;
    totalBytes += bytes;
    return { kind: row.kind, files: count, bytes };
  });
  return { totalFiles, totalBytes, byKind };
}
