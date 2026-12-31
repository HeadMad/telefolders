// Replaces a file's tags (same validation as registerFile). Scoped by user_id.

import { db } from 'sdk';
import { and, eq } from 'sdk/db';
import { files } from '../schema.js';
import { invalid, requireAuth, requireFile } from '../lib/endpoints.js';

function parseTags(raw) {
  if (!Array.isArray(raw) || raw.length > 32) {
    throw invalid('tags must be an array of at most 32 strings');
  }
  const tags = [];
  for (const value of raw) {
    if (typeof value !== 'string') throw invalid('tags must contain strings');
    const tag = value.trim();
    if (!tag || tag.length > 64) throw invalid('each tag must be 1-64 characters');
    if (!tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const file = await requireFile(userId, input?.id);
  const tags = parseTags(input?.tags);
  await db
    .update(files)
    .set({ tags })
    .where(and(eq(files.id, file.id), eq(files.userId, userId)))
    .run();
  const updated = await db
    .select()
    .from(files)
    .where(and(eq(files.id, file.id), eq(files.userId, userId)))
    .get();
  return { file: updated };
}
