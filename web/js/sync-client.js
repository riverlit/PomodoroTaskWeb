/**
 * PomodoroTaskWeb — Cloud Sync Client (Phase 3)
 * Talks to same-origin Cloudflare Pages Functions (/api/auth/*, /api/sync)
 * using relative paths only.
 */

import * as db from './storage-idb.js';

const DEBOUNCE_MS = 3000;
const FOREGROUND_MIN_INTERVAL_MS = 15000;

export class SyncClient {
  constructor({ onStatusChange, onRemoteApplied, onToast }) {
    this.onStatusChange = onStatusChange || (() => {});
    this.onRemoteApplied = onRemoteApplied || (() => {});
    this.onToast = onToast || (() => {});

    this.meta = { token: null, user: null, lastSyncAt: null, lastLocalSyncAt: null };
    this.status = 'idle'; // 'idle' | 'syncing' | 'error'
    this.lastError = null;
    this.debounceTimer = null;
    this.syncing = false;
    this.lastAttemptMs = 0;
  }

  async init() {
    this.meta = await db.getSyncMeta();
    this._emitStatus();

    db.onLocalDataMutated(() => {
      if (this.isLoggedIn()) {
        this.schedulePush();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.isLoggedIn()) {
        if (Date.now() - this.lastAttemptMs >= FOREGROUND_MIN_INTERVAL_MS) {
          this.syncNow(false);
        }
      }
    });

    window.addEventListener('online', () => {
      if (this.isLoggedIn()) {
        this.syncNow(false);
      }
    });

    // Initial background pull on startup if logged in & online
    if (this.isLoggedIn() && navigator.onLine !== false) {
      setTimeout(() => this.syncNow(false), 800);
    }
  }

  isLoggedIn() {
    return Boolean(this.meta && this.meta.token && this.meta.user);
  }

  getState() {
    return {
      loggedIn: this.isLoggedIn(),
      user: this.meta?.user || null,
      lastSyncAt: this.meta?.lastSyncAt || null,
      status: this.status,
      lastError: this.lastError
    };
  }

  _emitStatus() {
    this.onStatusChange(this.getState());
  }

  async _apiRequest(path, { method = 'POST', body = null, auth = false } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (auth && this.meta?.token) {
      headers.Authorization = `Bearer ${this.meta.token}`;
    }

    let res;
    try {
      res = await fetch(path, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined
      });
    } catch (_) {
      throw new Error('無法連線至雲端同步伺服器（目前可能處於離線或本機靜態預覽模式）');
    }

    let data = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      data = await res.json().catch(() => null);
    }

    if (!res.ok) {
      const msg = (data && data.error)
        ? data.error
        : (res.status === 404 || res.status === 405
          ? '此環境尚未啟用雲端同步 API（請部署至 Cloudflare Pages 或使用 wrangler pages dev）'
          : `伺服器回應錯誤 (${res.status})`);
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }

    return data;
  }

  async register({ email, password, inviteCode }) {
    const data = await this._apiRequest('/api/auth/register', {
      method: 'POST',
      body: { email, password, inviteCode }
    });
    await db.saveSafetySnapshot('first-sync');
    this.meta = {
      token: data.token,
      user: data.user,
      lastSyncAt: null,
      lastLocalSyncAt: null
    };
    await db.saveSyncMeta(this.meta);
    this.lastError = null;
    this._emitStatus();
    await this.syncNow(true);
    return data.user;
  }

  async login({ email, password }) {
    const data = await this._apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email, password }
    });
    await db.saveSafetySnapshot('first-sync');
    this.meta = {
      token: data.token,
      user: data.user,
      lastSyncAt: null,
      lastLocalSyncAt: null
    };
    await db.saveSyncMeta(this.meta);
    this.lastError = null;
    this._emitStatus();
    await this.syncNow(true);
    return data.user;
  }

  async logout() {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.meta = { token: null, user: null, lastSyncAt: null, lastLocalSyncAt: null };
    this.status = 'idle';
    this.lastError = null;
    await db.clearSyncMeta();
    this._emitStatus();
  }

  async changePassword({ currentPassword, newPassword }) {
    const data = await this._apiRequest('/api/auth/change-password', {
      method: 'POST',
      auth: true,
      body: { currentPassword, newPassword }
    });
    if (data && data.token) {
      this.meta = { ...this.meta, token: data.token };
      await db.saveSyncMeta(this.meta);
    }
    return true;
  }

  async adminResetPassword({ email, temporaryPassword }) {
    return this._apiRequest('/api/auth/admin-reset-password', {
      method: 'POST',
      auth: true,
      body: { email, temporaryPassword }
    });
  }

  schedulePush() {
    if (!this.isLoggedIn()) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.syncNow(false);
    }, DEBOUNCE_MS);
  }

  async syncNow(manual = false) {
    if (!this.isLoggedIn()) {
      if (manual) this.onToast('請先登入雲端同步帳號');
      return null;
    }
    if (navigator.onLine === false) {
      if (manual) this.onToast('目前為離線狀態，連線後將自動同步');
      return null;
    }
    if (this.syncing) return null;

    this.syncing = true;
    this.lastAttemptMs = Date.now();
    this.status = 'syncing';
    this.lastError = null;
    this._emitStatus();

    try {
      await db.saveSafetySnapshot('daily');
      const syncStartLocal = db.formatDateTime();
      const isFirstSync = !this.meta.lastSyncAt;

      let totalPushed = 0;
      let totalAppliedObj = { categoriesApplied: 0, tasksApplied: 0, sessionsApplied: 0 };
      let finalServerTime = this.meta.lastSyncAt;

      if (isFirstSync) {
        // First sync: pull remote state first so we adopt remote syncIds and prune unused default categories
        // on existing accounts without pushing duplicate defaults back to cloud.
        const pullRes = await this._apiRequest('/api/sync', {
          method: 'POST',
          auth: true,
          body: {
            lastSyncAt: null,
            changes: { categories: [], tasks: [], sessions: [] }
          }
        });
        if (pullRes?.changes?.categories?.length > 0) {
          await db.pruneUnusedDefaultCategories(pullRes.changes.categories);
        }
        const pullApplied = await db.applyRemoteChanges(pullRes.changes);
        totalAppliedObj.categoriesApplied += pullApplied.categoriesApplied;
        totalAppliedObj.tasksApplied += pullApplied.tasksApplied;
        totalAppliedObj.sessionsApplied += pullApplied.sessionsApplied;
        finalServerTime = pullRes.serverTime || new Date().toISOString();

        const localChanges = await db.collectLocalChangesSince(null);
        const hasLocal =
          localChanges.categories.length > 0 ||
          localChanges.tasks.length > 0 ||
          localChanges.sessions.length > 0;
        if (hasLocal) {
          const pushRes = await this._apiRequest('/api/sync', {
            method: 'POST',
            auth: true,
            body: {
              lastSyncAt: finalServerTime,
              changes: localChanges
            }
          });
          totalPushed += pushRes.pushedCount || 0;
          const pushApplied = await db.applyRemoteChanges(pushRes.changes);
          totalAppliedObj.categoriesApplied += pushApplied.categoriesApplied;
          totalAppliedObj.tasksApplied += pushApplied.tasksApplied;
          totalAppliedObj.sessionsApplied += pushApplied.sessionsApplied;
          if (pushRes.serverTime) finalServerTime = pushRes.serverTime;
        }
      } else {
        const localChanges = await db.collectLocalChangesSince(this.meta.lastLocalSyncAt);
        const res = await this._apiRequest('/api/sync', {
          method: 'POST',
          auth: true,
          body: {
            lastSyncAt: this.meta.lastSyncAt,
            changes: localChanges
          }
        });
        totalPushed += res.pushedCount || 0;
        const applied = await db.applyRemoteChanges(res.changes);
        totalAppliedObj = applied;
        finalServerTime = res.serverTime || new Date().toISOString();
      }

      this.meta = {
        ...this.meta,
        lastSyncAt: finalServerTime || new Date().toISOString(),
        lastLocalSyncAt: syncStartLocal
      };
      await db.saveSyncMeta(this.meta);

      this.status = 'idle';
      this.lastError = null;
      this._emitStatus();

      const totalApplied =
        totalAppliedObj.categoriesApplied +
        totalAppliedObj.tasksApplied +
        totalAppliedObj.sessionsApplied;
      if (totalApplied > 0) {
        await this.onRemoteApplied(totalAppliedObj);
      }

      if (manual) {
        this.onToast(`雲端同步完成 ✓（上傳 ${totalPushed} 筆、下載 ${totalApplied} 筆）`);
      }
      return { pushed: totalPushed, applied: totalAppliedObj };
    } catch (err) {
      if (err && err.status === 401) {
        await this.logout();
        this.onToast('登入憑證已失效，請重新登入雲端同步');
        return null;
      }
      this.status = 'error';
      this.lastError = err.message || '同步失敗';
      this._emitStatus();
      if (manual) {
        this.onToast('同步失敗：' + this.lastError, { duration: 4500 });
      }
      return null;
    } finally {
      this.syncing = false;
    }
  }
}
