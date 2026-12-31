// Endpoint auth + tenant scoping helpers. Auth is strictly the platform-verified
// Mini App user (ctx.initData.user); every query is scoped by their Telegram id.

import { db, EndpointError } from 'sdk';
import { and, eq } from 'sdk/db';
import { folders, files } from '../schema.js';

export function invalid(description, code = 'INVALID_INPUT') {
  return new EndpointError(description, { code });
}

export function parseId(value, field) {
  if (!Number.isInteger(value) || value <= 0) throw invalid(`${field} must be a positive integer`);
  return value;
}

export function parseName(value, field = 'name', max = 255) {
  if (typeof value !== 'string') throw invalid(`${field} is required`);
  const name = value.trim();
  if (!name || name.length > max) throw invalid(`${field} must be 1-${max} characters`);
  return name;
}

function unauthorized() {
  return new EndpointError('Not authenticated', { code: 'UNAUTHORIZED' });
}

export function requireAuth(ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isInteger(user.id) || user.id <= 0) throw unauthorized();
  return { user, userId: user.id };
}

export async function requireFolder(userId, folderIdRaw) {
  const folderId = parseId(folderIdRaw, 'folderId');
  const folder = await db
    .select()
    .from(folders)
    .where(and(eq(folders.id, folderId), eq(folders.userId, userId)))
    .get();
  if (!folder) throw new EndpointError('Folder not found', { code: 'NOT_FOUND' });
  return folder;
}

export async function requireFile(userId, fileIdRaw) {
  const fileId = parseId(fileIdRaw, 'fileId');
  const file = await db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.userId, userId)))
    .get();
  if (!file) throw new EndpointError('File not found', { code: 'NOT_FOUND' });
  return file;
}
