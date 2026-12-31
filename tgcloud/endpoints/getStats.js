import { requireAuth } from '../lib/endpoints.js';
import { statsForUser } from '../lib/store.js';

export default async function (input, ctx) {
  const { userId } = requireAuth(ctx);
  return statsForUser(userId);
}
