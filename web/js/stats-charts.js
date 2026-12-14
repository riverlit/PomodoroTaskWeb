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
export function extractHashTags(refCode) {
  if (!refCode || typeof refCode !== 'string') return [];
  const raw = refCode.trim();
  if (!raw || !raw.includes('#')) return [];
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
  return tags;
}

/**
 * Collect distinct `#tags` across all tasks sorted by most recently used desc,
 * then frequency desc, then name asc.
 */
export function collectRecentHashTags(tasks, limit = 8) {
  const meta = new Map();
  for (const t of tasks || []) {
    if (!t || t.deletedAt || !t.refCode) continue;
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

function matchesTaskRange(t, win) {
  const st = t.scheduleType || (t.scheduledDate ? 'day' : 'none');
  const sd = t.scheduledDate;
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
  dayStartHour = 0,
  includeUncat = true
}) {
  const win = getRangeWindow(range, anchorDate);
  const activeCats = (categories || []).filter((c) => c && !c.deletedAt);
  const activeTasks = (tasks || []).filter((t) => t && !t.deletedAt);
  const activeSessions = (sessions || []).filter((s) => s && !s.deletedAt);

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
  let totalPomodoros = 0;

  const catFocusSecs = new Map(); // catId (or 'uncat') -> seconds
  const tagFocusSecs = new Map(); // tagKey -> seconds
  const tagDisplay = new Map();   // tagKey -> original casing
  let hasMultiTagInFocus = false;

  for (const s of scopedSessions) {
    if (!isFocusSession(s)) continue;
    const ld = logicalDateOfTimestamp(s.endedAt, dayStartHour);
    if (!ld) continue;
    if (win.startDate && win.endDate) {
      if (ld < win.startDate || ld > win.endDate) continue;
    }

    const secs = Math.max(0, Number(s.durationSeconds) || 0);
    if (s.phase === 'work') {
      totalPomodoros += 1;
      totalFocusSecs += secs;
    } else if (s.phase === 'work_partial') {
      totalFocusSecs += secs;
    } else if (s.phase === 'manual') {
      totalManualSecs += secs;
    }

    const task = resolveTaskForSession(s);
    const catKey = task && task.categoryId != null && catById.has(task.categoryId)
      ? task.categoryId
      : 'uncat';
    catFocusSecs.set(catKey, (catFocusSecs.get(catKey) || 0) + secs);

    if (task && task.refCode) {
      const tags = extractHashTags(task.refCode);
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
    focus: buildMetricList(tagRows, 'focus', 6),
    completed: buildMetricList(tagRows, 'completed', 6),
    total: buildMetricList(tagRows, 'total', 6),
    hasMultiTag: hasMultiTagInFocus || hasMultiTagInTasks
  };

  // 5. Build Trend Series
  const trend = buildTrendSeries({
    win,
    activeTasks: scopedTasks,
    activeSessions: scopedSessions,
    dayStartHour
  });

  const combinedSecs = totalFocusSecs + totalManualSecs;
  return {
    window: win,
    kpi: {
      totalFocusMinutes: Math.round(combinedSecs / 60),
      workFocusMinutes: Math.round(totalFocusSecs / 60),
      manualMinutes: Math.round(totalManualSecs / 60),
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
    trend
  };
}

function buildTrendSeries({ win, activeTasks, activeSessions, dayStartHour }) {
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
      if (!isFocusSession(s)) continue;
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
    if (!isFocusSession(s)) continue;
    const ld = logicalDateOfTimestamp(s.endedAt, dayStartHour);
    if (!ld) continue;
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

function formatMetricValue(value, metric) {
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
  showDrillSlot = false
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
    : formatMetricCenterValue(total, metric);
  const centerSub = activeItem
    ? activeItem.name
    : (metric === 'focus' ? '總投入時間' : metric === 'completed' ? '已完成筆數' : '全部筆數');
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
