// handlers/message.js — single-bot native handler: /start onboarding, direct
// file capture into Inbox or the matching topic folder, and basic commands.

import { api, db } from 'sdk';
import { and, eq } from 'sdk/db';
import { folders, files, fileChunks } from '../schema.js';
import { ensureInbox, ensureUser, statsForUser } from '../lib/store.js';
import { APP_BASE } from '../lib/config.js';
import { formatBytes } from '../lib/format.js';

function commandOf(text) {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) return null;
  return trimmed.split(/\s+/)[0].slice(1).split('@')[0].toLowerCase();
}

function threadExtra(message) {
  return Number.isInteger(message?.message_thread_id) && message.message_thread_id > 0
    ? { message_thread_id: message.message_thread_id }
    : {};
}

async function reply(message, text, extra = {}) {
  try {
    await api.sendMessage({
      chat_id: message.chat.id,
      text,
      ...threadExtra(message),
      ...extra,
    });
  } catch (err) {
    console.error('message reply failed', err?.description || err?.message);
  }
}

function openKeyboard() {
  return {
    inline_keyboard: [[{ text: 'Open Telefolders', web_app: { url: APP_BASE } }]],
  };
}

async function ensureMenuButton() {
  try {
    await api.setChatMenuButton({
      menu_button: {
        type: 'web_app',
        text: 'Open Telefolders',
        web_app: { url: APP_BASE },
      },
    });
  } catch (err) {
    console.error('setChatMenuButton failed', err?.description || err?.message);
  }
}

function extractFile(message) {
  if (Array.isArray(message.photo) && message.photo.length) {
    const best = message.photo[message.photo.length - 1];
    return {
      kind: 'photo',
      tgFileId: best.file_id,
      size: best.file_size ?? 0,
      name: `photo-${message.message_id}.jpg`,
      mime: 'image/jpeg',
    };
  }
  const doc = message.document;
  if (doc?.file_id) {
    return {
      kind: 'document',
      tgFileId: doc.file_id,
      size: doc.file_size ?? 0,
      name: doc.file_name || `document-${message.message_id}`,
      mime: doc.mime_type ?? null,
    };
  }
  const video = message.video;
  if (video?.file_id) {
    return {
      kind: 'video',
      tgFileId: video.file_id,
      size: video.file_size ?? 0,
      name: video.file_name || `video-${message.message_id}.mp4`,
      mime: video.mime_type || 'video/mp4',
    };
  }
  const audio = message.audio;
  if (audio?.file_id) {
    return {
      kind: 'audio',
      tgFileId: audio.file_id,
      size: audio.file_size ?? 0,
      name: audio.file_name || audio.title || `audio-${message.message_id}.mp3`,
      mime: audio.mime_type || 'audio/mpeg',
    };
  }
  return null;
}

async function resolveFolder(userId, threadId) {
  const inbox = await ensureInbox(userId);
  if (!Number.isInteger(threadId) || threadId <= 0) return inbox;
  const topicFolder = await db
    .select()
    .from(folders)
    .where(and(eq(folders.userId, userId), eq(folders.threadId, threadId)))
    .get();
  return topicFolder || inbox;
}

async function saveFile(userId, chatId, folderId, file) {
  const rows = await db
    .insert(files)
    .values({
      userId,
      folderId,
      chatId,
      name: file.name,
      kind: file.kind,
      mime: file.mime,
      size: file.size,
    })
    .returning({ id: files.id });
  const fileId = rows[0].id;
  try {
    await db
      .insert(fileChunks)
      .values({ userId, fileId, idx: 0, tgFileId: file.tgFileId, size: file.size })
      .run();
  } catch (err) {
    try {
      await db
        .delete(files)
        .where(and(eq(files.id, fileId), eq(files.userId, userId)))
        .run();
    } catch {
      // keep the original error
    }
    throw err;
  }
  return fileId;
}

async function handleStart(message) {
  const userId = message.from.id;
  await ensureInbox(userId);
  await ensureMenuButton();
  await reply(
    message,
    [
      'Welcome to Telefolders!',
      '',
      'Send photos, documents, videos or audio here to save them instantly.',
      'Open the Mini App below to browse, search and manage your folders.',
    ].join('\n'),
    { reply_markup: openKeyboard() },
  );
}

async function handleStats(message) {
  const stats = await statsForUser(message.from.id);
  await reply(
    message,
    `Your storage:\nFiles: ${stats.totalFiles}\nStorage used: ${formatBytes(stats.totalBytes)}`,
  );
}

async function handleHelp(message) {
  await reply(
    message,
    'Send a photo, document, video or audio to save it, or open the Telefolders Mini App.',
    { reply_markup: openKeyboard() },
  );
}

export default async function (message) {
  if (!message?.chat?.id || !message?.from?.id) return;
  if (message.chat.type !== 'private') return;
  if (message.from.is_bot) return;

  const userId = message.from.id;
  await ensureUser({ id: userId, username: message.from.username });

  const text = typeof message.text === 'string' ? message.text : '';
  if (text) {
    const cmd = commandOf(text);
    if (cmd === 'start' || cmd === 'disk') {
      await handleStart(message);
      return;
    }
    if (cmd === 'stats') {
      await handleStats(message);
      return;
    }
    await handleHelp(message);
    return;
  }

  const file = extractFile(message);
  if (!file) return;
  const folder = await resolveFolder(userId, message.message_thread_id);
  await saveFile(userId, message.chat.id, folder.id, file);
  await reply(
    message,
    `Saved "${file.name}" (${formatBytes(file.size)}) to ${folder.name}.`,
  );
}
