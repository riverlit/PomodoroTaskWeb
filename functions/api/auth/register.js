/**
 * POST /api/auth/register
 * Supports INVITE_CODE, ALLOWED_EMAILS, and MAX_USERS (default 50).
 * Fail-closed: requires at least INVITE_CODE or ALLOWED_EMAILS unless ALLOW_OPEN_REGISTRATION=true.
 */

import { hashPassword, signJwt, timingSafeEqualStrings } from '../../_lib/crypto.js';
import {
  checkServerEnv,
  errorResponse,
  isValidEmail,
  isValidPassword,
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
  const inviteCode = typeof body.inviteCode === 'string' ? body.inviteCode.trim() : '';

  if (!isValidEmail(email)) {
    return errorResponse('請輸入有效的 Email 格式', 400);
  }
  if (!isValidPassword(password)) {
    return errorResponse('密碼長度須為 8～128 個字元', 400);
  }

  const expectedInvite = typeof env.INVITE_CODE === 'string' ? env.INVITE_CODE.trim() : '';
  const allowedListRaw = typeof env.ALLOWED_EMAILS === 'string' ? env.ALLOWED_EMAILS.trim() : '';
  const openReg = String(env.ALLOW_OPEN_REGISTRATION || '').toLowerCase() === 'true';

  // Fail-closed if admin hasn't configured invite code or whitelist
  if (!expectedInvite && !allowedListRaw && !openReg) {
    return errorResponse('目前未開放新帳號註冊，請聯絡站長設定邀請碼或白名單', 403);
  }

  if (expectedInvite) {
    if (!inviteCode || !timingSafeEqualStrings(inviteCode, expectedInvite)) {
      await randomAuthDelay(800, 2000);
      return errorResponse('邀請碼錯誤', 403);
    }
  }

  if (allowedListRaw) {
    const allowedSet = new Set(
      allowedListRaw
        .split(/[\s,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );
    if (!allowedSet.has(email)) {
      return errorResponse('此 Email 不在允許註冊的白名單中', 403);
    }
  }

  const maxUsers = Math.max(1, Math.min(500, Number(env.MAX_USERS) || 50));
  const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first();
  const currentUsers = Number(countRow?.cnt || 0);
  if (currentUsers >= maxUsers) {
    return errorResponse(`已達帳號人數上限（${maxUsers} 人），無法註冊新帳號`, 403);
  }

  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
    .bind(email)
    .first();
  if (existing) {
    return errorResponse('此 Email 已被註冊，請直接登入', 409);
  }

  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  const role = currentUsers === 0 ? 'admin' : 'user';
  const createdAt = new Date().toISOString();

  await env.DB.prepare(
    'INSERT INTO users (id, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
  )
    .bind(userId, email, passwordHash, role, createdAt)
    .run();

  const token = await signJwt({ sub: userId, email, role, tv: 1 }, env.JWT_SECRET);
  return jsonResponse({
    token,
    user: { id: userId, email, role }
  }, 201);
}
