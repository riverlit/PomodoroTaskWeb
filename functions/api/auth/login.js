/**
 * POST /api/auth/login
 * Verifies email + password with PBKDF2 constant-time comparison and issues HS256 JWT.
 */

import { signJwt, verifyPassword } from '../../_lib/crypto.js';
import {
  checkServerEnv,
  errorResponse,
  isValidEmail,
  jsonResponse,
  normalizeEmail,
  randomAuthDelay,
  readJsonBody
} from '../../_lib/http.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const envErr = checkServerEnv(env);
  if (envErr) return envErr;

  let body;
  try {
    body = await readJsonBody(request, 16 * 1024);
  } catch (err) {
    return errorResponse(err.message || '請求格式錯誤', err.status || 400);
  }

  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!isValidEmail(email) || !password) {
    await randomAuthDelay(800, 2000);
    return errorResponse('帳號或密碼錯誤', 401);
  }

  const user = await env.DB.prepare(
    'SELECT id, email, password_hash, role, is_active, token_version FROM users WHERE email = ?'
  )
    .bind(email)
    .first();

  if (!user || !user.is_active) {
    await randomAuthDelay(800, 2000);
    return errorResponse('帳號或密碼錯誤', 401);
  }

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    await randomAuthDelay(800, 2000);
    return errorResponse('帳號或密碼錯誤', 401);
  }

  const tv = Number(user.token_version || 1);
  const token = await signJwt(
    { sub: user.id, email: user.email, role: user.role, tv },
    env.JWT_SECRET
  );
  return jsonResponse({
    token,
    user: { id: user.id, email: user.email, role: user.role }
  });
}
