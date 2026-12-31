# State — Single-Bot Cloud Storage + Private Chat Topics

Last updated: 2026-12-30 (single-bot refactor deployed).

## Mandatory rules

1. Update this file when completing a task; keep it in sync with `docs/TASKS.md`.
2. Read `.ai/ARCHITECTURE.md`, this file, `docs/TASKS.md`, and `AGENTS.md` before changes.
3. Verify with the CLI (`npx tgcloud status|run|push|migrate`); `migrate --yes` is used
   for the deprecated legacy tables.
4. File bytes live in the single bot's private chat / forum topics; every query is
   scoped by `user_id` (Telegram user id).

## Current state

- Schema simplified (`tgcloud/schema.js`): active tables `users`, `folders`
  (`user_id`, `parent_id`, `name`, `thread_id`), `files` (`user_id`, ...), `file_chunks`
  (`user_id`, ...); `bots` and `web_sessions` are marked `.deprecated()` and were
  dropped with `npx tgcloud migrate --yes` (also `kv` keys `master_key_v1`,
  `registrar_username`, `poll:*` deleted). Because SQLite cannot alter the old
  `folders` unique constraint, the empty legacy `folders`/`files`/`file_chunks` tables
  were rebuilt manually before migration; `migrate --dry-run` now reports in sync.
- Multi-bot/polling code removed: `tgcloud/tasks/pollUserBots.js`,
  `tgcloud/lib/registrar.js`, `tgcloud/lib/auth.js`, `tgcloud/lib/botApi.js`,
  `tgcloud/lib/ingest.js`, `tgcloud/endpoints/webLogin.js`; `"schedules"` removed
  from `tgcloud.jsonc` (deployed schedule deleted via `"schedules": {}` push, then
  block removed).
- Native handler (`tgcloud/handlers/message.js`): private-chat only; `/start` upserts
  user, ensures Inbox, sets menu button to `APP_BASE`, sends welcome with inline
  `web_app` button; photo/document/video/audio saved immediately to `files` +
  `file_chunks[idx 0]` in matching `thread_id` folder or Inbox with confirmation;
  `/stats`; concise hint for other text.
- Endpoints (16 flat modules, strict `ctx.initData.user.id` auth in
  `lib/endpoints.js`, shared helpers in `lib/store.js`): `bootstrap` returns
  `{ user, folders, rootFiles, defaultFolderId, stats, limits }` (no token/onboarding);
  `createFolder` tries `api.createForumTopic` for top-level folders and stores
  `thread_id` (falls back to null); new `uploadChunk` (base64 or bytes array,
  `fileName`, `mimeType`, optional `threadId` → `api.sendDocument` with `InputFile`,
  returns `{ tgFileId, messageId }`); new `getChunkUrl` (ownership check,
  `api.getFile` + `api.getFileContent` → `data:` URL, client has no bot token);
  all existing endpoints converted from `bot_id` to `user_id`.
- Frontend (`src/` → `dist/`): removed bot switcher, onboarding empty state, session
  login/webLogin; auto-bootstraps via `Telegram.WebApp.Serverless.call('bootstrap', …)`;
  uploads chunks via `uploadChunk` and downloads via `getChunkUrl`; CSP `connect-src`
  includes `data:` and no longer `api.telegram.org`.
- Build: `npm run build` (Vite) → `dist/`; deploy: `npx tgcloud push`; revision 10
  deployed, `status` clean, webhook in sync, no schedules, static live at
  `https://app5485013916.tgcloud.ai/`.
- Verification: temporary `tasks/selftest.js` (removed) passed 39 checks covering
  auth rejection, bootstrap shape, folder CRUD/topic fallback, uploadChunk (base64
  and bytes), getChunkUrl data URL, register chunk/complete/list/search/tags,
  cross-tenant `NOT_FOUND`, folder move/delete, handler `/start`, photo capture and
  topic-folder routing; test chat messages deleted; CLI `bootstrap`/`listFolders`/
  `getStats` smoke passed. Live Mini App walkthrough on a real device is still
  pending human verification (upload large file/video, download/play, create top-level
  folder with private topics enabled).

## Task board

| # | Task | Status | Notes |
|---|---|---|---|
| 1 | Simplify schema + migrate | done (2026-12-30) | `user_id` scoping, `folders.thread_id`, deprecated `bots`/`web_sessions` dropped via `migrate --yes`, schema in sync |
| 2 | Remove multi-bot/polling code + kv cleanup | done (2026-12-30) | deleted auth/registrar/botApi/ingest/webLogin/pollUserBots; schedules removed; kv keys deleted |
| 3 | Native message handler | done (2026-12-30) | `/start` menu + welcome button, instant file capture to Inbox/topic folder, `/stats` |
| 4 | Simplify endpoints + uploadChunk/getChunkUrl + topics | done (2026-12-30) | strict initData auth, bootstrap shape, createForumTopic try/catch, uploadChunk, getChunkUrl data URL |
| 5 | Update frontend | done (2026-12-30) | auto-bootstrap, no switcher/onboarding/login, uploadChunk/getChunkUrl, CSP updated |
| 6 | Docs + build + deploy | done (2026-12-30) | ARCHITECTURE/STATE/TASKS updated; `npm run build` + `npx tgcloud push` passed |

## Platform note / deviation

- `api.getFile` on this platform returns file info **without** `file_path`, and raw
  bot tokens are not available to modules. `getChunkUrl` therefore calls
  `api.getFile` (metadata/existence) and `api.getFileContent` (≤20 MB) and returns a
  `data:<mime>;base64,...` URL instead of a `https://api.telegram.org/file/bot…` URL.
  This keeps the bot token out of the client; note the base64 response size for
  maximum 18 MB chunks (potential gateway response-size risk to verify live).
