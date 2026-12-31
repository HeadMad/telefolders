import { db } from 'sdk';
import { and, desc, eq, sql } from 'sdk/db';
import { files } from '../schema.js';
import { invalid, requireAuth } from '../lib/endpoints.js';

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  const conds = [eq(files.userId, userId)];

  if (typeof input?.query === 'string' && input.query.trim()) {
    if (input.query.length > 255) throw invalid('query must be up to 255 characters');
    const query = input.query.trim().toLowerCase();
    conds.push(sql`instr(lower(${files.name}), ${query}) > 0`);
  }
  if (typeof input?.tag === 'string' && input.tag.trim()) {
    if (input.tag.length > 64) throw invalid('tag must be up to 64 characters');
    const tag = input.tag.trim();
    conds.push(sql`instr(${files.tags}, ${JSON.stringify(tag)}) > 0`);
  }

  const rows = await db
    .select()
    .from(files)
    .where(conds.length === 1 ? conds[0] : and(...conds))
    .orderBy(desc(files.id))
    .all();
  return { files: rows };
}
