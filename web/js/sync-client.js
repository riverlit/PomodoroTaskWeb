/**
 * PomodoroTaskWeb — Cloud Sync Client (Phase 3)
 * Talks to same-origin Cloudflare Pages Functions (/api/auth/*, /api/sync)
 * using relative paths only.
 */

import * as db from './storage-idb.js';

const DEBOUNCE_MS = 3000;
const FOREGROUND_MIN_INTERVAL_MS = 15000;
const CURRENT_SYNC_SCHEMA_VERSION = 2; // v2: tasks.parentSyncId (Phase 7.1)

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

    db.onLocalDataMutated((reason) => {
      if (!this.isLoggedIn()) return;
      if (typeof reason === 'string' && reason.startsWith('ledger_') && !this.canSyncLedger()) {
        return;
      }
      this.schedulePush();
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

  canSyncLedger() {
    if (!this.isLoggedIn()) return false;
    if (this.meta?.user?.role === 'admin') return true;
    if (typeof this.meta?.ledgerSyncAllowed === 'boolean') return this.meta.ledgerSyncAllowed;
    return Boolean(this.meta?.user?.ledgerSyncEnabled);
  }

  getState() {
    return {
      loggedIn: this.isLoggedIn(),
      user: this.meta?.user || null,
      lastSyncAt: this.meta?.lastSyncAt || null,
      ledgerSyncAllowed: this.canSyncLedger(),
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

  async getLedgerWhitelist() {
    return this._apiRequest('/api/auth/admin-ledger-whitelist', {
      method: 'GET',
      auth: true
    });
  }

  async setLedgerWhitelist({ email, enabled }) {
    return this._apiRequest('/api/auth/admin-ledger-whitelist', {
      method: 'POST',
      auth: true,
      body: { email, enabled: Boolean(enabled) }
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
      const needsSchemaBackfill = !isFirstSync && (Number(this.meta.syncSchemaVersion) || 0) < CURRENT_SYNC_SCHEMA_VERSION;

      let totalPushed = 0;
      let totalAppliedObj = {
        categoriesApplied: 0,
        tasksApplied: 0,
        sessionsApplied: 0,
        ledgerCategoriesApplied: 0,
        ledgerEntriesApplied: 0
      };
      let finalServerTime = this.meta.lastSyncAt;
      const prevLedgerAllowed = this.canSyncLedger();
      let serverLedgerAllowed = prevLedgerAllowed;

      if (isFirstSync) {
        // First sync: pull remote state first so we adopt remote syncIds and prune unused default categories
        // on existing accounts without pushing duplicate defaults back to cloud.
        const pullRes = await this._apiRequest('/api/sync', {
          method: 'POST',
          auth: true,
          body: {
            lastSyncAt: null,
            changes: { categories: [], tasks: [], sessions: [], ledgerCategories: [], ledgerEntries: [] }
          }
        });
        if (typeof pullRes?.ledgerSyncAllowed === 'boolean') {
          serverLedgerAllowed = pullRes.ledgerSyncAllowed;
        }
        if (pullRes?.changes?.categories?.length > 0) {
          await db.pruneUnusedDefaultCategories(pullRes.changes.categories);
        }
        if (serverLedgerAllowed && pullRes?.changes?.ledgerCategories?.length > 0) {
          await db.pruneUnusedDefaultLedgerCategories(pullRes.changes.ledgerCategories);
        }
        const pullApplied = await db.applyRemoteChanges(pullRes.changes);
        totalAppliedObj.categoriesApplied += pullApplied.categoriesApplied || 0;
        totalAppliedObj.tasksApplied += pullApplied.tasksApplied || 0;
        totalAppliedObj.sessionsApplied += pullApplied.sessionsApplied || 0;
        totalAppliedObj.ledgerCategoriesApplied += pullApplied.ledgerCategoriesApplied || 0;
        totalAppliedObj.ledgerEntriesApplied += pullApplied.ledgerEntriesApplied || 0;
        finalServerTime = pullRes.serverTime || new Date().toISOString();

        const localChanges = await db.collectLocalChangesSince(null);
        if (!serverLedgerAllowed) {
          localChanges.ledgerCategories = [];
          localChanges.ledgerEntries = [];
        }
        const hasLocal =
          localChanges.categories.length > 0 ||
          localChanges.tasks.length > 0 ||
          localChanges.sessions.length > 0 ||
          (localChanges.ledgerCategories && localChanges.ledgerCategories.length > 0) ||
          (localChanges.ledgerEntries && localChanges.ledgerEntries.length > 0);
        if (hasLocal) {
          const pushRes = await this._apiRequest('/api/sync', {
            method: 'POST',
            auth: true,
            body: {
              lastSyncAt: finalServerTime,
              changes: localChanges
            }
          });
          if (typeof pushRes?.ledgerSyncAllowed === 'boolean') {
            serverLedgerAllowed = pushRes.ledgerSyncAllowed;
          }
          totalPushed += pushRes.pushedCount || 0;
          const pushApplied = await db.applyRemoteChanges(pushRes.changes);
          totalAppliedObj.categoriesApplied += pushApplied.categoriesApplied || 0;
          totalAppliedObj.tasksApplied += pushApplied.tasksApplied || 0;
          totalAppliedObj.sessionsApplied += pushApplied.sessionsApplied || 0;
          totalAppliedObj.ledgerCategoriesApplied += pushApplied.ledgerCategoriesApplied || 0;
          totalAppliedObj.ledgerEntriesApplied += pushApplied.ledgerEntriesApplied || 0;
          if (pushRes.serverTime) finalServerTime = pushRes.serverTime;
        }
      } else {
        let effectiveLastSyncAt = this.meta.lastSyncAt;
        if (needsSchemaBackfill) {
          const backfillPullRes = await this._apiRequest('/api/sync', {
            method: 'POST',
            auth: true,
            body: {
              lastSyncAt: null,
              changes: { categories: [], tasks: [], sessions: [], ledgerCategories: [], ledgerEntries: [] }
            }
          });
          if (typeof backfillPullRes?.ledgerSyncAllowed === 'boolean') {
            serverLedgerAllowed = backfillPullRes.ledgerSyncAllowed;
          }
          const bfPullApplied = await db.applyRemoteChanges(backfillPullRes.changes);
          totalAppliedObj.categoriesApplied += bfPullApplied.categoriesApplied || 0;
          totalAppliedObj.tasksApplied += bfPullApplied.tasksApplied || 0;
          totalAppliedObj.sessionsApplied += bfPullApplied.sessionsApplied || 0;
          totalAppliedObj.ledgerCategoriesApplied += bfPullApplied.ledgerCategoriesApplied || 0;
          totalAppliedObj.ledgerEntriesApplied += bfPullApplied.ledgerEntriesApplied || 0;
          if (backfillPullRes.serverTime) {
            effectiveLastSyncAt = backfillPullRes.serverTime;
            finalServerTime = backfillPullRes.serverTime;
          }
        }

        const localChanges = await db.collectLocalChangesSince(this.meta.lastLocalSyncAt);
        if (!prevLedgerAllowed) {
          localChanges.ledgerCategories = [];
          localChanges.ledgerEntries = [];
        }
        const res = await this._apiRequest('/api/sync', {
          method: 'POST',
          auth: true,
          body: {
            lastSyncAt: effectiveLastSyncAt,
            changes: localChanges
          }
        });
        if (typeof res?.ledgerSyncAllowed === 'boolean') {
          serverLedgerAllowed = res.ledgerSyncAllowed;
        }
        totalPushed += res.pushedCount || 0;
        const applied = await db.applyRemoteChanges(res.changes);
        totalAppliedObj.categoriesApplied += applied.categoriesApplied || 0;
        totalAppliedObj.tasksApplied += applied.tasksApplied || 0;
        totalAppliedObj.sessionsApplied += applied.sessionsApplied || 0;
        totalAppliedObj.ledgerCategoriesApplied += applied.ledgerCategoriesApplied || 0;
        totalAppliedObj.ledgerEntriesApplied += applied.ledgerEntriesApplied || 0;
        finalServerTime = res.serverTime || finalServerTime || new Date().toISOString();

        // If user was newly whitelisted for ledger sync, push all existing local ledger records once
        if (!prevLedgerAllowed && serverLedgerAllowed) {
          const fullLocal = await db.collectLocalChangesSince(null);
          if ((fullLocal.ledgerCategories?.length || 0) > 0 || (fullLocal.ledgerEntries?.length || 0) > 0) {
            const backfillRes = await this._apiRequest('/api/sync', {
              method: 'POST',
              auth: true,
              body: {
                lastSyncAt: null,
                changes: {
                  categories: [],
                  tasks: [],
                  sessions: [],
                  ledgerCategories: fullLocal.ledgerCategories || [],
                  ledgerEntries: fullLocal.ledgerEntries || []
                }
              }
            });
            totalPushed += backfillRes.pushedCount || 0;
            const bfApplied = await db.applyRemoteChanges({
              ledgerCategories: backfillRes.changes?.ledgerCategories || [],
              ledgerEntries: backfillRes.changes?.ledgerEntries || []
            });
            totalAppliedObj.ledgerCategoriesApplied = (totalAppliedObj.ledgerCategoriesApplied || 0) + (bfApplied.ledgerCategoriesApplied || 0);
            totalAppliedObj.ledgerEntriesApplied = (totalAppliedObj.ledgerEntriesApplied || 0) + (bfApplied.ledgerEntriesApplied || 0);
            if (backfillRes.serverTime) finalServerTime = backfillRes.serverTime;
          }
        }
      }

      this.meta = {
        ...this.meta,
        lastSyncAt: finalServerTime || new Date().toISOString(),
        lastLocalSyncAt: syncStartLocal,
        ledgerSyncAllowed: serverLedgerAllowed,
        syncSchemaVersion: CURRENT_SYNC_SCHEMA_VERSION
      };
      await db.saveSyncMeta(this.meta);

      this.status = 'idle';
      this.lastError = null;
      this._emitStatus();

      const totalApplied =
        (totalAppliedObj.categoriesApplied || 0) +
        (totalAppliedObj.tasksApplied || 0) +
        (totalAppliedObj.sessionsApplied || 0) +
        (totalAppliedObj.ledgerCategoriesApplied || 0) +
        (totalAppliedObj.ledgerEntriesApplied || 0);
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
