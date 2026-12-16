/**
 * Shared HTTP & Auth helpers for Cloudflare Pages Functions
 */

import { verifyJwt } from './crypto.js';

export function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Pragma': 'no-cache',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

export function randomAuthDelay(minMs = 800, maxMs = 2000) {
  const span = Math.max(0, maxMs - minMs);
  const rand = crypto.getRandomValues(new Uint32Array(1))[0] / 0xffffffff;
  const ms = Math.round(minMs + rand * span);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function errorResponse(message, status = 400) {
  return jsonResponse({ error: message }, status);
}

export async function readJsonBody(request, maxBytes = 64 * 1024) {
  const cl = Number(request.headers.get('content-length') || 0);
  if (cl > maxBytes) {
    throw Object.assign(new Error('請求內容超過大小上限'), { status: 413 });
  }
  const text = await request.text();
  const actualBytes = new TextEncoder().encode(text).length;
  if (actualBytes > maxBytes) {
    throw Object.assign(new Error('請求內容超過大小上限'), { status: 413 });
  }
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch (_) {
    throw Object.assign(new Error('JSON 格式錯誤'), { status: 400 });
  }
}

export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

export function isValidEmail(email) {
  if (!email || email.length > 120) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isValidPassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128;
}

export function checkServerEnv(env) {
  if (!env || !env.DB) {
    return errorResponse('伺服器尚未綁定 D1 資料庫 (DB)', 503);
  }
  if (!env.JWT_SECRET || String(env.JWT_SECRET).length < 16) {
    return errorResponse('伺服器尚未設定足夠強度的 JWT_SECRET 環境變數', 503);
  }
  return null;
}

export async function requireAuth(request, env) {
  const envErr = checkServerEnv(env);
  if (envErr) return { error: envErr };

  const authHeader = request.headers.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) {
    return { error: errorResponse('請先登入雲端同步帳號', 401) };
  }

  const payload = await verifyJwt(match[1], env.JWT_SECRET);
  if (!payload || !payload.sub) {
    return { error: errorResponse('登入憑證無效或已過期，請重新登入', 401) };
  }

  const user = await env.DB.prepare(
    'SELECT id, email, role, is_active, token_version, ledger_sync_enabled FROM users WHERE id = ?'
  )
    .bind(payload.sub)
    .first();

  if (!user || !user.is_active) {
    return { error: errorResponse('帳號不存在或已停用', 401) };
  }

  const dbTokenVersion = Number(user.token_version || 1);
  const payloadTokenVersion =
    payload.tv === undefined || payload.tv === null ? 1 : Number(payload.tv);
  if (payloadTokenVersion !== dbTokenVersion) {
    return { error: errorResponse('登入憑證已失效（密碼可能已變更），請重新登入', 401) };
  }

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      ledgerSyncEnabled: user.role === 'admin' || Boolean(user.ledger_sync_enabled),
      tokenVersion: dbTokenVersion
    }
  };
}
