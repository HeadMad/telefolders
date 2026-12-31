// From `npx tgcloud push` (app<app_id>.tgcloud.ai). Update if the app moves.
export const APP_BASE = 'https://app5485013916.tgcloud.ai';

// Media caps from ARCHITECTURE §5 (bytes).
export const LIMITS = {
  maxFileBytes: 50 * 1024 * 1024,
  maxChunkBytes: 18 * 1024 * 1024,
  defaultChunkBytes: 8 * 1024 * 1024,
};
