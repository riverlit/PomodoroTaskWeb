/**
 * GET / POST /api/auth/admin-ledger-whitelist
 * Admin-only endpoint to inspect and toggle ledger cloud-sync whitelist per user email.
 */

import {
  errorResponse,
  isValidEmail,
  jsonResponse,
  normalizeEmail,
  readJsonBody,
  requireAuth
} from '../../_lib/http.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const auth = await requireAuth(request, env);
  if (auth.error) return auth.error;
  if (auth.user.role !== 'admin') {
    return errorResponse('僅限管理員可檢視記帳同步白名單', 403);
  }

  const res = await env.DB.prepare(
    `SELECT email, role, ledger_sync_enabled
     FROM users
     WHERE is_active = 1 AND (role = 'admin' OR ledger_sync_enabled = 1)
     ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, email ASC`
  ).all();

  const users = (res.results || []).map((r) => ({
    email: r.email,
    role: r.role,
    ledgerSyncEnabled: r.role === 'admin' || Boolean(r.ledger_sync_enabled)
  }));

  return jsonResponse({ users });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const auth = await requireAuth(request, env);
  if (auth.error) return auth.error;
  if (auth.user.role !== 'admin') {
    return errorResponse('僅限管理員可管理記帳同步白名單', 403);
  }

  let body;
  try {
    body = await readJsonBody(request, 16 * 1024);
  } catch (err) {
    return errorResponse(err.message || '請求格式錯誤', err.status || 400);
  }

  const email = normalizeEmail(body.email);
  const enabled = Boolean(body.enabled);
  if (!isValidEmail(email)) {
    return errorResponse('請輸入有效的目標 Email', 400);
  }

  const target = await env.DB.prepare(
    'SELECT id, email, role FROM users WHERE email = ?'
  )
    .bind(email)
    .first();

  if (!target) {
    return errorResponse('找不到此 Email 的註冊帳號', 404);
  }
  if (target.role === 'admin' && !enabled) {
    return errorResponse('管理員帳號預設永遠啟用記帳同步，無法移除', 400);
  }

  await env.DB.prepare('UPDATE users SET ledger_sync_enabled = ? WHERE id = ?')
    .bind(enabled ? 1 : 0, target.id)
    .run();

  return jsonResponse({
    ok: true,
    email: target.email,
    ledgerSyncEnabled: target.role === 'admin' || enabled
  });
}
