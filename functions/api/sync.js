/**
 * POST /api/sync
 * Combined Push + Pull incremental LWW sync endpoint.
 * - Authenticated via Bearer JWT (user_id strictly from verified token)
 * - Enforces <= 512 KB payload limit & record count cap
 * - Parameterized D1 queries only (zero SQL string interpolation)
 * - Uses (user_id, server_updated_at) composite index for minimal D1 reads
 */

import { errorResponse, jsonResponse, readJsonBody, requireAuth } from '../_lib/http.js';

const MAX_PAYLOAD_BYTES = 512 * 1024;
const MAX_TOTAL_RECORDS = 1500;
const BATCH_CHUNK_SIZE = 50;

function cleanStr(val, maxLen, fallback = '') {
  if (typeof val !== 'string') return fallback;
  return val.slice(0, maxLen);
}

function cleanNullableStr(val, maxLen) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val !== 'string') return null;
  return val.slice(0, maxLen);
}

function cleanInt(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

function cleanNullableInt(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function cleanAmount(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 10000) / 10000;
}

function cleanCurrency(val) {
  if (typeof val !== 'string') return 'NTD';
  const cleaned = val.trim().toUpperCase().replace(/[^A-Z0-9$€£¥]/g, '').slice(0, 8);
  return cleaned || 'NTD';
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const auth = await requireAuth(request, env);
  if (auth.error) return auth.error;
  const userId = auth.user.id;
  const canSyncLedger = auth.user.role === 'admin' || Boolean(auth.user.ledgerSyncEnabled);

  let body;
  try {
    body = await readJsonBody(request, MAX_PAYLOAD_BYTES);
  } catch (err) {
    return errorResponse(err.message || '請求內容過大或格式錯誤', err.status || 400);
  }

  const lastSyncAt = typeof body.lastSyncAt === 'string' ? body.lastSyncAt.trim().slice(0, 40) : '';
  const changes = body.changes && typeof body.changes === 'object' ? body.changes : {};
  const inCats = Array.isArray(changes.categories) ? changes.categories : [];
  const inTasks = Array.isArray(changes.tasks) ? changes.tasks : [];
  const inSessions = Array.isArray(changes.sessions) ? changes.sessions : [];
  const inLedgerCats = canSyncLedger && Array.isArray(changes.ledgerCategories) ? changes.ledgerCategories : [];
  const inLedgerEntries = canSyncLedger && Array.isArray(changes.ledgerEntries) ? changes.ledgerEntries : [];

  if (inCats.length + inTasks.length + inSessions.length + inLedgerCats.length + inLedgerEntries.length > MAX_TOTAL_RECORDS) {
    return errorResponse(`單次同步筆數不可超過 ${MAX_TOTAL_RECORDS} 筆`, 413);
  }

  // 1. Pull remote changes strictly newer than lastSyncAt BEFORE writing this push
  //    (avoids echoing back client's own pushed rows while still returning any newer remote LWW winners)
  let remoteCatsRes;
  let remoteTasksRes;
  let remoteSessionsRes;
  let remoteLedgerCatsRes = { results: [] };
  let remoteLedgerEntriesRes = { results: [] };

  const pullQueries = lastSyncAt
    ? [
        env.DB.prepare(
          `SELECT sync_id, name, color, sort_order, is_hidden, parent_sync_id, updated_at, deleted_at
           FROM categories
           WHERE user_id = ? AND server_updated_at > ?`
        ).bind(userId, lastSyncAt),
        env.DB.prepare(
          `SELECT sync_id, title, notes, category_sync_id, schedule_type, scheduled_date,
                  estimated_pomodoros, completed_pomodoros, is_completed, completed_at,
                  sort_order, repeat_rule, repeat_interval, repeat_generated,
                  work_minutes, ref_code, parent_sync_id, created_at, updated_at, deleted_at
           FROM tasks
           WHERE user_id = ? AND server_updated_at > ?`
        ).bind(userId, lastSyncAt),
        env.DB.prepare(
          `SELECT sync_id, task_sync_id, task_title, phase, duration_seconds,
                  started_at, ended_at, focus_quality, updated_at, deleted_at
           FROM sessions
           WHERE user_id = ? AND server_updated_at > ?`
        ).bind(userId, lastSyncAt)
      ]
    : [
        env.DB.prepare(
          `SELECT sync_id, name, color, sort_order, is_hidden, parent_sync_id, updated_at, deleted_at
           FROM categories
           WHERE user_id = ?`
        ).bind(userId),
        env.DB.prepare(
          `SELECT sync_id, title, notes, category_sync_id, schedule_type, scheduled_date,
                  estimated_pomodoros, completed_pomodoros, is_completed, completed_at,
                  sort_order, repeat_rule, repeat_interval, repeat_generated,
                  work_minutes, ref_code, parent_sync_id, created_at, updated_at, deleted_at
           FROM tasks
           WHERE user_id = ?`
        ).bind(userId),
        env.DB.prepare(
          `SELECT sync_id, task_sync_id, task_title, phase, duration_seconds,
                  started_at, ended_at, focus_quality, updated_at, deleted_at
           FROM sessions
           WHERE user_id = ?`
        ).bind(userId)
      ];

  if (canSyncLedger) {
    if (lastSyncAt) {
      pullQueries.push(
        env.DB.prepare(
          `SELECT sync_id, name, kind, color, sort_order, is_hidden, parent_sync_id, updated_at, deleted_at
           FROM ledger_categories
           WHERE user_id = ? AND server_updated_at > ?`
        ).bind(userId, lastSyncAt),
        env.DB.prepare(
          `SELECT sync_id, entry_type, status, amount, currency, entry_date, category_sync_id,
                  ref_code, notes, sort_order, repeat_rule, repeat_interval, repeat_max_count,
                  repeat_current_index, repeat_series_id, repeat_generated, remind_days_before,
                  created_at, updated_at, deleted_at
           FROM ledger_entries
           WHERE user_id = ? AND server_updated_at > ?`
        ).bind(userId, lastSyncAt)
      );
    } else {
      pullQueries.push(
        env.DB.prepare(
          `SELECT sync_id, name, kind, color, sort_order, is_hidden, parent_sync_id, updated_at, deleted_at
           FROM ledger_categories
           WHERE user_id = ?`
        ).bind(userId),
        env.DB.prepare(
          `SELECT sync_id, entry_type, status, amount, currency, entry_date, category_sync_id,
                  ref_code, notes, sort_order, repeat_rule, repeat_interval, repeat_max_count,
                  repeat_current_index, repeat_series_id, repeat_generated, remind_days_before,
                  created_at, updated_at, deleted_at
           FROM ledger_entries
           WHERE user_id = ?`
        ).bind(userId)
      );
    }
  }

  const pullResults = await env.DB.batch(pullQueries);
  remoteCatsRes = pullResults[0];
  remoteTasksRes = pullResults[1];
  remoteSessionsRes = pullResults[2];
  if (canSyncLedger) {
    remoteLedgerCatsRes = pullResults[3];
    remoteLedgerEntriesRes = pullResults[4];
  }

  // 2. Push client changes with LWW upsert (excluded.updated_at >= existing.updated_at)
  const serverTime = new Date().toISOString();
  const stmts = [];

  for (const c of inCats) {
    if (!c || typeof c !== 'object') continue;
    const syncId = cleanStr(c.syncId, 64).trim();
    const updatedAt = cleanStr(c.updatedAt, 32).trim();
    if (!syncId || !updatedAt) continue;

    const parentSyncId = cleanNullableStr(c.parentSyncId, 64);
    const safeParentSyncId = parentSyncId && parentSyncId !== syncId ? parentSyncId : null;

    stmts.push(
      env.DB.prepare(
        `INSERT INTO categories (
           user_id, sync_id, name, color, sort_order, is_hidden, parent_sync_id, updated_at, deleted_at, server_updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, sync_id) DO UPDATE SET
           name = excluded.name,
           color = excluded.color,
           sort_order = excluded.sort_order,
           is_hidden = excluded.is_hidden,
           parent_sync_id = excluded.parent_sync_id,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           server_updated_at = excluded.server_updated_at
         WHERE excluded.updated_at >= categories.updated_at`
      ).bind(
        userId,
        syncId,
        cleanStr(c.name, 100, '未命名分類'),
        cleanStr(c.color, 20, '#4a89dc'),
        cleanInt(c.sortOrder, 0),
        c.isHidden ? 1 : 0,
        safeParentSyncId,
        updatedAt,
        cleanNullableStr(c.deletedAt, 32),
        serverTime
      )
    );
  }

  for (const t of inTasks) {
    if (!t || typeof t !== 'object') continue;
    const syncId = cleanStr(t.syncId, 64).trim();
    const updatedAt = cleanStr(t.updatedAt, 32).trim();
    if (!syncId || !updatedAt) continue;

    const hasParentField = Object.prototype.hasOwnProperty.call(t, 'parentSyncId') ? 1 : 0;
    const parentSyncId = hasParentField ? cleanNullableStr(t.parentSyncId, 64) : null;
    const safeParentSyncId = parentSyncId && parentSyncId !== syncId ? parentSyncId : null;

    stmts.push(
      env.DB.prepare(
        `INSERT INTO tasks (
           user_id, sync_id, title, notes, category_sync_id, schedule_type, scheduled_date,
           estimated_pomodoros, completed_pomodoros, is_completed, completed_at,
           sort_order, repeat_rule, repeat_interval, repeat_generated,
           work_minutes, ref_code, parent_sync_id, created_at, updated_at, deleted_at, server_updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, sync_id) DO UPDATE SET
           title = excluded.title,
           notes = excluded.notes,
           category_sync_id = excluded.category_sync_id,
           schedule_type = excluded.schedule_type,
           scheduled_date = excluded.scheduled_date,
           estimated_pomodoros = excluded.estimated_pomodoros,
           completed_pomodoros = excluded.completed_pomodoros,
           is_completed = excluded.is_completed,
           completed_at = excluded.completed_at,
           sort_order = excluded.sort_order,
           repeat_rule = excluded.repeat_rule,
           repeat_interval = excluded.repeat_interval,
           repeat_generated = excluded.repeat_generated,
           work_minutes = excluded.work_minutes,
           ref_code = excluded.ref_code,
           parent_sync_id = CASE WHEN ? THEN excluded.parent_sync_id ELSE tasks.parent_sync_id END,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           server_updated_at = excluded.server_updated_at
         WHERE excluded.updated_at >= tasks.updated_at`
      ).bind(
        userId,
        syncId,
        cleanStr(t.title, 300, '未命名任務'),
        cleanStr(t.notes, 20000, ''),
        cleanNullableStr(t.categorySyncId, 64),
        cleanStr(t.scheduleType, 16, 'none'),
        cleanNullableStr(t.scheduledDate, 20),
        cleanNullableInt(t.estimatedPomodoros),
        Math.max(0, cleanInt(t.completedPomodoros, 0)),
        t.isCompleted ? 1 : 0,
        cleanNullableStr(t.completedAt, 32),
        cleanInt(t.sortOrder, 0),
        cleanStr(t.repeatRule, 20, 'none'),
        Math.max(1, Math.min(365, cleanInt(t.repeatInterval, 1))),
        t.repeatGenerated ? 1 : 0,
        cleanNullableInt(t.workMinutes),
        cleanNullableStr(t.refCode, 64),
        safeParentSyncId,
        cleanStr(t.createdAt, 32, updatedAt),
        updatedAt,
        cleanNullableStr(t.deletedAt, 32),
        serverTime,
        hasParentField
      )
    );
  }

  for (const s of inSessions) {
    if (!s || typeof s !== 'object') continue;
    const syncId = cleanStr(s.syncId, 64).trim();
    const updatedAt = cleanStr(s.updatedAt, 32).trim();
    if (!syncId || !updatedAt) continue;

    stmts.push(
      env.DB.prepare(
        `INSERT INTO sessions (
           user_id, sync_id, task_sync_id, task_title, phase, duration_seconds,
           started_at, ended_at, focus_quality, updated_at, deleted_at, server_updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, sync_id) DO UPDATE SET
           task_sync_id = excluded.task_sync_id,
           task_title = excluded.task_title,
           phase = excluded.phase,
           duration_seconds = excluded.duration_seconds,
           started_at = excluded.started_at,
           ended_at = excluded.ended_at,
           focus_quality = excluded.focus_quality,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           server_updated_at = excluded.server_updated_at
         WHERE excluded.updated_at >= sessions.updated_at`
      ).bind(
        userId,
        syncId,
        cleanNullableStr(s.taskSyncId, 64),
        cleanNullableStr(s.taskTitle, 300),
        cleanStr(s.phase, 24, 'work'),
        Math.max(0, cleanInt(s.durationSeconds, 0)),
        cleanStr(s.startedAt, 32, updatedAt),
        cleanStr(s.endedAt, 32, updatedAt),
        cleanNullableStr(s.focusQuality, 20),
        updatedAt,
        cleanNullableStr(s.deletedAt, 32),
        serverTime
      )
    );
  }

  for (const lc of inLedgerCats) {
    if (!lc || typeof lc !== 'object') continue;
    const syncId = cleanStr(lc.syncId, 64).trim();
    const updatedAt = cleanStr(lc.updatedAt, 32).trim();
    if (!syncId || !updatedAt) continue;

    const parentSyncId = cleanNullableStr(lc.parentSyncId, 64);
    const safeParentSyncId = parentSyncId && parentSyncId !== syncId ? parentSyncId : null;
    const kind = lc.kind === 'income' ? 'income' : 'expense';

    stmts.push(
      env.DB.prepare(
        `INSERT INTO ledger_categories (
           user_id, sync_id, name, kind, color, sort_order, is_hidden, parent_sync_id, updated_at, deleted_at, server_updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, sync_id) DO UPDATE SET
           name = excluded.name,
           kind = excluded.kind,
           color = excluded.color,
           sort_order = excluded.sort_order,
           is_hidden = excluded.is_hidden,
           parent_sync_id = excluded.parent_sync_id,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           server_updated_at = excluded.server_updated_at
         WHERE excluded.updated_at >= ledger_categories.updated_at`
      ).bind(
        userId,
        syncId,
        cleanStr(lc.name, 100, '未命名分類'),
        kind,
        cleanStr(lc.color, 20, '#4a89dc'),
        cleanInt(lc.sortOrder, 0),
        lc.isHidden ? 1 : 0,
        safeParentSyncId,
        updatedAt,
        cleanNullableStr(lc.deletedAt, 32),
        serverTime
      )
    );
  }

  for (const le of inLedgerEntries) {
    if (!le || typeof le !== 'object') continue;
    const syncId = cleanStr(le.syncId, 64).trim();
    const updatedAt = cleanStr(le.updatedAt, 32).trim();
    if (!syncId || !updatedAt) continue;

    const entryType = le.entryType === 'income' ? 'income' : 'expense';
    const status = le.status === 'planned' ? 'planned' : 'actual';
    const repeatMax = cleanNullableInt(le.repeatMaxCount);
    const repeatIdx = cleanNullableInt(le.repeatCurrentIndex);
    const remindDays = cleanNullableInt(le.remindDaysBefore);

    stmts.push(
      env.DB.prepare(
        `INSERT INTO ledger_entries (
           user_id, sync_id, entry_type, status, amount, currency, entry_date, category_sync_id,
           ref_code, notes, sort_order, repeat_rule, repeat_interval, repeat_max_count,
           repeat_current_index, repeat_series_id, repeat_generated, remind_days_before,
           created_at, updated_at, deleted_at, server_updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, sync_id) DO UPDATE SET
           entry_type = excluded.entry_type,
           status = excluded.status,
           amount = excluded.amount,
           currency = excluded.currency,
           entry_date = excluded.entry_date,
           category_sync_id = excluded.category_sync_id,
           ref_code = excluded.ref_code,
           notes = excluded.notes,
           sort_order = excluded.sort_order,
           repeat_rule = excluded.repeat_rule,
           repeat_interval = excluded.repeat_interval,
           repeat_max_count = excluded.repeat_max_count,
           repeat_current_index = excluded.repeat_current_index,
           repeat_series_id = excluded.repeat_series_id,
           repeat_generated = excluded.repeat_generated,
           remind_days_before = excluded.remind_days_before,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           server_updated_at = excluded.server_updated_at
         WHERE excluded.updated_at >= ledger_entries.updated_at`
      ).bind(
        userId,
        syncId,
        entryType,
        status,
        cleanAmount(le.amount),
        cleanCurrency(le.currency),
        cleanStr(le.entryDate, 20, updatedAt.slice(0, 10)),
        cleanNullableStr(le.categorySyncId, 64),
        cleanNullableStr(le.refCode, 64),
        cleanStr(le.notes, 20000, ''),
        cleanInt(le.sortOrder, 0),
        cleanStr(le.repeatRule, 20, 'none'),
        Math.max(1, Math.min(365, cleanInt(le.repeatInterval, 1))),
        repeatMax != null ? Math.max(1, Math.min(999, repeatMax)) : null,
        repeatIdx != null ? Math.max(1, Math.min(999, repeatIdx)) : null,
        cleanNullableStr(le.repeatSeriesId, 64),
        le.repeatGenerated ? 1 : 0,
        remindDays != null ? Math.max(0, Math.min(365, remindDays)) : null,
        cleanStr(le.createdAt, 32, updatedAt),
        updatedAt,
        cleanNullableStr(le.deletedAt, 32),
        serverTime
      )
    );
  }

  for (let i = 0; i < stmts.length; i += BATCH_CHUNK_SIZE) {
    await env.DB.batch(stmts.slice(i, i + BATCH_CHUNK_SIZE));
  }

  // 3. Map remote rows to camelCase for IndexedDB
  const categories = (remoteCatsRes.results || []).map((r) => ({
    syncId: r.sync_id,
    name: r.name,
    color: r.color,
    sortOrder: r.sort_order,
    isHidden: Boolean(r.is_hidden),
    parentSyncId: r.parent_sync_id || null,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at || null
  }));

  const tasks = (remoteTasksRes.results || []).map((r) => ({
    syncId: r.sync_id,
    title: r.title,
    notes: r.notes || '',
    categorySyncId: r.category_sync_id || null,
    scheduleType: r.schedule_type || 'none',
    scheduledDate: r.scheduled_date || null,
    estimatedPomodoros: r.estimated_pomodoros ?? null,
    completedPomodoros: r.completed_pomodoros || 0,
    isCompleted: Boolean(r.is_completed),
    completedAt: r.completed_at || null,
    sortOrder: r.sort_order || 0,
    repeatRule: r.repeat_rule || 'none',
    repeatInterval: r.repeat_interval || 1,
    repeatGenerated: Boolean(r.repeat_generated),
    workMinutes: r.work_minutes ?? null,
    refCode: r.ref_code || null,
    parentSyncId: r.parent_sync_id || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at || null
  }));

  const sessions = (remoteSessionsRes.results || []).map((r) => ({
    syncId: r.sync_id,
    taskSyncId: r.task_sync_id || null,
    taskTitle: r.task_title || null,
    phase: r.phase,
    durationSeconds: r.duration_seconds || 0,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    focusQuality: r.focus_quality || null,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at || null
  }));

  const ledgerCategories = (remoteLedgerCatsRes.results || []).map((r) => ({
    syncId: r.sync_id,
    name: r.name,
    kind: r.kind === 'income' ? 'income' : 'expense',
    color: r.color || '#4a89dc',
    sortOrder: r.sort_order || 0,
    isHidden: Boolean(r.is_hidden),
    parentSyncId: r.parent_sync_id || null,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at || null
  }));

  const ledgerEntries = (remoteLedgerEntriesRes.results || []).map((r) => ({
    syncId: r.sync_id,
    entryType: r.entry_type === 'income' ? 'income' : 'expense',
    status: r.status === 'planned' ? 'planned' : 'actual',
    amount: Number(r.amount) || 0,
    currency: r.currency || 'NTD',
    entryDate: r.entry_date,
    categorySyncId: r.category_sync_id || null,
    refCode: r.ref_code || null,
    notes: r.notes || '',
    sortOrder: r.sort_order || 0,
    repeatRule: r.repeat_rule || 'none',
    repeatInterval: r.repeat_interval || 1,
    repeatMaxCount: r.repeat_max_count ?? null,
    repeatCurrentIndex: r.repeat_current_index ?? null,
    repeatSeriesId: r.repeat_series_id || null,
    repeatGenerated: Boolean(r.repeat_generated),
    remindDaysBefore: r.remind_days_before ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at || null
  }));

  return jsonResponse({
    serverTime,
    pushedCount: stmts.length,
    ledgerSyncAllowed: canSyncLedger,
    changes: { categories, tasks, sessions, ledgerCategories, ledgerEntries }
  });
}
