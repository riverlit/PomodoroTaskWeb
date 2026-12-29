/**
 * Cloudflare Worker entry point (Workers + Static Assets)
 * Static assets in ./web are served directly by Cloudflare edge (0 Worker invocations);
 * only /api/* requests invoke this Worker.
 */

import { onRequestPost as handleRegister } from '../functions/api/auth/register.js';
import { onRequestPost as handleLogin } from '../functions/api/auth/login.js';
import { onRequestGet as handleMe } from '../functions/api/auth/me.js';
import { onRequestPost as handleChangePassword } from '../functions/api/auth/change-password.js';
import { onRequestPost as handleAdminResetPassword } from '../functions/api/auth/admin-reset-password.js';
import {
  onRequestGet as handleGetLedgerWhitelist,
  onRequestPost as handleSetLedgerWhitelist
} from '../functions/api/auth/admin-ledger-whitelist.js';
import { onRequestPost as handleSync } from '../functions/api/sync.js';
import { onRequestGet as handleFx } from '../functions/api/fx.js';
import { errorResponse } from '../functions/_lib/http.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    try {
      if (pathname === '/api/auth/register' && method === 'POST') {
        return await handleRegister({ request, env, ctx });
      }
      if (pathname === '/api/auth/login' && method === 'POST') {
        return await handleLogin({ request, env, ctx });
      }
      if (pathname === '/api/auth/me' && method === 'GET') {
        return await handleMe({ request, env, ctx });
      }
      if (pathname === '/api/auth/change-password' && method === 'POST') {
        return await handleChangePassword({ request, env, ctx });
      }
      if (pathname === '/api/auth/admin-reset-password' && method === 'POST') {
        return await handleAdminResetPassword({ request, env, ctx });
      }
      if (pathname === '/api/auth/admin-ledger-whitelist' && method === 'GET') {
        return await handleGetLedgerWhitelist({ request, env, ctx });
      }
      if (pathname === '/api/auth/admin-ledger-whitelist' && method === 'POST') {
        return await handleSetLedgerWhitelist({ request, env, ctx });
      }
      if (pathname === '/api/sync' && method === 'POST') {
        return await handleSync({ request, env, ctx });
      }
      if (pathname === '/api/fx' && method === 'GET') {
        return await handleFx({ request, env, ctx });
      }
      if (pathname.startsWith('/api/')) {
        return errorResponse('找不到指定的 API 端點或方法不支援', 404);
      }

      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return new Response('Not Found', { status: 404 });
    } catch (err) {
      console.error('Worker unhandled error:', err);
      return errorResponse('伺服器內部錯誤，請稍後再試', 500);
    }
  }
};
