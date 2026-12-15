/**
 * POST /api/auth/admin-reset-password
 * Admin-only endpoint to set a temporary password for a user who forgot theirs.
 * Role is verified live against D1 in requireAuth().
 */

import { hashPassword } from '../../_lib/crypto.js';
import {
  errorResponse,
  isValidEmail,
  isValidPassword,
  jsonResponse,
  normalizeEmail,
  readJsonBody,
  requireAuth
} from '../../_lib/http.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const auth = await requireAuth(request, env);
  if (auth.error) return auth.error;

  if (auth.user.role !== 'admin') {
    return errorResponse('僅限管理員可執行重設密碼操作', 403);
  }

  let body;
  try {
    body = await readJsonBody(request, 16 * 1024);
  } catch (err) {
    return errorResponse(err.message || '請求格式錯誤', err.status || 400);
  }

  const email = normalizeEmail(body.email);
  const temporaryPassword = typeof body.temporaryPassword === 'string' ? body.temporaryPassword : '';

  if (!isValidEmail(email)) {
    return errorResponse('請輸入有效的目標 Email', 400);
  }
  if (!isValidPassword(temporaryPassword)) {
    return errorResponse('臨時密碼長度須為 8～128 個字元', 400);
  }

  const target = await env.DB.prepare('SELECT id, email FROM users WHERE email = ?')
    .bind(email)
    .first();

  if (!target) {
    return errorResponse('找不到此 Email 的註冊帳號', 404);
  }

  const nextHash = await hashPassword(temporaryPassword);
  await env.DB.prepare(
    'UPDATE users SET password_hash = ?, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?'
  )
    .bind(nextHash, target.id)
    .run();

  return jsonResponse({ ok: true, email: target.email });
}
