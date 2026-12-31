import { table, integer, text, json, index, unique, uniqueIndex, sql } from 'sdk/db';

const createdAt = () => integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`);

export const users = table('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tgId: integer('tg_id').notNull().unique(),
  username: text('username'),
  createdAt: createdAt(),
});

// Legacy multi-bot (BYOB) tables: marked deprecated so migration drops them.
export const bots = table('bots', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  tgBotId: integer('tg_bot_id').notNull().unique(),
  botUsername: text('bot_username').notNull(),
  tokenEnc: text('token_enc').notNull(),
  webhookSecret: text('webhook_secret').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  userIdx: index('idx_bots_user').on(t.userId),
})).deprecated('BYOB removed; single-bot architecture');

export const folders = table('folders', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  parentId: integer('parent_id').notNull().default(0),
  name: text('name').notNull(),
  threadId: integer('thread_id'),
  createdAt: createdAt(),
}, (t) => ({
  userParentIdx: index('idx_folders_user_parent').on(t.userId, t.parentId),
  userParentNameUq: unique('uq_folders_user_parent_name').on(t.userId, t.parentId, t.name),
}));

export const files = table('files', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  folderId: integer('folder_id').notNull(),
  chatId: integer('chat_id').notNull(),
  name: text('name').notNull(),
  kind: text('kind').notNull(),
  mime: text('mime'),
  size: integer('size').notNull(),
  tags: json('tags').notNull().default([]),
  previewFileId: text('preview_file_id'),
  createdAt: createdAt(),
}, (t) => ({
  userFolderIdx: index('idx_files_user_folder').on(t.userId, t.folderId),
  userNameIdx: index('idx_files_user_name').on(t.userId, t.name),
}));

export const fileChunks = table('file_chunks', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  fileId: integer('file_id').notNull(),
  idx: integer('idx').notNull(),
  tgFileId: text('tg_file_id').notNull(),
  size: integer('size').notNull(),
}, (t) => ({
  fileIdxUq: unique('uq_file_chunks_file_idx').on(t.fileId, t.idx),
  userFileIdx: index('idx_file_chunks_user_file').on(t.userId, t.fileId),
}));

export const webSessions = table('web_sessions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  botId: integer('bot_id').notNull(),
  userId: integer('user_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  purpose: text('purpose').notNull(),
  usedAt: integer('used_at', { mode: 'timestamp' }),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
}, (t) => ({
  tokenHashUidx: uniqueIndex('uidx_web_sessions_token_hash').on(t.tokenHash),
  botUserIdx: index('idx_web_sessions_bot_user').on(t.botId, t.userId),
})).deprecated('browser login sessions removed; Mini App auth only');
