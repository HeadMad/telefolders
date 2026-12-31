# Architecture — Single-Bot Cloud Storage + Private Chat Topics

Status: implemented. See `docs/TASKS.md` and `.ai/STATE.md`.
Rules that override this file: `AGENTS.md` + `docs/tgcloud-sdk.md` (platform facts win).

## 1. Model

One **single bot** (the current `tgcloud` bot) is both the Telegram interface and the
Mini App backend. No BYOB tokens, no personal bots, no polling task, no browser sessions.

```text
User <--> Single Bot (tgcloud handlers/message, instant webhook)
User <--> Telefolders Mini App (SPA served from dist/)
Mini App --JSON /api/*--> tgcloud endpoints
tgcloud endpoints --sdk api.*--> Telegram Bot API (single bot) --> user private chat / forum topics
```

- `user_id` everywhere is the user's Telegram ID (`ctx.initData.user.id` in endpoints,
  `message.from.id` in the handler), not the internal `users.id`.
- Private chat forum topics (`message_thread_id`) mirror top-level folders when the
  bot's private chat has topics enabled. Folder creation tries `createForumTopic`
  and gracefully falls back (`thread_id = null`) when topics are unavailable.

## 2. Platform constraints (verified in AGENTS.md / docs/tgcloud-sdk.md)

| Constraint | Consequence |
|---|---|
| Runtime = `tgcloud/` modules only; no npm, no fs, no timers | SPA builds separately in `src/` → `dist/` and is served by `tgcloud.jsonc` `"static"` |
| Only `sdk` + relative `.js` imports (`../lib/store.js`, `../schema.js`) | No `src/` imports from backend modules |
| `api.*` acts as the single bot, throws `BotApiError` | All Telegram calls use `api.*` directly; no raw bot tokens exist in code |
| No FKs: `.references()`/`foreignKey()` throw | Shared tables only; integrity in app code; isolate every query by `user_id` |
| Drops only via `.deprecated('reason')`; type changes manual | Legacy `bots`/`web_sessions` were marked deprecated and dropped with `migrate --yes`; SQLite unique-constraint change on empty legacy tables required manual table rebuild before migration |
| Endpoints require platform-verified `initData`, else `401` | Auth strictly from `ctx.initData.user.id`; no session/login fallback |
| `api.getFile` returns file info **without** `file_path`; `getFileContent` has a 20 MB cap | `getChunkUrl` calls `api.getFile` then `api.getFileContent` and returns a `data:` URL; client never holds a bot token |
| `handlers/*`, `endpoints/*`, `tasks/*`: one level, identifier names | No nested routing; `uploadChunk`, `getChunkUrl` are flat endpoints |
| No timers; tasks run ≤ once, no retries | No background tasks or schedules in this architecture |
| Bot API upload cap 50 MB/file; chunk cap 18 MB | `File.slice` chunks (default 8 MB, max 18 MB), `registerChunk`/`completeUpload` enforce counts/sizes |

## 3. Database (`tgcloud/schema.js`)

Active tables (no FKs; every tenant query filters by `user_id`):

| Table | Columns | Indexes |
|---|---|---|
| `users` | `id`, `tg_id` unique, `username`, `created_at` | unique `tg_id` |
| `folders` | `id`, `user_id`, `parent_id` (0 = root), `name`, `thread_id` nullable, `created_at` | `(user_id,parent_id)`, unique `(user_id,parent_id,name)` |
| `files` | `id`, `user_id`, `folder_id`, `chat_id`, `name`, `kind`, `mime`, `size`, `tags` json, `preview_file_id` nullable, `created_at` | `(user_id,folder_id)`, `(user_id,name)` |
| `file_chunks` | `id`, `user_id`, `file_id`, `idx`, `tg_file_id`, `size` | unique `(file_id,idx)`, `(user_id,file_id)` |

Legacy `bots` and `web_sessions` declarations remain in `schema.js` only as
`.deprecated(...)` markers so `migrate` can drop them; they are not used by code.

## 4. Native message handler (`tgcloud/handlers/message.js`)

- Private chats only; captures `from.id` as `user_id`, upserts `users`.
- `/start` (and `/disk`): ensure default `Inbox` folder, set the bot menu button to
  the Mini App (`APP_BASE`), reply with an inline `web_app` button to Telefolders.
- Direct photo (largest size), document, video or audio: immediately insert `files`
  + `file_chunks[idx 0]` under `Inbox`, or under the folder whose `thread_id`
  matches `message.message_thread_id`; reply with a concise confirmation.
- `/stats`: per-user file count and storage bytes. Other text: short hint with the
  Mini App button.

## 5. Endpoints (`tgcloud/endpoints/*.js`)

All endpoints authenticate strictly from `ctx.initData.user.id` (`requireAuth(ctx)`
in `tgcloud/lib/endpoints.js`) and scope every query by that id; cross-tenant ids
return `NOT_FOUND`.

- `bootstrap`: ensures the user and `Inbox`, returns
  `{ user, folders, rootFiles, defaultFolderId, stats, limits }` (no `botToken`, no
  `needsOnboarding`). `rootFiles` are the files in `Inbox`.
- Folders: `listFolders`, `createFolder` (top-level tries `api.createForumTopic`
  and stores `thread_id`, falls back to `null`), `renameFolder`, `deleteFolder`
  (rejects subfolders; moves files when `moveFilesTo` given).
- Files: `listFiles`, `registerFile`, `registerChunk` (idempotent / `CONFLICT`),
  `completeUpload` (contiguous idx + size sum), `listChunks`, `deleteFile`,
  `searchFiles`, `updateFileTags`, `getStats`.
- `uploadChunk`: accepts base64 (or byte array) payload + `fileName`, `mimeType`,
  optional `threadId`; calls `api.sendDocument` with `InputFile` and
  `message_thread_id` when given; returns `{ tgFileId, messageId }`.
- `getChunkUrl`: verifies the chunk/preview belongs to the user, calls
  `api.getFile({ file_id })` and `api.getFileContent(file_id)`, returns
  `{ url, size }` where `url` is a `data:<mime>;base64,...` URL.

## 6. Media pipeline

Upload (SPA):
1. HEIC → WebP/JPEG preview on client (`heic-to/csp` + canvas); original bytes unchanged.
2. `File.slice` into ≤18 MB chunks (default 8 MB), base64 encode each chunk and call
   `uploadChunk` with the current folder's `threadId`; retry on failure, resume by idx.
3. Register metadata (`registerFile`), each chunk (`registerChunk`), then
   `completeUpload`.

Download/stream (SPA):
- `listChunks` → per chunk `getChunkUrl` → fetch returned URL → `Blob` assembly;
  object URL for `<video>`/`<audio>`/images, `a[download]` for files. Bot token is
  never exposed to the client.
- Note: because the platform strips `getFile`'s `file_path`, the bytes transit the
  endpoint response as base64 data URLs (chunk size capped at 18 MB).

## 7. Mini App (`src/` → `dist/`)

- Vanilla JS + Vite. Calls endpoints via `Telegram.WebApp.Serverless.call` (platform
  attaches verified init data) with a same-origin `/api/<name>` fallback for mocks.
- Auto-bootstraps on load; no bot switcher, onboarding token screen, or `/web`
  session login flow.
- Folder tree CRUD, file list, search by name/tag, stats header, tag editing,
  HEIC preview, upload queue (concurrency 3), chunk retry/resume, Blob download/play.
- Build: `npm run build`; deploy: `npx tgcloud push` (static config in `tgcloud.jsonc`,
  CSP permits `data:` URLs for downloads, no `api.telegram.org` in `connect-src`).

## 8. Legacy code removed

`handlers` BYOB provisioning, `lib/auth.js`, `lib/registrar.js`, `lib/botApi.js`,
`lib/ingest.js`, `endpoints/webLogin.js`, `tasks/pollUserBots.js`; `schedules` block
removed from `tgcloud.jsonc`; `kv` keys `master_key_v1`, `registrar_username`,
`poll:*` deleted.

## 9. File map

| Path | Role |
|---|---|
| `tgcloud/schema.js` | Active tables + deprecated legacy table markers |
| `tgcloud/lib/config.js` | `APP_BASE`, `LIMITS` |
| `tgcloud/lib/endpoints.js` | Auth, validation, user-scoped folder/file lookups |
| `tgcloud/lib/store.js` | `ensureUser`, `ensureInbox`, `statsForUser` |
| `tgcloud/lib/format.js` | Byte formatting |
| `tgcloud/handlers/message.js` | Native `/start`, file capture, stats |
| `tgcloud/endpoints/*.js` | Mini App API (16 flat endpoints) |
| `src/` | SPA source; `npm run build` → `dist/` |
| `.ai/`, `docs/` | Local docs/memory, not deployed |
