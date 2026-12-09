/**
 * GET /api/auth/me
 * Verifies current JWT and returns authenticated user profile.
 */

import { jsonResponse, requireAuth } from '../../_lib/http.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const auth = await requireAuth(request, env);
  if (auth.error) return auth.error;
  return jsonResponse({ user: auth.user });
}
