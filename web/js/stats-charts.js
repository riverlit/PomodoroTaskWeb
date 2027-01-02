/**
 * PomodoroTaskWeb — Phase 5.1 Pure Native SVG Statistics Charts Module
 * Zero external dependencies, offline-ready, pure aggregation + SVG rendering.
 */

const TAG_PALETTE = [
  '#4a89dc', // blue
  '#e05a47', // tomato red
  '#2f9e73', // emerald
  '#8b5cf6', // violet
  '#f59e0b', // amber
  '#06b6d4'  // cyan
];
const OTHER_COLOR = '#cbd5e1';
const UNCAT_COLOR = '#94a3b8';

// ---------- Pure Helpers ----------

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatMinutesShort(mins) {
  const m = Math.max(0, Math.round(Number(mins) || 0));
  if (m < 60) return `${m}分`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r > 0 ? `${h}時${r}分` : `${h}時`;
}

export function formatMinutesCompact(mins) {
  const m = Math.max(0, Math.round(Number(mins) || 0));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r > 0 ? `${h}h ${r}m` : `${h}h`;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatYmdLocal(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseYmdLocal(str) {
  if (!str || typeof str !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const da = Number(m[3]);
  const d = new Date(y, mo, da);
  if (d.getFullYear() !== y || d.getMonth() !== mo || d.getDate() !== da) return null;
  return d;
}

function addDaysLocal(d, days) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

function mondayOfLocal(d) {
  const dow = d.getDay();
  const offset = dow === 0 ? -6 : 1 - dow;
  return addDaysLocal(d, offset);
}

/**
 * Extract all `#`-prefixed hashtags from `refCode` (including pure numeric like `#12345`).
 * Pure codes without `#` (e.g. `RM-12345`) are ignored.
 * Deduplicates case-insensitively while preserving first-seen casing.
 */
const _tagParseCache = new Map();

export function extractHashTags(refCode) {
  if (!refCode || typeof refCode !== 'string') return [];
  const raw = refCode.trim();
  if (!raw || !raw.includes('#')) return [];
  const cached = _tagParseCache.get(raw);
  if (cached) return cached;
  const matches = raw.matchAll(/#([^\s,，、;；#]+)/g);
  const seen = new Set();
  const tags = [];
  for (const m of matches) {
    const token = (m[1] || '').trim();
    if (!token) continue;
    const key = token.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tags.push(token);
    }
  }
  if (_tagParseCache.size > 4000) _tagParseCache.clear();
  _tagParseCache.set(raw, tags);
  return tags;
}

/**
 * Compute Set of hidden category IDs (including children of hidden parent categories).
 */
export function buildHiddenCategoryIdSet(categories = []) {
  const active = (categories || []).filter((c) => c && !c.deletedAt);
  const hiddenSyncIds = new Set(active.filter((c) => c.isHidden && c.syncId).map((c) => c.syncId));
  const hiddenParentIds = new Set(active.filter((c) => c.isHidden && c.id != null).map((c) => c.id));
  const hiddenIds = new Set();
  for (const c of active) {
    if (
      c.isHidden ||
      (c.parentSyncId && hiddenSyncIds.has(c.parentSyncId)) ||
      (c.parentId != null && hiddenParentIds.has(c.parentId))
    ) {
      hiddenIds.add(c.id);
    }
  }
  return hiddenIds;
}

/**
 * Collect distinct `#tags` across all tasks (excluding hidden categories) sorted by
 * most recently used desc, then frequency desc, then name asc.
 */
export function extractActiveHashPrefix(text, cursorPos = null) {
  const raw = String(text || '');
  const pos = (typeof cursorPos === 'number' && cursorPos >= 0) ? Math.min(raw.length, cursorPos) : raw.length;
  const before = raw.slice(0, pos);
  const m = /(?:^|[\s,，、;；])(#?([^\s,，、;；#]+))$/.exec(before);
  if (!m) return null;
  const token = m[1];
  const prefix = m[2];
  return {
    prefix,
    token,
    hasHash: token.startsWith('#'),
    start: before.length - token.length,
    end: before.length
  };
}

/**
 * Resolve smart `#tag` suggestion list (Plan A + pinned selected tags):
 * - Only enters prefix-search mode when the input is actively focused AND the active token
 *   matches >= 1 known tag AND is NOT already a lone exact completed `#tag`.
 * - Otherwise displays currently selected tags pinned at the front (highlighted), followed
 *   by the recent frequent tags up to `Math.max(limit, selected.length)`.
 */
export function resolveTagSuggestionList({
  text = '',
  cursorPos = null,
  isFocused = false,
  allTags = [],
  frequentTags = [],
  selectedTags = [],
  limit = 12
} = {}) {
  if (isFocused) {
    const activePrefix = extractActiveHashPrefix(text, cursorPos);
    if (activePrefix) {
      const pLower = activePrefix.prefix.toLowerCase();
      const matched = [];
      const seen = new Set();
      for (const raw of allTags || []) {
        const tg = String(raw || '').replace(/^#+/, '').trim();
        if (!tg) continue;
        const k = tg.toLowerCase();
        if (k.startsWith(pLower) && !seen.has(k)) {
          seen.add(k);
          matched.push(tg);
          if (matched.length >= limit) break;
        }
      }
      const isCompletedExactHash =
        activePrefix.hasHash &&
        matched.length === 1 &&
        matched[0].toLowerCase() === pLower;
      if (matched.length > 0 && !isCompletedExactHash) {
        return { mode: 'prefix', prefix: activePrefix, tags: matched };
      }
    }
  }

  const combined = [];
  const seen = new Set();
  for (const raw of selectedTags || []) {
    const tg = String(raw || '').replace(/^#+/, '').trim();
    if (!tg) continue;
    const k = tg.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      combined.push(tg);
    }
  }
  const targetCap = Math.max(limit, combined.length);
  for (const raw of frequentTags || []) {
    const tg = String(raw || '').replace(/^#+/, '').trim();
    if (!tg) continue;
    const k = tg.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      combined.push(tg);
      if (combined.length >= targetCap) break;
    }
  }
  return { mode: 'frequent', prefix: null, tags: combined };
}

function shiftYmdDaysLocal(ymd, delta) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
  d.setDate(d.getDate() + delta);
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

export function collectAllHashTags(tasks, categories = null) {
  const hiddenCatIds = categories ? buildHiddenCategoryIdSet(categories) : null;
  const meta = new Map();
  for (const t of tasks || []) {
    if (!t || t.deletedAt || !t.refCode) continue;
    if (hiddenCatIds && t.categoryId != null && hiddenCatIds.has(t.categoryId)) continue;
    const tags = extractHashTags(t.refCode);
    if (!tags.length) continue;
    const ts = String(t.updatedAt || t.createdAt || t.scheduledDate || '');
    for (const tag of tags) {
      const k = tag.toLowerCase();
      const prev = meta.get(k);
      if (!prev) {
        meta.set(k, { display: tag, lastUsed: ts, count: 1 });
      } else {
        prev.count += 1;
        if (ts > prev.lastUsed) {
          prev.lastUsed = ts;
          prev.display = tag;
        }
      }
    }
  }
  return [...meta.values()]
    .sort((a, b) =>
      (b.count - a.count) ||
      b.lastUsed.localeCompare(a.lastUsed) ||
      a.display.localeCompare(b.display)
    )
    .map((m) => m.display);
}

export function collectRecentFrequentHashTags(tasks, {
  limit = 12,
  days = 30,
  todayYmd = null,
  dayStartHour = 0,
  categories = null
} = {}) {
  const hiddenCatIds = categories ? buildHiddenCategoryIdSet(categories) : null;
  const now = new Date();
  const fallbackToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const endYmd = /^\d{4}-\d{2}-\d{2}$/.test(String(todayYmd || '')) ? todayYmd : fallbackToday;
  const cutoff = shiftYmdDaysLocal(endYmd, -(Math.max(1, Number(days) || 30) - 1));
  const meta = new Map();

  for (const t of tasks || []) {
    if (!t || t.deletedAt || !t.refCode) continue;
    if (hiddenCatIds && t.categoryId != null && hiddenCatIds.has(t.categoryId)) continue;
    const tags = extractHashTags(t.refCode);
    if (!tags.length) continue;

    const sched = (t.scheduledDate && /^\d{4}-\d{2}-\d{2}$/.test(t.scheduledDate)) ? t.scheduledDate : null;
    const compDate = t.completedAt ? logicalDateOfTimestamp(t.completedAt, dayStartHour) : null;
    const updDate = t.updatedAt ? logicalDateOfTimestamp(t.updatedAt, dayStartHour) : null;
    const creDate = t.createdAt ? logicalDateOfTimestamp(t.createdAt, dayStartHour) : null;
    const inWindow = (d) => Boolean(d && d >= cutoff && d <= endYmd);
    if (!(inWindow(sched) || inWindow(compDate) || inWindow(updDate) || inWindow(creDate))) {
      continue;
    }

    const ts = String(t.updatedAt || t.createdAt || t.scheduledDate || '');
    for (const tag of tags) {
      const k = tag.toLowerCase();
      const prev = meta.get(k);
      if (!prev) {
        meta.set(k, { display: tag, lastUsed: ts, count: 1 });
      } else {
        prev.count += 1;
        if (ts > prev.lastUsed) {
          prev.lastUsed = ts;
          prev.display = tag;
        }
      }
    }
  }
  return [...meta.values()]
    .sort((a, b) =>
      (b.count - a.count) ||
      b.lastUsed.localeCompare(a.lastUsed) ||
      a.display.localeCompare(b.display)
    )
    .slice(0, limit)
    .map((m) => m.display);
}

/**
 * Collect top `#tag` chips ordered by frequency desc, then lastUsed desc.
 */
export function collectRecentHashTags(tasks, limit = 12, categories = null) {
  const hiddenCatIds = categories ? buildHiddenCategoryIdSet(categories) : null;
  const meta = new Map();
  for (const t of tasks || []) {
    if (!t || t.deletedAt || !t.refCode) continue;
    if (hiddenCatIds && t.categoryId != null && hiddenCatIds.has(t.categoryId)) continue;
    const tags = extractHashTags(t.refCode);
    if (!tags.length) continue;
    const ts = String(t.updatedAt || t.createdAt || t.scheduledDate || '');
    for (const tag of tags) {
      const k = tag.toLowerCase();
      const prev = meta.get(k);
      if (!prev) {
        meta.set(k, { display: tag, lastUsed: ts, count: 1 });
      } else {
        prev.count += 1;
        if (ts > prev.lastUsed) {
          prev.lastUsed = ts;
          prev.display = tag;
        }
      }
    }
  }
  return [...meta.values()]
    .sort((a, b) =>
      b.lastUsed.localeCompare(a.lastUsed) ||
      (b.count - a.count) ||
      a.display.localeCompare(b.display)
    )
    .slice(0, limit)
    .map((m) => m.display);
}

/**
 * Convert a timestamp string (`YYYY-MM-DD HH:mm:ss` or ISO) into logical `YYYY-MM-DD`
 * respecting `dayStartHour` (0..6).
 */
export function logicalDateOfTimestamp(tsStr, dayStartHour = 0) {
  if (!tsStr || typeof tsStr !== 'string') return null;
  const rolloverH = Math.max(0, Math.min(6, Math.round(Number(dayStartHour) || 0)));
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(tsStr.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const da = Number(m[3]);
  const hh = m[4] !== undefined ? Number(m[4]) : 12;
  const mm = m[5] !== undefined ? Number(m[5]) : 0;
  const ss = m[6] !== undefined ? Number(m[6]) : 0;
  const dt = new Date(y, mo, da, hh, mm, ss);
  if (rolloverH > 0) {
    dt.setTime(dt.getTime() - rolloverH * 3600000);
  }
  return formatYmdLocal(dt);
}

/**
 * Compute date window metadata for the given range & anchorDate (`YYYY-MM-DD`).
 */
export function getRangeWindow(range, anchorDateStr) {
  const anchor = parseYmdLocal(anchorDateStr) || new Date();
  const dailyD = formatYmdLocal(anchor);
  const weekMon = mondayOfLocal(anchor);
  const weekSun = addDaysLocal(weekMon, 6);
  const weekStart = formatYmdLocal(weekMon);
  const weekEnd = formatYmdLocal(weekSun);

  const monthFirst = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const nextMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1);
  const monthKey = `${anchor.getFullYear()}-${pad2(anchor.getMonth() + 1)}`;
  const monthStart = formatYmdLocal(monthFirst);
  const monthEnd = formatYmdLocal(addDaysLocal(nextMonth, -1));
  const monthWeekMin = formatYmdLocal(addDaysLocal(monthFirst, -6));

  const yearKey = String(anchor.getFullYear());
  const yearStart = `${yearKey}-01-01`;
  const yearEnd = `${yearKey}-12-31`;

  const wdNames = ['日', '一', '二', '三', '四', '五', '六'];

  if (range === 'daily') {
    return {
      range,
      anchorDate: dailyD,
      startDate: dailyD,
      endDate: dailyD,
      monthKey,
      yearKey,
      monthWeekMin,
      label: `${dailyD} (${wdNames[anchor.getDay()]})`,
      shortLabel: `${pad2(anchor.getMonth() + 1)}/${pad2(anchor.getDate())} (${wdNames[anchor.getDay()]})`
    };
  }
  if (range === 'weekly') {
    return {
      range,
      anchorDate: dailyD,
      startDate: weekStart,
      endDate: weekEnd,
      monthKey,
      yearKey,
      monthWeekMin,
      label: `${weekStart} ~ ${weekEnd}`,
      shortLabel: `${pad2(weekMon.getMonth() + 1)}/${pad2(weekMon.getDate())} ~ ${pad2(weekSun.getMonth() + 1)}/${pad2(weekSun.getDate())}`
    };
  }
  if (range === 'monthly') {
    return {
      range,
      anchorDate: dailyD,
      startDate: monthStart,
      endDate: monthEnd,
      monthKey,
      yearKey,
      monthWeekMin,
      label: `${anchor.getFullYear()} 年 ${anchor.getMonth() + 1} 月`,
      shortLabel: `${anchor.getFullYear()}/${pad2(anchor.getMonth() + 1)}`
    };
  }
  if (range === 'yearly') {
    return {
      range,
      anchorDate: dailyD,
      startDate: yearStart,
      endDate: yearEnd,
      monthKey,
      yearKey,
      monthWeekMin,
      label: `${yearKey} 年`,
      shortLabel: `${yearKey} 年`
    };
  }
  return {
    range: 'all',
    anchorDate: dailyD,
    startDate: null,
    endDate: null,
    monthKey,
    yearKey,
    monthWeekMin,
    label: '全部歷史紀錄',
    shortLabel: '全部紀錄'
  };
}

export function shiftAnchorDate(range, anchorDateStr, delta) {
  const anchor = parseYmdLocal(anchorDateStr) || new Date();
  if (range === 'daily') {
    return formatYmdLocal(addDaysLocal(anchor, delta));
  }
  if (range === 'weekly') {
    return formatYmdLocal(addDaysLocal(anchor, delta * 7));
  }
  if (range === 'monthly') {
    const targetMonth = anchor.getMonth() + delta;
    const d = new Date(anchor.getFullYear(), targetMonth, 1);
    const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    return formatYmdLocal(new Date(d.getFullYear(), d.getMonth(), Math.min(anchor.getDate(), maxDay)));
  }
  if (range === 'yearly') {
    const y = anchor.getFullYear() + delta;
    const maxDay = new Date(y, anchor.getMonth() + 1, 0).getDate();
    return formatYmdLocal(new Date(y, anchor.getMonth(), Math.min(anchor.getDate(), maxDay)));
  }
  return formatYmdLocal(anchor);
}

export function getTaskStatsWindow({
  range = 'weekly',
  anchorDate = null,
  dateFrom = null,
  dateTo = null,
  todayStr = null
} = {}) {
  const today = parseYmdLocal(todayStr) ? todayStr : formatYmdLocal(new Date());
  let f = dateFrom && parseYmdLocal(dateFrom) ? dateFrom.trim() : null;
  let t = dateTo && parseYmdLocal(dateTo) ? dateTo.trim() : null;
  if (f && t && f > t) {
    const tmp = f;
    f = t;
    t = tmp;
  }
  if (f || t) {
    const fmtCompact = (ymd) => {
      if (!ymd) return '';
      const curY = today.slice(0, 4);
      return ymd.startsWith(`${curY}-`) ? ymd.slice(5).replace('-', '/') : ymd.replace(/-/g, '/');
    };
    let label = '';
    let shortLabel = '';
    if (f && t) {
      label = f === t ? f : `${f} ~ ${t}`;
      shortLabel = f === t ? fmtCompact(f) : `${fmtCompact(f)}~${fmtCompact(t)}`;
    } else if (f) {
      label = `${f} 起`;
      shortLabel = `${fmtCompact(f)} 起`;
    } else {
      label = `至 ${t}`;
      shortLabel = `至 ${fmtCompact(t)}`;
    }
    const base = getRangeWindow(range || 'weekly', anchorDate || today);
    return {
      ...base,
      range: 'custom',
      isCustomRange: true,
      anchorDate: anchorDate || today,
      startDate: f,
      endDate: t,
      label,
      shortLabel
    };
  }
  const base = getRangeWindow(range || 'weekly', anchorDate || today);
  return {
    ...base,
    isCustomRange: false
  };
}

function isLogicalDateInWindow(ld, win) {
  if (!ld) return false;
  if (win.startDate && ld < win.startDate) return false;
  if (win.endDate && ld > win.endDate) return false;
  return true;
}

function matchesTaskRange(t, win) {
  const st = t.scheduleType || (t.scheduledDate ? 'day' : 'none');
  const sd = t.scheduledDate;
  if (win.range === 'custom') {
    if (st === 'none' || !sd) return false;
    let tStart = null;
    let tEnd = null;
    if (st === 'day' && parseYmdLocal(sd)) {
      tStart = sd;
      tEnd = sd;
    } else if (st === 'week') {
      const mon = parseYmdLocal(sd);
      if (mon) {
        tStart = sd;
        tEnd = formatYmdLocal(addDaysLocal(mon, 6));
      }
    } else if (st === 'month' && /^\d{4}-\d{2}$/.test(sd)) {
      const [yy, mm] = sd.split('-').map(Number);
      const last = new Date(yy, mm, 0);
      tStart = `${sd}-01`;
      tEnd = formatYmdLocal(last);
    } else if (st === 'year' && /^\d{4}$/.test(sd)) {
      tStart = `${sd}-01-01`;
      tEnd = `${sd}-12-31`;
    }
    if (!tStart || !tEnd) return false;
    if (win.startDate && tEnd < win.startDate) return false;
    if (win.endDate && tStart > win.endDate) return false;
    return true;
  }
  if (win.range === 'daily') {
    return st === 'day' && sd === win.startDate;
  }
  if (win.range === 'weekly') {
    return (
      (st === 'day' && sd && sd >= win.startDate && sd <= win.endDate) ||
      (st === 'week' && sd === win.startDate)
    );
  }
  if (win.range === 'monthly') {
    return (
      (st === 'day' && sd && sd >= win.startDate && sd <= win.endDate) ||
      (st === 'week' && sd && sd >= win.monthWeekMin && sd <= win.endDate) ||
      (st === 'month' && sd === win.monthKey)
    );
  }
  if (win.range === 'yearly') {
    return (
      (st === 'day' || st === 'week' || st === 'month' || st === 'year') &&
      Boolean(sd && sd.startsWith(win.yearKey))
    );
  }
  return true;
}

function isFocusSession(s) {
  return s && !s.deletedAt && (s.phase === 'work' || s.phase === 'work_partial' || s.phase === 'manual');
}

function isBreakSession(s) {
  return s && !s.deletedAt && (
    s.phase === 'shortBreak' ||
    s.phase === 'longBreak' ||
    s.phase === 'short_break' ||
    s.phase === 'long_break'
  );
}

function isCountedTimeSession(s, includeBreak = false) {
  return isFocusSession(s) || (includeBreak && isBreakSession(s));
}

function getTaskCompletionLogicalDate(t, dayStartHour) {
  if (!t || !t.isCompleted) return null;
  if (t.completedAt) {
    const ld = logicalDateOfTimestamp(t.completedAt, dayStartHour);
    if (ld) return ld;
  }
  if (t.scheduleType === 'day' && t.scheduledDate && /^\d{4}-\d{2}-\d{2}$/.test(t.scheduledDate)) {
    return t.scheduledDate;
  }
  if (t.updatedAt) {
    const ld = logicalDateOfTimestamp(t.updatedAt, dayStartHour);
    if (ld) return ld;
  }
  return null;
}

// ---------- Main Aggregation Engine ----------

/**
 * Aggregate categories, `#tags`, KPIs, and trend series for a given range & anchor date.
 */
export function computeStatsData({
  categories = [],
  tasks = [],
  sessions = [],
  range = 'weekly',
  anchorDate,
  dateFrom = null,
  dateTo = null,
  dayStartHour = 0,
  includeUncat = true,
  statsTimeMode = 'focus'
}) {
  const includeBreak = statsTimeMode === 'cycle';
  const win = getTaskStatsWindow({ range, anchorDate, dateFrom, dateTo });
  const hiddenCatIds = buildHiddenCategoryIdSet(categories);
  const activeCats = (categories || []).filter((c) => c && !c.deletedAt && !hiddenCatIds.has(c.id));
  const rawActiveTasks = (tasks || []).filter((t) => t && !t.deletedAt);
  const activeTasks = rawActiveTasks.filter((t) => t.categoryId == null || !hiddenCatIds.has(t.categoryId));

  const rawTaskById = new Map();
  const rawTaskBySyncId = new Map();
  for (const t of rawActiveTasks) {
    if (t.id != null) rawTaskById.set(t.id, t);
    if (t.syncId) rawTaskBySyncId.set(t.syncId, t);
  }
  const activeSessions = (sessions || []).filter((s) => {
    if (!s || s.deletedAt) return false;
    const t = (s.taskId != null && rawTaskById.get(s.taskId)) || (s.taskSyncId && rawTaskBySyncId.get(s.taskSyncId)) || null;
    if (t && t.categoryId != null && hiddenCatIds.has(t.categoryId)) return false;
    return true;
  });

  const catById = new Map();
  const catBySyncId = new Map();
  for (const c of activeCats) {
    catById.set(c.id, c);
    if (c.syncId) catBySyncId.set(c.syncId, c);
  }

  // Build 2-level hierarchy map (strictly max 2 levels: top-level parent -> children)
  const childrenByParentSyncId = new Map();
  for (const c of activeCats) {
    const parent = c.parentSyncId ? catBySyncId.get(c.parentSyncId) : null;
    if (parent && parent.syncId !== c.syncId && !parent.parentSyncId) {
      if (!childrenByParentSyncId.has(parent.syncId)) {
        childrenByParentSyncId.set(parent.syncId, []);
      }
      childrenByParentSyncId.get(parent.syncId).push(c);
    }
  }
  const hasHierarchy = childrenByParentSyncId.size > 0;

  function getValidParentCat(cat) {
    if (!cat || !cat.parentSyncId) return null;
    const p = catBySyncId.get(cat.parentSyncId);
    if (p && p.syncId !== cat.syncId && !p.parentSyncId) return p;
    return null;
  }

  const taskById = new Map();
  const taskBySyncId = new Map();
  for (const t of activeTasks) {
    if (t.id != null) taskById.set(t.id, t);
    if (t.syncId) taskBySyncId.set(t.syncId, t);
  }

  function resolveTaskForSession(s) {
    if (s.taskId != null && taskById.has(s.taskId)) return taskById.get(s.taskId);
    if (s.taskSyncId && taskBySyncId.has(s.taskSyncId)) return taskBySyncId.get(s.taskSyncId);
    return null;
  }

  const scopedTasks = includeUncat
    ? activeTasks
    : activeTasks.filter((t) => t.categoryId != null && catById.has(t.categoryId));
  const scopedSessions = includeUncat
    ? activeSessions
    : activeSessions.filter((s) => {
        const t = resolveTaskForSession(s);
        return Boolean(t && t.categoryId != null && catById.has(t.categoryId));
      });

  // 1. Filter sessions in window & compute KPI focus metrics
  let totalFocusSecs = 0;
  let totalManualSecs = 0;
  let totalBreakSecs = 0;
  let totalPomodoros = 0;

  const catFocusSecs = new Map(); // catId (or 'uncat') -> seconds
  const tagFocusSecs = new Map(); // tagKey -> seconds
  const tagDisplay = new Map();   // tagKey -> original casing
  let hasMultiTagInFocus = false;
  let dedupTagFocusSecs = 0;

  for (const s of scopedSessions) {
    if (!isCountedTimeSession(s, includeBreak)) continue;
    const ld = logicalDateOfTimestamp(s.endedAt, dayStartHour);
    if (!isLogicalDateInWindow(ld, win)) continue;

    const secs = Math.max(0, Number(s.durationSeconds) || 0);
    if (s.phase === 'work') {
      totalPomodoros += 1;
      totalFocusSecs += secs;
    } else if (s.phase === 'work_partial') {
      totalFocusSecs += secs;
    } else if (s.phase === 'manual') {
      totalManualSecs += secs;
    } else if (includeBreak && isBreakSession(s)) {
      totalBreakSecs += secs;
    }

    const task = resolveTaskForSession(s);
    const catKey = task && task.categoryId != null && catById.has(task.categoryId)
      ? task.categoryId
      : 'uncat';
    catFocusSecs.set(catKey, (catFocusSecs.get(catKey) || 0) + secs);

    if (task && task.refCode) {
      const tags = extractHashTags(task.refCode);
      if (tags.length > 0) dedupTagFocusSecs += secs;
      if (tags.length > 1 && secs > 0) hasMultiTagInFocus = true;
      for (const tag of tags) {
        const k = tag.toLowerCase();
        if (!tagDisplay.has(k)) tagDisplay.set(k, tag);
        tagFocusSecs.set(k, (tagFocusSecs.get(k) || 0) + secs);
      }
    }
  }

  // 2. Filter tasks in window & compute task counts per category / tag
  const catCompleted = new Map();
  const catTotal = new Map();
  const tagCompleted = new Map();
  const tagTotal = new Map();
  let completedTasks = 0;
  let totalTasks = 0;
  let hasMultiTagInTasks = false;
  let dedupTagCompleted = 0;
  let dedupTagTotal = 0;

  for (const t of scopedTasks) {
    if (!matchesTaskRange(t, win)) continue;
    totalTasks += 1;
    if (t.isCompleted) completedTasks += 1;

    const catKey = t.categoryId != null && catById.has(t.categoryId)
      ? t.categoryId
      : 'uncat';
    catTotal.set(catKey, (catTotal.get(catKey) || 0) + 1);
    if (t.isCompleted) {
      catCompleted.set(catKey, (catCompleted.get(catKey) || 0) + 1);
    }

    if (t.refCode) {
      const tags = extractHashTags(t.refCode);
      if (tags.length > 0) {
        dedupTagTotal += 1;
        if (t.isCompleted) dedupTagCompleted += 1;
      }
      if (tags.length > 1) hasMultiTagInTasks = true;
      for (const tag of tags) {
        const k = tag.toLowerCase();
        if (!tagDisplay.has(k)) tagDisplay.set(k, tag);
        tagTotal.set(k, (tagTotal.get(k) || 0) + 1);
        if (t.isCompleted) {
          tagCompleted.set(k, (tagCompleted.get(k) || 0) + 1);
        }
      }
    }
  }

  // 3. Build Category Breakdown (flat / grouped by top-level parent / per-parent drill-down)
  const allCatKeys = new Set([
    ...catFocusSecs.keys(),
    ...catCompleted.keys(),
    ...catTotal.keys()
  ]);

  // 3a. Flat rows (all categories with hierarchy context labels)
  const flatCatRows = [];
  for (const key of allCatKeys) {
    const cat = key === 'uncat' ? null : catById.get(key);
    const parent = getValidParentCat(cat);
    const hasKids = Boolean(cat && cat.syncId && childrenByParentSyncId.has(cat.syncId));
    let displayName = '未分類';
    if (cat) {
      if (parent) {
        displayName = `${parent.name} › ${cat.name}`;
      } else if (hasKids) {
        displayName = `${cat.name}(其他)`;
      } else {
        displayName = cat.name;
      }
    }
    flatCatRows.push({
      id: key,
      name: displayName,
      color: cat ? (cat.color || '#4a89dc') : UNCAT_COLOR,
      focusMinutes: Math.round((catFocusSecs.get(key) || 0) / 60),
      focusSeconds: catFocusSecs.get(key) || 0,
      completedCount: catCompleted.get(key) || 0,
      totalCount: catTotal.get(key) || 0
    });
  }

  // 3b. Grouped rows (aggregate children into top-level parent)
  const groupAcc = new Map(); // rootKey ('uncat' | rootCat.id) -> accumulator
  for (const key of allCatKeys) {
    const cat = key === 'uncat' ? null : catById.get(key);
    const parent = getValidParentCat(cat);
    const rootCat = parent || cat;
    const rootKey = rootCat ? rootCat.id : 'uncat';
    const hasKids = Boolean(rootCat && rootCat.syncId && childrenByParentSyncId.has(rootCat.syncId));

    if (!groupAcc.has(rootKey)) {
      groupAcc.set(rootKey, {
        id: rootKey,
        name: rootCat ? rootCat.name : '未分類',
        color: rootCat ? (rootCat.color || '#4a89dc') : UNCAT_COLOR,
        focusSeconds: 0,
        completedCount: 0,
        totalCount: 0,
        drillSyncId: hasKids ? rootCat.syncId : null
      });
    }
    const acc = groupAcc.get(rootKey);
    acc.focusSeconds += catFocusSecs.get(key) || 0;
    acc.completedCount += catCompleted.get(key) || 0;
    acc.totalCount += catTotal.get(key) || 0;
  }
  const groupCatRows = [...groupAcc.values()].map((acc) => ({
    ...acc,
    focusMinutes: Math.round(acc.focusSeconds / 60)
  }));

  function buildMetricList(rows, metric, topLimit = null) {
    const field =
      metric === 'completed' ? 'completedCount'
        : metric === 'total' ? 'totalCount'
          : 'focusMinutes';

    const nonZero = rows
      .filter((r) => (r[field] || 0) > 0)
      .sort((a, b) => {
        const diff = (b[field] || 0) - (a[field] || 0);
        if (diff !== 0) return diff;
        if (metric === 'focus') return (b.focusSeconds || 0) - (a.focusSeconds || 0);
        return a.name.localeCompare(b.name);
      });

    let items = nonZero.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      value: r[field],
      drillSyncId: r.drillSyncId || null,
      isOther: false
    }));

    if (topLimit && items.length > topLimit) {
      const top = items.slice(0, topLimit);
      const rest = items.slice(topLimit);
      const restSum = rest.reduce((acc, it) => acc + it.value, 0);
      top.push({
        id: '__other__',
        name: `其他 (${rest.length})`,
        color: OTHER_COLOR,
        value: restSum,
        drillSyncId: null,
        isOther: true
      });
      items = top;
    }

    // Assign palette colors for tag items (non-other)
    if (topLimit) {
      items.forEach((it, idx) => {
        if (!it.isOther) {
          it.color = TAG_PALETTE[idx % TAG_PALETTE.length];
        }
      });
    }

    const total = items.reduce((acc, it) => acc + it.value, 0);
    return {
      items: items.map((it) => ({
        ...it,
        percent: total > 0 ? Math.round((it.value / total) * 1000) / 10 : 0
      })),
      total
    };
  }

  const categoryCharts = {
    focus: buildMetricList(groupCatRows, 'focus', null),
    completed: buildMetricList(groupCatRows, 'completed', null),
    total: buildMetricList(groupCatRows, 'total', null)
  };

  const categoryFlatCharts = {
    focus: buildMetricList(flatCatRows, 'focus', null),
    completed: buildMetricList(flatCatRows, 'completed', null),
    total: buildMetricList(flatCatRows, 'total', null)
  };

  // 3c. Per-parent drill-down charts
  const categoryDrillCharts = {};
  for (const [parentSyncId, kids] of childrenByParentSyncId.entries()) {
    const parent = catBySyncId.get(parentSyncId);
    if (!parent) continue;
    const drillRows = [];
    // Direct tasks/sessions on parent itself -> "<Parent>(其他)"
    const pFocus = catFocusSecs.get(parent.id) || 0;
    const pComp = catCompleted.get(parent.id) || 0;
    const pTot = catTotal.get(parent.id) || 0;
    if (pFocus > 0 || pComp > 0 || pTot > 0) {
      drillRows.push({
        id: parent.id,
        name: `${parent.name}(其他)`,
        color: parent.color || '#4a89dc',
        focusMinutes: Math.round(pFocus / 60),
        focusSeconds: pFocus,
        completedCount: pComp,
        totalCount: pTot
      });
    }
    for (const child of kids) {
      const cFocus = catFocusSecs.get(child.id) || 0;
      const cComp = catCompleted.get(child.id) || 0;
      const cTot = catTotal.get(child.id) || 0;
      if (cFocus > 0 || cComp > 0 || cTot > 0) {
        drillRows.push({
          id: child.id,
          name: child.name,
          color: child.color || '#4a89dc',
          focusMinutes: Math.round(cFocus / 60),
          focusSeconds: cFocus,
          completedCount: cComp,
          totalCount: cTot
        });
      }
    }
    categoryDrillCharts[parentSyncId] = {
      parentSyncId,
      parentName: parent.name,
      parentColor: parent.color || '#4a89dc',
      focus: buildMetricList(drillRows, 'focus', null),
      completed: buildMetricList(drillRows, 'completed', null),
      total: buildMetricList(drillRows, 'total', null)
    };
  }

  // 4. Build `#Tag` Breakdown (Top 6 + Other = max 7 slices)
  const allTagKeys = new Set([
    ...tagFocusSecs.keys(),
    ...tagCompleted.keys(),
    ...tagTotal.keys()
  ]);
  const tagRows = [];
  for (const k of allTagKeys) {
    tagRows.push({
      id: k,
      name: `#${tagDisplay.get(k) || k}`,
      color: TAG_PALETTE[0],
      focusMinutes: Math.round((tagFocusSecs.get(k) || 0) / 60),
      focusSeconds: tagFocusSecs.get(k) || 0,
      completedCount: tagCompleted.get(k) || 0,
      totalCount: tagTotal.get(k) || 0
    });
  }

  const tagCharts = {
    focus: { ...buildMetricList(tagRows, 'focus', 6), dedupTotal: Math.round(dedupTagFocusSecs / 60) },
    completed: { ...buildMetricList(tagRows, 'completed', 6), dedupTotal: dedupTagCompleted },
    total: { ...buildMetricList(tagRows, 'total', 6), dedupTotal: dedupTagTotal },
    hasMultiTag: hasMultiTagInFocus || hasMultiTagInTasks
  };

  // 5. Build Trend Series
  const trend = buildTrendSeries({
    win,
    activeTasks: scopedTasks,
    activeSessions: scopedSessions,
    dayStartHour,
    includeBreak
  });

  // 6. Build Top Parent Projects Ranking (parents with >= 1 child, aggregating parent + all children in window)
  const topParentProjects = buildTopParentProjects({
    activeTasks: scopedTasks,
    activeSessions: scopedSessions,
    catById,
    win,
    dayStartHour,
    includeBreak
  });

  const combinedSecs = totalFocusSecs + totalManualSecs + (includeBreak ? totalBreakSecs : 0);
  return {
    window: win,
    kpi: {
      totalFocusMinutes: Math.round(combinedSecs / 60),
      workFocusMinutes: Math.round(totalFocusSecs / 60),
      manualMinutes: Math.round(totalManualSecs / 60),
      breakMinutes: includeBreak ? Math.round(totalBreakSecs / 60) : 0,
      statsTimeMode: includeBreak ? 'cycle' : 'focus',
      totalPomodoros,
      completedTasks,
      totalTasks,
      completionRate: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0
    },
    categoryCharts,
    categoryFlatCharts,
    categoryDrillCharts,
    hasHierarchy,
    tagCharts,
    trend,
    topParentProjects
  };
}

function buildTopParentProjects({ activeTasks, activeSessions, catById, win, dayStartHour, includeBreak = false }) {
  const parentKeyOf = (t) => {
    if (!t) return null;
    if (t.parentSyncId) return `s:${t.parentSyncId}`;
    if (t.parentId != null) return `i:${t.parentId}`;
    return null;
  };
  const selfKeysOf = (t) => {
    const keys = [];
    if (t?.syncId) keys.push(`s:${t.syncId}`);
    if (t?.id != null) keys.push(`i:${t.id}`);
    return keys;
  };

  const childrenByParentKey = new Map();
  const taskById = new Map();
  const taskBySyncId = new Map();
  for (const t of activeTasks || []) {
    if (!t || t.deletedAt) continue;
    if (t.id != null) taskById.set(t.id, t);
    if (t.syncId) taskBySyncId.set(t.syncId, t);
    const pk = parentKeyOf(t);
    if (pk) {
      if (!childrenByParentKey.has(pk)) childrenByParentKey.set(pk, []);
      childrenByParentKey.get(pk).push(t);
    }
  }

  const parentEntries = new Map(); // canonicalKey -> entry
  const memberIdToParentKey = new Map();
  const memberSyncIdToParentKey = new Map();

  for (const t of activeTasks || []) {
    if (!t || t.deletedAt || parentKeyOf(t)) continue;
    const keys = selfKeysOf(t);
    let kids = [];
    let matchedKey = null;
    for (const k of keys) {
      const list = childrenByParentKey.get(k);
      if (list && list.length > 0) {
        kids = list;
        matchedKey = k;
        break;
      }
    }
    if (!matchedKey || kids.length === 0) continue;

    const cat = t.categoryId != null ? catById.get(t.categoryId) : null;
    parentEntries.set(matchedKey, {
      key: matchedKey,
      taskId: t.id,
      syncId: t.syncId || null,
      title: t.title || '(未命名)',
      categoryName: cat ? cat.name : '',
      categoryColor: cat ? (cat.color || '#6e9e83') : '',
      doneChildren: kids.filter((c) => c.isCompleted).length,
      totalChildren: kids.length,
      focusSeconds: 0,
      pomodoros: 0,
      directFocusSeconds: 0,
      directPomodoros: 0,
      childrenList: kids.map((c) => ({
        id: c.id,
        syncId: c.syncId || null,
        title: c.title || '(未命名)',
        isCompleted: Boolean(c.isCompleted),
        scheduleType: c.scheduleType || (c.scheduledDate ? 'day' : 'none'),
        scheduledDate: c.scheduledDate || null,
        focusSeconds: 0,
        pomodoros: 0
      }))
    });

    const registerMember = (m, childIdx) => {
      const target = { parentKey: matchedKey, childIdx };
      if (m.id != null) memberIdToParentKey.set(m.id, target);
      if (m.syncId) memberSyncIdToParentKey.set(m.syncId, target);
    };
    registerMember(t, -1);
    kids.forEach((c, idx) => registerMember(c, idx));
  }

  if (parentEntries.size === 0) return [];

  for (const s of activeSessions || []) {
    if (!isCountedTimeSession(s, includeBreak)) continue;
    const ld = logicalDateOfTimestamp(s.endedAt, dayStartHour);
    if (!isLogicalDateInWindow(ld, win)) continue;
    const t = (s.taskId != null && taskById.get(s.taskId)) || (s.taskSyncId && taskBySyncId.get(s.taskSyncId)) || null;
    const target = (t && t.id != null && memberIdToParentKey.get(t.id))
      || (t && t.syncId && memberSyncIdToParentKey.get(t.syncId))
      || (s.taskId != null && memberIdToParentKey.get(s.taskId))
      || (s.taskSyncId && memberSyncIdToParentKey.get(s.taskSyncId))
      || null;
    if (!target) continue;
    const entry = parentEntries.get(target.parentKey);
    if (!entry) continue;
    const secs = Math.max(0, Number(s.durationSeconds) || 0);
    entry.focusSeconds += secs;
    if (s.phase === 'work') entry.pomodoros += 1;
    if (target.childIdx === -1) {
      entry.directFocusSeconds += secs;
      if (s.phase === 'work') entry.directPomodoros += 1;
    } else if (entry.childrenList[target.childIdx]) {
      entry.childrenList[target.childIdx].focusSeconds += secs;
      if (s.phase === 'work') entry.childrenList[target.childIdx].pomodoros += 1;
    }
  }

  const formatShortSched = (stype, sdate) => {
    if (stype === 'day' && sdate && /^\d{4}-\d{2}-\d{2}$/.test(sdate)) {
      return `${sdate.slice(5, 7)}/${sdate.slice(8, 10)}`;
    }
    if (stype === 'week' && sdate) return '本週';
    if (stype === 'month' && sdate) return sdate.slice(5, 7) + '月';
    if (stype === 'year' && sdate) return sdate + '年';
    return '未排期';
  };

  const ranked = [...parentEntries.values()]
    .filter((e) => e.focusSeconds > 0)
    .sort((a, b) => {
      if (b.focusSeconds !== a.focusSeconds) return b.focusSeconds - a.focusSeconds;
      if (b.pomodoros !== a.pomodoros) return b.pomodoros - a.pomodoros;
      return String(a.title).localeCompare(String(b.title));
    })
    .slice(0, 5);

  const maxSecs = ranked.length > 0 ? ranked[0].focusSeconds : 0;
  return ranked.map((e, idx) => {
    const children = e.childrenList
      .map((c) => ({
        id: c.id,
        title: c.title,
        isCompleted: c.isCompleted,
        scheduleLabel: formatShortSched(c.scheduleType, c.scheduledDate),
        focusSeconds: c.focusSeconds,
        focusMinutes: Math.round(c.focusSeconds / 60),
        pomodoros: c.pomodoros
      }))
      .sort((a, b) => {
        if (b.focusSeconds !== a.focusSeconds) return b.focusSeconds - a.focusSeconds;
        if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
        return String(a.title).localeCompare(String(b.title));
      });
    return {
      key: e.key,
      taskId: e.taskId,
      syncId: e.syncId,
      title: e.title,
      categoryName: e.categoryName,
      categoryColor: e.categoryColor,
      doneChildren: e.doneChildren,
      totalChildren: e.totalChildren,
      focusSeconds: e.focusSeconds,
      focusMinutes: Math.round(e.focusSeconds / 60),
      pomodoros: e.pomodoros,
      directFocusSeconds: e.directFocusSeconds,
      directFocusMinutes: Math.round(e.directFocusSeconds / 60),
      directPomodoros: e.directPomodoros,
      children,
      rank: idx + 1,
      ratioPct: maxSecs > 0 ? Math.max(5, Math.round((e.focusSeconds / maxSecs) * 100)) : 0
    };
  });
}

function buildTrendSeries({ win, activeTasks, activeSessions, dayStartHour, includeBreak = false }) {
  const buckets = [];
  const bucketMap = new Map();
  let mode = 'day'; // 'day' | 'month'
  let subtitle = '';

  const anchor = parseYmdLocal(win.anchorDate) || new Date();
  const wdNames = ['日', '一', '二', '三', '四', '五', '六'];

  if (win.range === 'daily') {
    // Near 7 days ending at anchorDate, highlighting anchorDate
    mode = 'day';
    subtitle = '近 7 日趨勢（截至當日）';
    for (let i = -6; i <= 0; i++) {
      const d = addDaysLocal(anchor, i);
      const key = formatYmdLocal(d);
      const b = {
        key,
        label: `${key} (${wdNames[d.getDay()]})`,
        shortLabel: `${d.getMonth() + 1}/${d.getDate()}`,
        focusSeconds: 0,
        focusMinutes: 0,
        completedTasks: 0,
        isHighlight: i === 0
      };
      buckets.push(b);
      bucketMap.set(key, b);
    }
  } else if (win.range === 'weekly') {
    mode = 'day';
    subtitle = '本週每日趨勢';
    const mon = parseYmdLocal(win.startDate) || mondayOfLocal(anchor);
    for (let i = 0; i < 7; i++) {
      const d = addDaysLocal(mon, i);
      const key = formatYmdLocal(d);
      const b = {
        key,
        label: `${key} (${wdNames[d.getDay()]})`,
        shortLabel: `週${wdNames[d.getDay()]}`,
        focusSeconds: 0,
        focusMinutes: 0,
        completedTasks: 0,
        isHighlight: false
      };
      buckets.push(b);
      bucketMap.set(key, b);
    }
  } else if (win.range === 'monthly') {
    mode = 'day';
    subtitle = `${anchor.getFullYear()} 年 ${anchor.getMonth() + 1} 月每日趨勢`;
    const daysInMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(anchor.getFullYear(), anchor.getMonth(), day);
      const key = formatYmdLocal(d);
      const b = {
        key,
        label: `${key} (${wdNames[d.getDay()]})`,
        shortLabel: String(day),
        focusSeconds: 0,
        focusMinutes: 0,
        completedTasks: 0,
        isHighlight: false
      };
      buckets.push(b);
      bucketMap.set(key, b);
    }
  } else if (win.range === 'yearly') {
    mode = 'month';
    subtitle = `${win.yearKey} 年各月趨勢`;
    for (let m = 1; m <= 12; m++) {
      const key = `${win.yearKey}-${pad2(m)}`;
      const b = {
        key,
        label: `${win.yearKey} 年 ${m} 月`,
        shortLabel: `${m}月`,
        focusSeconds: 0,
        focusMinutes: 0,
        completedTasks: 0,
        isHighlight: false
      };
      buckets.push(b);
      bucketMap.set(key, b);
    }
  } else if (win.range === 'custom') {
    let effStart = win.startDate;
    let effEnd = win.endDate;
    if (!effStart || !effEnd) {
      let minD = null;
      let maxD = null;
      const consider = (ld) => {
        if (!isLogicalDateInWindow(ld, win)) return;
        if (!minD || ld < minD) minD = ld;
        if (!maxD || ld > maxD) maxD = ld;
      };
      for (const s of activeSessions) {
        if (!isCountedTimeSession(s, includeBreak)) continue;
        consider(logicalDateOfTimestamp(s.endedAt, dayStartHour));
      }
      for (const t of activeTasks) {
        if (t.isCompleted) consider(getTaskCompletionLogicalDate(t, dayStartHour));
      }
      const fallback = formatYmdLocal(anchor);
      if (!effStart) effStart = minD || effEnd || fallback;
      if (!effEnd) effEnd = maxD || effStart || fallback;
    }
    if (effStart > effEnd) {
      const tmp = effStart;
      effStart = effEnd;
      effEnd = tmp;
    }
    const sDate = parseYmdLocal(effStart) || anchor;
    const eDate = parseYmdLocal(effEnd) || anchor;
    const spanDays = Math.max(1, Math.round((Date.UTC(eDate.getFullYear(), eDate.getMonth(), eDate.getDate()) - Date.UTC(sDate.getFullYear(), sDate.getMonth(), sDate.getDate())) / 86400000) + 1);
    if (spanDays <= 62) {
      mode = 'day';
      subtitle = '自訂區間每日趨勢';
      let cur = sDate;
      if (spanDays === 1) {
        cur = addDaysLocal(sDate, -1);
      }
      const totalPts = spanDays === 1 ? 2 : spanDays;
      for (let i = 0; i < totalPts; i++) {
        const d = addDaysLocal(cur, i);
        const key = formatYmdLocal(d);
        const b = {
          key,
          label: `${key} (${wdNames[d.getDay()]})`,
          shortLabel: `${d.getMonth() + 1}/${d.getDate()}`,
          focusSeconds: 0,
          focusMinutes: 0,
          completedTasks: 0,
          isHighlight: spanDays === 1 && key === effStart
        };
        buckets.push(b);
        bucketMap.set(key, b);
      }
    } else {
      mode = 'month';
      subtitle = '自訂區間各月趨勢';
      let y = sDate.getFullYear();
      let m = sDate.getMonth() + 1;
      const ey = eDate.getFullYear();
      const em = eDate.getMonth() + 1;
      const allMonths = [];
      let guard = 0;
      while ((y < ey || (y === ey && m <= em)) && guard < 120) {
        allMonths.push({ y, m });
        m += 1;
        if (m > 12) { m = 1; y += 1; }
        guard += 1;
      }
      const slice = allMonths.length > 24 ? allMonths.slice(-24) : allMonths;
      if (slice.length === 1) {
        const prevD = new Date(slice[0].y, slice[0].m - 2, 1);
        slice.unshift({ y: prevD.getFullYear(), m: prevD.getMonth() + 1 });
      }
      for (const item of slice) {
        const key = `${item.y}-${pad2(item.m)}`;
        const b = {
          key,
          label: `${item.y} 年 ${item.m} 月`,
          shortLabel: `${String(item.y).slice(2)}/${pad2(item.m)}`,
          focusSeconds: 0,
          focusMinutes: 0,
          completedTasks: 0,
          isHighlight: false
        };
        buckets.push(b);
        bucketMap.set(key, b);
      }
    }
  } else {
    // 'all': aggregate by month across all historical sessions & completed tasks
    mode = 'month';
    subtitle = '歷月累計趨勢';
    let minYm = null;
    let maxYm = null;
    const considerYm = (ymd) => {
      if (!ymd || ymd.length < 7) return;
      const ym = ymd.slice(0, 7);
      if (!minYm || ym < minYm) minYm = ym;
      if (!maxYm || ym > maxYm) maxYm = ym;
    };
    for (const s of activeSessions) {
      if (!isCountedTimeSession(s, includeBreak)) continue;
      considerYm(logicalDateOfTimestamp(s.endedAt, dayStartHour));
    }
    for (const t of activeTasks) {
      if (t.isCompleted) considerYm(getTaskCompletionLogicalDate(t, dayStartHour));
    }

    if (!minYm || !maxYm) {
      // Fallback: last 6 months ending at anchor month
      for (let i = -5; i <= 0; i++) {
        const d = new Date(anchor.getFullYear(), anchor.getMonth() + i, 1);
        const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
        const b = {
          key,
          label: `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`,
          shortLabel: `${String(d.getFullYear()).slice(2)}/${pad2(d.getMonth() + 1)}`,
          focusSeconds: 0,
          focusMinutes: 0,
          completedTasks: 0,
          isHighlight: false
        };
        buckets.push(b);
        bucketMap.set(key, b);
      }
    } else {
      const [sy, sm] = minYm.split('-').map(Number);
      const [ey, em] = maxYm.split('-').map(Number);
      let y = sy;
      let m = sm;
      let guard = 0;
      const allMonths = [];
      while ((y < ey || (y === ey && m <= em)) && guard < 120) {
        allMonths.push({ y, m });
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
        guard += 1;
      }
      // Keep at most last 24 months for clean readability
      const slice = allMonths.length > 24 ? allMonths.slice(-24) : allMonths;
      if (allMonths.length > 24) {
        subtitle = '近 24 個月趨勢';
      }
      // Ensure at least 2 points so line renders nicely
      if (slice.length === 1) {
        const prevD = new Date(slice[0].y, slice[0].m - 2, 1);
        slice.unshift({ y: prevD.getFullYear(), m: prevD.getMonth() + 1 });
      }
      for (const item of slice) {
        const key = `${item.y}-${pad2(item.m)}`;
        const b = {
          key,
          label: `${item.y} 年 ${item.m} 月`,
          shortLabel: `${String(item.y).slice(2)}/${pad2(item.m)}`,
          focusSeconds: 0,
          focusMinutes: 0,
          completedTasks: 0,
          isHighlight: false
        };
        buckets.push(b);
        bucketMap.set(key, b);
      }
    }
  }

  for (const s of activeSessions) {
    if (!isCountedTimeSession(s, includeBreak)) continue;
    const ld = logicalDateOfTimestamp(s.endedAt, dayStartHour);
    if (!ld) continue;
    if (win.range === 'custom' && !isLogicalDateInWindow(ld, win)) continue;
    const bKey = mode === 'month' ? ld.slice(0, 7) : ld;
    const b = bucketMap.get(bKey);
    if (b) {
      b.focusSeconds += Math.max(0, Number(s.durationSeconds) || 0);
    }
  }

  for (const t of activeTasks) {
    if (!t.isCompleted) continue;
    const ld = getTaskCompletionLogicalDate(t, dayStartHour);
    if (!ld) continue;
    if (win.range === 'custom' && !isLogicalDateInWindow(ld, win)) continue;
    const bKey = mode === 'month' ? ld.slice(0, 7) : ld;
    const b = bucketMap.get(bKey);
    if (b) {
      b.completedTasks += 1;
    }
  }

  for (const b of buckets) {
    b.focusMinutes = Math.round(b.focusSeconds / 60);
  }

  return {
    mode,
    subtitle,
    points: buckets
  };
}

// ---------- Pure Native SVG Renderers ----------

export function formatMetricValue(value, metric) {
  if (metric === 'focus') return formatMinutesShort(value);
  return `${value} 筆`;
}

function formatMetricCenterValue(value, metric) {
  if (metric === 'focus') return formatMinutesCompact(value);
  return `${value}`;
}

/**
 * Render an interactive SVG donut chart + 2-column compact legend HTML.
 */
export function renderDonutChartHTML({
  chartKey,
  items = [],
  total = 0,
  metric = 'focus',
  activeIndex = -1,
  emptyText = '此區間尚無資料',
  emptyHint = '',
  footnote = '',
  showDrillSlot = false,
  centerTotal = null,
  centerSubLabel = ''
}) {
  if (!items.length || total <= 0) {
    return `
      <div class="stats-empty-box">
        <div class="stats-empty-ring" aria-hidden="true"></div>
        <div class="stats-empty-title">${escapeHtml(emptyText)}</div>
        ${emptyHint ? `<div class="stats-empty-hint">${escapeHtml(emptyHint)}</div>` : ''}
      </div>
    `;
  }

  const size = 168;
  const cx = size / 2;
  const cy = size / 2;
  const r = 60;
  const strokeWidth = 24;
  const circumference = 2 * Math.PI * r;

  let offset = 0;
  const circles = items.map((item, idx) => {
    const frac = item.value / total;
    const dashLen = items.length === 1 ? circumference : Math.max(2, frac * circumference - 1.5);
    const dashGap = Math.max(0, circumference - dashLen);
    const dashOffset = -offset;
    offset += frac * circumference;

    const isActive = activeIndex === idx;
    const isDimmed = activeIndex >= 0 && activeIndex !== idx;
    return `
      <circle
        class="donut-slice${isActive ? ' active' : ''}${isDimmed ? ' dimmed' : ''}"
        data-chart="${escapeHtml(chartKey)}"
        data-slice-idx="${idx}"
        cx="${cx}"
        cy="${cy}"
        r="${r}"
        fill="none"
        stroke="${escapeHtml(item.color)}"
        stroke-width="${isActive ? strokeWidth + 4 : strokeWidth}"
        stroke-dasharray="${dashLen.toFixed(2)} ${dashGap.toFixed(2)}"
        stroke-dashoffset="${dashOffset.toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})"
      />
    `;
  }).join('');

  const activeItem = activeIndex >= 0 && items[activeIndex] ? items[activeIndex] : null;
  const centerMain = activeItem
    ? formatMetricCenterValue(activeItem.value, metric)
    : formatMetricCenterValue(centerTotal !== null ? centerTotal : total, metric);
  const centerSub = activeItem
    ? activeItem.name
    : (centerSubLabel || (metric === 'focus' ? '總投入時間' : metric === 'completed' ? '已完成筆數' : '全部筆數'));
  const centerPct = activeItem ? `${activeItem.percent}%` : '';
  const centerSubTitle = activeItem ? `${activeItem.name} (${activeItem.percent}%)` : centerSub;

  const legendItems = items.map((item, idx) => {
    const isActive = activeIndex === idx;
    const drillBtn = item.drillSyncId
      ? `<span class="stats-drill-trigger" role="button" tabindex="0" data-drill-parent="${escapeHtml(item.drillSyncId)}" title="檢視「${escapeHtml(item.name)}」細項">細項 ›</span>`
      : (showDrillSlot
          ? `<span class="stats-drill-trigger disabled" aria-disabled="true" title="此分類無子細項">細項 ›</span>`
          : '');
    return `
      <div class="stats-legend-row${(item.drillSyncId || showDrillSlot) ? ' has-drill' : ''}">
        <button
          type="button"
          class="stats-legend-item${isActive ? ' active' : ''}"
          data-chart="${escapeHtml(chartKey)}"
          data-slice-idx="${idx}"
          title="${escapeHtml(item.name)}：${escapeHtml(formatMetricValue(item.value, metric))} (${item.percent}%)"
        >
          <span class="stats-legend-dot" style="background:${escapeHtml(item.color)}"></span>
          <span class="stats-legend-name">${escapeHtml(item.name)}</span>
          <span class="stats-legend-val">${escapeHtml(formatMetricValue(item.value, metric))}</span>
          <span class="stats-legend-pct">${item.percent}%</span>
        </button>
        ${drillBtn}
      </div>
    `;
  }).join('');

  return `
    <div class="stats-donut-wrap">
      <div class="stats-donut-svg-box">
        <svg class="stats-donut-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="圓餅統計圖">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#eef1f6" stroke-width="${strokeWidth}" />
          ${circles}
        </svg>
        <div class="stats-donut-center">
          <div class="stats-donut-center-val">${escapeHtml(centerMain)}</div>
          <div class="stats-donut-center-sub" title="${escapeHtml(centerSubTitle)}">${escapeHtml(centerSub)}</div>
          ${centerPct ? `<div class="stats-donut-center-pct">${escapeHtml(centerPct)}</div>` : ''}
        </div>
      </div>
      <div class="stats-legend-grid">
        ${legendItems}
      </div>
      ${footnote ? `<div class="stats-chart-footnote">${escapeHtml(footnote)}</div>` : ''}
    </div>
  `;
}

/**
 * Render an interactive SVG trend line + area chart with hover/tap tooltip.
 */
export function renderTrendLineHTML({
  points = [],
  metric = 'focus',
  activeIndex = -1
}) {
  if (!points.length) {
    return `<div class="stats-empty-box"><div class="stats-empty-title">此區間尚無趨勢資料</div></div>`;
  }

  const values = points.map((p) => (metric === 'focus' ? p.focusMinutes : p.completedTasks));
  const rawMax = Math.max(0, ...values);
  const niceMax = computeNiceYMax(rawMax, metric);

  const W = 600;
  const H = 205;
  const padL = 48;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const n = points.length;
  const coords = points.map((p, i) => {
    const x = n === 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW;
    const val = values[i];
    const y = padT + plotH - (niceMax > 0 ? (val / niceMax) * plotH : 0);
    return { x, y, val, point: p, idx: i };
  });

  // Grid lines (4 ticks: 0, 1/3, 2/3, max)
  const yTicks = [0, 1, 2, 3].map((step) => {
    const val = Math.round((niceMax * step) / 3);
    const y = padT + plotH - (step / 3) * plotH;
    const label = metric === 'focus'
      ? (val >= 60 && val % 60 === 0 ? `${val / 60}h` : `${val}m`)
      : String(val);
    return { val, y, label };
  });

  const gridLines = yTicks.map((t) => `
    <line x1="${padL}" y1="${t.y.toFixed(1)}" x2="${W - padR}" y2="${t.y.toFixed(1)}" class="trend-grid-line" />
    <text x="${padL - 8}" y="${(t.y + 3.5).toFixed(1)}" text-anchor="end" class="trend-axis-label">${escapeHtml(t.label)}</text>
  `).join('');

  // X-axis sparse labels so monthly (31 days) stays clean
  const maxXLabels = n <= 12 ? n : 8;
  const stepX = n <= maxXLabels ? 1 : Math.ceil((n - 1) / (maxXLabels - 1));
  const xLabels = coords.map((c, i) => {
    const show = i === 0 || i === n - 1 || i % stepX === 0;
    if (!show) return '';
    return `
      <text x="${c.x.toFixed(1)}" y="${H - 8}" text-anchor="middle" class="trend-axis-label${c.point.isHighlight ? ' highlight' : ''}">
        ${escapeHtml(c.point.shortLabel)}
      </text>
    `;
  }).join('');

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${coords[n - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} L${coords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

  const strokeColor = metric === 'focus' ? '#e05a47' : '#4a89dc';
  const gradId = metric === 'focus' ? 'trendGradFocus' : 'trendGradTasks';

  const dotsAndHits = coords.map((c) => {
    const isAct = activeIndex === c.idx;
    const isHi = c.point.isHighlight;
    const hitW = n > 1 ? Math.max(14, plotW / n) : 40;
    return `
      ${isAct ? `<line x1="${c.x.toFixed(1)}" y1="${padT}" x2="${c.x.toFixed(1)}" y2="${(padT + plotH).toFixed(1)}" class="trend-guide-line" />` : ''}
      ${isHi ? `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="8" fill="${strokeColor}" fill-opacity="0.16" />` : ''}
      <circle
        cx="${c.x.toFixed(1)}"
        cy="${c.y.toFixed(1)}"
        r="${isAct ? 5.5 : (isHi ? 4.5 : (n > 20 ? 2.8 : 3.6))}"
        fill="${isAct || isHi ? strokeColor : '#ffffff'}"
        stroke="${strokeColor}"
        stroke-width="${isAct ? 2.5 : 2}"
        class="trend-dot"
      />
      <rect
        class="trend-hit-area"
        data-trend-idx="${c.idx}"
        x="${(c.x - hitW / 2).toFixed(1)}"
        y="${padT}"
        width="${hitW.toFixed(1)}"
        height="${plotH}"
        fill="transparent"
      />
    `;
  }).join('');

  // Tooltip bar above chart (clean & never clipped on mobile or desktop)
  let tooltipHtml = '';
  const shownIdx = activeIndex >= 0 && coords[activeIndex]
    ? activeIndex
    : coords.findIndex((c) => c.point.isHighlight);
  if (shownIdx >= 0 && coords[shownIdx]) {
    const c = coords[shownIdx];
    const valStr = metric === 'focus' ? formatMinutesShort(c.val) : `${c.val} 筆`;
    const tag = c.point.isHighlight ? '<span class="trend-tip-badge">當日</span>' : '';
    tooltipHtml = `
      <div class="trend-tooltip-strip">
        <span class="trend-tip-date">${escapeHtml(c.point.label)}</span>
        ${tag}
        <strong class="trend-tip-val" style="color:${strokeColor}">${escapeHtml(valStr)}</strong>
      </div>
    `;
  } else {
    tooltipHtml = `
      <div class="trend-tooltip-strip muted">
        <span>移入或點擊圖表節點檢視當日數值</span>
      </div>
    `;
  }

  return `
    <div class="stats-trend-wrap">
      ${tooltipHtml}
      <svg class="stats-trend-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="趨勢折線圖">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.22" />
            <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridLines}
        <path d="${areaPath}" fill="url(#${gradId})" />
        <path d="${linePath}" fill="none" stroke="${strokeColor}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
        ${dotsAndHits}
        ${xLabels}
      </svg>
    </div>
  `;
}

function computeNiceYMax(rawMax, metric) {
  if (rawMax <= 0) return metric === 'focus' ? 60 : 3;
  if (metric === 'focus') {
    const steps = [30, 60, 90, 120, 180, 240, 300, 360, 480, 600, 720, 900, 1200, 1800, 2400, 3600];
    for (const s of steps) {
      if (rawMax <= s) return s;
    }
    return Math.ceil(rawMax / 600) * 600;
  }
  const steps = [3, 6, 9, 12, 15, 21, 30, 45, 60, 90, 120, 150, 210, 300];
  for (const s of steps) {
    if (rawMax <= s) return s;
  }
  return Math.ceil(rawMax / 30) * 30;
}

/**
 * Render horizontal stacked category bar for mobile timer-tab summary card.
 */
export function renderMiniStackedBarHTML(items = [], total = 0) {
  if (!items.length || total <= 0) {
    return `<div class="mini-stacked-bar empty" title="尚無時間紀錄"></div>`;
  }
  const segs = items.map((it) => {
    const pct = Math.max(2, (it.value / total) * 100);
    return `<span class="mini-stacked-seg" style="width:${pct.toFixed(2)}%;background:${escapeHtml(it.color)}" title="${escapeHtml(it.name)} ${it.percent}%"></span>`;
  }).join('');
  return `<div class="mini-stacked-bar">${segs}</div>`;
}

// ================================================================
// v2.2.0: Custom Cross-Category & `#Tag` Analysis Engine
// ================================================================

export const CUSTOM_STATS_PRESETS_KEY = 'ptw_custom_stats_presets_v1';
export const CUSTOM_STATS_STATE_KEY = 'ptw_custom_stats_state_v1';

export function getCatFilterKey(cat) {
  if (!cat) return 'uncat';
  if (cat.syncId) return String(cat.syncId);
  return `id:${cat.id}`;
}

export function normalizeTagInput(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/^#+/, '').replace(/[\s,，、;；#]+/g, '');
  return cleaned.slice(0, 32);
}

export function normalizeTagGroups(rawGroups) {
  if (!Array.isArray(rawGroups)) return [];
  return rawGroups
    .filter((g) => g && typeof g === 'object')
    .map((g, idx) => {
      const seen = new Set();
      const tags = [];
      for (const raw of Array.isArray(g.tags) ? g.tags : []) {
        const clean = normalizeTagInput(raw);
        if (!clean) continue;
        const k = clean.toLowerCase();
        if (!seen.has(k)) {
          seen.add(k);
          tags.push(clean);
        }
      }
      return {
        id: String(g.id || `grp_${idx + 1}`),
        name: typeof g.name === 'string' ? g.name.trim().slice(0, 24) : '',
        logic: g.logic === 'and' ? 'and' : (g.logic === 'nor' ? 'nor' : 'or'),
        tags
      };
    });
}

export function getTagGroupDisplayName(group, fallbackIndex = 0) {
  if (group?.name && group.name.trim()) return group.name.trim();
  const tags = Array.isArray(group?.tags) ? group.tags : [];
  if (tags.length > 0) {
    if (group.logic === 'nor') {
      return `排除 ${tags.map((t) => `#${t}`).join('、')}`;
    }
    const sep = group.logic === 'and' ? ' & ' : ' + ';
    return tags.map((t) => `#${t}`).join(sep);
  }
  return `組別 ${fallbackIndex + 1}`;
}

function normalizeTagMode(raw) {
  if (raw === 'and' || raw === 'nor' || raw === 'cmb') return raw;
  return 'or';
}

export function loadCustomStatsPresets() {
  try {
    const raw = localStorage.getItem(CUSTOM_STATS_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p) => p && typeof p.name === 'string' && p.name.trim())
      .map((p) => ({
        id: String(p.id || `preset_${Date.now()}`),
        name: p.name.trim().slice(0, 30),
        categoryKeys: Array.isArray(p.categoryKeys) ? p.categoryKeys.map(String) : [],
        tags: Array.isArray(p.tags) ? p.tags.map(String).filter(Boolean) : [],
        tagMode: normalizeTagMode(p.tagMode),
        tagGroups: normalizeTagGroups(p.tagGroups),
        createdAt: String(p.createdAt || '')
      }));
  } catch {
    return [];
  }
}

export function saveCustomStatsPresets(presets) {
  try {
    localStorage.setItem(CUSTOM_STATS_PRESETS_KEY, JSON.stringify(presets || []));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCustomStatsFilterState() {
  try {
    const raw = localStorage.getItem(CUSTOM_STATS_STATE_KEY);
    if (!raw) return { categoryKeys: [], tags: [], tagMode: 'or', tagGroups: [] };
    const p = JSON.parse(raw);
    return {
      categoryKeys: Array.isArray(p?.categoryKeys) ? p.categoryKeys.map(String) : [],
      tags: Array.isArray(p?.tags) ? p.tags.map(String).filter(Boolean) : [],
      tagMode: normalizeTagMode(p?.tagMode),
      tagGroups: normalizeTagGroups(p?.tagGroups)
    };
  } catch {
    return { categoryKeys: [], tags: [], tagMode: 'or', tagGroups: [] };
  }
}

export function saveCustomStatsFilterState(state) {
  try {
    localStorage.setItem(
      CUSTOM_STATS_STATE_KEY,
      JSON.stringify({
        categoryKeys: Array.isArray(state?.categoryKeys) ? state.categoryKeys : [],
        tags: Array.isArray(state?.tags) ? state.tags : [],
        tagMode: normalizeTagMode(state?.tagMode),
        tagGroups: normalizeTagGroups(state?.tagGroups)
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

function buildHierarchyMaps(activeCats) {
  const catById = new Map();
  const catBySyncId = new Map();
  const catByKey = new Map();
  for (const c of activeCats) {
    catById.set(c.id, c);
    if (c.syncId) catBySyncId.set(c.syncId, c);
    catByKey.set(getCatFilterKey(c), c);
  }

  function getValidParentCat(cat) {
    if (!cat) return null;
    if (cat.parentSyncId) {
      const p = catBySyncId.get(cat.parentSyncId);
      if (p && p.syncId !== cat.syncId && !p.parentSyncId) return p;
    }
    if (cat.parentId != null) {
      const p = catById.get(cat.parentId);
      if (p && p.id !== cat.id && p.parentId == null) return p;
    }
    return null;
  }

  const childrenByParentKey = new Map();
  for (const c of activeCats) {
    const parent = getValidParentCat(c);
    if (parent) {
      const pKey = getCatFilterKey(parent);
      if (!childrenByParentKey.has(pKey)) childrenByParentKey.set(pKey, []);
      childrenByParentKey.get(pKey).push(c);
    }
  }
  for (const kids of childrenByParentKey.values()) {
    kids.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name));
  }

  return { catById, catBySyncId, catByKey, getValidParentCat, childrenByParentKey };
}

/**
 * Build 2-level category tree for custom analysis checkbox picker.
 */
export function buildCustomCategoryTree(categories = [], tasks = [], selectedCategoryKeys = []) {
  const hiddenCatIds = buildHiddenCategoryIdSet(categories);
  const activeCats = (categories || []).filter((c) => c && !c.deletedAt && !hiddenCatIds.has(c.id));
  const { catById, getValidParentCat, childrenByParentKey } = buildHierarchyMaps(activeCats);
  const selectedSet = new Set(selectedCategoryKeys || []);

  // Track which parent categories have direct tasks assigned
  const directTaskCatKeys = new Set();
  for (const t of tasks || []) {
    if (!t || t.deletedAt || t.categoryId == null) continue;
    const cat = catById.get(t.categoryId);
    if (cat) directTaskCatKeys.add(getCatFilterKey(cat));
  }

  const topLevel = activeCats
    .filter((c) => !getValidParentCat(c))
    .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name));

  const groups = topLevel.map((parent) => {
    const pKey = getCatFilterKey(parent);
    const kids = childrenByParentKey.get(pKey) || [];
    if (kids.length === 0) {
      return {
        key: pKey,
        name: parent.name,
        color: parent.color || '#4a89dc',
        hasChildren: false,
        children: []
      };
    }
    const childNodes = kids.map((ch) => ({
      key: getCatFilterKey(ch),
      name: ch.name,
      color: ch.color || '#4a89dc',
      isParentDirect: false
    }));
    // If parent itself has direct tasks (or its own key is selected), expose "<Parent>(其他)"
    if (directTaskCatKeys.has(pKey) || selectedSet.has(pKey)) {
      childNodes.push({
        key: pKey,
        name: `${parent.name}(其他)`,
        color: parent.color || '#4a89dc',
        isParentDirect: true
      });
    }
    return {
      key: pKey,
      name: parent.name,
      color: parent.color || '#4a89dc',
      hasChildren: true,
      children: childNodes
    };
  });

  // Always include "未分類" at bottom
  groups.push({
    key: 'uncat',
    name: '未分類',
    color: UNCAT_COLOR,
    hasChildren: false,
    isUncat: true,
    children: []
  });

  return groups;
}

/**
 * Collect top `#tags` used within the current date window (max `limit`, default 10).
 */
export function collectRangeTopHashTags({
  categories = [],
  tasks = [],
  sessions = [],
  range = 'weekly',
  anchorDate,
  dateFrom = null,
  dateTo = null,
  dayStartHour = 0,
  includeBreak = false,
  limit = 12
}) {
  const win = getTaskStatsWindow({ range, anchorDate, dateFrom, dateTo });
  const hiddenCatIds = buildHiddenCategoryIdSet(categories);
  const rawActiveTasks = (tasks || []).filter((t) => t && !t.deletedAt);
  const activeTasks = rawActiveTasks.filter((t) => t.categoryId == null || !hiddenCatIds.has(t.categoryId));
  const activeSessions = (sessions || []).filter((s) => s && !s.deletedAt);

  const taskById = new Map();
  const taskBySyncId = new Map();
  for (const t of activeTasks) {
    if (t.id != null) taskById.set(t.id, t);
    if (t.syncId) taskBySyncId.set(t.syncId, t);
  }

  const meta = new Map(); // lowerKey -> { key, display, focusSecs, taskCount }
  const touchTag = (tag, secs, isTask) => {
    const k = tag.toLowerCase();
    let item = meta.get(k);
    if (!item) {
      item = { key: k, display: tag, focusSecs: 0, taskCount: 0 };
      meta.set(k, item);
    }
    if (secs > 0) item.focusSecs += secs;
    if (isTask) item.taskCount += 1;
  };

  for (const s of activeSessions) {
    if (!isCountedTimeSession(s, includeBreak)) continue;
    const ld = logicalDateOfTimestamp(s.endedAt, dayStartHour);
    if (!isLogicalDateInWindow(ld, win)) continue;
    const task = (s.taskId != null && taskById.get(s.taskId)) || (s.taskSyncId && taskBySyncId.get(s.taskSyncId)) || null;
    if (!task || !task.refCode) continue;
    const secs = Math.max(0, Number(s.durationSeconds) || 0);
    for (const tag of extractHashTags(task.refCode)) {
      touchTag(tag, secs, false);
    }
  }

  for (const t of activeTasks) {
    if (!t.refCode || !matchesTaskRange(t, win)) continue;
    for (const tag of extractHashTags(t.refCode)) {
      touchTag(tag, 0, true);
    }
  }

  return [...meta.values()]
    .sort((a, b) =>
      (b.focusSecs - a.focusSecs) ||
      (b.taskCount - a.taskCount) ||
      a.display.localeCompare(b.display)
    )
    .slice(0, limit)
    .map((m) => ({
      key: m.key,
      display: m.display,
      focusMinutes: Math.round(m.focusSecs / 60),
      taskCount: m.taskCount
    }));
}

function buildCustomMetricList(rows, metric, topLimit = null, useTagPalette = false) {
  const field =
    metric === 'completed' ? 'completedCount'
      : metric === 'total' ? 'totalCount'
        : 'focusMinutes';

  const nonZero = rows
    .filter((r) => (r[field] || 0) > 0)
    .sort((a, b) => {
      const diff = (b[field] || 0) - (a[field] || 0);
      if (diff !== 0) return diff;
      if (metric === 'focus') return (b.focusSeconds || 0) - (a.focusSeconds || 0);
      return a.name.localeCompare(b.name);
    });

  let items = nonZero.map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    value: r[field],
    drillSyncId: null,
    isOther: false
  }));

  if (topLimit && items.length > topLimit) {
    const top = items.slice(0, topLimit);
    const rest = items.slice(topLimit);
    const restSum = rest.reduce((acc, it) => acc + it.value, 0);
    top.push({
      id: '__other__',
      name: `其他 (${rest.length})`,
      color: OTHER_COLOR,
      value: restSum,
      drillSyncId: null,
      isOther: true
    });
    items = top;
  }

  if (useTagPalette) {
    items.forEach((it, idx) => {
      if (!it.isOther) {
        it.color = TAG_PALETTE[idx % TAG_PALETTE.length];
      }
    });
  }

  const total = items.reduce((acc, it) => acc + it.value, 0);
  return {
    items: items.map((it) => ({
      ...it,
      percent: total > 0 ? Math.round((it.value / total) * 1000) / 10 : 0
    })),
    total
  };
}

/**
 * Custom cross-category & `#tag` aggregation engine (v2.2.0).
 * Category filter AND Tag filter (tags support OR default / AND toggle).
 * KPI and total trend are strictly deduplicated across multi-tag tasks.
 */
export function computeCustomStatsData({
  categories = [],
  tasks = [],
  sessions = [],
  range = 'weekly',
  anchorDate,
  dateFrom = null,
  dateTo = null,
  dayStartHour = 0,
  selectedCategoryKeys = [],
  selectedTags = [],
  tagMode = 'or',
  tagGroups = [],
  statsTimeMode = 'focus'
}) {
  const includeBreak = statsTimeMode === 'cycle';
  const win = getTaskStatsWindow({ range, anchorDate, dateFrom, dateTo });
  const hiddenCatIds = buildHiddenCategoryIdSet(categories);
  const activeCats = (categories || []).filter((c) => c && !c.deletedAt && !hiddenCatIds.has(c.id));
  const rawActiveTasks = (tasks || []).filter((t) => t && !t.deletedAt);
  const activeTasks = rawActiveTasks.filter((t) => t.categoryId == null || !hiddenCatIds.has(t.categoryId));

  const rawTaskById = new Map();
  const rawTaskBySyncId = new Map();
  for (const t of rawActiveTasks) {
    if (t.id != null) rawTaskById.set(t.id, t);
    if (t.syncId) rawTaskBySyncId.set(t.syncId, t);
  }
  const activeSessions = (sessions || []).filter((s) => {
    if (!s || s.deletedAt) return false;
    const t = (s.taskId != null && rawTaskById.get(s.taskId)) || (s.taskSyncId && rawTaskBySyncId.get(s.taskSyncId)) || null;
    if (t && t.categoryId != null && hiddenCatIds.has(t.categoryId)) return false;
    return true;
  });

  const { catById, catByKey, getValidParentCat, childrenByParentKey } = buildHierarchyMaps(activeCats);

  const selectedCatSet = new Set((selectedCategoryKeys || []).map(String).filter(Boolean));
  const mode = normalizeTagMode(tagMode);
  const normalizedTags = [];
  const selectedTagSet = new Set();
  const selectedTagDisplay = new Map();
  for (const raw of selectedTags || []) {
    const clean = normalizeTagInput(raw);
    if (!clean) continue;
    const k = clean.toLowerCase();
    if (!selectedTagSet.has(k)) {
      selectedTagSet.add(k);
      selectedTagDisplay.set(k, clean);
      normalizedTags.push(clean);
    }
  }

  const validGroups = mode === 'cmb'
    ? normalizeTagGroups(tagGroups)
        .filter((g) => g.tags.length > 0)
        .map((g, idx) => ({
          ...g,
          displayName: getTagGroupDisplayName(g, idx),
          lowerTagSet: new Set(g.tags.map((t) => t.toLowerCase()))
        }))
    : [];

  const hasTagFilter = mode === 'cmb' ? validGroups.length > 0 : selectedTagSet.size > 0;
  const hasAnyFilter = selectedCatSet.size > 0 || hasTagFilter;

  const topRangeTags = collectRangeTopHashTags({
    categories,
    tasks: activeTasks,
    sessions: activeSessions,
    range,
    anchorDate,
    dateFrom,
    dateTo,
    dayStartHour,
    includeBreak,
    limit: 12
  });

  if (!hasAnyFilter) {
    return {
      hasAnyFilter: false,
      window: win,
      topRangeTags,
      kpi: {
        totalFocusMinutes: 0,
        workFocusMinutes: 0,
        manualMinutes: 0,
        breakMinutes: 0,
        statsTimeMode: includeBreak ? 'cycle' : 'focus',
        totalPomodoros: 0,
        completedTasks: 0,
        totalTasks: 0,
        completionRate: 0
      },
      categoryCharts: {
        focus: { items: [], total: 0 },
        completed: { items: [], total: 0 },
        total: { items: [], total: 0 }
      },
      tagCharts: {
        focus: { items: [], total: 0 },
        completed: { items: [], total: 0 },
        total: { items: [], total: 0 },
        hasMultiTag: false,
        isAndCooccurrence: false,
        isNorExclude: false,
        isCmbGroups: false
      },
      trend: {
        total: { mode: 'day', subtitle: '', points: [] },
        byCategory: { series: [], totalCount: 0 },
        byTag: { series: [], totalCount: 0 }
      }
    };
  }

  const taskById = new Map();
  const taskBySyncId = new Map();
  for (const t of activeTasks) {
    if (t.id != null) taskById.set(t.id, t);
    if (t.syncId) taskBySyncId.set(t.syncId, t);
  }

  function resolveTaskForSession(s) {
    if (s.taskId != null && taskById.has(s.taskId)) return taskById.get(s.taskId);
    if (s.taskSyncId && taskBySyncId.has(s.taskSyncId)) return taskBySyncId.get(s.taskSyncId);
    return null;
  }

  function resolveCatKeyForTask(t) {
    if (t && t.categoryId != null && catById.has(t.categoryId)) {
      return getCatFilterKey(catById.get(t.categoryId));
    }
    return 'uncat';
  }

  function getCatDisplayMeta(catKey) {
    if (catKey === 'uncat') {
      return { name: '未分類', color: UNCAT_COLOR };
    }
    const cat = catByKey.get(catKey);
    if (!cat) return { name: '未分類', color: UNCAT_COLOR };
    const parent = getValidParentCat(cat);
    const hasKids = childrenByParentKey.has(catKey);
    let name = cat.name;
    if (parent) {
      name = `${parent.name} › ${cat.name}`;
    } else if (hasKids) {
      name = `${cat.name}(其他)`;
    }
    return { name, color: cat.color || '#4a89dc' };
  }

  function matchesTagGroup(taskTagKeys, grp) {
    if (grp.logic === 'nor') {
      for (const req of grp.lowerTagSet) {
        if (taskTagKeys.has(req)) return false;
      }
      return true;
    }
    if (grp.logic === 'and') {
      for (const req of grp.lowerTagSet) {
        if (!taskTagKeys.has(req)) return false;
      }
      return true;
    }
    for (const req of grp.lowerTagSet) {
      if (taskTagKeys.has(req)) return true;
    }
    return false;
  }

  function matchesFilter(task) {
    if (task && task.categoryId != null && hiddenCatIds.has(task.categoryId)) {
      return false;
    }

    const catKey = resolveCatKeyForTask(task);
    if (selectedCatSet.size > 0 && !selectedCatSet.has(catKey)) {
      return false;
    }

    if (hasTagFilter) {
      const taskTags = (task && task.refCode) ? extractHashTags(task.refCode) : [];
      const taskTagKeys = new Set(taskTags.map((tg) => tg.toLowerCase()));
      if (mode === 'cmb') {
        let hitAnyGroup = false;
        for (const grp of validGroups) {
          if (matchesTagGroup(taskTagKeys, grp)) {
            hitAnyGroup = true;
            break;
          }
        }
        if (!hitAnyGroup) return false;
      } else if (mode === 'nor') {
        for (const req of selectedTagSet) {
          if (taskTagKeys.has(req)) return false;
        }
      } else if (mode === 'and') {
        if (!taskTags.length) return false;
        for (const req of selectedTagSet) {
          if (!taskTagKeys.has(req)) return false;
        }
      } else {
        if (!taskTags.length) return false;
        let hit = false;
        for (const req of selectedTagSet) {
          if (taskTagKeys.has(req)) {
            hit = true;
            break;
          }
        }
        if (!hit) return false;
      }
    }

    return true;
  }

  const matchedTasks = activeTasks.filter((t) => matchesFilter(t));
  const matchedSessions = activeSessions.filter((s) => {
    const t = resolveTaskForSession(s);
    return matchesFilter(t);
  });

  // 1. Deduplicated KPI + per-category / per-tag(or group) aggregation in window
  let totalFocusSecs = 0;
  let totalManualSecs = 0;
  let totalBreakSecs = 0;
  let totalPomodoros = 0;

  const catFocusSecs = new Map();
  const catCompleted = new Map();
  const catTotal = new Map();

  const tagFocusSecs = new Map();
  const tagCompleted = new Map();
  const tagTotal = new Map();
  const tagDisplay = new Map(selectedTagDisplay);
  const groupNameById = new Map(validGroups.map((g) => [g.id, g.displayName]));
  let hasMultiTag = false;
  let dedupTagFocusSecs = 0;
  let dedupTagCompleted = 0;
  let dedupTagTotal = 0;
  const isAndCooccurrence = mode === 'and' && selectedTagSet.size > 0;
  const isNorExclude = mode === 'nor' && selectedTagSet.size > 0;
  const isCmbGroups = mode === 'cmb' && validGroups.length > 0;

  function getTagBreakdownKeys(task) {
    const tags = (task && task.refCode) ? extractHashTags(task.refCode) : [];
    if (isCmbGroups) {
      const taskTagKeys = new Set(tags.map((tg) => tg.toLowerCase()));
      const matchedGrpIds = [];
      for (const grp of validGroups) {
        if (matchesTagGroup(taskTagKeys, grp)) {
          matchedGrpIds.push(grp.id);
        }
      }
      return matchedGrpIds;
    }
    if (!tags.length) return [];
    if (selectedTagSet.size > 0 && mode === 'or') {
      return tags
        .filter((tg) => selectedTagSet.has(tg.toLowerCase()))
        .map((tg) => {
          const k = tg.toLowerCase();
          if (!tagDisplay.has(k)) tagDisplay.set(k, tg);
          return k;
        });
    }
    if (isAndCooccurrence) {
      return tags
        .filter((tg) => !selectedTagSet.has(tg.toLowerCase()))
        .map((tg) => {
          const k = tg.toLowerCase();
          if (!tagDisplay.has(k)) tagDisplay.set(k, tg);
          return k;
        });
    }
    return tags.map((tg) => {
      const k = tg.toLowerCase();
      if (!tagDisplay.has(k)) tagDisplay.set(k, tg);
      return k;
    });
  }

  for (const s of matchedSessions) {
    if (!isCountedTimeSession(s, includeBreak)) continue;
    const ld = logicalDateOfTimestamp(s.endedAt, dayStartHour);
    if (!isLogicalDateInWindow(ld, win)) continue;

    const secs = Math.max(0, Number(s.durationSeconds) || 0);
    if (s.phase === 'work') {
      totalPomodoros += 1;
      totalFocusSecs += secs;
    } else if (s.phase === 'work_partial') {
      totalFocusSecs += secs;
    } else if (s.phase === 'manual') {
      totalManualSecs += secs;
    } else if (includeBreak && isBreakSession(s)) {
      totalBreakSecs += secs;
    }

    const task = resolveTaskForSession(s);
    const catKey = resolveCatKeyForTask(task);
    catFocusSecs.set(catKey, (catFocusSecs.get(catKey) || 0) + secs);

    const bKeys = getTagBreakdownKeys(task);
    if (bKeys.length > 0) dedupTagFocusSecs += secs;
    if (bKeys.length > 1 && secs > 0) hasMultiTag = true;
    for (const k of bKeys) {
      tagFocusSecs.set(k, (tagFocusSecs.get(k) || 0) + secs);
    }
  }

  let completedTasks = 0;
  let totalTasks = 0;
  for (const t of matchedTasks) {
    if (!matchesTaskRange(t, win)) continue;
    totalTasks += 1;
    if (t.isCompleted) completedTasks += 1;

    const catKey = resolveCatKeyForTask(t);
    catTotal.set(catKey, (catTotal.get(catKey) || 0) + 1);
    if (t.isCompleted) {
      catCompleted.set(catKey, (catCompleted.get(catKey) || 0) + 1);
    }

    const bKeys = getTagBreakdownKeys(t);
    if (bKeys.length > 0) {
      dedupTagTotal += 1;
      if (t.isCompleted) dedupTagCompleted += 1;
    }
    if (bKeys.length > 1) hasMultiTag = true;
    for (const k of bKeys) {
      tagTotal.set(k, (tagTotal.get(k) || 0) + 1);
      if (t.isCompleted) {
        tagCompleted.set(k, (tagCompleted.get(k) || 0) + 1);
      }
    }
  }

  // 2. Category breakdown (flat leaf granularity for cross-category comparison)
  const allCatKeys = new Set([...catFocusSecs.keys(), ...catCompleted.keys(), ...catTotal.keys()]);
  const catRows = [];
  for (const key of allCatKeys) {
    const meta = getCatDisplayMeta(key);
    catRows.push({
      id: key,
      name: meta.name,
      color: meta.color,
      focusMinutes: Math.round((catFocusSecs.get(key) || 0) / 60),
      focusSeconds: catFocusSecs.get(key) || 0,
      completedCount: catCompleted.get(key) || 0,
      totalCount: catTotal.get(key) || 0
    });
  }

  const categoryCharts = {
    focus: buildCustomMetricList(catRows, 'focus', null, false),
    completed: buildCustomMetricList(catRows, 'completed', null, false),
    total: buildCustomMetricList(catRows, 'total', null, false)
  };

  // 3. Tag / Group breakdown
  const allTagKeys = new Set([...tagFocusSecs.keys(), ...tagCompleted.keys(), ...tagTotal.keys()]);
  const tagRows = [];
  for (const k of allTagKeys) {
    tagRows.push({
      id: k,
      name: isCmbGroups ? (groupNameById.get(k) || k) : `#${tagDisplay.get(k) || k}`,
      color: TAG_PALETTE[0],
      focusMinutes: Math.round((tagFocusSecs.get(k) || 0) / 60),
      focusSeconds: tagFocusSecs.get(k) || 0,
      completedCount: tagCompleted.get(k) || 0,
      totalCount: tagTotal.get(k) || 0
    });
  }
  const tagTopLimit = (isCmbGroups || (selectedTagSet.size > 0 && mode === 'or')) ? null : 6;
  const tagCharts = {
    focus: { ...buildCustomMetricList(tagRows, 'focus', tagTopLimit, true), dedupTotal: Math.round(dedupTagFocusSecs / 60) },
    completed: { ...buildCustomMetricList(tagRows, 'completed', tagTopLimit, true), dedupTotal: dedupTagCompleted },
    total: { ...buildCustomMetricList(tagRows, 'total', tagTopLimit, true), dedupTotal: dedupTagTotal },
    hasMultiTag,
    isAndCooccurrence,
    isNorExclude,
    isCmbGroups
  };

  // 4. Total deduplicated trend + multi-series trend (byCategory & byTag)
  const totalTrend = buildTrendSeries({
    win,
    activeTasks: matchedTasks,
    activeSessions: matchedSessions,
    dayStartHour,
    includeBreak
  });

  const bucketKeys = totalTrend.points.map((p) => p.key);
  const bucketIndexMap = new Map(bucketKeys.map((k, idx) => [k, idx]));

  function buildMultiSeries(itemList, extractorForSession, extractorForTask, useTagPalette) {
    // Rank items by focusSeconds desc, then completedCount desc, then totalCount desc
    const sorted = [...itemList]
      .filter((r) => (r.focusSeconds || 0) > 0 || (r.completedCount || 0) > 0 || (r.totalCount || 0) > 0)
      .sort((a, b) =>
        (b.focusSeconds - a.focusSeconds) ||
        (b.completedCount - a.completedCount) ||
        (b.totalCount - a.totalCount) ||
        a.name.localeCompare(b.name)
      );
    const totalCount = sorted.length;
    const topItems = sorted.slice(0, 6);
    const seriesMap = new Map();
    const seriesList = topItems.map((it, idx) => {
      const sObj = {
        id: it.id,
        name: it.name,
        color: useTagPalette ? TAG_PALETTE[idx % TAG_PALETTE.length] : it.color,
        focusSecondsArr: new Array(bucketKeys.length).fill(0),
        completedArr: new Array(bucketKeys.length).fill(0)
      };
      seriesMap.set(it.id, sObj);
      return sObj;
    });

    if (seriesList.length > 0) {
      for (const s of matchedSessions) {
        if (!isCountedTimeSession(s, includeBreak)) continue;
        const ld = logicalDateOfTimestamp(s.endedAt, dayStartHour);
        if (!ld) continue;
        const bKey = totalTrend.mode === 'month' ? ld.slice(0, 7) : ld;
        const bIdx = bucketIndexMap.get(bKey);
        if (bIdx === undefined) continue;
        const secs = Math.max(0, Number(s.durationSeconds) || 0);
        const ids = extractorForSession(s);
        for (const id of ids) {
          const target = seriesMap.get(id);
          if (target) target.focusSecondsArr[bIdx] += secs;
        }
      }

      for (const t of matchedTasks) {
        if (!t.isCompleted) continue;
        const ld = getTaskCompletionLogicalDate(t, dayStartHour);
        if (!ld) continue;
        const bKey = totalTrend.mode === 'month' ? ld.slice(0, 7) : ld;
        const bIdx = bucketIndexMap.get(bKey);
        if (bIdx === undefined) continue;
        const ids = extractorForTask(t);
        for (const id of ids) {
          const target = seriesMap.get(id);
          if (target) target.completedArr[bIdx] += 1;
        }
      }
    }

    return {
      totalCount,
      series: seriesList.map((s) => ({
        id: s.id,
        name: s.name,
        color: s.color,
        points: totalTrend.points.map((pt, idx) => ({
          key: pt.key,
          label: pt.label,
          shortLabel: pt.shortLabel,
          isHighlight: pt.isHighlight,
          focusMinutes: Math.round(s.focusSecondsArr[idx] / 60),
          completedTasks: s.completedArr[idx]
        }))
      }))
    };
  }

  const byCategory = buildMultiSeries(
    catRows,
    (s) => [resolveCatKeyForTask(resolveTaskForSession(s))],
    (t) => [resolveCatKeyForTask(t)],
    false
  );

  const byTag = buildMultiSeries(
    tagRows,
    (s) => getTagBreakdownKeys(resolveTaskForSession(s)),
    (t) => getTagBreakdownKeys(t),
    true
  );

  const combinedSecs = totalFocusSecs + totalManualSecs + (includeBreak ? totalBreakSecs : 0);
  return {
    hasAnyFilter: true,
    window: win,
    topRangeTags,
    kpi: {
      totalFocusMinutes: Math.round(combinedSecs / 60),
      workFocusMinutes: Math.round(totalFocusSecs / 60),
      manualMinutes: Math.round(totalManualSecs / 60),
      breakMinutes: includeBreak ? Math.round(totalBreakSecs / 60) : 0,
      statsTimeMode: includeBreak ? 'cycle' : 'focus',
      totalPomodoros,
      completedTasks,
      totalTasks,
      completionRate: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0
    },
    categoryCharts,
    tagCharts,
    trend: {
      total: totalTrend,
      byCategory,
      byTag
    }
  };
}

/**
 * Render multi-series SVG line chart for custom cross-comparison trends (up to 6 series).
 */
export function renderMultiTrendLineHTML({
  buckets = [],
  series = [],
  metric = 'focus',
  activeIndex = -1,
  emptyText = '此篩選條件下尚無趨勢紀錄',
  hitAttr = 'data-custom-trend-idx'
}) {
  if (!buckets.length || !series.length) {
    return `
      <div class="stats-empty stats-empty-trend">
        <div class="stats-empty-title">${escapeHtml(emptyText)}</div>
      </div>
    `;
  }

  let maxRaw = 0;
  for (const s of series) {
    for (const p of s.points) {
      const v = metric === 'focus' ? p.focusMinutes : p.completedTasks;
      if (v > maxRaw) maxRaw = v;
    }
  }
  if (maxRaw <= 0) {
    return `
      <div class="stats-empty stats-empty-trend">
        <div class="stats-empty-title">${escapeHtml(emptyText)}</div>
      </div>
    `;
  }

  const yMax = computeNiceYMax(maxRaw, metric);
  const W = 560;
  const H = 205;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const n = buckets.length;
  const xAt = (i) => (n <= 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW);
  const yAt = (v) => padT + plotH - (v / yMax) * plotH;

  // Grid lines
  const gridTicks = 3;
  const gridLines = [];
  for (let i = 0; i <= gridTicks; i++) {
    const val = (yMax / gridTicks) * i;
    const y = yAt(val);
    const yLabel = metric === 'focus'
      ? (val >= 60 ? `${Math.round((val / 60) * 10) / 10}h` : `${Math.round(val)}m`)
      : String(Math.round(val));
    gridLines.push(`
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#e9eef5" stroke-width="1" />
      <text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#8592a6" font-size="10.5">${escapeHtml(yLabel)}</text>
    `);
  }

  // X-axis labels
  const maxXLabels = n <= 7 ? n : (n <= 12 ? 12 : 7);
  const step = Math.max(1, Math.ceil(n / maxXLabels));
  const xLabels = buckets.map((b, idx) => {
    const show = idx === 0 || idx === n - 1 || idx % step === 0;
    if (!show) return '';
    return `
      <text x="${xAt(idx).toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="${b.isHighlight ? '#e05a47' : '#7a879a'}" font-size="10.5" font-weight="${b.isHighlight ? '700' : '500'}">${escapeHtml(b.shortLabel)}</text>
    `;
  }).join('');

  const shownIdx = activeIndex >= 0 && buckets[activeIndex]
    ? activeIndex
    : buckets.findIndex((b) => b.isHighlight);

  // Vertical guide line at shownIdx
  const guideLine = shownIdx >= 0
    ? `<line x1="${xAt(shownIdx).toFixed(1)}" y1="${padT}" x2="${xAt(shownIdx).toFixed(1)}" y2="${padT + plotH}" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="3 3" />`
    : '';

  // Series lines & dots
  const seriesPaths = series.map((s) => {
    const pts = s.points.map((p, idx) => {
      const val = metric === 'focus' ? p.focusMinutes : p.completedTasks;
      return { x: xAt(idx), y: yAt(val), val, idx };
    });
    const d = pts.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
    const dots = pts.map((c) => {
      const isAct = c.idx === shownIdx;
      return `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${isAct ? 4.5 : (n > 20 ? 2.2 : 3)}" fill="${isAct ? s.color : '#ffffff'}" stroke="${s.color}" stroke-width="${isAct ? 2.2 : 1.7}" />`;
    }).join('');
    return `
      <path d="${d}" fill="none" stroke="${escapeHtml(s.color)}" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round" />
      ${dots}
    `;
  }).join('');

  // Invisible hit areas per bucket
  const hitW = n > 1 ? Math.max(12, plotW / n) : plotW;
  const hitAreas = buckets.map((_, idx) => `
    <rect
      class="trend-hit-area"
      ${hitAttr}="${idx}"
      x="${(xAt(idx) - hitW / 2).toFixed(1)}"
      y="${padT}"
      width="${hitW.toFixed(1)}"
      height="${plotH}"
      fill="transparent"
    />
  `).join('');

  // Tooltip strip above chart
  let tooltipHtml = '';
  if (shownIdx >= 0 && buckets[shownIdx]) {
    const b = buckets[shownIdx];
    const itemsAtIdx = series
      .map((s) => {
        const p = s.points[shownIdx];
        const v = metric === 'focus' ? p.focusMinutes : p.completedTasks;
        return { name: s.name, color: s.color, val: v };
      })
      .sort((a, b2) => b2.val - a.val);

    const pills = itemsAtIdx.map((it) => {
      const valStr = metric === 'focus' ? formatMinutesShort(it.val) : `${it.val}筆`;
      return `
        <span class="multi-tip-item">
          <span class="multi-tip-dot" style="background:${escapeHtml(it.color)}"></span>
          <span class="multi-tip-name">${escapeHtml(it.name)}</span>
          <strong class="multi-tip-val">${escapeHtml(valStr)}</strong>
        </span>
      `;
    }).join('');

    tooltipHtml = `
      <div class="trend-tooltip-strip multi-trend-tooltip">
        <span class="trend-tip-date">${escapeHtml(b.label)}</span>
        <div class="multi-tip-list">${pills}</div>
      </div>
    `;
  } else {
    tooltipHtml = `
      <div class="trend-tooltip-strip muted">
        <span>移入或點擊圖表節點檢視各項目數值</span>
      </div>
    `;
  }

  const legendHtml = `
    <div class="multi-trend-legend">
      ${series.map((s) => `
        <span class="multi-legend-chip">
          <span class="multi-tip-dot" style="background:${escapeHtml(s.color)}"></span>
          <span>${escapeHtml(s.name)}</span>
        </span>
      `).join('')}
    </div>
  `;

  return `
    <div class="stats-trend-wrap">
      ${tooltipHtml}
      <svg class="stats-trend-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="多項目對比趨勢圖">
        ${gridLines.join('')}
        ${guideLine}
        ${seriesPaths}
        ${hitAreas}
        ${xLabels}
      </svg>
      ${legendHtml}
    </div>
  `;
}

export function renderTopParentProjectsHTML({ items = [], expandedKey = null } = {}) {
  if (!items || items.length === 0) return '';
  const tomatoIcon = '<svg class="ui-icon ui-icon-tomato" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5" fill="#e05a47"/><path d="M12 6.5c-1.8-2-4.2-2.2-5-1.2 1.8.4 3.2 1.3 4.2 2.4M12 6.5c1.8-2 4.2-2.2 5-1.2-1.8.4-3.2 1.3-4.2 2.4M12 6.5V3.8" fill="none" stroke="#2f9e73" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const chevronRight = '<svg class="ui-icon top-parent-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>';
  const chevronDown = '<svg class="ui-icon top-parent-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
  const checkIcon = '<svg class="ui-icon top-parent-child-icon is-done" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
  const circleIcon = '<svg class="ui-icon top-parent-child-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="7"/></svg>';

  return `
    <div class="top-parents-list">
      ${items.map((it) => {
        const key = it.key || String(it.taskId);
        const isExpanded = expandedKey != null && expandedKey === key;
        const allDone = it.totalChildren > 0 && it.doneChildren === it.totalChildren;
        const pomoText = it.pomodoros > 0 ? `<span class="top-parent-pomo">${tomatoIcon}${it.pomodoros}</span>` : '';
        const catDot = it.categoryColor
          ? `<span class="color-dot" style="background:${escapeHtml(it.categoryColor)}" title="${escapeHtml(it.categoryName || '')}"></span>`
          : '';

        let detailHtml = '';
        if (isExpanded) {
          const rows = [];
          if (it.directFocusSeconds > 0) {
            const directPomo = it.directPomodoros > 0 ? `<span class="top-parent-pomo">${tomatoIcon}${it.directPomodoros}</span>` : '';
            rows.push(`
              <div class="top-parent-child-row is-direct">
                <span class="top-parent-child-dot"></span>
                <span class="top-parent-child-title">母任務本身投入</span>
                <div class="top-parent-child-metrics">
                  ${directPomo}
                  <span class="top-parent-child-time">${escapeHtml(formatMinutesShort(it.directFocusMinutes))}</span>
                </div>
              </div>
            `);
          }
          for (const ch of it.children || []) {
            const chPomo = ch.pomodoros > 0 ? `<span class="top-parent-pomo">${tomatoIcon}${ch.pomodoros}</span>` : '';
            const hasTime = ch.focusSeconds > 0;
            rows.push(`
              <div class="top-parent-child-row${ch.isCompleted ? ' is-done' : ''}${hasTime ? '' : ' is-zero'}">
                ${ch.isCompleted ? checkIcon : circleIcon}
                <span class="top-parent-child-title" title="${escapeHtml(ch.title)}">${escapeHtml(ch.title)}</span>
                <span class="top-parent-child-sched">${escapeHtml(ch.scheduleLabel || '')}</span>
                <div class="top-parent-child-metrics">
                  ${chPomo}
                  <span class="top-parent-child-time">${hasTime ? escapeHtml(formatMinutesShort(ch.focusMinutes)) : '—'}</span>
                </div>
              </div>
            `);
          }
          detailHtml = `<div class="top-parent-children-box">${rows.join('')}</div>`;
        }

        return `
          <div class="top-parent-item${isExpanded ? ' is-expanded' : ''}">
            <button type="button" class="top-parent-row" data-toggle-parent-key="${escapeHtml(key)}" aria-expanded="${isExpanded ? 'true' : 'false'}" title="${isExpanded ? '收合子任務明細' : '展開子任務投入明細'}">
              <span class="top-parent-rank rank-${it.rank}">${it.rank}</span>
              <div class="top-parent-main">
                <div class="top-parent-head">
                  <div class="top-parent-title-wrap">
                    ${catDot}
                    <span class="top-parent-title">${escapeHtml(it.title)}</span>
                    <span class="top-parent-progress-pill${allDone ? ' is-all-done' : ''}">${it.doneChildren}/${it.totalChildren}</span>
                  </div>
                  <div class="top-parent-metrics">
                    ${pomoText}
                    <strong class="top-parent-time">${escapeHtml(formatMinutesShort(it.focusMinutes))}</strong>
                    ${isExpanded ? chevronDown : chevronRight}
                  </div>
                </div>
                <div class="top-parent-bar-track">
                  <div class="top-parent-bar-fill" style="width:${it.ratioPct}%"></div>
                </div>
              </div>
            </button>
            ${detailHtml}
          </div>
        `;
      }).join('')}
    </div>
  `;
}
