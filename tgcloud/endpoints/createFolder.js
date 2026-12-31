import { api, db, EndpointError } from 'sdk';
import { and, eq } from 'sdk/db';
import { folders } from '../schema.js';
import { parseId, parseName, requireAuth, requireFolder } from '../lib/endpoints.js';

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const name = parseName(input?.name);
  const parentId =
    input?.parentId === undefined || input?.parentId === null || input?.parentId === 0
      ? 0
      : parseId(input.parentId, 'parentId');
  if (parentId !== 0) await requireFolder(userId, parentId);

  const existing = await db
    .select({ id: folders.id })
    .from(folders)
    .where(
      and(eq(folders.userId, userId), eq(folders.parentId, parentId), eq(folders.name, name)),
    )
    .get();
  if (existing) throw new EndpointError('Folder already exists', { code: 'CONFLICT' });

  let threadId = null;
  if (parentId === 0) {
    try {
      const topic = await api.createForumTopic({
        chat_id: userId,
        name: name.slice(0, 128),
      });
      if (Number.isInteger(topic?.message_thread_id)) threadId = topic.message_thread_id;
    } catch {
      // Private chat topics may not be enabled yet; the folder works without a topic.
    }
  }

  const rows = await db
    .insert(folders)
    .values({ userId, parentId, name, threadId })
    .returning();
  if (!rows.length) throw new EndpointError('Folder already exists', { code: 'CONFLICT' });
  return { folder: rows[0] };
}
