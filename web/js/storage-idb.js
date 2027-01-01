/**
 * PomodoroTaskWeb — IndexedDB Storage Layer (Offline-First)
 * Compatible with PomodoroTaskClock v1.1.0 JSON/CSV and pre-equipped
 * with syncId / updatedAt / deletedAt for Phase 3 Cloudflare D1 sync.
 */

const DB_NAME = 'pomodoro_task_web';
const DB_VERSION = 2;

export const LEDGER_PRESET_CURRENCIES = ['NTD', 'JPY', 'USD', 'CNY', 'EUR', 'HKD'];

export const DEFAULT_SETTINGS = {
  workMinutes: 25,
  shortBreakMinutes: 5,
  longBreakEnabled: true,
  longBreakMinutes: 15,
  longBreakInterval: 4,
  defaultEstimatedPomodoros: 1, // null (unset) or 0..99
  autoStartBreak: false,
  autoStartWork: false,
  autoCompleteTaskOnTarget: true,
  notificationsEnabled: true,
  soundVolume: 0.7,
  soundMuted: false,
  workStartSoundMode: 'none',
  workStartSoundName: null,
  workEndSoundMode: 'builtin',
  workEndSoundName: null,
  breakEndSoundMode: 'builtin',
  breakEndSoundName: null,
  statsTimeMode: 'focus', // 'focus' | 'cycle'
  dayStartHour: 0, // 0..6
  showLedgerSummaryBar: true, // Phase 6.1 toggle ledger top summary bar
  ledgerSummaryExpenseOnly: false, // toggle expense-only in ledger top summary bar
  ledgerReportShowAmount: true, // Phase 6.2 toggle showing amounts in ledger reports & overview card
  defaultCurrency: 'NTD', // Phase 6.1 ledger default currency
  // Mobile bridge settings
  iosShortcutEnabled: false,
  iosShortcutName: 'PomodoroTimer',
  iosShortcutShareUrl: '',
  wakeLockEnabled: true,
  vibrateEnabled: true,
  androidWebhookUrl: ''
};

let dbInstance = null;
const mutationListeners = new Set();

export function onLocalDataMutated(fn) {
  if (typeof fn === 'function') mutationListeners.add(fn);
  return () => mutationListeners.delete(fn);
}

function notifyLocalMutation(reason) {
  for (const fn of mutationListeners) {
    try {
      fn(reason);
    } catch (_) {}
  }
}

// ---------- Helpers ----------

export function generateSyncId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function formatDateTime(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

export function formatYmd(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseYmd(s) {
  if (!s || typeof s !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (
    d.getFullYear() !== Number(m[1]) ||
    d.getMonth() !== Number(m[2]) - 1 ||
    d.getDate() !== Number(m[3])
  ) {
    return null;
  }
  return d;
}

export function logicalTodayStr(dayStartHour = 0) {
  const h = Math.max(0, Math.min(6, Number(dayStartHour) || 0));
  const d = new Date(Date.now() - h * 3600000);
  return formatYmd(d);
}

export function logicalDateOfTimestamp(ts, dayStartHour = 0) {
  if (!ts || typeof ts !== 'string') return null;
  const m = ts.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const da = Number(m[3]);
  const hh = m[4] != null ? Number(m[4]) : 12;
  const mm = m[5] != null ? Number(m[5]) : 0;
  const ss = m[6] != null ? Number(m[6]) : 0;
  const h = clamp(Math.round(Number(dayStartHour) || 0), 0, 6);
  const d = new Date(y, mo, da, hh, mm, ss);
  if (h > 0) d.setHours(d.getHours() - h);
  return formatYmd(d);
}

function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function mondayOfDate(d) {
  const dow = d.getDay(); // 0=Sun..6=Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  return addDays(d, offset);
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function normalizeSchedule(stype, sdate) {
  const rawDate = typeof sdate === 'string' && sdate.trim() ? sdate.trim() : null;
  const validTypes = ['none', 'day', 'week', 'month', 'year'];
  const kind = validTypes.includes(stype) ? stype : (rawDate ? 'day' : 'none');

  if (kind === 'none' || !rawDate) {
    return { scheduleType: 'none', scheduledDate: null };
  }
  if (kind === 'day') {
    return { scheduleType: 'day', scheduledDate: rawDate };
  }
  if (kind === 'week') {
    const parsed = parseYmd(rawDate);
    if (parsed) {
      return { scheduleType: 'week', scheduledDate: formatYmd(mondayOfDate(parsed)) };
    }
    return { scheduleType: 'week', scheduledDate: rawDate };
  }
  if (kind === 'month') {
    return {
      scheduleType: 'month',
      scheduledDate: rawDate.length >= 7 ? rawDate.slice(0, 7) : rawDate
    };
  }
  if (kind === 'year') {
    return {
      scheduleType: 'year',
      scheduledDate: rawDate.length >= 4 ? rawDate.slice(0, 4) : rawDate
    };
  }
  return { scheduleType: 'none', scheduledDate: null };
}

function normalizeRepeat(rule, interval) {
  const valid = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly', 'custom_days'];
  const r = valid.includes(rule) ? rule : 'none';
  const iv = clamp(Math.round(Number(interval) || 1), 1, 365);
  return { repeatRule: r, repeatInterval: iv };
}

function normalizeRefCode(code) {
  if (typeof code !== 'string') return null;
  const trimmed = code.trim();
  return trimmed ? trimmed.slice(0, 64) : null;
}

function computeNextSchedule(stype, sdate, rule, interval, dayStartHour = 0) {
  const todayYmd = logicalTodayStr(dayStartHour);
  const todayDate = parseYmd(todayYmd) || new Date();
  const baseDay = parseYmd(sdate) || todayDate;
  const dayDiff = (a, b) => Math.round(
    (Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) -
     Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000
  );

  switch (rule) {
    case 'daily': {
      let next = addDays(baseDay, 1);
      if (formatYmd(next) <= todayYmd) {
        next = addDays(todayDate, 1);
      }
      return { scheduleType: 'day', scheduledDate: formatYmd(next) };
    }
    case 'weekdays': {
      let next = addDays(baseDay, 1);
      if (formatYmd(next) <= todayYmd) {
        next = addDays(todayDate, 1);
      }
      while (next.getDay() === 0 || next.getDay() === 6) {
        next = addDays(next, 1);
      }
      return { scheduleType: 'day', scheduledDate: formatYmd(next) };
    }
    case 'weekly': {
      if (stype === 'week') {
        const baseMon = mondayOfDate(baseDay);
        const thisMon = mondayOfDate(todayDate);
        const thisMonYmd = formatYmd(thisMon);
        const diff = dayDiff(thisMon, baseMon);
        const steps = diff >= 0 ? Math.floor(diff / 7) + 1 : 1;
        let next = addDays(baseMon, steps * 7);
        while (formatYmd(next) <= thisMonYmd) {
          next = addDays(next, 7);
        }
        return { scheduleType: 'week', scheduledDate: formatYmd(next) };
      }
      const diff = dayDiff(todayDate, baseDay);
      const steps = diff >= 0 ? Math.floor(diff / 7) + 1 : 1;
      let next = addDays(baseDay, steps * 7);
      while (formatYmd(next) <= todayYmd) {
        next = addDays(next, 7);
      }
      return { scheduleType: 'day', scheduledDate: formatYmd(next) };
    }
    case 'monthly': {
      if (stype === 'month') {
        let y = todayDate.getFullYear();
        let m = todayDate.getMonth() + 1;
        if (typeof sdate === 'string') {
          const parts = sdate.split('-');
          if (parts.length >= 2 && Number(parts[0]) && Number(parts[1])) {
            y = Number(parts[0]);
            m = Number(parts[1]);
          }
        }
        const todayYm = todayYmd.slice(0, 7);
        let totalMonths = y * 12 + (m - 1) + 1;
        let candYm = '';
        do {
          const ny = Math.floor(totalMonths / 12);
          const nm = (totalMonths % 12) + 1;
          candYm = `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}`;
          totalMonths += 1;
        } while (candYm <= todayYm);
        return {
          scheduleType: 'month',
          scheduledDate: candYm
        };
      }
      const origDay = baseDay.getDate();
      let totalMonths = baseDay.getFullYear() * 12 + baseDay.getMonth() + 1;
      let candYmd = '';
      do {
        const ny = Math.floor(totalMonths / 12);
        const nm = totalMonths % 12;
        const maxDay = new Date(ny, nm + 1, 0).getDate();
        const day = Math.min(origDay, maxDay);
        candYmd = formatYmd(new Date(ny, nm, day));
        totalMonths += 1;
      } while (candYmd <= todayYmd);
      return { scheduleType: 'day', scheduledDate: candYmd };
    }
    case 'yearly': {
      if (stype === 'year') {
        const origYear = (typeof sdate === 'string' && Number(sdate.slice(0, 4))) || todayDate.getFullYear();
        let ny = origYear + 1;
        if (ny <= todayDate.getFullYear()) ny = todayDate.getFullYear() + 1;
        return { scheduleType: 'year', scheduledDate: String(ny).padStart(4, '0') };
      }
      const origMonth = baseDay.getMonth();
      const origDay = baseDay.getDate();
      let ny = baseDay.getFullYear() + 1;
      let candYmd = '';
      do {
        const maxDay = new Date(ny, origMonth + 1, 0).getDate();
        const day = Math.min(origDay, maxDay);
        candYmd = formatYmd(new Date(ny, origMonth, day));
        ny += 1;
      } while (candYmd <= todayYmd);
      return { scheduleType: 'day', scheduledDate: candYmd };
    }
    case 'custom_days': {
      const iv = clamp(Math.round(Number(interval) || 1), 1, 365);
      const diff = dayDiff(todayDate, baseDay);
      const steps = diff >= 0 ? Math.floor(diff / iv) + 1 : 1;
      let next = addDays(baseDay, steps * iv);
      while (formatYmd(next) <= todayYmd) {
        next = addDays(next, iv);
      }
      return { scheduleType: 'day', scheduledDate: formatYmd(next) };
    }
    default:
      return { scheduleType: 'none', scheduledDate: null };
  }
}

// ---------- IndexedDB Low-Level Helpers ----------

function openDb() {
  if (dbInstance) return Promise.resolve(dbInstance);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('categories')) {
        const s = db.createObjectStore('categories', { keyPath: 'id', autoIncrement: true });
        s.createIndex('syncId', 'syncId', { unique: true });
        s.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('tasks')) {
        const s = db.createObjectStore('tasks', { keyPath: 'id', autoIncrement: true });
        s.createIndex('syncId', 'syncId', { unique: true });
        s.createIndex('scheduledDate', 'scheduledDate', { unique: false });
        s.createIndex('categoryId', 'categoryId', { unique: false });
        s.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('sessions')) {
        const s = db.createObjectStore('sessions', { keyPath: 'id', autoIncrement: true });
        s.createIndex('syncId', 'syncId', { unique: true });
        s.createIndex('taskId', 'taskId', { unique: false });
        s.createIndex('endedAt', 'endedAt', { unique: false });
        s.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('ledger_categories')) {
        const s = db.createObjectStore('ledger_categories', { keyPath: 'id', autoIncrement: true });
        s.createIndex('syncId', 'syncId', { unique: true });
        s.createIndex('kind', 'kind', { unique: false });
        s.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('ledger_entries')) {
        const s = db.createObjectStore('ledger_entries', { keyPath: 'id', autoIncrement: true });
        s.createIndex('syncId', 'syncId', { unique: true });
        s.createIndex('entryDate', 'entryDate', { unique: false });
        s.createIndex('categoryId', 'categoryId', { unique: false });
        s.createIndex('status', 'status', { unique: false });
        s.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    req.onsuccess = () => {
      dbInstance = req.result;
      resolve(dbInstance);
    };
    req.onerror = () => reject(new Error('無法開啟本機資料庫 (IndexedDB)'));
  });
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB 操作失敗'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB 交易失敗'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB 交易已中止'));
  });
}

async function getAllFromStore(storeName) {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readonly');
  return reqToPromise(tx.objectStore(storeName).getAll());
}

async function getById(storeName, id) {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readonly');
  return reqToPromise(tx.objectStore(storeName).get(id));
}

// ---------- Init & Seeding ----------

export async function initStorage() {
  const db = await openDb();
  const allCats = await getAllFromStore('categories');
  if (allCats.length === 0) {
    const now = formatDateTime();
    const defaults = [
      { name: '工作', color: '#6685b2', sortOrder: 1 },
      { name: '學習', color: '#8e7ba8', sortOrder: 2 },
      { name: '生活', color: '#6e9e83', sortOrder: 3 }
    ];
    const tx = db.transaction('categories', 'readwrite');
    const store = tx.objectStore('categories');
    for (const d of defaults) {
      store.add({
        syncId: generateSyncId(),
        name: d.name,
        color: d.color,
        sortOrder: d.sortOrder,
        isHidden: false,
        updatedAt: now,
        deletedAt: null
      });
    }
    await txDone(tx);
  }
}

// ---------- Settings & Custom Local Audio ----------

export function sanitizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS, ...(raw || {}) };
  s.workMinutes = clamp(Math.round(Number(s.workMinutes) || 25), 1, 180);
  s.shortBreakMinutes = clamp(Math.round(Number(s.shortBreakMinutes) || 5), 1, 60);
  s.longBreakMinutes = clamp(Math.round(Number(s.longBreakMinutes) || 15), 1, 120);
  s.longBreakInterval = clamp(Math.round(Number(s.longBreakInterval) || 4), 2, 12);
  s.longBreakEnabled = Boolean(s.longBreakEnabled);
  if (s.defaultEstimatedPomodoros === '' || s.defaultEstimatedPomodoros === null || s.defaultEstimatedPomodoros === undefined) {
    s.defaultEstimatedPomodoros = null;
  } else {
    const defEst = Number(s.defaultEstimatedPomodoros);
    s.defaultEstimatedPomodoros = Number.isFinite(defEst) ? clamp(Math.round(defEst), 0, 99) : null;
  }
  s.autoStartBreak = Boolean(s.autoStartBreak);
  s.autoStartWork = Boolean(s.autoStartWork);
  s.autoCompleteTaskOnTarget = s.autoCompleteTaskOnTarget !== false;
  s.notificationsEnabled = Boolean(s.notificationsEnabled);
  s.soundVolume = clamp(Number(s.soundVolume ?? 0.7), 0, 1);
  s.soundMuted = Boolean(s.soundMuted);
  s.statsTimeMode = s.statsTimeMode === 'cycle' ? 'cycle' : 'focus';
  s.dayStartHour = clamp(Math.round(Number(s.dayStartHour) || 0), 0, 6);
  s.showLedgerSummaryBar = s.showLedgerSummaryBar !== false;
  s.ledgerSummaryExpenseOnly = Boolean(s.ledgerSummaryExpenseOnly);
  s.ledgerReportShowAmount = s.ledgerReportShowAmount !== false;
  s.defaultCurrency = normalizeCurrencyCode(s.defaultCurrency);
  s.iosShortcutEnabled = Boolean(s.iosShortcutEnabled);
  s.iosShortcutName = (typeof s.iosShortcutName === 'string' && s.iosShortcutName.trim())
    ? s.iosShortcutName.trim()
    : 'PomodoroTimer';
  s.iosShortcutShareUrl = typeof s.iosShortcutShareUrl === 'string' ? s.iosShortcutShareUrl.trim() : '';
  s.wakeLockEnabled = s.wakeLockEnabled !== false;
  s.vibrateEnabled = s.vibrateEnabled !== false;
  s.androidWebhookUrl = typeof s.androidWebhookUrl === 'string' ? s.androidWebhookUrl.trim() : '';
  return s;
}

export async function getSettings() {
  const row = await getById('settings', 'pomodoro');
  return sanitizeSettings(row ? row.value : null);
}

export async function updateSettings(nextSettings) {
  const clean = sanitizeSettings(nextSettings);
  const db = await openDb();
  const tx = db.transaction('settings', 'readwrite');
  tx.objectStore('settings').put({ key: 'pomodoro', value: clean, updatedAt: formatDateTime() });
  await txDone(tx);
  return clean;
}

export async function saveCustomAudio(slot, fileName, dataUrl) {
  const db = await openDb();
  const tx = db.transaction('settings', 'readwrite');
  tx.objectStore('settings').put({
    key: `customAudio_${slot}`,
    value: { fileName, dataUrl },
    updatedAt: formatDateTime()
  });
  await txDone(tx);
}

export async function getCustomAudio(slot) {
  const row = await getById('settings', `customAudio_${slot}`);
  return row ? row.value : null;
}

// ---------- Categories ----------

export async function listCategories() {
  const all = await getAllFromStore('categories');
  return all
    .filter((c) => !c.deletedAt)
    .sort((a, b) => (a.sortOrder - b.sortOrder) || (a.id - b.id));
}

export async function createCategory(name, color, parentSyncId = null) {
  const clean = String(name || '').trim();
  if (!clean) throw new Error('分類名稱不可空白');

  const active = await listCategories();
  if (active.some((c) => c.name === clean)) {
    throw new Error('已存在相同名稱的分類');
  }

  let cleanParentSyncId = parentSyncId ? String(parentSyncId).trim() : null;
  if (cleanParentSyncId) {
    const parent = active.find((c) => c.syncId === cleanParentSyncId);
    if (!parent) throw new Error('指定的上層大類不存在');
    if (parent.parentSyncId) throw new Error('僅支援兩層分類，不可選擇子分類作為上層大類');
  } else {
    cleanParentSyncId = null;
  }

  const maxOrder = active.reduce((acc, c) => Math.max(acc, c.sortOrder || 0), 0);
  const now = formatDateTime();
  const rec = {
    syncId: generateSyncId(),
    name: clean,
    color: color || '#4a89dc',
    sortOrder: maxOrder + 1,
    isHidden: false,
    parentSyncId: cleanParentSyncId,
    updatedAt: now,
    deletedAt: null
  };

  const db = await openDb();
  const tx = db.transaction('categories', 'readwrite');
  const id = await reqToPromise(tx.objectStore('categories').add(rec));
  await txDone(tx);
  notifyLocalMutation('category');
  return { ...rec, id };
}

export async function updateCategory(id, name, color, isHidden, parentSyncId = undefined) {
  const clean = String(name || '').trim();
  if (!clean) throw new Error('分類名稱不可空白');

  const active = await listCategories();
  if (active.some((c) => c.id !== id && c.name === clean)) {
    throw new Error('已存在相同名稱的分類');
  }

  const db = await openDb();
  const tx = db.transaction('categories', 'readwrite');
  const store = tx.objectStore('categories');
  const existing = await reqToPromise(store.get(id));
  if (!existing || existing.deletedAt) {
    throw new Error('找不到指定的分類');
  }

  let nextParentSyncId = existing.parentSyncId || null;
  if (parentSyncId !== undefined) {
    const candidate = parentSyncId ? String(parentSyncId).trim() : null;
    if (candidate) {
      if (candidate === existing.syncId) {
        throw new Error('分類不可將自己設為上層大類');
      }
      const hasChildren = active.some((c) => c.id !== id && c.parentSyncId === existing.syncId);
      if (hasChildren) {
        throw new Error('此大類底下已有子分類，不可改為子分類');
      }
      const parent = active.find((c) => c.syncId === candidate);
      if (!parent) throw new Error('指定的上層大類不存在');
      if (parent.parentSyncId) throw new Error('僅支援兩層分類，不可選擇子分類作為上層大類');
      nextParentSyncId = candidate;
    } else {
      nextParentSyncId = null;
    }
  }

  const updated = {
    ...existing,
    name: clean,
    color: color || existing.color,
    isHidden: Boolean(isHidden),
    parentSyncId: nextParentSyncId,
    updatedAt: formatDateTime()
  };
  store.put(updated);
  await txDone(tx);
  notifyLocalMutation('category');
  return updated;
}

export async function moveCategoryUp(id) {
  const active = await listCategories();
  const target = active.find((c) => c.id === id);
  if (!target) return false;

  const bySyncId = new Map(active.filter((c) => c.syncId).map((c) => [c.syncId, c]));
  const isChildOfValidParent = (c) => {
    const p = c.parentSyncId ? bySyncId.get(c.parentSyncId) : null;
    return Boolean(p && p.syncId !== c.syncId && !p.parentSyncId);
  };

  const targetIsChild = isChildOfValidParent(target);
  const siblings = targetIsChild
    ? active.filter((c) => isChildOfValidParent(c) && c.parentSyncId === target.parentSyncId)
    : active.filter((c) => !isChildOfValidParent(c));

  const idx = siblings.findIndex((c) => c.id === id);
  if (idx <= 0) return false;

  const reordered = siblings.slice();
  [reordered[idx - 1], reordered[idx]] = [reordered[idx], reordered[idx - 1]];

  const db = await openDb();
  const tx = db.transaction('categories', 'readwrite');
  const store = tx.objectStore('categories');
  const now = formatDateTime();

  for (let i = 0; i < reordered.length; i += 1) {
    const nextOrder = (i + 1) * 10;
    const rec = await reqToPromise(store.get(reordered[i].id));
    if (rec && !rec.deletedAt && rec.sortOrder !== nextOrder) {
      rec.sortOrder = nextOrder;
      rec.updatedAt = now;
      store.put(rec);
    }
  }
  await txDone(tx);
  return true;
}

export async function deleteCategory(id) {
  const db = await openDb();
  const now = formatDateTime();
  const tx = db.transaction(['categories', 'tasks'], 'readwrite');
  const catStore = tx.objectStore('categories');
  const taskStore = tx.objectStore('tasks');

  const existing = await reqToPromise(catStore.get(id));
  let fallbackParentId = null;
  let fallbackParentSyncId = null;

  if (existing && !existing.deletedAt) {
    const allCats = await reqToPromise(catStore.getAll());

    // If deleting a child category, reassign its tasks to its active parent category
    if (existing.parentSyncId) {
      const parentCat = allCats.find((c) => !c.deletedAt && c.syncId === existing.parentSyncId);
      if (parentCat) {
        fallbackParentId = parentCat.id;
        fallbackParentSyncId = parentCat.syncId || null;
      }
    }

    existing.deletedAt = now;
    existing.updatedAt = now;
    catStore.put(existing);

    // Promote any child categories to top-level (prevent orphan hierarchy)
    if (existing.syncId) {
      for (const c of allCats) {
        if (!c.deletedAt && c.parentSyncId === existing.syncId) {
          c.parentSyncId = null;
          c.updatedAt = now;
          catStore.put(c);
        }
      }
    }
  }

  // Reassign tasks in this category to parent category (if child) or uncategorized (null)
  const allTasks = await reqToPromise(taskStore.getAll());
  for (const t of allTasks) {
    if (!t.deletedAt && t.categoryId === id) {
      t.categoryId = fallbackParentId;
      t.categorySyncId = fallbackParentSyncId;
      t.updatedAt = now;
      taskStore.put(t);
    }
  }
  await txDone(tx);
  notifyLocalMutation('category');
}

export async function saveCategoriesBatch(draftList) {
  const rawList = Array.isArray(draftList) ? draftList : [];
  const indexed = rawList.map((item, idx) => ({ item, idx }));
  indexed.sort((a, b) => ((Number(a.item.sortOrder) || 0) - (Number(b.item.sortOrder) || 0)) || (a.idx - b.idx));

  const tempToRealSyncId = new Map();
  for (const { item } of indexed) {
    const idNum = Number(item.id);
    if (!(idNum > 0)) {
      const tmpKey = item.syncId ? String(item.syncId) : '';
      const realSyncId = generateSyncId();
      if (tmpKey) tempToRealSyncId.set(tmpKey, realSyncId);
      item._resolvedSyncId = realSyncId;
    } else {
      item._resolvedSyncId = String(item.syncId || '').trim();
    }
  }

  const seenNames = new Set();
  const normalized = [];
  for (const { item } of indexed) {
    const cleanName = String(item.name || '').trim();
    if (!cleanName) throw new Error('分類名稱不可空白');
    if (seenNames.has(cleanName)) {
      throw new Error(`已存在相同名稱的分類「${cleanName}」`);
    }
    seenNames.add(cleanName);

    const rawParent = item.parentSyncId ? String(item.parentSyncId).trim() : null;
    const resolvedParent = rawParent ? (tempToRealSyncId.get(rawParent) || rawParent) : null;
    normalized.push({
      id: Number(item.id) > 0 ? Number(item.id) : 0,
      syncId: item._resolvedSyncId,
      name: cleanName,
      color: item.color || '#4a89dc',
      isHidden: Boolean(item.isHidden),
      parentSyncId: resolvedParent || null
    });
  }

  const bySyncId = new Map(normalized.map((c) => [c.syncId, c]));
  const childParents = new Set();
  for (const c of normalized) {
    if (c.parentSyncId) {
      if (c.parentSyncId === c.syncId) {
        throw new Error('分類不可將自己設為上層大類');
      }
      const parent = bySyncId.get(c.parentSyncId);
      if (!parent) throw new Error('指定的上層大類不存在');
      if (parent.parentSyncId) throw new Error('僅支援兩層分類，不可選擇子分類作為上層大類');
      childParents.add(parent.syncId);
    }
  }
  for (const c of normalized) {
    if (c.parentSyncId && childParents.has(c.syncId)) {
      throw new Error('此大類底下已有子分類，不可改為子分類');
    }
  }

  // Assign normalized sibling sortOrders
  const roots = normalized.filter((c) => !c.parentSyncId);
  roots.forEach((c, idx) => { c.sortOrder = (idx + 1) * 10; });
  const childrenByParent = new Map();
  for (const c of normalized) {
    if (c.parentSyncId) {
      if (!childrenByParent.has(c.parentSyncId)) childrenByParent.set(c.parentSyncId, []);
      childrenByParent.get(c.parentSyncId).push(c);
    }
  }
  for (const kids of childrenByParent.values()) {
    kids.forEach((c, idx) => { c.sortOrder = (idx + 1) * 10; });
  }

  const now = formatDateTime();
  const db = await openDb();
  const tx = db.transaction(['categories', 'tasks'], 'readwrite');
  const catStore = tx.objectStore('categories');
  const taskStore = tx.objectStore('tasks');
  const [allCats, allTasks] = await Promise.all([
    reqToPromise(catStore.getAll()),
    reqToPromise(taskStore.getAll())
  ]);

  const catById = new Map(allCats.map((c) => [c.id, c]));
  const keptIds = new Set(normalized.filter((c) => c.id > 0).map((c) => c.id));
  const deletedIds = new Set();
  const hiddenIds = new Set();
  const deletedFallbackById = new Map();

  for (const existing of allCats) {
    if (!existing.deletedAt && !keptIds.has(existing.id)) {
      let fallbackParentId = null;
      let fallbackParentSyncId = null;
      if (existing.parentSyncId) {
        const parentCat = allCats.find(
          (p) => !p.deletedAt && keptIds.has(p.id) && p.syncId === existing.parentSyncId
        );
        if (parentCat) {
          fallbackParentId = parentCat.id;
          fallbackParentSyncId = parentCat.syncId || null;
        }
      }
      deletedFallbackById.set(existing.id, {
        categoryId: fallbackParentId,
        categorySyncId: fallbackParentSyncId
      });
      existing.deletedAt = now;
      existing.updatedAt = now;
      catStore.put(existing);
      deletedIds.add(existing.id);
    }
  }

  if (deletedFallbackById.size > 0) {
    for (const t of allTasks) {
      if (!t.deletedAt && deletedFallbackById.has(t.categoryId)) {
        const fb = deletedFallbackById.get(t.categoryId);
        t.categoryId = fb.categoryId;
        t.categorySyncId = fb.categorySyncId;
        t.updatedAt = now;
        taskStore.put(t);
      }
    }
  }

  for (const item of normalized) {
    if (item.id > 0) {
      if (item.isHidden) hiddenIds.add(item.id);
      const existing = catById.get(item.id);
      if (!existing || existing.deletedAt) {
        throw new Error('找不到指定的分類');
      }
      const nextSyncId = item.syncId || existing.syncId || generateSyncId();
      const changed = (
        existing.name !== item.name ||
        (existing.color || '').toLowerCase() !== String(item.color).toLowerCase() ||
        Boolean(existing.isHidden) !== item.isHidden ||
        (existing.parentSyncId || null) !== item.parentSyncId ||
        (Number(existing.sortOrder) || 0) !== item.sortOrder ||
        existing.syncId !== nextSyncId
      );
      if (changed) {
        catStore.put({
          ...existing,
          syncId: nextSyncId,
          name: item.name,
          color: item.color,
          isHidden: item.isHidden,
          parentSyncId: item.parentSyncId,
          sortOrder: item.sortOrder,
          updatedAt: now
        });
      }
    } else {
      catStore.add({
        syncId: item.syncId,
        name: item.name,
        color: item.color,
        sortOrder: item.sortOrder,
        isHidden: item.isHidden,
        parentSyncId: item.parentSyncId,
        updatedAt: now,
        deletedAt: null
      });
    }
  }

  await txDone(tx);
  notifyLocalMutation('category');
  return { deletedIds: Array.from(deletedIds), hiddenIds: Array.from(hiddenIds) };
}

// ---------- Tasks ----------

export function checkParentCompletionGuard(task, allActiveTasks) {
  if (!task || !task.syncId) {
    return { blocked: false, incompleteCount: 0, message: '' };
  }
  const incompleteCount = (allActiveTasks || []).filter(
    (t) => t && !t.deletedAt && t.parentSyncId === task.syncId && !t.isCompleted
  ).length;
  return {
    blocked: incompleteCount > 0,
    incompleteCount,
    message: incompleteCount > 0 ? '尚有未完成的子任務' : ''
  };
}

export function checkParentAssignmentValid(taskSyncId, targetParentSyncId, allActiveTasks) {
  const cleanParent = targetParentSyncId ? String(targetParentSyncId).trim() : null;
  if (!cleanParent) return { valid: true, parentSyncId: null, message: '' };
  if (taskSyncId && cleanParent === taskSyncId) {
    return { valid: false, parentSyncId: null, message: '任務不可指定自己為母任務' };
  }
  const active = (allActiveTasks || []).filter((t) => t && !t.deletedAt);
  const parent = active.find((t) => t.syncId === cleanParent);
  if (!parent) {
    return { valid: false, parentSyncId: null, message: '找不到指定的母任務' };
  }
  if (parent.parentSyncId) {
    return { valid: false, parentSyncId: null, message: '僅支援兩層親子任務，子任務不可再作為母任務' };
  }
  if (taskSyncId && active.some((t) => t.parentSyncId === taskSyncId)) {
    return { valid: false, parentSyncId: null, message: '此任務已有子任務，不可再設為其他任務的子任務' };
  }
  return { valid: true, parentSyncId: cleanParent, message: '' };
}

export function computeChildDateSpan(children) {
  const dates = (children || [])
    .filter((c) => c && !c.deletedAt && c.scheduleType === 'day' && c.scheduledDate)
    .map((c) => String(c.scheduledDate).slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  if (!dates.length) return { minDate: null, maxDate: null, label: '' };
  const minDate = dates[0];
  const maxDate = dates[dates.length - 1];
  const fmt = (ymd, showYear) => {
    const parts = ymd.split('-');
    return showYear ? `${parts[0].slice(2)}/${parts[1]}/${parts[2]}` : `${parts[1]}/${parts[2]}`;
  };
  const sameYear = minDate.slice(0, 4) === maxDate.slice(0, 4);
  const label = minDate === maxDate
    ? fmt(minDate, false)
    : `${fmt(minDate, !sameYear)}–${fmt(maxDate, !sameYear)}`;
  return { minDate, maxDate, label };
}

export function computeSubtasksSummary(children, sessions, dayStartHour = 0) {
  const activeChildren = (children || []).filter((c) => c && !c.deletedAt);
  const total = activeChildren.length;
  const completed = activeChildren.filter((c) => c.isCompleted).length;
  const childIdSet = new Set(activeChildren.map((c) => c.id).filter((id) => id != null));
  const childSyncSet = new Set(activeChildren.map((c) => c.syncId).filter(Boolean));
  let totalPomodoros = 0;
  let totalWorkSecs = 0;
  let totalManualSecs = 0;
  const activeDaySet = new Set();

  for (const s of (sessions || [])) {
    if (!s || s.deletedAt) continue;
    const match = (s.taskId != null && childIdSet.has(s.taskId))
      || (s.taskSyncId && childSyncSet.has(s.taskSyncId));
    if (!match) continue;
    if (s.phase === 'work') {
      totalPomodoros += 1;
      totalWorkSecs += Math.max(0, Number(s.durationSeconds) || 0);
      const ld = logicalDateOfTimestamp(s.endedAt || s.startedAt, dayStartHour);
      if (ld) activeDaySet.add(ld);
    } else if (s.phase === 'work_partial') {
      totalWorkSecs += Math.max(0, Number(s.durationSeconds) || 0);
      const ld = logicalDateOfTimestamp(s.endedAt || s.startedAt, dayStartHour);
      if (ld) activeDaySet.add(ld);
    } else if (s.phase === 'manual') {
      totalManualSecs += Math.max(0, Number(s.durationSeconds) || 0);
      const ld = logicalDateOfTimestamp(s.endedAt || s.startedAt, dayStartHour);
      if (ld) activeDaySet.add(ld);
    }
  }

  return {
    total,
    completed,
    totalPomodoros,
    totalFocusMinutes: Math.floor(totalWorkSecs / 60),
    totalManualMinutes: Math.floor((totalManualSecs + 30) / 60),
    totalWorkMinutes: Math.floor((totalWorkSecs + totalManualSecs + 30) / 60),
    activeDaysCount: activeDaySet.size,
    dateSpan: computeChildDateSpan(activeChildren)
  };
}

export function sortDetailSubtasks(children, direction = 'asc') {
  const dir = direction === 'desc' ? -1 : 1;
  return [...(children || [])].sort((a, b) => {
    if (Boolean(a.isCompleted) !== Boolean(b.isCompleted)) return a.isCompleted ? 1 : -1;
    const da = a.scheduledDate ? String(a.scheduledDate) : '';
    const db = b.scheduledDate ? String(b.scheduledDate) : '';
    if (da && db) {
      const cmp = da.localeCompare(db) * dir;
      if (cmp !== 0) return cmp;
    } else if (da && !db) {
      return -1;
    } else if (!da && db) {
      return 1;
    }
    if ((a.sortOrder || 0) !== (b.sortOrder || 0)) return ((a.sortOrder || 0) - (b.sortOrder || 0)) * dir;
    return ((a.id || 0) - (b.id || 0)) * dir;
  });
}

function sortTasksCanonical(list) {
  return list.sort((a, b) => {
    if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
    if (a.scheduledDate && b.scheduledDate) {
      const cmp = a.scheduledDate.localeCompare(b.scheduledDate);
      if (cmp !== 0) return cmp;
    } else if (a.scheduledDate && !b.scheduledDate) {
      return -1;
    } else if (!a.scheduledDate && b.scheduledDate) {
      return 1;
    }
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.id - b.id;
  });
}

async function checkAllSiblingsCompletedParentTitle(parentSyncId) {
  if (!parentSyncId) return null;
  const allTasks = await getAllFromStore('tasks');
  const active = allTasks.filter((t) => !t.deletedAt);
  const parent = active.find((t) => t.syncId === parentSyncId);
  if (!parent || parent.isCompleted) return null;
  const children = active.filter((t) => t.parentSyncId === parentSyncId);
  if (children.length > 0 && children.every((c) => c.isCompleted)) {
    return parent.title;
  }
  return null;
}

export async function getTask(id) {
  if (id === null || id === undefined) return null;
  const t = await getById('tasks', id);
  return t && !t.deletedAt ? t : null;
}

export async function listTopLevelParentCandidates(excludeSyncId = null) {
  const allTasks = await getAllFromStore('tasks');
  return allTasks
    .filter((t) => !t.deletedAt && !t.parentSyncId && t.syncId !== excludeSyncId)
    .sort((a, b) => {
      if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
      const ua = String(a.updatedAt || a.createdAt || '');
      const ub = String(b.updatedAt || b.createdAt || '');
      if (ua !== ub) return ub.localeCompare(ua);
      return b.id - a.id;
    });
}

export async function listLinkableSubtaskCandidates(parentSyncId) {
  if (!parentSyncId) return [];
  const allTasks = await getAllFromStore('tasks');
  const active = allTasks.filter((t) => !t.deletedAt);
  const parentsWithChildren = new Set(
    active.filter((t) => t.parentSyncId).map((t) => t.parentSyncId)
  );
  return active
    .filter((t) =>
      t.syncId !== parentSyncId &&
      !t.parentSyncId &&
      !(t.syncId && parentsWithChildren.has(t.syncId))
    )
    .sort((a, b) => {
      if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
      const ua = String(a.updatedAt || a.createdAt || '');
      const ub = String(b.updatedAt || b.createdAt || '');
      if (ua !== ub) return ub.localeCompare(ua);
      return b.id - a.id;
    });
}

export async function setTaskParent(taskId, targetParentSyncId) {
  const existing = await getTask(taskId);
  if (!existing) throw new Error('找不到指定的任務');
  const allTasks = await getAllFromStore('tasks');
  const activeTasks = allTasks.filter((t) => !t.deletedAt);
  const parentCheck = checkParentAssignmentValid(existing.syncId, targetParentSyncId ?? null, activeTasks);
  if (!parentCheck.valid) throw new Error(parentCheck.message);
  const nextParentSyncId = parentCheck.parentSyncId;

  const now = formatDateTime();
  const updated = {
    ...existing,
    parentSyncId: nextParentSyncId,
    repeatRule: nextParentSyncId ? 'none' : existing.repeatRule,
    repeatInterval: nextParentSyncId ? 1 : existing.repeatInterval,
    updatedAt: now
  };

  const db = await openDb();
  const tx = db.transaction('tasks', 'readwrite');
  tx.objectStore('tasks').put(updated);
  await txDone(tx);
  notifyLocalMutation('task');
  return updated;
}

export async function getTaskFamilyDetail(taskId, dayStartHour = 0) {
  const [allTasks, allSessions] = await Promise.all([
    getAllFromStore('tasks'),
    getAllFromStore('sessions')
  ]);
  const active = allTasks.filter((t) => !t.deletedAt);
  const task = active.find((t) => t.id === taskId) || null;
  if (!task) {
    return { parent: null, children: [], summary: computeSubtasksSummary([], [], dayStartHour) };
  }
  const parent = task.parentSyncId
    ? (active.find((t) => t.syncId === task.parentSyncId) || null)
    : null;
  const children = sortTasksCanonical(
    active.filter((t) => t.parentSyncId && t.parentSyncId === task.syncId)
  );
  const summary = computeSubtasksSummary(children, allSessions, dayStartHour);
  return { parent, children, summary };
}

export async function createTask(input) {
  const title = String(input.title || '').trim();
  if (!title) throw new Error('任務名稱不可空白');

  const allTasks = await getAllFromStore('tasks');
  const activeTasks = allTasks.filter((t) => !t.deletedAt);
  const parentCheck = checkParentAssignmentValid(null, input.parentSyncId ?? null, activeTasks);
  if (!parentCheck.valid) throw new Error(parentCheck.message);
  const parentSyncId = parentCheck.parentSyncId;

  const now = formatDateTime();
  const { scheduleType, scheduledDate } = normalizeSchedule(input.scheduleType, input.scheduledDate);
  const normRepeat = parentSyncId
    ? { repeatRule: 'none', repeatInterval: 1 }
    : normalizeRepeat(input.repeatRule, input.repeatInterval);
  const { repeatRule, repeatInterval } = normRepeat;
  const est = (input.estimatedPomodoros !== null && input.estimatedPomodoros !== undefined && Number(input.estimatedPomodoros) >= 0)
    ? Math.round(Number(input.estimatedPomodoros))
    : null;
  const maxWm = est === 0 ? 1440 : 180;
  const workMinutes = (input.workMinutes !== null && input.workMinutes !== undefined && Number(input.workMinutes) > 0)
    ? clamp(Math.round(Number(input.workMinutes)), 1, maxWm)
    : null;
  const refCode = normalizeRefCode(input.refCode);
  const notes = typeof input.notes === 'string' ? input.notes : '';

  const categoryId = input.categoryId ? Number(input.categoryId) : null;
  let categorySyncId = null;
  if (categoryId) {
    const cat = await getById('categories', categoryId);
    if (cat && !cat.deletedAt) categorySyncId = cat.syncId || null;
  }

  const nextOrder = allTasks.reduce((acc, t) => Math.max(acc, t.sortOrder || 0), 0) + 1;

  const rec = {
    syncId: generateSyncId(),
    title,
    notes,
    categoryId,
    categorySyncId,
    parentSyncId,
    scheduleType,
    scheduledDate,
    estimatedPomodoros: est,
    completedPomodoros: 0,
    isCompleted: false,
    completedAt: null,
    sortOrder: nextOrder,
    repeatRule,
    repeatInterval,
    repeatGenerated: false,
    workMinutes,
    refCode,
    createdAt: now,
    updatedAt: now,
    deletedAt: null
  };

  const db = await openDb();
  const tx = db.transaction('tasks', 'readwrite');
  const id = await reqToPromise(tx.objectStore('tasks').add(rec));
  await txDone(tx);
  notifyLocalMutation('task');
  return { ...rec, id };
}

async function spawnNextRoutineIfNeeded(taskId) {
  const task = await getTask(taskId);
  if (!task || task.repeatRule === 'none' || task.repeatGenerated) {
    return null;
  }

  const settings = await getSettings();
  const nextSched = computeNextSchedule(
    task.scheduleType,
    task.scheduledDate,
    task.repeatRule,
    task.repeatInterval,
    settings?.dayStartHour ?? 0
  );

  const created = await createTask({
    title: task.title,
    notes: '',
    categoryId: task.categoryId,
    scheduleType: nextSched.scheduleType,
    scheduledDate: nextSched.scheduledDate,
    estimatedPomodoros: task.estimatedPomodoros,
    repeatRule: task.repeatRule,
    repeatInterval: task.repeatInterval,
    workMinutes: task.workMinutes,
    refCode: task.refCode
  });

  const db = await openDb();
  const tx = db.transaction('tasks', 'readwrite');
  const store = tx.objectStore('tasks');
  const fresh = await reqToPromise(store.get(taskId));
  if (fresh) {
    fresh.repeatGenerated = true;
    store.put(fresh);
  }
  await txDone(tx);
  return created;
}

export async function updateTask(input) {
  const title = String(input.title || '').trim();
  if (!title) throw new Error('任務名稱不可空白');

  const existing = await getTask(input.id);
  if (!existing) throw new Error('找不到指定的任務');

  const allTasks = await getAllFromStore('tasks');
  const activeTasks = allTasks.filter((t) => !t.deletedAt);

  const requestedParentSyncId = input.parentSyncId !== undefined
    ? (input.parentSyncId || null)
    : (existing.parentSyncId || null);
  const parentCheck = checkParentAssignmentValid(existing.syncId, requestedParentSyncId, activeTasks);
  if (!parentCheck.valid) throw new Error(parentCheck.message);
  const parentSyncId = parentCheck.parentSyncId;

  const isCompleted = Boolean(input.isCompleted);
  if (isCompleted) {
    const guard = checkParentCompletionGuard(existing, activeTasks);
    if (guard.blocked) throw new Error(guard.message);
  }

  const now = formatDateTime();
  const { scheduleType, scheduledDate } = normalizeSchedule(input.scheduleType, input.scheduledDate);
  const normRepeat = parentSyncId
    ? { repeatRule: 'none', repeatInterval: 1 }
    : normalizeRepeat(
      input.repeatRule ?? existing.repeatRule,
      input.repeatInterval ?? existing.repeatInterval
    );
  const { repeatRule, repeatInterval } = normRepeat;
  const est = (input.estimatedPomodoros !== null && input.estimatedPomodoros !== undefined && Number(input.estimatedPomodoros) >= 0)
    ? Math.round(Number(input.estimatedPomodoros))
    : null;
  const maxWm = est === 0 ? 1440 : 180;
  const workMinutes = (input.workMinutes !== null && input.workMinutes !== undefined && Number(input.workMinutes) > 0)
    ? clamp(Math.round(Number(input.workMinutes)), 1, maxWm)
    : null;
  const refCode = normalizeRefCode(input.refCode);
  const completedAt = isCompleted ? (existing.completedAt || now) : null;

  const categoryId = input.categoryId ? Number(input.categoryId) : null;
  let categorySyncId = null;
  if (categoryId) {
    const cat = await getById('categories', categoryId);
    if (cat && !cat.deletedAt) categorySyncId = cat.syncId || null;
  }

  const updated = {
    ...existing,
    title,
    notes: typeof input.notes === 'string' ? input.notes : existing.notes,
    categoryId,
    categorySyncId,
    parentSyncId,
    scheduleType,
    scheduledDate,
    estimatedPomodoros: est,
    isCompleted,
    completedAt,
    repeatRule,
    repeatInterval,
    workMinutes,
    refCode,
    updatedAt: now
  };

  const db = await openDb();
  const tx = db.transaction('tasks', 'readwrite');
  tx.objectStore('tasks').put(updated);
  await txDone(tx);

  let spawned = null;
  let allDoneParentTitle = null;
  if (!existing.isCompleted && isCompleted) {
    spawned = await spawnNextRoutineIfNeeded(input.id);
    if (parentSyncId) {
      allDoneParentTitle = await checkAllSiblingsCompletedParentTitle(parentSyncId);
    }
  }
  notifyLocalMutation('task');
  const res = await getTask(input.id);
  if (res && spawned) res._spawnedTask = spawned;
  if (res && allDoneParentTitle) res._allSubtasksCompletedParentTitle = allDoneParentTitle;
  return res;
}

export async function rescheduleTask(id, scheduleType, scheduledDate) {
  const existing = await getTask(id);
  if (!existing) throw new Error('找不到指定的任務');

  const now = formatDateTime();
  const norm = normalizeSchedule(scheduleType, scheduledDate);
  const updated = {
    ...existing,
    scheduleType: norm.scheduleType,
    scheduledDate: norm.scheduledDate,
    updatedAt: now
  };

  const db = await openDb();
  const tx = db.transaction('tasks', 'readwrite');
  tx.objectStore('tasks').put(updated);
  await txDone(tx);
  notifyLocalMutation('task');
  return updated;
}

export async function toggleTaskCompleted(id) {
  const existing = await getTask(id);
  if (!existing) throw new Error('找不到指定的任務');

  const newDone = !existing.isCompleted;
  if (newDone) {
    const allTasks = await getAllFromStore('tasks');
    const guard = checkParentCompletionGuard(existing, allTasks.filter((t) => !t.deletedAt));
    if (guard.blocked) throw new Error(guard.message);
  }
  const now = formatDateTime();
  const updated = {
    ...existing,
    isCompleted: newDone,
    completedAt: newDone ? now : null,
    updatedAt: now
  };

  const db = await openDb();
  const tx = db.transaction('tasks', 'readwrite');
  tx.objectStore('tasks').put(updated);
  await txDone(tx);

  let spawned = null;
  let allDoneParentTitle = null;
  if (newDone) {
    spawned = await spawnNextRoutineIfNeeded(id);
    if (existing.parentSyncId) {
      allDoneParentTitle = await checkAllSiblingsCompletedParentTitle(existing.parentSyncId);
    }
  }
  notifyLocalMutation('task');
  const res = await getTask(id);
  if (res && spawned) res._spawnedTask = spawned;
  if (res && allDoneParentTitle) res._allSubtasksCompletedParentTitle = allDoneParentTitle;
  return res;
}

export async function markTaskCompleted(id, completedAt) {
  const existing = await getTask(id);
  if (!existing) return null;

  const allTasks = await getAllFromStore('tasks');
  const guard = checkParentCompletionGuard(existing, allTasks.filter((t) => !t.deletedAt));
  if (guard.blocked) {
    return { ...existing, _blockedByIncompleteChildren: true };
  }

  const ts = completedAt || formatDateTime();
  const updated = {
    ...existing,
    isCompleted: true,
    completedAt: existing.completedAt || ts,
    updatedAt: ts
  };

  const db = await openDb();
  const tx = db.transaction('tasks', 'readwrite');
  tx.objectStore('tasks').put(updated);
  await txDone(tx);

  const spawned = await spawnNextRoutineIfNeeded(id);
  const allDoneParentTitle = existing.parentSyncId
    ? await checkAllSiblingsCompletedParentTitle(existing.parentSyncId)
    : null;
  notifyLocalMutation('task');
  const res = await getTask(id);
  if (res && spawned) res._spawnedTask = spawned;
  if (res && allDoneParentTitle) res._allSubtasksCompletedParentTitle = allDoneParentTitle;
  return res;
}

export async function deleteTask(id) {
  const db = await openDb();
  const now = formatDateTime();
  const tx = db.transaction('tasks', 'readwrite');
  const store = tx.objectStore('tasks');
  const existing = await reqToPromise(store.get(id));
  let promotedChildrenCount = 0;
  if (existing && !existing.deletedAt) {
    existing.deletedAt = now;
    existing.updatedAt = now;
    store.put(existing);
    if (existing.syncId) {
      const allTasks = await reqToPromise(store.getAll());
      for (const child of allTasks) {
        if (!child.deletedAt && child.parentSyncId === existing.syncId) {
          child.parentSyncId = null;
          child.updatedAt = now;
          store.put(child);
          promotedChildrenCount += 1;
        }
      }
    }
  }
  await txDone(tx);
  notifyLocalMutation('task');
  return { promotedChildrenCount };
}

export async function findNextIncompleteTask(excludeId, scheduledDate, dayStartHour = 0) {
  const targetDate = scheduledDate || logicalTodayStr(dayStartHour);
  const [allTasks, cats] = await Promise.all([
    getAllFromStore('tasks'),
    listCategories()
  ]);
  const hiddenCatIds = new Set(cats.filter((c) => c.isHidden).map((c) => c.id));

  const candidates = allTasks
    .filter((t) =>
      !t.deletedAt &&
      !t.isCompleted &&
      t.id !== excludeId &&
      t.scheduleType === 'day' &&
      t.scheduledDate === targetDate &&
      (t.estimatedPomodoros === null || t.estimatedPomodoros === undefined || t.estimatedPomodoros > 0) &&
      (t.categoryId === null || !hiddenCatIds.has(t.categoryId))
    )
    .sort((a, b) => (a.sortOrder - b.sortOrder) || (a.id - b.id));

  return candidates[0] || null;
}

export async function reorderTasks(taskIds) {
  const db = await openDb();
  const now = formatDateTime();
  const tx = db.transaction('tasks', 'readwrite');
  const store = tx.objectStore('tasks');
  for (let i = 0; i < taskIds.length; i++) {
    const t = await reqToPromise(store.get(taskIds[i]));
    if (t && !t.deletedAt) {
      t.sortOrder = i + 1;
      t.updatedAt = now;
      store.put(t);
    }
  }
  await txDone(tx);
  notifyLocalMutation('reorder');
}

// ---------- Sessions ----------

export async function recordCompletedSession(taskId, phase, durationSeconds, startedAt, endedAt) {
  const now = endedAt || formatDateTime();
  let taskTitle = null;
  let taskSyncId = null;

  const db = await openDb();
  const tx = db.transaction(['tasks', 'sessions'], 'readwrite');
  const taskStore = tx.objectStore('tasks');
  const sessStore = tx.objectStore('sessions');

  let updatedTask = null;
  if (taskId !== null && taskId !== undefined) {
    const t = await reqToPromise(taskStore.get(taskId));
    if (t && !t.deletedAt) {
      taskTitle = t.title;
      taskSyncId = t.syncId || null;
      if (phase === 'work') {
        t.completedPomodoros = (t.completedPomodoros || 0) + 1;
        t.updatedAt = now;
        taskStore.put(t);
      }
      updatedTask = { ...t };
    }
  }

  const sessRec = {
    syncId: generateSyncId(),
    taskId: taskId ?? null,
    taskSyncId,
    taskTitle,
    phase,
    durationSeconds: Math.max(0, Math.round(Number(durationSeconds) || 0)),
    startedAt: startedAt || now,
    endedAt: now,
    focusQuality: null,
    updatedAt: now,
    deletedAt: null
  };
  const sessionId = await reqToPromise(sessStore.add(sessRec));
  await txDone(tx);
  notifyLocalMutation('session');

  return { updatedTask, sessionId };
}

export async function updateSessionFocusQuality(sessionId, quality) {
  const valid = ['distracted', 'normal', 'flow'];
  let norm = null;
  if (quality === null || quality === undefined || quality === '') {
    norm = null;
  } else if (valid.includes(quality)) {
    norm = quality;
  } else {
    throw new Error('不支援的專注品質狀態');
  }

  const db = await openDb();
  const tx = db.transaction('sessions', 'readwrite');
  const store = tx.objectStore('sessions');
  const existing = await reqToPromise(store.get(sessionId));
  if (!existing || existing.deletedAt) {
    throw new Error('找不到指定的專注紀錄');
  }
  existing.focusQuality = norm;
  existing.updatedAt = formatDateTime();
  store.put(existing);
  await txDone(tx);
  notifyLocalMutation('session');
  return existing;
}

export async function addManualSession(taskId, durationMinutes, logDate = null) {
  const mins = Math.round(Number(durationMinutes));
  if (!mins || mins < 1 || mins > 1440) {
    throw new Error('補記耗時須介於 1～1440 分鐘');
  }
  const task = await getTask(taskId);
  if (!task) throw new Error('找不到指定的任務');

  const now = new Date();
  const isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.trim());
  let dateStr = null;
  if (isYmd(logDate)) {
    dateStr = logDate.trim();
  } else if ((task.scheduleType === 'daily' || !task.scheduleType) && isYmd(task.scheduledDate)) {
    dateStr = task.scheduledDate.trim();
  } else {
    dateStr = formatYmd(now);
  }
  const sessionTs = `${dateStr} 12:00:00`;
  const nowTs = formatDateTime(now);
  const durationSeconds = mins * 60;

  const rec = {
    syncId: generateSyncId(),
    taskId,
    taskSyncId: task.syncId || null,
    taskTitle: task.title,
    phase: 'manual',
    durationSeconds,
    startedAt: sessionTs,
    endedAt: sessionTs,
    focusQuality: null,
    updatedAt: nowTs,
    deletedAt: null
  };

  const db = await openDb();
  const tx = db.transaction('sessions', 'readwrite');
  const id = await reqToPromise(tx.objectStore('sessions').add(rec));
  await txDone(tx);
  notifyLocalMutation('session');
  return { ...rec, id };
}

export async function deleteManualSession(sessionId) {
  const db = await openDb();
  const now = formatDateTime();
  const tx = db.transaction('sessions', 'readwrite');
  const store = tx.objectStore('sessions');
  const existing = await reqToPromise(store.get(sessionId));
  if (existing && !existing.deletedAt && existing.phase === 'manual') {
    existing.deletedAt = now;
    existing.updatedAt = now;
    store.put(existing);
  }
  await txDone(tx);
  notifyLocalMutation('session');
}

export async function listSessionsForTask(taskId, dayStartHour = 0) {
  const all = await getAllFromStore('sessions');
  const taskSessions = all.filter((s) => !s.deletedAt && s.taskId === taskId);

  const visibleSessions = taskSessions
    .filter((s) => s.phase === 'work' || s.phase === 'work_partial' || s.phase === 'manual')
    .sort((a, b) => (b.endedAt.localeCompare(a.endedAt)) || (b.id - a.id))
    .slice(0, 100);

  let workSecs = 0;
  let breakSecs = 0;
  let manualSecs = 0;
  const activeDaysSet = new Set();
  for (const s of taskSessions) {
    if (s.phase === 'work' || s.phase === 'work_partial') {
      workSecs += s.durationSeconds || 0;
      const ld = logicalDateOfTimestamp(s.endedAt || s.startedAt, dayStartHour);
      if (ld) activeDaysSet.add(ld);
    } else if (
      s.phase === 'shortBreak' ||
      s.phase === 'longBreak' ||
      s.phase === 'short_break' ||
      s.phase === 'long_break'
    ) {
      breakSecs += s.durationSeconds || 0;
    } else if (s.phase === 'manual') {
      manualSecs += s.durationSeconds || 0;
      const ld = logicalDateOfTimestamp(s.endedAt || s.startedAt, dayStartHour);
      if (ld) activeDaysSet.add(ld);
    }
  }

  return {
    sessions: visibleSessions,
    focusMinutes: Math.floor((workSecs + 30) / 60),
    breakMinutes: Math.floor((breakSecs + 30) / 60),
    manualMinutes: Math.floor((manualSecs + 30) / 60),
    activeDaysCount: activeDaysSet.size
  };
}

// ---------- Range Query & Stats ----------

function matchesRange(t, range, start, end, monthKey, yearKey, monthWeekMin) {
  const st = t.scheduleType || (t.scheduledDate ? 'day' : 'none');
  const sd = t.scheduledDate;
  if (range === 'daily') {
    return st === 'day' && sd === start;
  }
  if (range === 'weekly') {
    return (
      (st === 'day' && sd && sd >= start && sd <= end) ||
      (st === 'week' && sd === start)
    );
  }
  if (range === 'monthly') {
    return (
      (st === 'day' && sd && sd >= start && sd <= end) ||
      (st === 'week' && sd && sd >= monthWeekMin && sd <= end) ||
      (st === 'month' && sd === monthKey)
    );
  }
  if (range === 'yearly') {
    return (
      (st === 'day' || st === 'week' || st === 'month' || st === 'year') &&
      Boolean(sd && sd.startsWith(yearKey))
    );
  }
  return true; // 'all'
}

function matchesCommonFilters(t, hiddenCatIds, categoryFilterSet, kwTokens, selectedTagKeysLower = null, searchMode = 'or') {
  if (t.deletedAt) return false;
  if (t.categoryId !== null && hiddenCatIds.has(t.categoryId)) return false;

  if (categoryFilterSet && categoryFilterSet.size > 0) {
    const taskCatKey = t.categoryId === null || t.categoryId === undefined ? -1 : t.categoryId;
    if (!categoryFilterSet.has(taskCatKey)) return false;
  }

  const hasTags = Boolean(selectedTagKeysLower && selectedTagKeysLower.size > 0);
  const hasTokens = Boolean(kwTokens && kwTokens.length > 0);

  if (hasTags || hasTokens) {
    const ref = (t.refCode || '').trim();
    let taskTagSet = null;
    if (hasTags && ref && ref.includes('#')) {
      taskTagSet = new Set();
      for (const m of ref.matchAll(/#([^\s,，、;；#]+)/g)) {
        const k = (m[1] || '').trim().toLowerCase();
        if (k) taskTagSet.add(k);
      }
    }
    const titleL = hasTokens ? (t.title || '').toLowerCase() : '';
    const notesL = hasTokens ? (t.notes || '').toLowerCase() : '';
    const refL = hasTokens ? ref.toLowerCase() : '';

    if (searchMode === 'and') {
      if (hasTags) {
        if (!taskTagSet) return false;
        for (const reqTag of selectedTagKeysLower) {
          if (!taskTagSet.has(reqTag)) return false;
        }
      }
      if (hasTokens) {
        for (const tok of kwTokens) {
          if (!titleL.includes(tok) && !notesL.includes(tok) && !refL.includes(tok)) return false;
        }
      }
    } else {
      // OR mode (default): matches if ANY selected tag OR ANY keyword token matches
      let hit = false;
      if (hasTags && taskTagSet) {
        for (const reqTag of selectedTagKeysLower) {
          if (taskTagSet.has(reqTag)) {
            hit = true;
            break;
          }
        }
      }
      if (!hit && hasTokens) {
        for (const tok of kwTokens) {
          if (titleL.includes(tok) || notesL.includes(tok) || refL.includes(tok)) {
            hit = true;
            break;
          }
        }
      }
      if (!hit) return false;
    }
  }

  return true;
}

function computeRangeCount(baseTasks, range, start, end, monthKey, yearKey, monthWeekMin, defaultWm) {
  let completed = 0;
  let total = 0;
  let estimatedPomodoros = 0;
  let estimatedFocusMinutes = 0;
  let estimatedOtherMinutes = 0;

  for (const t of baseTasks) {
    if (!matchesRange(t, range, start, end, monthKey, yearKey, monthWeekMin)) continue;
    total += 1;
    if (t.isCompleted) completed += 1;
    const est = t.estimatedPomodoros ?? 0;
    estimatedPomodoros += est;
    if (est > 0) {
      estimatedFocusMinutes += est * (t.workMinutes || defaultWm);
    } else if (t.estimatedPomodoros === 0) {
      estimatedOtherMinutes += t.workMinutes || 0;
    }
  }

  return {
    completed,
    total,
    estimatedPomodoros,
    estimatedFocusMinutes,
    estimatedOtherMinutes
  };
}

function matchesCustomDateRange(t, fromYmd, toYmd) {
  const st = t.scheduleType || (t.scheduledDate ? 'day' : 'none');
  const sd = t.scheduledDate;
  if (!sd || st === 'none') return false;
  let tStart = null;
  let tEnd = null;
  if (st === 'day') {
    if (!parseYmd(sd)) return false;
    tStart = sd;
    tEnd = sd;
  } else if (st === 'week') {
    const mon = parseYmd(sd);
    if (!mon) return false;
    tStart = sd;
    tEnd = formatYmd(addDays(mon, 6));
  } else if (st === 'month') {
    const m = /^(\d{4})-(\d{2})$/.exec(String(sd).trim());
    if (!m) return false;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    tStart = `${m[1]}-${m[2]}-01`;
    tEnd = formatYmd(new Date(y, mo, 0));
  } else if (st === 'year') {
    const m = /^(\d{4})$/.exec(String(sd).trim());
    if (!m) return false;
    tStart = `${m[1]}-01-01`;
    tEnd = `${m[1]}-12-31`;
  } else {
    return false;
  }
  if (fromYmd && tEnd < fromYmd) return false;
  if (toYmd && tStart > toYmd) return false;
  return true;
}

export async function queryTasks(q, defaultWorkMinutes = 25, dayStartHour = 0) {
  const defaultWm = clamp(Math.round(Number(defaultWorkMinutes) || 25), 1, 180);
  const rolloverH = clamp(Math.round(Number(dayStartHour) || 0), 0, 6);
  const todayStr = logicalTodayStr(rolloverH);
  const anchor = parseYmd(q.anchorDate) || parseYmd(todayStr);

  let customFrom = q.dateFrom && parseYmd(q.dateFrom) ? String(q.dateFrom).trim() : null;
  let customTo = q.dateTo && parseYmd(q.dateTo) ? String(q.dateTo).trim() : null;
  if (customFrom && customTo && customFrom > customTo) {
    const tmp = customFrom;
    customFrom = customTo;
    customTo = tmp;
  }
  const isCustomDateRange = Boolean(customFrom || customTo);

  const dailyD = formatYmd(anchor);
  const weekMon = mondayOfDate(anchor);
  const weekStart = formatYmd(weekMon);
  const weekEnd = formatYmd(addDays(weekMon, 6));

  const monthFirst = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const nextMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1);
  const monthKey = `${String(anchor.getFullYear()).padStart(4, '0')}-${String(anchor.getMonth() + 1).padStart(2, '0')}`;
  const monthStart = formatYmd(monthFirst);
  const monthEnd = formatYmd(addDays(nextMonth, -1));
  const monthWeekMin = formatYmd(addDays(monthFirst, -6));

  const yearKey = String(anchor.getFullYear()).padStart(4, '0');
  const yearStart = `${yearKey}-01-01`;
  const yearEnd = `${yearKey}-12-31`;

  let rangeStart = null;
  let rangeEnd = null;
  if (isCustomDateRange) {
    rangeStart = customFrom;
    rangeEnd = customTo;
  } else if (q.range === 'daily') {
    rangeStart = dailyD;
    rangeEnd = dailyD;
  } else if (q.range === 'weekly') {
    rangeStart = weekStart;
    rangeEnd = weekEnd;
  } else if (q.range === 'monthly') {
    rangeStart = monthStart;
    rangeEnd = monthEnd;
  } else if (q.range === 'yearly') {
    rangeStart = yearStart;
    rangeEnd = yearEnd;
  }

  const [allTasksRaw, allCats, allSessionsRaw] = await Promise.all([
    getAllFromStore('tasks'),
    listCategories(),
    getAllFromStore('sessions')
  ]);

  const hiddenSyncIds = new Set(allCats.filter((c) => c.isHidden && c.syncId).map((c) => c.syncId));
  const hiddenCatIds = new Set(
    allCats
      .filter((c) => c.isHidden || (c.parentSyncId && hiddenSyncIds.has(c.parentSyncId)))
      .map((c) => c.id)
  );
  // Support multi-category selection (q.categoryIds array, fallback to legacy q.categoryId)
  // When filtering by a parent category, automatically include its child categories
  let categoryFilterSet = null;
  const rawCatIds = Array.isArray(q.categoryIds)
    ? q.categoryIds
    : (q.categoryId !== null && q.categoryId !== undefined ? [q.categoryId] : []);
  if (rawCatIds.length > 0) {
    categoryFilterSet = new Set();
    for (const cid of rawCatIds) {
      if (cid === -1) {
        categoryFilterSet.add(-1);
      } else if (cid > 0) {
        categoryFilterSet.add(cid);
        const selectedCat = allCats.find((c) => c.id === cid);
        if (selectedCat && !selectedCat.parentSyncId && selectedCat.syncId) {
          for (const c of allCats) {
            if (c.parentSyncId === selectedCat.syncId) categoryFilterSet.add(c.id);
          }
        }
      }
    }
  }
  const selectedTagKeysLower = Array.isArray(q.tags) && q.tags.length > 0
    ? new Set(q.tags.map((tg) => String(tg).replace(/^#+/, '').trim().toLowerCase()).filter(Boolean))
    : null;
  const kwTokens = (q.search || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const searchMode = q.searchMode === 'and' ? 'and' : 'or';
  const baseTasks = allTasksRaw.filter((t) =>
    matchesCommonFilters(t, hiddenCatIds, categoryFilterSet, kwTokens, selectedTagKeysLower, searchMode)
  );

  const rangeCounts = {
    daily: computeRangeCount(baseTasks, 'daily', dailyD, dailyD, monthKey, yearKey, monthWeekMin, defaultWm),
    weekly: computeRangeCount(baseTasks, 'weekly', weekStart, weekEnd, monthKey, yearKey, monthWeekMin, defaultWm),
    monthly: computeRangeCount(baseTasks, 'monthly', monthStart, monthEnd, monthKey, yearKey, monthWeekMin, defaultWm),
    yearly: computeRangeCount(baseTasks, 'yearly', yearStart, yearEnd, monthKey, yearKey, monthWeekMin, defaultWm),
    all: computeRangeCount(baseTasks, 'all', '', '', monthKey, yearKey, monthWeekMin, defaultWm)
  };

  let tasks = baseTasks.filter((t) => {
    if (isCustomDateRange) {
      if (!matchesCustomDateRange(t, customFrom, customTo)) return false;
    } else if (!matchesRange(t, q.range, rangeStart || '', rangeEnd || '', monthKey, yearKey, monthWeekMin)) {
      return false;
    }
    if (q.status === 'active' && t.isCompleted) return false;
    if (q.status === 'completed' && !t.isCompleted) return false;
    return true;
  });

  // Sort: incomplete first, scheduledDate asc (nulls last), sortOrder asc, id asc
  tasks.sort((a, b) => {
    if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
    if (a.scheduledDate && b.scheduledDate) {
      const cmp = a.scheduledDate.localeCompare(b.scheduledDate);
      if (cmp !== 0) return cmp;
    } else if (a.scheduledDate && !b.scheduledDate) {
      return -1;
    } else if (!a.scheduledDate && b.scheduledDate) {
      return 1;
    }
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.id - b.id;
  });

  // Overdue tasks only in daily view when viewing logical today
  let overdueTasks = [];
  if (!isCustomDateRange && q.range === 'daily' && rangeStart === todayStr) {
    overdueTasks = baseTasks
      .filter((t) => !t.isCompleted && t.scheduleType === 'day' && t.scheduledDate && t.scheduledDate < todayStr)
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || (b.id - a.id));
  }

  // Unassigned weekly/monthly counts in daily view (dedup child tasks whose parent is also pending in same bucket)
  let weekUnassignedCount = 0;
  let monthUnassignedCount = 0;
  if (!isCustomDateRange && q.range === 'daily') {
    const pendingWeekParentSyncs = new Set();
    const pendingMonthParentSyncs = new Set();
    for (const t of baseTasks) {
      if (t.isCompleted || t.parentSyncId || !t.syncId) continue;
      if (t.scheduleType === 'week' && t.scheduledDate === weekStart) {
        pendingWeekParentSyncs.add(t.syncId);
      } else if (
        (t.scheduleType === 'month' && t.scheduledDate === monthKey) ||
        (t.scheduleType === 'week' && t.scheduledDate && t.scheduledDate >= monthWeekMin && t.scheduledDate <= monthEnd && t.scheduledDate !== weekStart)
      ) {
        pendingMonthParentSyncs.add(t.syncId);
      }
    }
    for (const t of baseTasks) {
      if (t.isCompleted) continue;
      if (t.scheduleType === 'week' && t.scheduledDate === weekStart) {
        if (t.parentSyncId && pendingWeekParentSyncs.has(t.parentSyncId)) continue;
        weekUnassignedCount += 1;
      } else if (
        (t.scheduleType === 'month' && t.scheduledDate === monthKey) ||
        (t.scheduleType === 'week' && t.scheduledDate && t.scheduledDate >= monthWeekMin && t.scheduledDate <= monthEnd && t.scheduledDate !== weekStart)
      ) {
        if (t.parentSyncId && pendingMonthParentSyncs.has(t.parentSyncId)) continue;
        monthUnassignedCount += 1;
      }
    }
  }

  // Yearly 12-month summaries
  const monthSummaries = [];
  if (!isCustomDateRange && q.range === 'yearly') {
    for (let m = 1; m <= 12; m++) {
      const prefix = `${yearKey}-${String(m).padStart(2, '0')}`;
      let totalTasks = 0;
      let completedTasks = 0;
      let totalPomodoros = 0;
      for (const t of tasks) {
        if (t.scheduledDate && t.scheduledDate.startsWith(prefix)) {
          totalTasks += 1;
          if (t.isCompleted) completedTasks += 1;
          totalPomodoros += t.completedPomodoros || 0;
        }
      }
      monthSummaries.push({ month: m, totalTasks, completedTasks, totalPomodoros });
    }
  }

  // Session stats by actual endedAt
  let totalPomodorosInRange = 0;
  let totalWorkSecs = 0;
  let totalManualSecs = 0;
  let totalBreakSecs = 0;

  const hStr = String(rolloverH).padStart(2, '0');
  const startTs = rangeStart ? `${rangeStart} ${hStr}:00:00` : null;
  let endTs = null;
  if (rangeEnd) {
    const endDateObj = parseYmd(rangeEnd);
    const endNextStr = endDateObj ? formatYmd(addDays(endDateObj, 1)) : rangeEnd;
    endTs = `${endNextStr} ${hStr}:00:00`;
  }

  for (const s of allSessionsRaw) {
    if (s.deletedAt) continue;
    if (startTs && (!s.endedAt || s.endedAt < startTs)) continue;
    if (endTs && (!s.endedAt || s.endedAt >= endTs)) continue;
    if (s.phase === 'work') {
      totalPomodorosInRange += 1;
      totalWorkSecs += s.durationSeconds || 0;
    } else if (s.phase === 'work_partial') {
      totalWorkSecs += s.durationSeconds || 0;
    } else if (s.phase === 'manual') {
      totalManualSecs += s.durationSeconds || 0;
    } else if (
      s.phase === 'shortBreak' ||
      s.phase === 'longBreak' ||
      s.phase === 'short_break' ||
      s.phase === 'long_break'
    ) {
      totalBreakSecs += s.durationSeconds || 0;
    }
  }

  let workedOtherTasks = [];
  if (!isCustomDateRange && q.range === 'daily') {
    const tasksIdSet = new Set(tasks.map((t) => t.id));
    const baseTaskById = new Map();
    const baseTaskBySyncId = new Map();
    for (const t of baseTasks) {
      if (t.id != null) baseTaskById.set(t.id, t);
      if (t.syncId) baseTaskBySyncId.set(t.syncId, t);
    }

    const earliestDayByTaskId = new Map();
    const dayWorkByTaskId = new Map();
    for (const s of allSessionsRaw) {
      if (s.deletedAt) continue;
      if (s.phase !== 'work' && s.phase !== 'work_partial' && s.phase !== 'manual') continue;
      const t = (s.taskId != null && baseTaskById.get(s.taskId))
        || (s.taskSyncId && baseTaskBySyncId.get(s.taskSyncId))
        || null;
      if (!t) continue;
      const ld = logicalDateOfTimestamp(s.endedAt || s.startedAt, rolloverH);
      if (ld) {
        const prevMin = earliestDayByTaskId.get(t.id);
        if (!prevMin || ld < prevMin) earliestDayByTaskId.set(t.id, ld);
      }
      if (startTs && (!s.endedAt || s.endedAt < startTs)) continue;
      if (endTs && (!s.endedAt || s.endedAt >= endTs)) continue;
      if (tasksIdSet.has(t.id)) continue;
      if (q.status === 'active' && t.isCompleted) continue;
      if (q.status === 'completed' && !t.isCompleted) continue;

      let acc = dayWorkByTaskId.get(t.id);
      if (!acc) {
        acc = { task: t, dayPomodoros: 0, daySecs: 0, lastEndedAt: '' };
        dayWorkByTaskId.set(t.id, acc);
      }
      if (s.phase === 'work') acc.dayPomodoros += 1;
      acc.daySecs += Math.max(0, Number(s.durationSeconds) || 0);
      if (s.endedAt && s.endedAt > acc.lastEndedAt) acc.lastEndedAt = s.endedAt;
    }

    workedOtherTasks = [...dayWorkByTaskId.values()]
      .sort((a, b) => (b.lastEndedAt.localeCompare(a.lastEndedAt)) || (b.task.id - a.task.id))
      .map((acc) => ({
        ...acc.task,
        _dayWorkInfo: {
          dayPomodoros: acc.dayPomodoros,
          dayMinutes: Math.max(1, Math.round(acc.daySecs / 60)),
          isFirstDay: earliestDayByTaskId.get(acc.task.id) === dailyD
        }
      }));
  }

  // Build family lookup metadata (zero impact on KPI / session totals)
  const activeVisibleTasks = allTasksRaw.filter(
    (t) => !t.deletedAt && !(t.categoryId != null && hiddenCatIds.has(t.categoryId))
  );
  const activeVisibleBySyncId = new Map();
  const childrenByParentSyncId = new Map();
  for (const t of activeVisibleTasks) {
    if (t.syncId) activeVisibleBySyncId.set(t.syncId, t);
    if (t.parentSyncId) {
      if (!childrenByParentSyncId.has(t.parentSyncId)) {
        childrenByParentSyncId.set(t.parentSyncId, []);
      }
      childrenByParentSyncId.get(t.parentSyncId).push(t);
    }
  }
  const familyParentsBySyncId = {};
  const familyChildrenByParentSyncId = {};
  const relevantParentSyncIds = new Set();
  for (const list of [tasks, overdueTasks, workedOtherTasks]) {
    for (const t of list) {
      if (t.parentSyncId) relevantParentSyncIds.add(t.parentSyncId);
      if (t.syncId && childrenByParentSyncId.has(t.syncId)) relevantParentSyncIds.add(t.syncId);
    }
  }
  for (const psid of relevantParentSyncIds) {
    const parent = activeVisibleBySyncId.get(psid);
    if (parent) {
      familyParentsBySyncId[psid] = parent;
    }
    const kids = childrenByParentSyncId.get(psid);
    if (kids && kids.length > 0) {
      familyChildrenByParentSyncId[psid] = sortTasksCanonical([...kids]);
    }
  }

  return {
    isCustomDateRange,
    rangeStart,
    rangeEnd,
    tasks,
    workedOtherTasks,
    overdueTasks,
    familyParentsBySyncId,
    familyChildrenByParentSyncId,
    monthSummaries,
    rangeCounts,
    totalPomodorosInRange,
    totalFocusMinutesInRange: Math.floor(totalWorkSecs / 60),
    totalManualMinutesInRange: Math.floor((totalManualSecs + 30) / 60),
    totalBreakMinutesInRange: Math.floor(totalBreakSecs / 60),
    totalFocusSecondsInRange: totalWorkSecs,
    totalManualSecondsInRange: totalManualSecs,
    totalBreakSecondsInRange: totalBreakSecs,
    weekUnassignedCount,
    monthUnassignedCount
  };
}

// ---------- Export (Desktop v1.1.0 Compatible) ----------

export async function buildExportBundle() {
  const [cats, allTasks, allSessions, ledgerCats, allLedgerEntries] = await Promise.all([
    listCategories(),
    getAllFromStore('tasks'),
    getAllFromStore('sessions'),
    listLedgerCategories(),
    getAllFromStore('ledger_entries')
  ]);

  const catIdBySyncId = new Map(cats.map((c) => [c.syncId, c.id]));
  const categories = cats.map((c) => ({
    id: c.id,
    syncId: c.syncId,
    name: c.name,
    color: c.color,
    sortOrder: c.sortOrder,
    isHidden: Boolean(c.isHidden),
    parentSyncId: c.parentSyncId || null,
    parentId: c.parentSyncId ? (catIdBySyncId.get(c.parentSyncId) ?? null) : null
  }));

  const activeTasksForExport = allTasks
    .filter((t) => !t.deletedAt)
    .sort((a, b) => a.id - b.id);
  const taskIdBySyncId = new Map(activeTasksForExport.map((t) => [t.syncId, t.id]));
  const tasks = activeTasksForExport.map((t) => ({
    id: t.id,
    syncId: t.syncId,
    title: t.title,
    notes: t.notes || '',
    categoryId: t.categoryId ?? null,
    parentSyncId: t.parentSyncId || null,
    parentId: t.parentSyncId ? (taskIdBySyncId.get(t.parentSyncId) ?? null) : null,
    scheduleType: t.scheduleType || (t.scheduledDate ? 'day' : 'none'),
    scheduledDate: t.scheduledDate ?? null,
    estimatedPomodoros: t.estimatedPomodoros ?? null,
    completedPomodoros: t.completedPomodoros || 0,
    isCompleted: Boolean(t.isCompleted),
    completedAt: t.completedAt ?? null,
    sortOrder: t.sortOrder || 0,
    repeatRule: t.repeatRule || 'none',
    repeatInterval: t.repeatInterval || 1,
    workMinutes: t.workMinutes ?? null,
    refCode: t.refCode ?? null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt
  }));

  const sessions = allSessions
    .filter((s) => !s.deletedAt)
    .sort((a, b) => b.endedAt.localeCompare(a.endedAt))
    .map((s) => ({
      id: s.id,
      taskId: s.taskId ?? null,
      taskTitle: s.taskTitle ?? null,
      phase: s.phase,
      durationSeconds: s.durationSeconds || 0,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      focusQuality: s.focusQuality ?? null
    }));

  const lCatIdBySyncId = new Map(ledgerCats.map((c) => [c.syncId, c.id]));
  const ledgerCategories = ledgerCats.map((c) => ({
    id: c.id,
    syncId: c.syncId,
    name: c.name,
    kind: c.kind === 'income' ? 'income' : 'expense',
    color: c.color,
    sortOrder: c.sortOrder || 0,
    isHidden: Boolean(c.isHidden),
    parentSyncId: c.parentSyncId || null,
    parentId: c.parentSyncId ? (lCatIdBySyncId.get(c.parentSyncId) ?? null) : null
  }));

  const ledgerEntries = allLedgerEntries
    .filter((e) => !e.deletedAt)
    .sort((a, b) => a.id - b.id)
    .map((e) => ({
      id: e.id,
      syncId: e.syncId,
      entryType: e.entryType === 'income' ? 'income' : 'expense',
      status: e.status === 'planned' ? 'planned' : 'actual',
      amount: Number(e.amount) || 0,
      currency: e.currency || 'NTD',
      entryDate: e.entryDate,
      categoryId: e.categoryId ?? null,
      categorySyncId: e.categorySyncId || null,
      refCode: e.refCode ?? null,
      notes: e.notes || '',
      sortOrder: e.sortOrder || 0,
      repeatRule: e.repeatRule || 'none',
      repeatInterval: e.repeatInterval || 1,
      repeatMaxCount: e.repeatMaxCount ?? null,
      repeatCurrentIndex: e.repeatCurrentIndex ?? null,
      repeatSeriesId: e.repeatSeriesId || null,
      repeatGenerated: Boolean(e.repeatGenerated),
      remindDaysBefore: e.remindDaysBefore ?? null,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt
    }));

  return {
    exportedAt: formatDateTime(),
    version: '1.1.0',
    categories,
    tasks,
    sessions,
    ledgerCategories,
    ledgerEntries
  };
}

function csvEscape(field) {
  const str = String(field ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function buildCsvExport() {
  const bundle = await buildExportBundle();
  const catMap = new Map(bundle.categories.map((c) => [c.id, c.name]));
  const focusSecsMap = new Map();
  const breakSecsMap = new Map();
  const manualSecsMap = new Map();

  for (const s of bundle.sessions) {
    if (s.taskId == null) continue;
    if (s.phase === 'work' || s.phase === 'work_partial') {
      focusSecsMap.set(s.taskId, (focusSecsMap.get(s.taskId) || 0) + (s.durationSeconds || 0));
    } else if (
      s.phase === 'shortBreak' ||
      s.phase === 'longBreak' ||
      s.phase === 'short_break' ||
      s.phase === 'long_break'
    ) {
      breakSecsMap.set(s.taskId, (breakSecsMap.get(s.taskId) || 0) + (s.durationSeconds || 0));
    } else if (s.phase === 'manual') {
      manualSecsMap.set(s.taskId, (manualSecsMap.get(s.taskId) || 0) + (s.durationSeconds || 0));
    }
  }

  const parentTitleBySyncId = new Map(bundle.tasks.map((t) => [t.syncId, t.title]));
  const parentTitleById = new Map(bundle.tasks.map((t) => [t.id, t.title]));

  let out = '\uFEFF';
  out += 'ID,任務名稱,所屬母任務,分類,編號/單號,排定日期,狀態,已完成番茄數,預估番茄數,專注總時長(分鐘),休息總時長(分鐘),補記耗時(分鐘),建立時間,完成時間,備註\r\n';

  for (const t of bundle.tasks) {
    const parentTitle = (t.parentSyncId && parentTitleBySyncId.get(t.parentSyncId))
      || (t.parentId != null && parentTitleById.get(t.parentId))
      || '';
    const catName = (t.categoryId != null && catMap.get(t.categoryId)) || '未分類';
    const refCode = t.refCode || '';
    const status = t.isCompleted ? '已完成' : '進行中';
    const est = t.estimatedPomodoros !== null && t.estimatedPomodoros !== undefined ? String(t.estimatedPomodoros) : '';
    const focusMins = Math.floor(((focusSecsMap.get(t.id) || 0) + 30) / 60);
    const breakMins = Math.floor(((breakSecsMap.get(t.id) || 0) + 30) / 60);
    const manualMins = Math.floor(((manualSecsMap.get(t.id) || 0) + 30) / 60);

    let sched = '未排期';
    if (t.scheduledDate) {
      if (t.scheduleType === 'week') sched = `${t.scheduledDate} (週)`;
      else if (t.scheduleType === 'month') sched = `${t.scheduledDate} (月)`;
      else if (t.scheduleType === 'year') sched = `${t.scheduledDate} (年)`;
      else if (t.scheduleType === 'day') sched = t.scheduledDate;
    }

    const row = [
      String(t.id),
      csvEscape(t.title),
      csvEscape(parentTitle),
      csvEscape(catName),
      csvEscape(refCode),
      csvEscape(sched),
      csvEscape(status),
      String(t.completedPomodoros || 0),
      est,
      String(focusMins),
      String(breakMins),
      String(manualMins),
      csvEscape(t.createdAt || ''),
      csvEscape(t.completedAt || ''),
      csvEscape(t.notes || '')
    ].join(',');
    out += row + '\r\n';
  }
  return out;
}

// ---------- Import (Desktop v1.1.0 Compatible) ----------

export async function importBundle(bundle, mode = 'merge', opts = {}) {
  if (mode !== 'merge' && mode !== 'overwrite') {
    throw new Error('不支援的匯入模式');
  }
  if (!bundle || typeof bundle !== 'object') {
    throw new Error('無效的 JSON 備份格式');
  }
  const refreshTimestamps = Boolean(opts && opts.refreshTimestamps);

  const inCats = Array.isArray(bundle.categories) ? bundle.categories : [];
  const inTasks = Array.isArray(bundle.tasks) ? bundle.tasks : [];
  const inSessions = Array.isArray(bundle.sessions) ? bundle.sessions : [];
  const inLedgerCats = Array.isArray(bundle.ledgerCategories) ? bundle.ledgerCategories : [];
  const inLedgerEntries = Array.isArray(bundle.ledgerEntries) ? bundle.ledgerEntries : [];

  const db = await openDb();
  const tx = db.transaction(['categories', 'tasks', 'sessions', 'ledger_categories', 'ledger_entries'], 'readwrite');
  const catStore = tx.objectStore('categories');
  const taskStore = tx.objectStore('tasks');
  const sessStore = tx.objectStore('sessions');
  const ledgerCatStore = tx.objectStore('ledger_categories');
  const ledgerEntryStore = tx.objectStore('ledger_entries');

  if (mode === 'overwrite') {
    await reqToPromise(sessStore.clear());
    await reqToPromise(taskStore.clear());
    await reqToPromise(catStore.clear());
    if (Array.isArray(bundle.ledgerCategories) || Array.isArray(bundle.ledgerEntries)) {
      await reqToPromise(ledgerEntryStore.clear());
      await reqToPromise(ledgerCatStore.clear());
    }
  }

  const existingCats = mode === 'merge' ? (await reqToPromise(catStore.getAll())).filter((c) => !c.deletedAt) : [];
  const existingTasks = mode === 'merge' ? (await reqToPromise(taskStore.getAll())).filter((t) => !t.deletedAt) : [];
  const existingSessions = mode === 'merge' ? (await reqToPromise(sessStore.getAll())).filter((s) => !s.deletedAt) : [];

  const catNameMap = new Map(existingCats.map((c) => [c.name.trim(), c]));
  const taskSigMap = new Map(
    existingTasks.map((t) => [`${t.title}\u0000${t.scheduledDate || ''}\u0000${t.createdAt || ''}`, t])
  );
  const sessSigSet = new Set(
    existingSessions.map((s) => `${s.startedAt}\u0000${s.endedAt}\u0000${s.phase}`)
  );

  const catIdMap = new Map(); // oldId -> { id, syncId }
  const taskIdMap = new Map(); // oldId -> { id, syncId }

  let categoriesAdded = 0;
  let tasksAdded = 0;
  let sessionsAdded = 0;
  const now = formatDateTime();

  // 1. Categories (two-pass so parentSyncId / parentId maps cleanly)
  const importedCatEntries = [];
  for (const c of inCats) {
    const cleanName = String(c.name || '').trim();
    if (!cleanName) continue;
    const found = catNameMap.get(cleanName);
    if (found) {
      catIdMap.set(c.id, { id: found.id, syncId: found.syncId });
      importedCatEntries.push({ raw: c, stored: found, isNew: false });
    } else {
      const rec = {
        syncId: c.syncId || generateSyncId(),
        name: cleanName,
        color: c.color || '#4a89dc',
        sortOrder: Number(c.sortOrder) || 0,
        isHidden: Boolean(c.isHidden),
        parentSyncId: null,
        updatedAt: refreshTimestamps ? now : (c.updatedAt || now),
        deletedAt: null
      };
      const newId = await reqToPromise(catStore.add(rec));
      const full = { ...rec, id: newId };
      catNameMap.set(cleanName, full);
      catIdMap.set(c.id, { id: newId, syncId: rec.syncId });
      importedCatEntries.push({ raw: c, stored: full, isNew: true });
      categoriesAdded += 1;
    }
  }

  // Pass 2: link parentSyncId safely (max 2 levels)
  const importedSyncSet = new Map();
  for (const e of importedCatEntries) {
    if (e.raw.syncId) importedSyncSet.set(e.raw.syncId, e.stored.syncId);
  }
  const allKnownSyncIds = new Set([...catNameMap.values()].map((x) => x.syncId));
  for (const e of importedCatEntries) {
    if (!e.isNew && e.stored.parentSyncId) continue;
    let resolvedParentSyncId = null;
    if (e.raw.parentId != null && catIdMap.has(e.raw.parentId)) {
      resolvedParentSyncId = catIdMap.get(e.raw.parentId).syncId;
    } else if (e.raw.parentSyncId) {
      const mapped = importedSyncSet.get(e.raw.parentSyncId) || e.raw.parentSyncId;
      if (allKnownSyncIds.has(mapped)) resolvedParentSyncId = mapped;
    }
    if (resolvedParentSyncId && resolvedParentSyncId !== e.stored.syncId) {
      e.stored.parentSyncId = resolvedParentSyncId;
      catStore.put(e.stored);
    }
  }

  // 2. Tasks (two-pass so parentSyncId / parentId maps cleanly)
  const importedTaskEntries = [];
  for (const t of inTasks) {
    const mappedCat = t.categoryId != null ? catIdMap.get(t.categoryId) : null;
    const sig = `${t.title || ''}\u0000${t.scheduledDate || ''}\u0000${t.createdAt || ''}`;
    const found = mode === 'merge' ? taskSigMap.get(sig) : null;
    if (found) {
      taskIdMap.set(t.id, { id: found.id, syncId: found.syncId });
      importedTaskEntries.push({ raw: t, stored: found, isNew: false });
    } else {
      const { scheduleType, scheduledDate } = normalizeSchedule(t.scheduleType, t.scheduledDate);
      const { repeatRule, repeatInterval } = normalizeRepeat(t.repeatRule, t.repeatInterval);
      const est = (t.estimatedPomodoros !== null && t.estimatedPomodoros !== undefined && Number(t.estimatedPomodoros) >= 0)
        ? Math.round(Number(t.estimatedPomodoros))
        : null;
      const maxWm = est === 0 ? 1440 : 180;
      const workMinutes = (t.workMinutes !== null && t.workMinutes !== undefined && Number(t.workMinutes) > 0)
        ? clamp(Math.round(Number(t.workMinutes)), 1, maxWm)
        : null;
      const isDone = Boolean(t.isCompleted);
      const rec = {
        syncId: t.syncId || generateSyncId(),
        title: String(t.title || '').trim() || '未命名任務',
        notes: typeof t.notes === 'string' ? t.notes : '',
        categoryId: mappedCat ? mappedCat.id : null,
        categorySyncId: mappedCat ? mappedCat.syncId : null,
        parentSyncId: null,
        scheduleType,
        scheduledDate,
        estimatedPomodoros: est,
        completedPomodoros: Math.max(0, Math.round(Number(t.completedPomodoros) || 0)),
        isCompleted: isDone,
        completedAt: t.completedAt || null,
        sortOrder: Number(t.sortOrder) || 0,
        repeatRule,
        repeatInterval,
        repeatGenerated: isDone,
        workMinutes,
        refCode: normalizeRefCode(t.refCode),
        createdAt: t.createdAt || now,
        updatedAt: refreshTimestamps ? now : (t.updatedAt || now),
        deletedAt: null
      };
      const newId = await reqToPromise(taskStore.add(rec));
      const full = { ...rec, id: newId };
      taskSigMap.set(sig, full);
      taskIdMap.set(t.id, { id: newId, syncId: rec.syncId });
      importedTaskEntries.push({ raw: t, stored: full, isNew: true });
      tasksAdded += 1;
    }
  }

  // Pass 2 for tasks: link parentSyncId safely (strict 2 levels)
  const importedTaskSyncMap = new Map();
  for (const e of importedTaskEntries) {
    if (e.raw.syncId) importedTaskSyncMap.set(e.raw.syncId, e.stored.syncId);
  }
  const allKnownTasksBySync = new Map([...taskSigMap.values()].map((x) => [x.syncId, x]));
  for (const e of importedTaskEntries) {
    if (!e.isNew && e.stored.parentSyncId) continue;
    let resolvedParentSyncId = null;
    if (e.raw.parentId != null && taskIdMap.has(e.raw.parentId)) {
      resolvedParentSyncId = taskIdMap.get(e.raw.parentId).syncId;
    } else if (e.raw.parentSyncId) {
      const mapped = importedTaskSyncMap.get(e.raw.parentSyncId) || e.raw.parentSyncId;
      if (allKnownTasksBySync.has(mapped)) resolvedParentSyncId = mapped;
    }
    if (resolvedParentSyncId && resolvedParentSyncId !== e.stored.syncId) {
      const targetParent = allKnownTasksBySync.get(resolvedParentSyncId);
      if (targetParent && !targetParent.parentSyncId) {
        e.stored.parentSyncId = resolvedParentSyncId;
        e.stored.repeatRule = 'none';
        e.stored.repeatInterval = 1;
        taskStore.put(e.stored);
      }
    }
  }

  // 3. Sessions
  for (const s of inSessions) {
    const mappedTask = s.taskId != null ? taskIdMap.get(s.taskId) : null;
    const sig = `${s.startedAt || ''}\u0000${s.endedAt || ''}\u0000${s.phase || ''}`;
    if (mode === 'merge' && sessSigSet.has(sig)) continue;

    const validQ = ['distracted', 'normal', 'flow'];
    const focusQuality = validQ.includes(s.focusQuality) ? s.focusQuality : null;
    const rec = {
      syncId: s.syncId || generateSyncId(),
      taskId: mappedTask ? mappedTask.id : null,
      taskSyncId: mappedTask ? mappedTask.syncId : null,
      taskTitle: s.taskTitle ?? null,
      phase: s.phase || 'work',
      durationSeconds: Math.max(0, Math.round(Number(s.durationSeconds) || 0)),
      startedAt: s.startedAt || now,
      endedAt: s.endedAt || now,
      focusQuality,
      updatedAt: refreshTimestamps ? now : (s.updatedAt || s.endedAt || now),
      deletedAt: null
    };
    await reqToPromise(sessStore.add(rec));
    sessSigSet.add(sig);
    sessionsAdded += 1;
  }

  // 4. Ledger Categories & Entries (optional for backward compatibility)
  let ledgerCategoriesAdded = 0;
  let ledgerEntriesAdded = 0;
  if (inLedgerCats.length > 0 || inLedgerEntries.length > 0) {
    const existingLCats = mode === 'merge' ? (await reqToPromise(ledgerCatStore.getAll())).filter((c) => !c.deletedAt) : [];
    const existingLEntries = mode === 'merge' ? (await reqToPromise(ledgerEntryStore.getAll())).filter((e) => !e.deletedAt) : [];

    const lCatKeyMap = new Map(existingLCats.map((c) => [`${c.kind === 'income' ? 'income' : 'expense'}\u0000${c.name.trim()}`, c]));
    const lEntrySigSet = new Set(
      existingLEntries.map((e) => `${e.entryDate}\u0000${e.entryType}\u0000${e.amount}\u0000${e.currency}\u0000${e.createdAt || ''}`)
    );
    const lCatIdMap = new Map();
    const importedLCatEntries = [];

    for (const lc of inLedgerCats) {
      const cleanName = String(lc.name || '').trim();
      if (!cleanName) continue;
      const kind = lc.kind === 'income' ? 'income' : 'expense';
      const key = `${kind}\u0000${cleanName}`;
      const found = lCatKeyMap.get(key);
      if (found) {
        lCatIdMap.set(lc.id, { id: found.id, syncId: found.syncId });
        importedLCatEntries.push({ raw: lc, stored: found, isNew: false });
      } else {
        const rec = {
          syncId: lc.syncId || generateSyncId(),
          name: cleanName,
          kind,
          color: lc.color || '#4a89dc',
          sortOrder: Number(lc.sortOrder) || 0,
          isHidden: Boolean(lc.isHidden),
          parentSyncId: null,
          updatedAt: refreshTimestamps ? now : (lc.updatedAt || now),
          deletedAt: null
        };
        const newId = await reqToPromise(ledgerCatStore.add(rec));
        const full = { ...rec, id: newId };
        lCatKeyMap.set(key, full);
        lCatIdMap.set(lc.id, { id: newId, syncId: rec.syncId });
        importedLCatEntries.push({ raw: lc, stored: full, isNew: true });
        ledgerCategoriesAdded += 1;
      }
    }

    const importedLSyncMap = new Map();
    for (const item of importedLCatEntries) {
      if (item.raw.syncId) importedLSyncMap.set(item.raw.syncId, item.stored.syncId);
    }
    const knownLSyncIds = new Set([...lCatKeyMap.values()].map((x) => x.syncId));
    for (const item of importedLCatEntries) {
      if (!item.isNew && item.stored.parentSyncId) continue;
      let resolvedParentSyncId = null;
      if (item.raw.parentId != null && lCatIdMap.has(item.raw.parentId)) {
        resolvedParentSyncId = lCatIdMap.get(item.raw.parentId).syncId;
      } else if (item.raw.parentSyncId) {
        const mapped = importedLSyncMap.get(item.raw.parentSyncId) || item.raw.parentSyncId;
        if (knownLSyncIds.has(mapped)) resolvedParentSyncId = mapped;
      }
      if (resolvedParentSyncId && resolvedParentSyncId !== item.stored.syncId) {
        item.stored.parentSyncId = resolvedParentSyncId;
        ledgerCatStore.put(item.stored);
      }
    }

    for (const le of inLedgerEntries) {
      const entryType = le.entryType === 'income' ? 'income' : 'expense';
      const amount = normalizeLedgerAmount(le.amount);
      const currency = normalizeCurrencyCode(le.currency);
      const entryDate = parseYmd(le.entryDate) ? le.entryDate.trim() : formatYmd(new Date());
      const sig = `${entryDate}\u0000${entryType}\u0000${amount}\u0000${currency}\u0000${le.createdAt || ''}`;
      if (mode === 'merge' && lEntrySigSet.has(sig)) continue;
      const mappedCat = le.categoryId != null ? lCatIdMap.get(le.categoryId) : null;
      const { repeatRule, repeatInterval } = normalizeLedgerRepeat(le.repeatRule, le.repeatInterval);
      const rec = {
        syncId: le.syncId || generateSyncId(),
        entryType,
        status: le.status === 'planned' ? 'planned' : 'actual',
        amount,
        currency,
        entryDate,
        categoryId: mappedCat ? mappedCat.id : null,
        categorySyncId: mappedCat ? mappedCat.syncId : (le.categorySyncId || null),
        refCode: normalizeRefCode(le.refCode),
        notes: String(le.notes || ''),
        sortOrder: Number(le.sortOrder) || 0,
        repeatRule,
        repeatInterval,
        repeatMaxCount: normalizePositiveNullableInt(le.repeatMaxCount, 999),
        repeatCurrentIndex: normalizePositiveNullableInt(le.repeatCurrentIndex, 999),
        repeatSeriesId: le.repeatSeriesId || null,
        repeatGenerated: Boolean(le.repeatGenerated),
        remindDaysBefore: normalizeNonNegativeNullableInt(le.remindDaysBefore, 365),
        createdAt: le.createdAt || now,
        updatedAt: refreshTimestamps ? now : (le.updatedAt || now),
        deletedAt: null
      };
      await reqToPromise(ledgerEntryStore.add(rec));
      lEntrySigSet.add(sig);
      ledgerEntriesAdded += 1;
    }
  }

  await txDone(tx);
  notifyLocalMutation('import');
  return { categoriesAdded, tasksAdded, sessionsAdded, ledgerCategoriesAdded, ledgerEntriesAdded };
}

// ---------- Cloud Sync Primitives & Pre-Sync Safety Snapshots ----------

export async function getSyncMeta() {
  const row = await getById('settings', 'sync_meta');
  return row && row.value ? row.value : {
    token: null,
    user: null,
    lastSyncAt: null,
    lastLocalSyncAt: null
  };
}

export async function saveSyncMeta(meta) {
  const db = await openDb();
  const tx = db.transaction('settings', 'readwrite');
  tx.objectStore('settings').put({
    key: 'sync_meta',
    value: {
      token: meta.token || null,
      user: meta.user || null,
      lastSyncAt: meta.lastSyncAt || null,
      lastLocalSyncAt: meta.lastLocalSyncAt || null,
      ledgerSyncAllowed: meta.ledgerSyncAllowed ?? null
    },
    updatedAt: formatDateTime()
  });
  await txDone(tx);
}

export async function clearSyncMeta() {
  await saveSyncMeta({ token: null, user: null, lastSyncAt: null, lastLocalSyncAt: null });
}

export async function collectLocalChangesSince(lastLocalSyncAt) {
  const [cats, tasks, sessions, ledgerCats, ledgerEntries] = await Promise.all([
    getAllFromStore('categories'),
    getAllFromStore('tasks'),
    getAllFromStore('sessions'),
    getAllFromStore('ledger_categories'),
    getAllFromStore('ledger_entries')
  ]);

  const catSyncById = new Map(cats.map((c) => [c.id, c.syncId]));
  const taskSyncById = new Map(tasks.map((t) => [t.id, t.syncId]));
  const lCatSyncById = new Map(ledgerCats.map((c) => [c.id, c.syncId]));

  const isChanged = (r) => !lastLocalSyncAt || !r.updatedAt || r.updatedAt >= lastLocalSyncAt;

  return {
    categories: cats.filter(isChanged).map((c) => ({
      syncId: c.syncId,
      name: c.name,
      color: c.color,
      sortOrder: c.sortOrder || 0,
      isHidden: Boolean(c.isHidden),
      parentSyncId: c.parentSyncId || null,
      updatedAt: c.updatedAt,
      deletedAt: c.deletedAt || null
    })),
    tasks: tasks.filter(isChanged).map((t) => ({
      syncId: t.syncId,
      title: t.title,
      notes: t.notes || '',
      categorySyncId: t.categorySyncId || (t.categoryId != null ? (catSyncById.get(t.categoryId) || null) : null),
      scheduleType: t.scheduleType || 'none',
      scheduledDate: t.scheduledDate || null,
      estimatedPomodoros: t.estimatedPomodoros ?? null,
      completedPomodoros: t.completedPomodoros || 0,
      isCompleted: Boolean(t.isCompleted),
      completedAt: t.completedAt || null,
      sortOrder: t.sortOrder || 0,
      repeatRule: t.repeatRule || 'none',
      repeatInterval: t.repeatInterval || 1,
      repeatGenerated: Boolean(t.repeatGenerated),
      workMinutes: t.workMinutes ?? null,
      refCode: t.refCode || null,
      parentSyncId: t.parentSyncId || null,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      deletedAt: t.deletedAt || null
    })),
    sessions: sessions.filter(isChanged).map((s) => ({
      syncId: s.syncId,
      taskSyncId: s.taskSyncId || (s.taskId != null ? (taskSyncById.get(s.taskId) || null) : null),
      taskTitle: s.taskTitle || null,
      phase: s.phase,
      durationSeconds: s.durationSeconds || 0,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      focusQuality: s.focusQuality || null,
      updatedAt: s.updatedAt || s.endedAt,
      deletedAt: s.deletedAt || null
    })),
    ledgerCategories: ledgerCats.filter(isChanged).map((c) => ({
      syncId: c.syncId,
      name: c.name,
      kind: c.kind === 'income' ? 'income' : 'expense',
      color: c.color || '#4a89dc',
      sortOrder: c.sortOrder || 0,
      isHidden: Boolean(c.isHidden),
      parentSyncId: c.parentSyncId || null,
      updatedAt: c.updatedAt,
      deletedAt: c.deletedAt || null
    })),
    ledgerEntries: ledgerEntries.filter(isChanged).map((e) => ({
      syncId: e.syncId,
      entryType: e.entryType === 'income' ? 'income' : 'expense',
      status: e.status === 'planned' ? 'planned' : 'actual',
      amount: normalizeLedgerAmount(e.amount),
      currency: normalizeCurrencyCode(e.currency),
      entryDate: e.entryDate,
      categorySyncId: e.categorySyncId || (e.categoryId != null ? (lCatSyncById.get(e.categoryId) || null) : null),
      refCode: e.refCode || null,
      notes: e.notes || '',
      sortOrder: e.sortOrder || 0,
      repeatRule: e.repeatRule || 'none',
      repeatInterval: e.repeatInterval || 1,
      repeatMaxCount: e.repeatMaxCount ?? null,
      repeatCurrentIndex: e.repeatCurrentIndex ?? null,
      repeatSeriesId: e.repeatSeriesId || null,
      repeatGenerated: Boolean(e.repeatGenerated),
      remindDaysBefore: e.remindDaysBefore ?? null,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
      deletedAt: e.deletedAt || null
    }))
  };
}

export async function pruneUnusedDefaultCategories(remoteCategories = []) {
  if (!Array.isArray(remoteCategories) || remoteCategories.length === 0) return 0;
  const DEFAULT_NAMES = new Set(['工作', '學習', '生活']);
  const remoteSyncIds = new Set(remoteCategories.map((c) => c && c.syncId).filter(Boolean));

  const db = await openDb();
  const tx = db.transaction(['categories', 'tasks'], 'readwrite');
  const catStore = tx.objectStore('categories');
  const taskStore = tx.objectStore('tasks');
  const [cats, tasks] = await Promise.all([
    reqToPromise(catStore.getAll()),
    reqToPromise(taskStore.getAll())
  ]);

  const usedCatIds = new Set(
    tasks.filter((t) => !t.deletedAt && t.categoryId != null).map((t) => t.categoryId)
  );

  let pruned = 0;
  for (const c of cats) {
    if (
      !c.deletedAt &&
      DEFAULT_NAMES.has(String(c.name || '').trim()) &&
      !remoteSyncIds.has(c.syncId) &&
      !usedCatIds.has(c.id)
    ) {
      catStore.delete(c.id);
      pruned += 1;
    }
  }
  await txDone(tx);
  return pruned;
}

export async function applyRemoteChanges(remote) {
  const inCats = Array.isArray(remote?.categories) ? remote.categories : [];
  const inTasks = Array.isArray(remote?.tasks) ? remote.tasks : [];
  const inSessions = Array.isArray(remote?.sessions) ? remote.sessions : [];
  const inLedgerCats = Array.isArray(remote?.ledgerCategories) ? remote.ledgerCategories : [];
  const inLedgerEntries = Array.isArray(remote?.ledgerEntries) ? remote.ledgerEntries : [];

  if (!inCats.length && !inTasks.length && !inSessions.length && !inLedgerCats.length && !inLedgerEntries.length) {
    return {
      categoriesApplied: 0,
      tasksApplied: 0,
      sessionsApplied: 0,
      ledgerCategoriesApplied: 0,
      ledgerEntriesApplied: 0
    };
  }

  const db = await openDb();
  const tx = db.transaction(['categories', 'tasks', 'sessions', 'ledger_categories', 'ledger_entries'], 'readwrite');
  const catStore = tx.objectStore('categories');
  const taskStore = tx.objectStore('tasks');
  const sessStore = tx.objectStore('sessions');
  const ledgerCatStore = tx.objectStore('ledger_categories');
  const ledgerEntryStore = tx.objectStore('ledger_entries');

  let categoriesApplied = 0;
  let tasksApplied = 0;
  let sessionsApplied = 0;
  let ledgerCategoriesApplied = 0;
  let ledgerEntriesApplied = 0;

  // 1. Categories
  const localCats = await reqToPromise(catStore.getAll());
  const catBySyncId = new Map(localCats.map((c) => [c.syncId, c]));
  const activeCatByName = new Map(
    localCats.filter((c) => !c.deletedAt).map((c) => [c.name.trim(), c])
  );

  for (const rc of inCats) {
    if (!rc || !rc.syncId) continue;
    const nameKey = String(rc.name || '').trim();
    const existing = catBySyncId.get(rc.syncId);
    if (existing) {
      if (!existing.updatedAt || (rc.updatedAt && rc.updatedAt >= existing.updatedAt)) {
        const prevNameKey = String(existing.name || '').trim();
        const merged = {
          ...existing,
          name: rc.name,
          color: rc.color,
          sortOrder: rc.sortOrder || 0,
          isHidden: Boolean(rc.isHidden),
          parentSyncId: rc.parentSyncId && rc.parentSyncId !== rc.syncId ? rc.parentSyncId : null,
          updatedAt: rc.updatedAt,
          deletedAt: rc.deletedAt || null
        };
        catStore.put(merged);
        catBySyncId.set(rc.syncId, merged);
        if (prevNameKey && activeCatByName.get(prevNameKey)?.id === existing.id) {
          activeCatByName.delete(prevNameKey);
        }
        if (!merged.deletedAt && nameKey) {
          activeCatByName.set(nameKey, merged);
        }
        categoriesApplied += 1;
      }
    } else if (!rc.deletedAt && nameKey && activeCatByName.has(nameKey)) {
      // Adopt remote syncId on matching active category to avoid duplicates across devices
      const sameNameCat = activeCatByName.get(nameKey);
      const oldSyncId = sameNameCat.syncId;
      const merged = {
        ...sameNameCat,
        syncId: rc.syncId,
        color: rc.color || sameNameCat.color,
        sortOrder: rc.sortOrder ?? sameNameCat.sortOrder,
        isHidden: Boolean(rc.isHidden),
        parentSyncId: rc.parentSyncId && rc.parentSyncId !== rc.syncId ? rc.parentSyncId : (sameNameCat.parentSyncId || null),
        updatedAt: rc.updatedAt > sameNameCat.updatedAt ? rc.updatedAt : sameNameCat.updatedAt,
        deletedAt: null
      };
      catStore.put(merged);
      // Re-point any local children that referenced oldSyncId to the adopted remote syncId
      if (oldSyncId && oldSyncId !== rc.syncId) {
        for (const lc of localCats) {
          if (!lc.deletedAt && lc.parentSyncId === oldSyncId && lc.id !== merged.id) {
            lc.parentSyncId = rc.syncId;
            catStore.put(lc);
          }
        }
      }
      // Keep both old and new syncIds mapped in-memory during this batch so tasks don't lose category
      if (oldSyncId) catBySyncId.set(oldSyncId, merged);
      catBySyncId.set(rc.syncId, merged);
      activeCatByName.set(nameKey, merged);
      categoriesApplied += 1;
    } else {
      const rec = {
        syncId: rc.syncId,
        name: rc.name,
        color: rc.color || '#4a89dc',
        sortOrder: rc.sortOrder || 0,
        isHidden: Boolean(rc.isHidden),
        parentSyncId: rc.parentSyncId && rc.parentSyncId !== rc.syncId ? rc.parentSyncId : null,
        updatedAt: rc.updatedAt,
        deletedAt: rc.deletedAt || null
      };
      const newId = await reqToPromise(catStore.add(rec));
      const stored = { ...rec, id: newId };
      catBySyncId.set(rc.syncId, stored);
      if (!stored.deletedAt && nameKey) {
        activeCatByName.set(nameKey, stored);
      }
      categoriesApplied += 1;
    }
  }

  // 2. Tasks
  const localTasks = await reqToPromise(taskStore.getAll());
  const taskBySyncId = new Map(localTasks.map((t) => [t.syncId, t]));

  for (const rt of inTasks) {
    if (!rt || !rt.syncId) continue;
    const mappedCat = rt.categorySyncId ? catBySyncId.get(rt.categorySyncId) : null;
    const categoryId = mappedCat && !mappedCat.deletedAt ? mappedCat.id : null;

    const existing = taskBySyncId.get(rt.syncId);
    if (existing) {
      if (!existing.updatedAt || (rt.updatedAt && rt.updatedAt >= existing.updatedAt)) {
        const merged = {
          ...existing,
          title: rt.title,
          notes: rt.notes || '',
          categoryId,
          categorySyncId: rt.categorySyncId || null,
          scheduleType: rt.scheduleType || 'none',
          scheduledDate: rt.scheduledDate || null,
          estimatedPomodoros: rt.estimatedPomodoros ?? null,
          completedPomodoros: rt.completedPomodoros || 0,
          isCompleted: Boolean(rt.isCompleted),
          completedAt: rt.completedAt || null,
          sortOrder: rt.sortOrder || 0,
          repeatRule: rt.repeatRule || 'none',
          repeatInterval: rt.repeatInterval || 1,
          repeatGenerated: Boolean(rt.repeatGenerated),
          workMinutes: rt.workMinutes ?? null,
          refCode: rt.refCode || null,
          parentSyncId: Object.prototype.hasOwnProperty.call(rt, 'parentSyncId')
            ? (rt.parentSyncId && rt.parentSyncId !== rt.syncId ? rt.parentSyncId : null)
            : (existing.parentSyncId || null),
          createdAt: rt.createdAt || existing.createdAt,
          updatedAt: rt.updatedAt,
          deletedAt: rt.deletedAt || null
        };
        taskStore.put(merged);
        taskBySyncId.set(rt.syncId, merged);
        tasksApplied += 1;
      }
    } else {
      const rec = {
        syncId: rt.syncId,
        title: rt.title,
        notes: rt.notes || '',
        categoryId,
        categorySyncId: rt.categorySyncId || null,
        scheduleType: rt.scheduleType || 'none',
        scheduledDate: rt.scheduledDate || null,
        estimatedPomodoros: rt.estimatedPomodoros ?? null,
        completedPomodoros: rt.completedPomodoros || 0,
        isCompleted: Boolean(rt.isCompleted),
        completedAt: rt.completedAt || null,
        sortOrder: rt.sortOrder || 0,
        repeatRule: rt.repeatRule || 'none',
        repeatInterval: rt.repeatInterval || 1,
        repeatGenerated: Boolean(rt.repeatGenerated),
        workMinutes: rt.workMinutes ?? null,
        refCode: rt.refCode || null,
        parentSyncId: rt.parentSyncId && rt.parentSyncId !== rt.syncId ? rt.parentSyncId : null,
        createdAt: rt.createdAt || rt.updatedAt,
        updatedAt: rt.updatedAt,
        deletedAt: rt.deletedAt || null
      };
      const newId = await reqToPromise(taskStore.add(rec));
      taskBySyncId.set(rt.syncId, { ...rec, id: newId });
      tasksApplied += 1;
    }
  }

  // 3. Sessions
  const localSessions = await reqToPromise(sessStore.getAll());
  const sessBySyncId = new Map(localSessions.map((s) => [s.syncId, s]));

  for (const rs of inSessions) {
    if (!rs || !rs.syncId) continue;
    const mappedTask = rs.taskSyncId ? taskBySyncId.get(rs.taskSyncId) : null;
    const taskId = mappedTask ? mappedTask.id : null;

    const existing = sessBySyncId.get(rs.syncId);
    if (existing) {
      if (!existing.updatedAt || (rs.updatedAt && rs.updatedAt >= existing.updatedAt)) {
        const merged = {
          ...existing,
          taskId,
          taskSyncId: rs.taskSyncId || null,
          taskTitle: rs.taskTitle || null,
          phase: rs.phase,
          durationSeconds: rs.durationSeconds || 0,
          startedAt: rs.startedAt,
          endedAt: rs.endedAt,
          focusQuality: rs.focusQuality || null,
          updatedAt: rs.updatedAt,
          deletedAt: rs.deletedAt || null
        };
        sessStore.put(merged);
        sessBySyncId.set(rs.syncId, merged);
        sessionsApplied += 1;
      }
    } else {
      const rec = {
        syncId: rs.syncId,
        taskId,
        taskSyncId: rs.taskSyncId || null,
        taskTitle: rs.taskTitle || null,
        phase: rs.phase,
        durationSeconds: rs.durationSeconds || 0,
        startedAt: rs.startedAt,
        endedAt: rs.endedAt,
        focusQuality: rs.focusQuality || null,
        updatedAt: rs.updatedAt || rs.endedAt,
        deletedAt: rs.deletedAt || null
      };
      const newId = await reqToPromise(sessStore.add(rec));
      sessBySyncId.set(rs.syncId, { ...rec, id: newId });
      sessionsApplied += 1;
    }
  }

  // 4. Ledger Categories
  if (inLedgerCats.length > 0 || inLedgerEntries.length > 0) {
    const localLCats = await reqToPromise(ledgerCatStore.getAll());
    const lCatBySyncId = new Map(localLCats.map((c) => [c.syncId, c]));
    const activeLCatByKey = new Map(
      localLCats
        .filter((c) => !c.deletedAt)
        .map((c) => [`${c.kind === 'income' ? 'income' : 'expense'}\u0000${String(c.name || '').trim()}`, c])
    );

    for (const rlc of inLedgerCats) {
      if (!rlc || !rlc.syncId) continue;
      const kind = rlc.kind === 'income' ? 'income' : 'expense';
      const nameKey = `${kind}\u0000${String(rlc.name || '').trim()}`;
      const existing = lCatBySyncId.get(rlc.syncId);
      if (existing) {
        if (!existing.updatedAt || (rlc.updatedAt && rlc.updatedAt >= existing.updatedAt)) {
          const prevKey = `${existing.kind === 'income' ? 'income' : 'expense'}\u0000${String(existing.name || '').trim()}`;
          const merged = {
            ...existing,
            name: rlc.name,
            kind,
            color: rlc.color || existing.color || '#4a89dc',
            sortOrder: rlc.sortOrder || 0,
            isHidden: Boolean(rlc.isHidden),
            parentSyncId: rlc.parentSyncId && rlc.parentSyncId !== rlc.syncId ? rlc.parentSyncId : null,
            updatedAt: rlc.updatedAt,
            deletedAt: rlc.deletedAt || null
          };
          ledgerCatStore.put(merged);
          lCatBySyncId.set(rlc.syncId, merged);
          if (prevKey && activeLCatByKey.get(prevKey)?.id === existing.id) {
            activeLCatByKey.delete(prevKey);
          }
          if (!merged.deletedAt) activeLCatByKey.set(nameKey, merged);
          ledgerCategoriesApplied += 1;
        }
      } else if (!rlc.deletedAt && activeLCatByKey.has(nameKey)) {
        const same = activeLCatByKey.get(nameKey);
        const oldSyncId = same.syncId;
        const merged = {
          ...same,
          syncId: rlc.syncId,
          color: rlc.color || same.color,
          sortOrder: rlc.sortOrder ?? same.sortOrder,
          isHidden: Boolean(rlc.isHidden),
          parentSyncId: rlc.parentSyncId && rlc.parentSyncId !== rlc.syncId ? rlc.parentSyncId : (same.parentSyncId || null),
          updatedAt: rlc.updatedAt > same.updatedAt ? rlc.updatedAt : same.updatedAt,
          deletedAt: null
        };
        ledgerCatStore.put(merged);
        if (oldSyncId && oldSyncId !== rlc.syncId) {
          for (const lc of localLCats) {
            if (!lc.deletedAt && lc.parentSyncId === oldSyncId && lc.id !== merged.id) {
              lc.parentSyncId = rlc.syncId;
              ledgerCatStore.put(lc);
            }
          }
          lCatBySyncId.set(oldSyncId, merged);
        }
        lCatBySyncId.set(rlc.syncId, merged);
        activeLCatByKey.set(nameKey, merged);
        ledgerCategoriesApplied += 1;
      } else {
        const rec = {
          syncId: rlc.syncId,
          name: rlc.name,
          kind,
          color: rlc.color || '#4a89dc',
          sortOrder: rlc.sortOrder || 0,
          isHidden: Boolean(rlc.isHidden),
          parentSyncId: rlc.parentSyncId && rlc.parentSyncId !== rlc.syncId ? rlc.parentSyncId : null,
          updatedAt: rlc.updatedAt,
          deletedAt: rlc.deletedAt || null
        };
        const newId = await reqToPromise(ledgerCatStore.add(rec));
        const stored = { ...rec, id: newId };
        lCatBySyncId.set(rlc.syncId, stored);
        if (!stored.deletedAt) activeLCatByKey.set(nameKey, stored);
        ledgerCategoriesApplied += 1;
      }
    }

    // 5. Ledger Entries
    if (inLedgerEntries.length > 0) {
      const localLEntries = await reqToPromise(ledgerEntryStore.getAll());
      const lEntryBySyncId = new Map(localLEntries.map((e) => [e.syncId, e]));

      for (const rle of inLedgerEntries) {
        if (!rle || !rle.syncId) continue;
        const mappedCat = rle.categorySyncId ? lCatBySyncId.get(rle.categorySyncId) : null;
        const categoryId = mappedCat && !mappedCat.deletedAt ? mappedCat.id : null;
        const existing = lEntryBySyncId.get(rle.syncId);
        if (existing) {
          if (!existing.updatedAt || (rle.updatedAt && rle.updatedAt >= existing.updatedAt)) {
            const merged = {
              ...existing,
              entryType: rle.entryType === 'income' ? 'income' : 'expense',
              status: rle.status === 'planned' ? 'planned' : 'actual',
              amount: normalizeLedgerAmount(rle.amount),
              currency: normalizeCurrencyCode(rle.currency),
              entryDate: rle.entryDate || existing.entryDate,
              categoryId,
              categorySyncId: rle.categorySyncId || null,
              refCode: rle.refCode || null,
              notes: rle.notes || '',
              sortOrder: rle.sortOrder || 0,
              repeatRule: rle.repeatRule || 'none',
              repeatInterval: rle.repeatInterval || 1,
              repeatMaxCount: rle.repeatMaxCount ?? null,
              repeatCurrentIndex: rle.repeatCurrentIndex ?? null,
              repeatSeriesId: rle.repeatSeriesId || null,
              repeatGenerated: Boolean(rle.repeatGenerated),
              remindDaysBefore: rle.remindDaysBefore ?? null,
              createdAt: rle.createdAt || existing.createdAt,
              updatedAt: rle.updatedAt,
              deletedAt: rle.deletedAt || null
            };
            ledgerEntryStore.put(merged);
            lEntryBySyncId.set(rle.syncId, merged);
            ledgerEntriesApplied += 1;
          }
        } else {
          const rec = {
            syncId: rle.syncId,
            entryType: rle.entryType === 'income' ? 'income' : 'expense',
            status: rle.status === 'planned' ? 'planned' : 'actual',
            amount: normalizeLedgerAmount(rle.amount),
            currency: normalizeCurrencyCode(rle.currency),
            entryDate: rle.entryDate || formatYmd(new Date()),
            categoryId,
            categorySyncId: rle.categorySyncId || null,
            refCode: rle.refCode || null,
            notes: rle.notes || '',
            sortOrder: rle.sortOrder || 0,
            repeatRule: rle.repeatRule || 'none',
            repeatInterval: rle.repeatInterval || 1,
            repeatMaxCount: rle.repeatMaxCount ?? null,
            repeatCurrentIndex: rle.repeatCurrentIndex ?? null,
            repeatSeriesId: rle.repeatSeriesId || null,
            repeatGenerated: Boolean(rle.repeatGenerated),
            remindDaysBefore: rle.remindDaysBefore ?? null,
            createdAt: rle.createdAt || rle.updatedAt,
            updatedAt: rle.updatedAt,
            deletedAt: rle.deletedAt || null
          };
          const newId = await reqToPromise(ledgerEntryStore.add(rec));
          lEntryBySyncId.set(rle.syncId, { ...rec, id: newId });
          ledgerEntriesApplied += 1;
        }
      }
    }
  }

  await txDone(tx);
  return {
    categoriesApplied,
    tasksApplied,
    sessionsApplied,
    ledgerCategoriesApplied,
    ledgerEntriesApplied
  };
}

export async function saveSafetySnapshot(reason = 'pre-sync') {
  try {
    const bundle = await buildExportBundle();
    const today = formatYmd(new Date());
    const row = await getById('settings', 'safety_snapshots');
    let list = Array.isArray(row?.value) ? row.value : [];

    // Keep at most one snapshot per day (plus latest pre-first-sync), max 3 snapshots
    list = list.filter((s) => !(s.date === today && s.reason === reason));
    list.unshift({
      date: today,
      createdAt: formatDateTime(),
      reason,
      bundle
    });
    if (list.length > 3) list = list.slice(0, 3);

    const db = await openDb();
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put({
      key: 'safety_snapshots',
      value: list,
      updatedAt: formatDateTime()
    });
    await txDone(tx);
  } catch (_) {}
}

export async function listSafetySnapshots() {
  const row = await getById('settings', 'safety_snapshots');
  return Array.isArray(row?.value) ? row.value.slice(0, 3) : [];
}

/**
 * Read-only snapshot for frontend stats charts & hashtag suggestions (Phase 5.1).
 * Returns all non-deleted categories, tasks, and sessions.
 */
export async function getStatsSnapshot() {
  const [cats, tasksRaw, sessionsRaw] = await Promise.all([
    listCategories(),
    getAllFromStore('tasks'),
    getAllFromStore('sessions')
  ]);
  return {
    categories: cats,
    tasks: tasksRaw.filter((t) => !t.deletedAt),
    sessions: sessionsRaw.filter((s) => !s.deletedAt)
  };
}

/**
 * Snapshot for Ledger (記帳本) statistics charts (Phase 6.2).
 * Returns all non-deleted ledger categories and entries.
 */
export async function getLedgerStatsSnapshot() {
  const [cats, entriesRaw] = await Promise.all([
    listLedgerCategories(),
    getAllFromStore('ledger_entries')
  ]);
  return {
    categories: cats,
    entries: entriesRaw.filter((e) => !e.deletedAt)
  };
}

/**
 * Permanently wipe all local offline data in this browser without triggering cloud sync.
 * Clears IndexedDB (categories, tasks, sessions, settings) + deletes DB + clears app localStorage keys.
 */
export async function clearAllLocalData() {
  try {
    const db = await openDb();
    const storeNames = ['categories', 'tasks', 'sessions', 'settings', 'ledger_categories', 'ledger_entries'].filter((n) =>
      db.objectStoreNames.contains(n)
    );
    if (storeNames.length > 0) {
      const tx = db.transaction(storeNames, 'readwrite');
      for (const name of storeNames) {
        tx.objectStore(name).clear();
      }
      await txDone(tx);
    }
    db.close();
  } catch (_) {}

  dbInstance = null;

  try {
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  } catch (_) {}

  try {
    localStorage.removeItem('ptw_timer_state_v1');
    localStorage.removeItem('ptw_dismissed_quality_sid');
    localStorage.removeItem('ptw_custom_stats_presets_v1');
    localStorage.removeItem('ptw_custom_stats_state_v1');
    localStorage.removeItem('ptw_ledger_custom_stats_presets_v1');
    localStorage.removeItem('ptw_ledger_custom_stats_state_v1');
    localStorage.removeItem('ptw_mobile_overview_domain_v1');
    localStorage.removeItem('ptw_fx_rates_cache_v1');
    localStorage.removeItem('ptw_fx_overrides_v1');
    localStorage.removeItem('ptw_ledger_view_state_v1');
  } catch (_) {}
}

// ============================================================
// Phase 6.1: Independent Ledger (記帳本) Storage Layer
// ============================================================

export function normalizeCurrencyCode(val, fallback = 'NTD') {
  if (typeof val !== 'string') return fallback;
  const cleaned = val.trim().toUpperCase().replace(/[^A-Z0-9$€£¥]/g, '').slice(0, 8);
  return cleaned || fallback;
}

export function normalizeLedgerAmount(val) {
  if (typeof val === 'string') {
    val = val.replace(/,/g, '').trim();
  }
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 10000) / 10000;
}

function normalizeLedgerRepeat(rule, interval) {
  const valid = ['none', 'daily', 'weekly', 'monthly', 'yearly', 'custom_days'];
  const r = valid.includes(rule) ? rule : 'none';
  const iv = clamp(Math.round(Number(interval) || 1), 1, 365);
  return { repeatRule: r, repeatInterval: iv };
}

function normalizePositiveNullableInt(val, max = 999) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 1) return null;
  return clamp(Math.round(n), 1, max);
}

function normalizeNonNegativeNullableInt(val, max = 365) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return clamp(Math.round(n), 0, max);
}

/**
 * Compute next ledger cycle date based strictly on the ORIGINAL scheduled entryDate
 * (prevents billing date drift when marking a bill paid early).
 */
export function computeNextLedgerDate(entryDateStr, rule, interval = 1) {
  const base = parseYmd(entryDateStr) || new Date();
  switch (rule) {
    case 'daily':
      return formatYmd(addDays(base, 1));
    case 'weekly':
      return formatYmd(addDays(base, 7));
    case 'monthly': {
      const ny = base.getMonth() === 11 ? base.getFullYear() + 1 : base.getFullYear();
      const nm = base.getMonth() === 11 ? 0 : base.getMonth() + 1;
      const maxDay = new Date(ny, nm + 1, 0).getDate();
      const day = Math.min(base.getDate(), maxDay);
      return formatYmd(new Date(ny, nm, day));
    }
    case 'yearly': {
      const ny = base.getFullYear() + 1;
      const m = base.getMonth();
      const maxDay = new Date(ny, m + 1, 0).getDate();
      const day = Math.min(base.getDate(), maxDay);
      return formatYmd(new Date(ny, m, day));
    }
    case 'custom_days': {
      const iv = clamp(Math.round(Number(interval) || 1), 1, 365);
      return formatYmd(addDays(base, iv));
    }
    default:
      return null;
  }
}

const DEFAULT_LEDGER_CATEGORIES = [
  { name: '餐飲', kind: 'expense', color: '#d0634f', sortOrder: 1 },
  { name: '交通', kind: 'expense', color: '#6685b2', sortOrder: 2 },
  { name: '購物', kind: 'expense', color: '#cfa055', sortOrder: 3 },
  { name: '生活帳單', kind: 'expense', color: '#8e7ba8', sortOrder: 4 },
  { name: '娛樂', kind: 'expense', color: '#c67b88', sortOrder: 5 },
  { name: '薪資', kind: 'income', color: '#6e9e83', sortOrder: 1 },
  { name: '獎金', kind: 'income', color: '#5e9e9a', sortOrder: 2 },
  { name: '投資', kind: 'income', color: '#5e8ea3', sortOrder: 3 },
  { name: '其他收入', kind: 'income', color: '#7c8798', sortOrder: 4 }
];

export async function ensureDefaultLedgerCategories() {
  const existing = await getAllFromStore('ledger_categories');
  if (existing.length > 0) return false;
  const db = await openDb();
  const now = formatDateTime();
  const tx = db.transaction('ledger_categories', 'readwrite');
  const store = tx.objectStore('ledger_categories');
  for (const d of DEFAULT_LEDGER_CATEGORIES) {
    store.add({
      syncId: generateSyncId(),
      name: d.name,
      kind: d.kind,
      color: d.color,
      sortOrder: d.sortOrder,
      isHidden: false,
      parentSyncId: null,
      updatedAt: now,
      deletedAt: null
    });
  }
  await txDone(tx);
  return true;
}

export async function pruneUnusedDefaultLedgerCategories(remoteLedgerCategories = []) {
  if (!Array.isArray(remoteLedgerCategories) || remoteLedgerCategories.length === 0) return 0;
  const defaultKeys = new Set(DEFAULT_LEDGER_CATEGORIES.map((d) => `${d.kind}\u0000${d.name}`));
  const remoteSyncIds = new Set(remoteLedgerCategories.map((c) => c && c.syncId).filter(Boolean));

  const db = await openDb();
  const tx = db.transaction(['ledger_categories', 'ledger_entries'], 'readwrite');
  const catStore = tx.objectStore('ledger_categories');
  const entryStore = tx.objectStore('ledger_entries');
  const [cats, entries] = await Promise.all([
    reqToPromise(catStore.getAll()),
    reqToPromise(entryStore.getAll())
  ]);

  const usedCatIds = new Set(
    entries.filter((e) => !e.deletedAt && e.categoryId != null).map((e) => e.categoryId)
  );

  let pruned = 0;
  for (const c of cats) {
    const key = `${c.kind === 'income' ? 'income' : 'expense'}\u0000${String(c.name || '').trim()}`;
    if (!c.deletedAt && defaultKeys.has(key) && !remoteSyncIds.has(c.syncId) && !usedCatIds.has(c.id)) {
      catStore.delete(c.id);
      pruned += 1;
    }
  }
  await txDone(tx);
  return pruned;
}

export async function listLedgerCategories(kind = null) {
  const all = await getAllFromStore('ledger_categories');
  return all
    .filter((c) => !c.deletedAt && (!kind || c.kind === kind))
    .sort((a, b) => (a.sortOrder - b.sortOrder) || (a.id - b.id));
}

export async function createLedgerCategory({ name, kind = 'expense', color = '#4a89dc', parentSyncId = null }) {
  const clean = String(name || '').trim();
  if (!clean) throw new Error('分類名稱不可空白');
  const cleanKind = kind === 'income' ? 'income' : 'expense';
  const existing = await listLedgerCategories();
  let resolvedParentSyncId = null;
  let finalKind = cleanKind;

  if (parentSyncId) {
    const parent = existing.find((c) => c.syncId === parentSyncId);
    if (!parent) throw new Error('指定的上層分類不存在');
    if (parent.parentSyncId) throw new Error('帳本分類最多支援 2 層（大類 → 子類）');
    resolvedParentSyncId = parent.syncId;
    finalKind = parent.kind === 'income' ? 'income' : 'expense';
  }

  const sameGroup = existing.filter(
    (c) => c.kind === finalKind && (c.parentSyncId || null) === resolvedParentSyncId
  );
  if (sameGroup.some((c) => c.name.trim().toLowerCase() === clean.toLowerCase())) {
    throw new Error('同層已有相同名稱的帳本分類');
  }
  const maxOrder = sameGroup.reduce((m, c) => Math.max(m, c.sortOrder || 0), 0);

  const now = formatDateTime();
  const rec = {
    syncId: generateSyncId(),
    name: clean.slice(0, 100),
    kind: finalKind,
    color: color || '#4a89dc',
    sortOrder: maxOrder + 1,
    isHidden: false,
    parentSyncId: resolvedParentSyncId,
    updatedAt: now,
    deletedAt: null
  };
  const db = await openDb();
  const tx = db.transaction('ledger_categories', 'readwrite');
  const id = await reqToPromise(tx.objectStore('ledger_categories').add(rec));
  await txDone(tx);
  notifyLocalMutation('ledger_category_create');
  return { ...rec, id };
}

export async function updateLedgerCategory({ id, name, color, sortOrder, isHidden, parentSyncId }) {
  const existing = await getById('ledger_categories', id);
  if (!existing || existing.deletedAt) throw new Error('找不到該帳本分類');

  const all = await listLedgerCategories();
  const cleanName = name !== undefined ? String(name).trim() : existing.name;
  if (!cleanName) throw new Error('分類名稱不可空白');

  let nextParentSyncId = existing.parentSyncId || null;
  if (parentSyncId !== undefined) {
    if (!parentSyncId) {
      nextParentSyncId = null;
    } else {
      if (parentSyncId === existing.syncId) throw new Error('不可將分類設為自己的子分類');
      const hasChildren = all.some((c) => c.parentSyncId === existing.syncId);
      if (hasChildren) throw new Error('此大類已有子分類，無法移至其他大類下');
      const parent = all.find((c) => c.syncId === parentSyncId);
      if (!parent || parent.parentSyncId) throw new Error('上層分類不合法');
      if (parent.kind !== existing.kind) throw new Error('子分類須與上層大類同為支出或收入');
      nextParentSyncId = parent.syncId;
    }
  }

  const now = formatDateTime();
  const updated = {
    ...existing,
    name: cleanName.slice(0, 100),
    color: color !== undefined ? (color || existing.color) : existing.color,
    sortOrder: sortOrder !== undefined ? (Number(sortOrder) || 0) : existing.sortOrder,
    isHidden: isHidden !== undefined ? Boolean(isHidden) : Boolean(existing.isHidden),
    parentSyncId: nextParentSyncId,
    updatedAt: now
  };
  const db = await openDb();
  const tx = db.transaction('ledger_categories', 'readwrite');
  tx.objectStore('ledger_categories').put(updated);
  await txDone(tx);
  notifyLocalMutation('ledger_category_update');
  return updated;
}

export async function deleteLedgerCategory(id) {
  const existing = await getById('ledger_categories', id);
  if (!existing || existing.deletedAt) return false;

  const now = formatDateTime();
  const db = await openDb();
  const tx = db.transaction(['ledger_categories', 'ledger_entries'], 'readwrite');
  const catStore = tx.objectStore('ledger_categories');
  const entryStore = tx.objectStore('ledger_entries');
  const [allCats, allEntries] = await Promise.all([
    reqToPromise(catStore.getAll()),
    reqToPromise(entryStore.getAll())
  ]);

  // Determine fallback parent if deleting a child category
  const parentCat = existing.parentSyncId
    ? allCats.find((c) => !c.deletedAt && c.syncId === existing.parentSyncId)
    : null;

  // Soft delete target category
  catStore.put({ ...existing, deletedAt: now, updatedAt: now });

  // If deleting a parent category, promote its children to top-level
  for (const c of allCats) {
    if (!c.deletedAt && c.parentSyncId === existing.syncId) {
      catStore.put({ ...c, parentSyncId: null, updatedAt: now });
    }
  }

  // Reassign entries referencing this category
  for (const e of allEntries) {
    if (!e.deletedAt && (e.categoryId === id || e.categorySyncId === existing.syncId)) {
      entryStore.put({
        ...e,
        categoryId: parentCat ? parentCat.id : null,
        categorySyncId: parentCat ? parentCat.syncId : null,
        updatedAt: now
      });
    }
  }

  await txDone(tx);
  notifyLocalMutation('ledger_category_delete');
  return true;
}

export async function reorderLedgerCategories(orderedIds) {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) return;
  const now = formatDateTime();
  const db = await openDb();
  const tx = db.transaction('ledger_categories', 'readwrite');
  const store = tx.objectStore('ledger_categories');
  const all = await reqToPromise(store.getAll());
  const byId = new Map(all.map((c) => [c.id, c]));
  orderedIds.forEach((cid, idx) => {
    const rec = byId.get(cid);
    if (rec && !rec.deletedAt) {
      store.put({ ...rec, sortOrder: idx + 1, updatedAt: now });
    }
  });
  await txDone(tx);
  notifyLocalMutation('ledger_category_reorder');
}

export async function moveLedgerCategoryUp(id) {
  const target = await getById('ledger_categories', id);
  if (!target || target.deletedAt) return false;
  const all = await listLedgerCategories(target.kind);
  const siblings = all.filter((c) => (c.parentSyncId || null) === (target.parentSyncId || null));
  const idx = siblings.findIndex((c) => c.id === id);
  if (idx <= 0) return false;
  const ids = siblings.map((c) => c.id);
  [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
  await reorderLedgerCategories(ids);
  return true;
}

export async function saveLedgerCategoriesBatch(draftList) {
  const rawList = Array.isArray(draftList) ? draftList : [];
  const indexed = rawList.map((item, idx) => ({ item, idx }));
  indexed.sort((a, b) => ((Number(a.item.sortOrder) || 0) - (Number(b.item.sortOrder) || 0)) || (a.idx - b.idx));

  const tempToRealSyncId = new Map();
  for (const { item } of indexed) {
    const idNum = Number(item.id);
    if (!(idNum > 0)) {
      const tmpKey = item.syncId ? String(item.syncId) : '';
      const realSyncId = generateSyncId();
      if (tmpKey) tempToRealSyncId.set(tmpKey, realSyncId);
      item._resolvedSyncId = realSyncId;
    } else {
      item._resolvedSyncId = String(item.syncId || '').trim();
    }
  }

  const normalized = [];
  for (const { item } of indexed) {
    const cleanName = String(item.name || '').trim().slice(0, 100);
    if (!cleanName) throw new Error('分類名稱不可空白');
    const cleanKind = item.kind === 'income' ? 'income' : 'expense';
    const rawParent = item.parentSyncId ? String(item.parentSyncId).trim() : null;
    const resolvedParent = rawParent ? (tempToRealSyncId.get(rawParent) || rawParent) : null;
    normalized.push({
      id: Number(item.id) > 0 ? Number(item.id) : 0,
      syncId: item._resolvedSyncId,
      name: cleanName,
      kind: cleanKind,
      color: item.color || (cleanKind === 'income' ? '#10b981' : '#ef4444'),
      isHidden: Boolean(item.isHidden),
      parentSyncId: resolvedParent || null
    });
  }

  const bySyncId = new Map(normalized.map((c) => [c.syncId, c]));
  const childParents = new Set();
  const groupKeys = new Set();
  for (const c of normalized) {
    if (c.parentSyncId) {
      if (c.parentSyncId === c.syncId) throw new Error('不可將分類設為自己的子分類');
      const parent = bySyncId.get(c.parentSyncId);
      if (!parent || parent.parentSyncId) throw new Error('上層分類不合法');
      if (parent.kind !== c.kind) throw new Error('子分類須與上層大類同為支出或收入');
      childParents.add(parent.syncId);
    }
    const gKey = `${c.kind}::${c.parentSyncId || ''}::${c.name.toLowerCase()}`;
    if (groupKeys.has(gKey)) {
      throw new Error(`同層已有相同名稱的帳本分類「${c.name}」`);
    }
    groupKeys.add(gKey);
  }
  for (const c of normalized) {
    if (c.parentSyncId && childParents.has(c.syncId)) {
      throw new Error('此大類已有子分類，無法移至其他大類下');
    }
  }

  // Assign normalized sibling sortOrders per (kind, parentSyncId)
  const siblingBuckets = new Map();
  for (const c of normalized) {
    const bKey = `${c.kind}::${c.parentSyncId || ''}`;
    if (!siblingBuckets.has(bKey)) siblingBuckets.set(bKey, []);
    siblingBuckets.get(bKey).push(c);
  }
  for (const bucket of siblingBuckets.values()) {
    bucket.forEach((c, idx) => { c.sortOrder = (idx + 1) * 10; });
  }

  const now = formatDateTime();
  const db = await openDb();
  const tx = db.transaction(['ledger_categories', 'ledger_entries'], 'readwrite');
  const catStore = tx.objectStore('ledger_categories');
  const entryStore = tx.objectStore('ledger_entries');
  const [allCats, allEntries] = await Promise.all([
    reqToPromise(catStore.getAll()),
    reqToPromise(entryStore.getAll())
  ]);

  const catById = new Map(allCats.map((c) => [c.id, c]));
  const keptIds = new Set(normalized.filter((c) => c.id > 0).map((c) => c.id));
  const deletedIds = new Set();
  const deletedFallbackById = new Map();
  const deletedFallbackBySyncId = new Map();

  for (const existing of allCats) {
    if (!existing.deletedAt && !keptIds.has(existing.id)) {
      const parentCat = existing.parentSyncId
        ? allCats.find((p) => !p.deletedAt && keptIds.has(p.id) && p.syncId === existing.parentSyncId)
        : null;
      const fb = {
        categoryId: parentCat ? parentCat.id : null,
        categorySyncId: parentCat ? parentCat.syncId : null
      };
      deletedFallbackById.set(existing.id, fb);
      if (existing.syncId) deletedFallbackBySyncId.set(existing.syncId, fb);
      catStore.put({ ...existing, deletedAt: now, updatedAt: now });
      deletedIds.add(existing.id);
    }
  }

  if (deletedFallbackById.size > 0 || deletedFallbackBySyncId.size > 0) {
    for (const e of allEntries) {
      if (!e.deletedAt) {
        const fb = deletedFallbackById.get(e.categoryId) || deletedFallbackBySyncId.get(e.categorySyncId);
        if (fb) {
          entryStore.put({
            ...e,
            categoryId: fb.categoryId,
            categorySyncId: fb.categorySyncId,
            updatedAt: now
          });
        }
      }
    }
  }

  for (const item of normalized) {
    if (item.id > 0) {
      const existing = catById.get(item.id);
      if (!existing || existing.deletedAt) {
        throw new Error('找不到該帳本分類');
      }
      const nextSyncId = item.syncId || existing.syncId || generateSyncId();
      const changed = (
        existing.name !== item.name ||
        existing.kind !== item.kind ||
        (existing.color || '').toLowerCase() !== String(item.color).toLowerCase() ||
        Boolean(existing.isHidden) !== item.isHidden ||
        (existing.parentSyncId || null) !== item.parentSyncId ||
        (Number(existing.sortOrder) || 0) !== item.sortOrder ||
        existing.syncId !== nextSyncId
      );
      if (changed) {
        catStore.put({
          ...existing,
          syncId: nextSyncId,
          name: item.name,
          kind: item.kind,
          color: item.color,
          sortOrder: item.sortOrder,
          isHidden: item.isHidden,
          parentSyncId: item.parentSyncId,
          updatedAt: now
        });
      }
    } else {
      catStore.add({
        syncId: item.syncId,
        name: item.name,
        kind: item.kind,
        color: item.color,
        sortOrder: item.sortOrder,
        isHidden: item.isHidden,
        parentSyncId: item.parentSyncId,
        updatedAt: now,
        deletedAt: null
      });
    }
  }

  await txDone(tx);
  notifyLocalMutation('ledger_category_update');
  return { deletedIds: Array.from(deletedIds) };
}

export async function createLedgerEntry(input) {
  const amount = normalizeLedgerAmount(input.amount);
  if (!(amount > 0)) throw new Error('請輸入大於 0 的金額');

  const entryType = input.entryType === 'income' ? 'income' : 'expense';
  const status = input.status === 'planned' ? 'planned' : 'actual';
  const currency = normalizeCurrencyCode(input.currency, 'NTD');
  const entryDate = parseYmd(input.entryDate) ? input.entryDate.trim() : formatYmd(new Date());
  const { repeatRule, repeatInterval } = normalizeLedgerRepeat(input.repeatRule, input.repeatInterval);
  const repeatMaxCount = repeatRule === 'none' ? null : normalizePositiveNullableInt(input.repeatMaxCount, 999);
  const repeatCurrentIndex = repeatRule === 'none'
    ? null
    : (normalizePositiveNullableInt(input.repeatCurrentIndex, 999) || (repeatMaxCount ? 1 : null));
  const repeatSeriesId = repeatRule === 'none' ? null : (input.repeatSeriesId || generateSyncId());
  const remindDaysBefore = status === 'planned'
    ? normalizeNonNegativeNullableInt(input.remindDaysBefore, 365)
    : null;

  let categoryId = input.categoryId != null ? Number(input.categoryId) : null;
  let categorySyncId = null;
  if (categoryId) {
    const cat = await getById('ledger_categories', categoryId);
    if (cat && !cat.deletedAt) {
      categorySyncId = cat.syncId;
    } else {
      categoryId = null;
    }
  }

  const now = formatDateTime();
  const rec = {
    syncId: generateSyncId(),
    entryType,
    status,
    amount,
    currency,
    entryDate,
    categoryId,
    categorySyncId,
    refCode: normalizeRefCode(input.refCode),
    notes: String(input.notes || ''),
    sortOrder: Number(input.sortOrder) || 0,
    repeatRule,
    repeatInterval,
    repeatMaxCount,
    repeatCurrentIndex,
    repeatSeriesId,
    repeatGenerated: false,
    remindDaysBefore,
    createdAt: now,
    updatedAt: now,
    deletedAt: null
  };

  const db = await openDb();
  const tx = db.transaction('ledger_entries', 'readwrite');
  const id = await reqToPromise(tx.objectStore('ledger_entries').add(rec));
  await txDone(tx);
  notifyLocalMutation('ledger_entry_create');
  return { ...rec, id };
}

export async function updateLedgerEntry(input) {
  const existing = await getById('ledger_entries', input.id);
  if (!existing || existing.deletedAt) throw new Error('找不到該筆收支紀錄');

  const amount = input.amount !== undefined ? normalizeLedgerAmount(input.amount) : existing.amount;
  if (!(amount > 0)) throw new Error('請輸入大於 0 的金額');

  const entryType = input.entryType !== undefined
    ? (input.entryType === 'income' ? 'income' : 'expense')
    : existing.entryType;
  const status = input.status !== undefined
    ? (input.status === 'planned' ? 'planned' : 'actual')
    : existing.status;
  const currency = input.currency !== undefined
    ? normalizeCurrencyCode(input.currency, existing.currency || 'NTD')
    : existing.currency;
  const entryDate = input.entryDate !== undefined && parseYmd(input.entryDate)
    ? input.entryDate.trim()
    : existing.entryDate;

  const { repeatRule, repeatInterval } = normalizeLedgerRepeat(
    input.repeatRule !== undefined ? input.repeatRule : existing.repeatRule,
    input.repeatInterval !== undefined ? input.repeatInterval : existing.repeatInterval
  );
  const repeatMaxCount = repeatRule === 'none'
    ? null
    : (input.repeatMaxCount !== undefined ? normalizePositiveNullableInt(input.repeatMaxCount, 999) : existing.repeatMaxCount);
  const repeatCurrentIndex = repeatRule === 'none'
    ? null
    : (input.repeatCurrentIndex !== undefined
      ? normalizePositiveNullableInt(input.repeatCurrentIndex, 999)
      : (existing.repeatCurrentIndex || (repeatMaxCount ? 1 : null)));
  const repeatSeriesId = repeatRule === 'none'
    ? null
    : (existing.repeatSeriesId || generateSyncId());
  const remindDaysBefore = input.remindDaysBefore !== undefined
    ? normalizeNonNegativeNullableInt(input.remindDaysBefore, 365)
    : existing.remindDaysBefore;

  let categoryId = input.categoryId !== undefined ? (input.categoryId != null ? Number(input.categoryId) : null) : existing.categoryId;
  let categorySyncId = existing.categorySyncId || null;
  if (input.categoryId !== undefined) {
    if (categoryId) {
      const cat = await getById('ledger_categories', categoryId);
      if (cat && !cat.deletedAt) {
        categorySyncId = cat.syncId;
      } else {
        categoryId = null;
        categorySyncId = null;
      }
    } else {
      categorySyncId = null;
    }
  }

  const shouldSpawnNext =
    existing.status === 'planned' &&
    status === 'actual' &&
    repeatRule !== 'none' &&
    !existing.repeatGenerated &&
    (repeatMaxCount == null || (repeatCurrentIndex || 1) < repeatMaxCount);

  const now = formatDateTime();
  const updated = {
    ...existing,
    entryType,
    status,
    amount,
    currency,
    entryDate,
    categoryId,
    categorySyncId,
    refCode: input.refCode !== undefined ? normalizeRefCode(input.refCode) : existing.refCode,
    notes: input.notes !== undefined ? String(input.notes || '') : existing.notes,
    repeatRule,
    repeatInterval,
    repeatMaxCount,
    repeatCurrentIndex,
    repeatSeriesId,
    repeatGenerated: repeatRule === 'none' ? false : (shouldSpawnNext ? true : Boolean(existing.repeatGenerated)),
    remindDaysBefore,
    updatedAt: now
  };

  let nextEntry = null;
  const db = await openDb();
  const tx = db.transaction('ledger_entries', 'readwrite');
  const store = tx.objectStore('ledger_entries');
  store.put(updated);

  if (shouldSpawnNext) {
    const nextDate = computeNextLedgerDate(existing.entryDate, repeatRule, repeatInterval);
    if (nextDate) {
      const nextIndex = repeatCurrentIndex != null
        ? (repeatCurrentIndex + 1)
        : (repeatMaxCount != null ? 2 : null);
      const nextRec = {
        syncId: generateSyncId(),
        entryType,
        status: 'planned',
        amount,
        currency,
        entryDate: nextDate,
        categoryId,
        categorySyncId,
        refCode: updated.refCode || null,
        notes: updated.notes || '',
        sortOrder: existing.sortOrder || 0,
        repeatRule,
        repeatInterval,
        repeatMaxCount,
        repeatCurrentIndex: nextIndex,
        repeatSeriesId,
        repeatGenerated: false,
        remindDaysBefore: existing.remindDaysBefore ?? null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null
      };
      const nextId = await reqToPromise(store.add(nextRec));
      nextEntry = { ...nextRec, id: nextId };
    }
  }

  await txDone(tx);
  notifyLocalMutation('ledger_entry_update');
  return nextEntry ? { ...updated, _spawnedNextEntry: nextEntry } : updated;
}

export async function deleteLedgerEntry(id) {
  const existing = await getById('ledger_entries', id);
  if (!existing || existing.deletedAt) return false;
  const now = formatDateTime();
  const db = await openDb();
  const tx = db.transaction('ledger_entries', 'readwrite');
  tx.objectStore('ledger_entries').put({ ...existing, deletedAt: now, updatedAt: now });
  await txDone(tx);
  notifyLocalMutation('ledger_entry_delete');
  return true;
}

export async function reorderLedgerEntries(orderedIds) {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) return;
  const now = formatDateTime();
  const db = await openDb();
  const tx = db.transaction('ledger_entries', 'readwrite');
  const store = tx.objectStore('ledger_entries');
  const all = await reqToPromise(store.getAll());
  const byId = new Map(all.map((e) => [e.id, e]));
  orderedIds.forEach((eid, idx) => {
    const rec = byId.get(eid);
    if (rec && !rec.deletedAt) {
      store.put({ ...rec, sortOrder: idx + 1, updatedAt: now });
    }
  });
  await txDone(tx);
  notifyLocalMutation('ledger_entry_reorder');
}

/**
 * Mark a planned ledger entry as paid (status -> 'actual', entryDate -> todayStr).
 * If repeatRule is set and installment limit is not reached, spawns the next 'planned' entry
 * strictly computed from the ORIGINAL entryDate (so billing day never drifts).
 */
export async function markLedgerEntryPaid(id, todayStr) {
  const existing = await getById('ledger_entries', id);
  if (!existing || existing.deletedAt) throw new Error('找不到該筆預約收支');

  const actualDate = parseYmd(todayStr) ? todayStr.trim() : formatYmd(new Date());
  const origDate = existing.entryDate;
  const now = formatDateTime();

  let nextEntry = null;
  const shouldSpawnNext =
    existing.status === 'planned' &&
    existing.repeatRule &&
    existing.repeatRule !== 'none' &&
    !existing.repeatGenerated &&
    (existing.repeatMaxCount == null || (existing.repeatCurrentIndex || 1) < existing.repeatMaxCount);

  const seriesId = existing.repeatSeriesId || (shouldSpawnNext ? generateSyncId() : null);

  const updated = {
    ...existing,
    status: 'actual',
    entryDate: actualDate,
    repeatSeriesId: seriesId,
    repeatGenerated: shouldSpawnNext ? true : Boolean(existing.repeatGenerated),
    updatedAt: now
  };

  const db = await openDb();
  const tx = db.transaction('ledger_entries', 'readwrite');
  const store = tx.objectStore('ledger_entries');
  store.put(updated);

  if (shouldSpawnNext) {
    const nextDate = computeNextLedgerDate(origDate, existing.repeatRule, existing.repeatInterval);
    if (nextDate) {
      const nextIndex = existing.repeatCurrentIndex != null
        ? (existing.repeatCurrentIndex + 1)
        : (existing.repeatMaxCount != null ? 2 : null);
      const nextRec = {
        syncId: generateSyncId(),
        entryType: existing.entryType,
        status: 'planned',
        amount: existing.amount,
        currency: existing.currency,
        entryDate: nextDate,
        categoryId: existing.categoryId ?? null,
        categorySyncId: existing.categorySyncId || null,
        refCode: existing.refCode || null,
        notes: existing.notes || '',
        sortOrder: existing.sortOrder || 0,
        repeatRule: existing.repeatRule,
        repeatInterval: existing.repeatInterval || 1,
        repeatMaxCount: existing.repeatMaxCount ?? null,
        repeatCurrentIndex: nextIndex,
        repeatSeriesId: seriesId,
        repeatGenerated: false,
        remindDaysBefore: existing.remindDaysBefore ?? null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null
      };
      const nextId = await reqToPromise(store.add(nextRec));
      nextEntry = { ...nextRec, id: nextId };
    }
  }

  await txDone(tx);
  notifyLocalMutation('ledger_entry_paid');
  return { entry: updated, nextEntry };
}

function extractTagsFromText(text) {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(/#[^\s#]+/g);
  if (!matches) return [];
  const seen = new Set();
  const out = [];
  for (const m of matches) {
    const key = m.slice(1).trim().toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push({ tag: m, key });
    }
  }
  return out;
}

function matchesLedgerFilters(e, hiddenCatIds, catFilterSet, kwTokens, selectedTagKeysLower, searchMode, entryTypeSet, statusSet, currencyFilter) {
  if (e.deletedAt) return false;
  if (e.categoryId != null && hiddenCatIds.has(e.categoryId)) return false;

  if (entryTypeSet && entryTypeSet.size > 0 && !entryTypeSet.has(e.entryType)) return false;
  if (statusSet && statusSet.size > 0 && !statusSet.has(e.status)) return false;
  if (currencyFilter && currencyFilter !== 'all' && e.currency !== currencyFilter) return false;

  if (catFilterSet && catFilterSet.size > 0) {
    if (e.categoryId == null) {
      if (!catFilterSet.has(-1)) return false;
    } else if (!catFilterSet.has(e.categoryId)) {
      return false;
    }
  }

  const refLower = (e.refCode || '').toLowerCase();
  const notesLower = (e.notes || '').toLowerCase();
  const amountStr = String(e.amount ?? '');
  const curLower = (e.currency || '').toLowerCase();
  const entryTagKeys = new Set(extractTagsFromText(e.refCode).map((x) => x.key));

  const useAnd = searchMode === 'and';
  if (selectedTagKeysLower && selectedTagKeysLower.size > 0) {
    if (useAnd) {
      for (const tk of selectedTagKeysLower) {
        if (!entryTagKeys.has(tk)) return false;
      }
    } else {
      let hit = false;
      for (const tk of selectedTagKeysLower) {
        if (entryTagKeys.has(tk)) {
          hit = true;
          break;
        }
      }
      if (!hit) return false;
    }
  }

  if (kwTokens.length > 0) {
    const tokenHit = (tok) => {
      if (tok.startsWith('#') && tok.length > 1) {
        const tk = tok.slice(1);
        for (const k of entryTagKeys) {
          if (k === tk || k.includes(tk)) return true;
        }
        return refLower.includes(tok);
      }
      return (
        notesLower.includes(tok) ||
        refLower.includes(tok) ||
        amountStr.includes(tok) ||
        curLower.includes(tok)
      );
    };
    if (useAnd) {
      for (const tok of kwTokens) {
        if (!tokenHit(tok)) return false;
      }
    } else {
      let hit = false;
      for (const tok of kwTokens) {
        if (tokenHit(tok)) {
          hit = true;
          break;
        }
      }
      if (!hit) return false;
    }
  }

  return true;
}

function summarizeLedgerByCurrency(entries) {
  const map = new Map();
  for (const e of entries) {
    const cur = e.currency || 'NTD';
    if (!map.has(cur)) {
      map.set(cur, {
        currency: cur,
        actualExpense: 0,
        actualIncome: 0,
        actualNet: 0,
        plannedExpense: 0,
        plannedIncome: 0,
        count: 0
      });
    }
    const bucket = map.get(cur);
    const amt = Number(e.amount) || 0;
    bucket.count += 1;
    if (e.status === 'planned') {
      if (e.entryType === 'income') bucket.plannedIncome += amt;
      else bucket.plannedExpense += amt;
    } else {
      if (e.entryType === 'income') {
        bucket.actualIncome += amt;
        bucket.actualNet += amt;
      } else {
        bucket.actualExpense += amt;
        bucket.actualNet -= amt;
      }
    }
  }
  return [...map.values()].sort((a, b) => {
    if (a.currency === 'NTD') return -1;
    if (b.currency === 'NTD') return 1;
    return b.count - a.count || a.currency.localeCompare(b.currency);
  });
}

export async function queryLedgerEntries(q = {}, dayStartHour = 0) {
  const rolloverH = clamp(Math.round(Number(dayStartHour) || 0), 0, 6);
  const todayStr = logicalTodayStr(rolloverH);
  const anchor = parseYmd(q.anchorDate) || parseYmd(todayStr);

  const dailyD = formatYmd(anchor);
  const weekMon = mondayOfDate(anchor);
  const weekStart = formatYmd(weekMon);
  const weekEnd = formatYmd(addDays(weekMon, 6));

  const monthFirst = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const nextMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1);
  const monthStart = formatYmd(monthFirst);
  const monthEnd = formatYmd(addDays(nextMonth, -1));

  const yearKey = String(anchor.getFullYear()).padStart(4, '0');
  const yearStart = `${yearKey}-01-01`;
  const yearEnd = `${yearKey}-12-31`;

  let customFrom = q.dateFrom && parseYmd(q.dateFrom) ? String(q.dateFrom).trim() : null;
  let customTo = q.dateTo && parseYmd(q.dateTo) ? String(q.dateTo).trim() : null;
  if (customFrom && customTo && customFrom > customTo) {
    const tmp = customFrom;
    customFrom = customTo;
    customTo = tmp;
  }
  const isCustomDateRange = Boolean(customFrom || customTo);

  let rangeStart = null;
  let rangeEnd = null;
  const range = q.range || 'monthly';
  if (isCustomDateRange) {
    rangeStart = customFrom;
    rangeEnd = customTo;
  } else if (range === 'daily') {
    rangeStart = dailyD;
    rangeEnd = dailyD;
  } else if (range === 'weekly') {
    rangeStart = weekStart;
    rangeEnd = weekEnd;
  } else if (range === 'monthly') {
    rangeStart = monthStart;
    rangeEnd = monthEnd;
  } else if (range === 'yearly') {
    rangeStart = yearStart;
    rangeEnd = yearEnd;
  }

  const [allEntriesRaw, allCats] = await Promise.all([
    getAllFromStore('ledger_entries'),
    listLedgerCategories()
  ]);

  const hiddenSyncIds = new Set(allCats.filter((c) => c.isHidden && c.syncId).map((c) => c.syncId));
  const hiddenCatIds = new Set(
    allCats
      .filter((c) => c.isHidden || (c.parentSyncId && hiddenSyncIds.has(c.parentSyncId)))
      .map((c) => c.id)
  );

  let categoryFilterSet = null;
  const rawCatIds = Array.isArray(q.categoryIds) ? q.categoryIds : [];
  if (rawCatIds.length > 0) {
    categoryFilterSet = new Set();
    for (const cid of rawCatIds) {
      if (cid === -1) {
        categoryFilterSet.add(-1);
      } else if (cid > 0) {
        categoryFilterSet.add(cid);
        const sel = allCats.find((c) => c.id === cid);
        if (sel && !sel.parentSyncId && sel.syncId) {
          for (const c of allCats) {
            if (c.parentSyncId === sel.syncId) categoryFilterSet.add(c.id);
          }
        }
      }
    }
  }

  const selectedTagKeysLower = Array.isArray(q.tags) && q.tags.length > 0
    ? new Set(q.tags.map((tg) => String(tg).replace(/^#+/, '').trim().toLowerCase()).filter(Boolean))
    : null;
  const kwTokens = (q.search || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const searchMode = q.searchMode === 'and' ? 'and' : 'or';

  const activeEntries = allEntriesRaw.filter((e) => !e.deletedAt && !(e.categoryId != null && hiddenCatIds.has(e.categoryId)));
  const availableCurrencies = [...new Set(activeEntries.map((e) => e.currency || 'NTD'))].sort();

  // Due & upcoming reminders (independent of date range / filters, only excludes hidden categories)
  const todayObj = parseYmd(todayStr) || new Date();
  const dueReminders = activeEntries
    .filter((e) => {
      if (e.status !== 'planned') return false;
      if (e.remindDaysBefore == null) return false;
      const remindDays = Number(e.remindDaysBefore);
      if (!Number.isFinite(remindDays) || remindDays < 0) return false;
      const d = parseYmd(e.entryDate);
      if (!d) return false;
      const thresholdStr = formatYmd(addDays(todayObj, remindDays));
      return e.entryDate <= thresholdStr;
    })
    .sort((a, b) => a.entryDate.localeCompare(b.entryDate) || (a.id - b.id));

  const entryTypeSet = new Set();
  if (Array.isArray(q.entryTypes)) {
    for (const t of q.entryTypes) {
      if (t === 'expense' || t === 'income') entryTypeSet.add(t);
    }
  } else if (q.entryType === 'expense' || q.entryType === 'income') {
    entryTypeSet.add(q.entryType);
  }

  const statusSet = new Set();
  if (Array.isArray(q.statuses)) {
    for (const s of q.statuses) {
      if (s === 'actual' || s === 'planned') statusSet.add(s);
    }
  } else if (q.status === 'actual' || q.status === 'planned') {
    statusSet.add(q.status);
  }

  const baseEntries = allEntriesRaw.filter((e) =>
    matchesLedgerFilters(
      e,
      hiddenCatIds,
      categoryFilterSet,
      kwTokens,
      selectedTagKeysLower,
      searchMode,
      entryTypeSet,
      statusSet,
      q.currency || 'all'
    )
  );

  const inSpan = (e, start, end) => !start || !end || (e.entryDate >= start && e.entryDate <= end);
  const inOpenSpan = (e, start, end) => (!start || (e.entryDate && e.entryDate >= start)) && (!end || (e.entryDate && e.entryDate <= end));
  const rangeCounts = {
    daily: baseEntries.filter((e) => inSpan(e, dailyD, dailyD)).length,
    weekly: baseEntries.filter((e) => inSpan(e, weekStart, weekEnd)).length,
    monthly: baseEntries.filter((e) => inSpan(e, monthStart, monthEnd)).length,
    yearly: baseEntries.filter((e) => inSpan(e, yearStart, yearEnd)).length,
    all: baseEntries.length
  };

  const entries = baseEntries
    .filter((e) => inOpenSpan(e, rangeStart, rangeEnd))
    .sort((a, b) =>
      b.entryDate.localeCompare(a.entryDate) ||
      ((a.sortOrder || 0) - (b.sortOrder || 0)) ||
      (b.id - a.id)
    );

  const summaryByCurrency = summarizeLedgerByCurrency(entries);

  // Recent 30-day top 12 frequent #tags + full historical tag list (hidden categories already excluded in activeEntries)
  const cutoff30 = formatYmd(addDays(todayObj, -29));
  const tagCounts30 = new Map();
  const tagCountsAll = new Map();
  for (const e of activeEntries) {
    const ts = String(e.updatedAt || e.createdAt || e.entryDate || '');
    const updYmd = String(e.updatedAt || '').slice(0, 10);
    const creYmd = String(e.createdAt || '').slice(0, 10);
    const inRecent30 = (e.entryDate && e.entryDate >= cutoff30 && e.entryDate <= todayStr)
      || (updYmd >= cutoff30 && updYmd <= todayStr)
      || (creYmd >= cutoff30 && creYmd <= todayStr);
    for (const { tag, key } of extractTagsFromText(e.refCode)) {
      const prevAll = tagCountsAll.get(key);
      if (prevAll) {
        prevAll.count += 1;
        if (ts > prevAll.lastUsed) {
          prevAll.lastUsed = ts;
          prevAll.tag = tag;
        }
      } else {
        tagCountsAll.set(key, { tag, key, count: 1, lastUsed: ts });
      }
      if (inRecent30) {
        const prev30 = tagCounts30.get(key);
        if (prev30) {
          prev30.count += 1;
          if (ts > prev30.lastUsed) {
            prev30.lastUsed = ts;
            prev30.tag = tag;
          }
        } else {
          tagCounts30.set(key, { tag, key, count: 1, lastUsed: ts });
        }
      }
    }
  }
  const sortLedgerTags = (a, b) => (
    (b.count - a.count) ||
    b.lastUsed.localeCompare(a.lastUsed) ||
    a.tag.localeCompare(b.tag)
  );
  const topTags = [...tagCounts30.values()].sort(sortLedgerTags).slice(0, 12);
  const allTags = [...tagCountsAll.values()].sort(sortLedgerTags);

  const monthSummaries = [];
  if (range === 'yearly' && !isCustomDateRange) {
    for (let m = 1; m <= 12; m++) {
      const prefix = `${yearKey}-${String(m).padStart(2, '0')}`;
      const mEntries = entries.filter((e) => e.entryDate && e.entryDate.startsWith(prefix));
      monthSummaries.push({
        month: m,
        count: mEntries.length,
        summaryByCurrency: summarizeLedgerByCurrency(mEntries)
      });
    }
  }

  return {
    todayStr,
    isCustomDateRange,
    rangeStart,
    rangeEnd,
    entries,
    dueReminders,
    summaryByCurrency,
    monthSummaries,
    rangeCounts,
    availableCurrencies,
    topTags,
    allTags
  };
}

export async function buildLedgerCsvExport() {
  const [cats, entriesRaw] = await Promise.all([
    listLedgerCategories(),
    getAllFromStore('ledger_entries')
  ]);
  const catMap = new Map(cats.map((c) => [c.id, c]));
  const catBySync = new Map(cats.map((c) => [c.syncId, c]));
  const entries = entriesRaw
    .filter((e) => !e.deletedAt)
    .sort((a, b) => b.entryDate.localeCompare(a.entryDate) || (b.id - a.id));

  const repeatLabel = (e) => {
    if (!e.repeatRule || e.repeatRule === 'none') return '';
    const map = {
      daily: '每日',
      weekly: '每週',
      monthly: '每月',
      yearly: '每年',
      custom_days: `每 ${e.repeatInterval || 1} 天`
    };
    let text = map[e.repeatRule] || e.repeatRule;
    if (e.repeatMaxCount) {
      text += ` (${e.repeatCurrentIndex || 1}/${e.repeatMaxCount}期)`;
    }
    return text;
  };

  let out = '\uFEFF';
  out += 'ID,日期,類型,狀態,金額,幣別,分類,編號/標籤,週期/分期,提前提醒(天),備註,建立時間\r\n';
  for (const e of entries) {
    const cat = e.categoryId != null ? catMap.get(e.categoryId) : null;
    let catName = '未分類';
    if (cat) {
      const parent = cat.parentSyncId ? catBySync.get(cat.parentSyncId) : null;
      catName = parent ? `${parent.name} / ${cat.name}` : cat.name;
    }
    const row = [
      String(e.id),
      csvEscape(e.entryDate || ''),
      csvEscape(e.entryType === 'income' ? '收入' : '支出'),
      csvEscape(e.status === 'planned' ? '預約收支' : '已實收支'),
      String(e.amount ?? 0),
      csvEscape(e.currency || 'NTD'),
      csvEscape(catName),
      csvEscape(e.refCode || ''),
      csvEscape(repeatLabel(e)),
      e.remindDaysBefore != null ? String(e.remindDaysBefore) : '',
      csvEscape(e.notes || ''),
      csvEscape(e.createdAt || '')
    ].join(',');
    out += row + '\r\n';
  }
  return out;
}
