# Tasks — Single-Bot Cloud Storage + Private Chat Topics

Order is mandatory. Check off + update `.ai/STATE.md` after each task.
Platform rules: `AGENTS.md`, `docs/tgcloud-sdk.md`. Design: `.ai/ARCHITECTURE.md`.
Build with `npm run build`, deploy with `npx tgcloud push`, migrate with
`npx tgcloud migrate` (`--yes` for deprecated drops).

## Task 1 — Simplify SQLite schema and migrate

Target: `tgcloud/schema.js` only.

- [x] Mark legacy `bots` and `web_sessions` tables `.deprecated()` and drop them via
      `npx tgcloud migrate --yes`.
- [x] Scope `folders`, `files`, `file_chunks` by `user_id` (Telegram user id) instead of
      `bot_id`; add nullable `folders.thread_id` for private-chat forum topics.
- [x] Composite indexes: `(user_id,parent_id)`, unique `(user_id,parent_id,name)`,
      `(user_id,folder_id)`, `(user_id,name)`, unique `(file_id,idx)`,
      `(user_id,file_id)`.
- [x] No FKs / `.references()`; logical links only; `parent_id=0` = root.
- [x] Verify: `npx tgcloud push` → `npx tgcloud migrate --yes` → `migrate --dry-run`
      reports in sync. (Empty legacy `folders`/`files`/`file_chunks` tables were
      rebuilt manually because SQLite cannot alter the old unique constraint.)

## Task 2 — Remove multi-bot and polling code

- [x] Delete `tgcloud/tasks/pollUserBots.js`, `tgcloud/lib/registrar.js`,
      `tgcloud/lib/auth.js`, `tgcloud/lib/botApi.js`, `tgcloud/lib/ingest.js`,
      `tgcloud/endpoints/webLogin.js`.
- [x] Remove schedules from `tgcloud.jsonc`; clear the deployed schedule with an
      empty `"schedules": {}` push, then remove the block.
- [x] Clean unused `kv` entries: `master_key_v1`, `registrar_username`, `poll:*`.

## Task 3 — Instant native message handler

Target: `tgcloud/handlers/message.js`.

- [x] Handle private-chat messages only; upsert `users` from `message.from`.
- [x] `/start` (and `/disk`): ensure user + `"Inbox"` folder, ensure menu button opens
      the Mini App (`APP_BASE`), send welcome with an inline `web_app` button.
- [x] Photo (largest), document, video, audio: immediately save metadata to `files` +
      `file_chunks[idx 0]` under the folder matching `message_thread_id` (or Inbox),
      reply with a concise confirmation in the same thread/topic.
- [x] `/stats` per-user totals; concise hint for other text.

## Task 4 — Simplify endpoints + topics + server-side media

Targets: `tgcloud/endpoints/*.js`, `tgcloud/lib/endpoints.js`, `tgcloud/lib/store.js`.

- [x] Auth strictly via platform-verified `ctx.initData.user.id`; every query scoped by
      `user_id`; cross-tenant ids → `NOT_FOUND`.
- [x] `bootstrap`: ensure user/Inbox, return profile, folders, root files, stats,
      `defaultFolderId`, `LIMITS` (no `botToken`, no `needsOnboarding`).
- [x] `createFolder` (top-level): optional `api.createForumTopic({ chat_id: userId,
      name })` wrapped in try/catch, store `message_thread_id` as `thread_id`;
      gracefully falls back to `null` when private topics are not enabled.
- [x] `uploadChunk`: accept base64 or byte payload + `fileName`, `mimeType`, optional
      `threadId`; use `api.sendDocument` with `InputFile` and `message_thread_id`;
      return `{ tgFileId, messageId }`.
- [x] `getChunkUrl`: verify ownership, call `api.getFile({ file_id })` +
      `api.getFileContent`, return `{ url, size }` with a `data:` URL so the client
      never needs a bot token (platform strips `file_path`).
- [x] Convert all file/folder endpoints to `user_id`; keep upload integrity checks
      (`registerChunk` idempotent/conflict, `completeUpload` count/size).
- [x] Verify with temporary self-test (39 checks passed, removed) + CLI endpoint runs.

## Task 5 — Unified SPA frontend

Targets: `src/` → `dist/`; build with `npm run build`.

- [x] Remove bot-switcher dropdown, onboarding token screen, and `/web` session login.
- [x] Auto-bootstrap on load through `Telegram.WebApp.Serverless.call('bootstrap', …)`
      (same-origin `/api` fallback for local mocks).
- [x] Render folders/root files/stats/limits from `bootstrap`; keep folder CRUD, search,
      tags, HEIC preview, upload queue, chunk retry/resume, download/play.
- [x] `upload.js`: chunk upload via `uploadChunk` with the selected folder's `threadId`;
      no direct `api.telegram.org` calls.
- [x] `download.js`: resolve chunks via `getChunkUrl` and assemble Blob; no bot token.
- [x] Update `tgcloud.jsonc` CSP (`connect-src` allows `data:`, drops `api.telegram.org`).

## Task 6 — Docs, build and deploy

- [x] Update `.ai/ARCHITECTURE.md`, `.ai/STATE.md`, `docs/TASKS.md`.
- [x] Run `npm run build`; run `npx tgcloud push`; confirm `npx tgcloud status` clean,
      static live, webhook in sync, no schedules.
- [ ] Live device smoke: open Mini App, upload large file/video, download/play, create
      top-level folder with private topics enabled (pending human verification).
