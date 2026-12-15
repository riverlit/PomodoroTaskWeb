/**
 * POST /api/auth/change-password
 * Requires valid Bearer JWT + currentPassword verification before updating password_hash.
 */

import { hashPassword, signJwt, verifyPassword } from '../../_lib/crypto.js';
import {
  errorResponse,
  isValidPassword,
  jsonResponse,
  readJsonBody,
  requireAuth
} from '../../_lib/http.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const auth = await requireAuth(request, env);
  if (auth.error) return auth.error;

  let body;
  try {
    body = await readJsonBody(request, 16 * 1024);
  } catch (err) {
    return errorResponse(err.message || '請求格式錯誤', err.status || 400);
  }

  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if (!currentPassword) {
    return errorResponse('請輸入目前密碼', 400);
  }
  if (!isValidPassword(newPassword)) {
    return errorResponse('新密碼長度須為 8～128 個字元', 400);
  }
  if (currentPassword === newPassword) {
    return errorResponse('新密碼不可與目前密碼相同', 400);
  }

  const row = await env.DB.prepare(
    'SELECT password_hash, token_version FROM users WHERE id = ? AND is_active = 1'
  )
    .bind(auth.user.id)
    .first();

  if (!row || !row.password_hash) {
    return errorResponse('找不到使用者帳號', 404);
  }

  const ok = await verifyPassword(currentPassword, row.password_hash);
  if (!ok) {
    return errorResponse('目前密碼不正確', 401);
  }

  const nextHash = await hashPassword(newPassword);
  const nextTv = Number(row.token_version || 1) + 1;
  await env.DB.prepare('UPDATE users SET password_hash = ?, token_version = ? WHERE id = ?')
    .bind(nextHash, nextTv, auth.user.id)
    .run();

  const token = await signJwt(
    { sub: auth.user.id, email: auth.user.email, role: auth.user.role, tv: nextTv },
    env.JWT_SECRET
  );
  return jsonResponse({ ok: true, token });
}
