/**
 * PomodoroTaskWeb — Phase 6.2 Pure Native SVG Ledger Statistics Charts Module
 * Zero external dependencies, offline-ready, pure aggregation + SVG rendering.
 * Reuses shared helpers from stats-charts.js while keeping ledger data decoupled.
 */

import {
  escapeHtml,
  formatYmdLocal,
  parseYmdLocal,
  extractHashTags,
  buildHiddenCategoryIdSet,
  extractActiveHashPrefix,
  getRangeWindow,
  shiftAnchorDate,
  renderMiniStackedBarHTML,
  getCatFilterKey,
  normalizeTagInput,
  normalizeTagGroups,
  getTagGroupDisplayName
} from './stats-charts.js';
import { normalizeFxCode, convertAmount } from './fx-rates.js';

export const ALL_CONVERTED_CURRENCY = '__ALL__';

export {
  escapeHtml,
  formatYmdLocal,
  parseYmdLocal,
  extractHashTags,
  buildHiddenCategoryIdSet,
  extractActiveHashPrefix,
  getRangeWindow,
  shiftAnchorDate,
  renderMiniStackedBarHTML,
  getCatFilterKey,
  normalizeTagInput,
  normalizeTagGroups,
  getTagGroupDisplayName
};

export const LEDGER_CUSTOM_STATS_PRESETS_KEY = 'ptw_ledger_custom_stats_presets_v1';
export const LEDGER_CUSTOM_STATS_STATE_KEY = 'ptw_ledger_custom_stats_state_v1';

const EXPENSE_COLOR = '#D0634F';
const INCOME_COLOR = '#6E9E83';
const OTHER_COLOR = '#cbd5e1';
const UNCAT_COLOR = '#94a3b8';

const TAG_PALETTE = [
  '#6685B2', // haze blue
  '#D0634F', // tomato terracotta
  '#6E9E83', // sage green
  '#8E7BA8', // smoked lavender
  '#CFA055', // caramel mustard
  '#5E8EA3'  // misty lake teal
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function addDaysLocal(d, days) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

function diffDaysInclusive(startYmd, endYmd) {
  const s = parseYmdLocal(startYmd);
  const e = parseYmdLocal(endYmd);
  if (!s || !e) return 1;
  const ms = Date.UTC(e.getFullYear(), e.getMonth(), e.getDate()) - Date.UTC(s.getFullYear(), s.getMonth(), s.getDate());
  return Math.max(1, Math.round(ms / 86400000) + 1);
}

function roundMoney2(n) {
  const v = Number(n) || 0;
  const r = Math.round((v + Number.EPSILON) * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

// ---------- Money & Currency Formatters ----------

export function currencyPrefix(cur) {
  const code = String(cur || 'NTD').toUpperCase();
  const map = {
    NTD: 'NT$',
    USD: 'US$',
    JPY: '¥',
    CNY: '¥',
    EUR: '€',
    HKD: 'HK$'
  };
  return map[code] || `${code} `;
}

export function formatLedgerAmount(num, { compact = false } = {}) {
  const abs = Math.abs(Number(num) || 0);
  if (compact) {
    if (abs >= 1e8) {
      const v = abs / 1e8;
      return `${v >= 100 ? Math.round(v) : Number(v.toFixed(1))}億`;
    }
    if (abs >= 1e4) {
      const v = abs / 1e4;
      return `${v >= 100 ? Math.round(v) : Number(v.toFixed(1))}萬`;
    }
    if (abs >= 1000 && Math.abs(abs - Math.round(abs)) < 1e-6) {
      return Math.round(abs).toLocaleString('en-US');
    }
  }
  const rounded = roundMoney2(abs);
  const hasDecimal = Math.abs(rounded - Math.trunc(rounded)) > 1e-9;
  return rounded.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: hasDecimal ? 2 : 0
  });
}

export function formatMoney(num, cur = 'NTD', { compact = false, signed = false } = {}) {
  const val = roundMoney2(num);
  const prefix = currencyPrefix(cur);
  const absText = formatLedgerAmount(val, { compact });
  if (val < 0) return `-${prefix}${absText}`;
  if (signed && val > 0) return `+${prefix}${absText}`;
  return `${prefix}${absText}`;
}

/**
 * Pure compact numeric string (no currency prefix) for mobile overview cards.
 * Rounds values < 10,000 to integers; >= 10,000 uses 萬 / 億 so numbers never clip.
 */
export function formatOverviewNum(num, { signed = false } = {}) {
  const val = roundMoney2(num);
  const abs = Math.abs(val);
  let text = '';
  if (abs >= 1e8) {
    const v = abs / 1e8;
    text = `${v >= 100 ? Math.round(v) : Number((Math.round((v + Number.EPSILON) * 10) / 10).toString())}億`;
  } else if (abs >= 1e4) {
    const v = abs / 1e4;
    text = `${v >= 100 ? Math.round(v) : Number((Math.round((v + Number.EPSILON) * 10) / 10).toString())}萬`;
  } else {
    text = Math.round(abs).toLocaleString('en-US');
  }
  if (val < 0 && text !== '0') return `-${text}`;
  if (signed && val > 0 && text !== '0') return `+${text}`;
  return text;
}

function shortCurrencySymbol(cur = 'NTD') {
  const c = String(cur || 'NTD').trim().toUpperCase();
  if (c === 'NTD' || c === 'TWD' || c === 'USD' || c === 'HKD' || c === 'CAD' || c === 'AUD' || c === 'SGD') return '$';
  if (c === 'JPY' || c === 'CNY') return '¥';
  if (c === 'EUR') return '€';
  if (c === 'GBP') return '£';
  if (c === 'KRW') return '₩';
  return `${c} `;
}

/**
 * KPI money formatter: desktop stays exact (e.g. NT$53,492);
 * mobile rounds < 10k to integer and formats >= 10k as X.Y萬 with 1-char currency symbol.
 */
export function formatKpiMoney(num, cur = 'NTD', { isMobile = false, isConverted = false, signed = false } = {}) {
  if (!isMobile) {
    return formatMoney(num, cur, { signed });
  }
  const val = roundMoney2(num);
  const abs = Math.abs(val);
  const sym = shortCurrencySymbol(cur);
  const absText = formatOverviewNum(abs, { signed: false });
  if (val < 0 && absText !== '0') return `-${sym}${absText}`;
  if (signed && val > 0 && absText !== '0') return `+${sym}${absText}`;
  return `${sym}${absText}`;
}

function formatAxisMoney(val) {
  const n = Number(val) || 0;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs === 0) return '0';
  if (abs >= 1e8) {
    const v = abs / 1e8;
    return `${sign}${v >= 10 ? Math.round(v) : Number(v.toFixed(1))}億`;
  }
  if (abs >= 1e4) {
    const v = abs / 1e4;
    return `${sign}${v >= 10 ? Math.round(v) : Number(v.toFixed(1))}萬`;
  }
  if (abs >= 1000) {
    const v = abs / 1000;
    return `${sign}${Number.isInteger(v) ? v : Number(v.toFixed(1))}k`;
  }
  return `${sign}${Math.round(abs)}`;
}

// ---------- Date Window Helpers ----------

export function getLedgerStatsWindow({
  range = 'monthly',
  anchorDate = null,
  dateFrom = null,
  dateTo = null,
  todayStr = null
} = {}) {
  const today = parseYmdLocal(todayStr) ? todayStr : formatYmdLocal(new Date());
  let f = dateFrom && parseYmdLocal(dateFrom) ? dateFrom : null;
  let t = dateTo && parseYmdLocal(dateTo) ? dateTo : null;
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
    return {
      range: 'custom',
      isCustomRange: true,
      anchorDate: anchorDate || today,
      startDate: f,
      endDate: t,
      label,
      shortLabel
    };
  }

  const base = getRangeWindow(range || 'monthly', anchorDate || today);
  return {
    ...base,
    isCustomRange: false
  };
}

function entryInWindow(entry, win) {
  const d = entry?.entryDate;
  if (!d || typeof d !== 'string') return false;
  if (win.startDate && d < win.startDate) return false;
  if (win.endDate && d > win.endDate) return false;
  return true;
}

function resolveTrendBuckets(win, candidateEntries, todayStr) {
  const today = parseYmdLocal(todayStr) ? todayStr : formatYmdLocal(new Date());
  const buckets = [];
  let granularity = 'day';
  let subtitle = '';

  if (win.isCustomRange) {
    let startYmd = win.startDate;
    let endYmd = win.endDate;
    if (!startYmd || !endYmd) {
      const dates = candidateEntries
        .map((e) => e.entryDate)
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')))
        .sort();
      if (!startYmd) startYmd = dates[0] || endYmd || today;
      if (!endYmd) endYmd = dates[dates.length - 1] || startYmd || today;
      if (startYmd > endYmd) {
        const tmp = startYmd;
        startYmd = endYmd;
        endYmd = tmp;
      }
    }
    const days = diffDaysInclusive(startYmd, endYmd);
    if (days <= 62) {
      granularity = 'day';
      const s = parseYmdLocal(startYmd) || new Date();
      for (let i = 0; i < days; i++) {
        const cur = addDaysLocal(s, i);
        const ymd = formatYmdLocal(cur);
        buckets.push({
          key: ymd,
          label: `${cur.getMonth() + 1}/${cur.getDate()}`,
          fullLabel: ymd,
          isAnchor: ymd === today
        });
      }
      subtitle = `自訂區間每日收支（共 ${days} 天）`;
    } else {
      granularity = 'month';
      const s = parseYmdLocal(startYmd) || new Date();
      const e = parseYmdLocal(endYmd) || new Date();
      const cur = new Date(s.getFullYear(), s.getMonth(), 1);
      const limit = new Date(e.getFullYear(), e.getMonth(), 1);
      while (cur <= limit && buckets.length < 120) {
        const mk = `${cur.getFullYear()}-${pad2(cur.getMonth() + 1)}`;
        buckets.push({
          key: mk,
          label: `${String(cur.getFullYear()).slice(2)}/${pad2(cur.getMonth() + 1)}`,
          fullLabel: `${cur.getFullYear()} 年 ${cur.getMonth() + 1} 月`,
          isAnchor: false
        });
        cur.setMonth(cur.getMonth() + 1);
      }
      subtitle = `自訂區間每月收支（共 ${buckets.length} 個月）`;
    }
    return { buckets, granularity, subtitle, bucketMin: startYmd, bucketMax: endYmd };
  }

  if (win.range === 'daily') {
    const anchor = parseYmdLocal(win.anchorDate) || new Date();
    const start = addDaysLocal(anchor, -6);
    for (let i = 0; i < 7; i++) {
      const d = addDaysLocal(start, i);
      const ymd = formatYmdLocal(d);
      buckets.push({
        key: ymd,
        label: `${d.getMonth() + 1}/${d.getDate()}`,
        fullLabel: ymd,
        isAnchor: ymd === win.anchorDate
      });
    }
    return {
      buckets,
      granularity: 'day',
      subtitle: '近 7 日收支（含當日）',
      bucketMin: formatYmdLocal(start),
      bucketMax: win.anchorDate
    };
  }

  if (win.range === 'weekly') {
    const wd = ['一', '二', '三', '四', '五', '六', '日'];
    const start = parseYmdLocal(win.startDate) || new Date();
    for (let i = 0; i < 7; i++) {
      const d = addDaysLocal(start, i);
      const ymd = formatYmdLocal(d);
      buckets.push({
        key: ymd,
        label: `週${wd[i]}`,
        fullLabel: `${ymd} (週${wd[i]})`,
        isAnchor: ymd === today
      });
    }
    return {
      buckets,
      granularity: 'day',
      subtitle: '本週每日收支',
      bucketMin: win.startDate,
      bucketMax: win.endDate
    };
  }

  if (win.range === 'monthly') {
    const s = parseYmdLocal(win.startDate) || new Date();
    const e = parseYmdLocal(win.endDate) || new Date();
    const totalDays = e.getDate();
    for (let day = 1; day <= totalDays; day++) {
      const d = new Date(s.getFullYear(), s.getMonth(), day);
      const ymd = formatYmdLocal(d);
      buckets.push({
        key: ymd,
        label: String(day),
        fullLabel: ymd,
        isAnchor: ymd === today
      });
    }
    return {
      buckets,
      granularity: 'day',
      subtitle: `${s.getFullYear()} 年 ${s.getMonth() + 1} 月每日收支`,
      bucketMin: win.startDate,
      bucketMax: win.endDate
    };
  }

  if (win.range === 'yearly') {
    const y = Number(win.yearKey) || new Date().getFullYear();
    for (let mo = 1; mo <= 12; mo++) {
      const mk = `${y}-${pad2(mo)}`;
      buckets.push({
        key: mk,
        label: `${mo}月`,
        fullLabel: `${y} 年 ${mo} 月`,
        isAnchor: mk === today.slice(0, 7)
      });
    }
    return {
      buckets,
      granularity: 'month',
      subtitle: `${y} 年各月收支`,
      bucketMin: `${y}-01-01`,
      bucketMax: `${y}-12-31`
    };
  }

  // 'all'
  const dates = candidateEntries
    .map((e) => e.entryDate)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')))
    .sort();
  let minM = today.slice(0, 7);
  let maxM = today.slice(0, 7);
  if (dates.length > 0) {
    minM = dates[0].slice(0, 7);
    maxM = dates[dates.length - 1].slice(0, 7);
  }
  const [sy, sm] = minM.split('-').map(Number);
  const [ey, em] = maxM.split('-').map(Number);
  const cur = new Date(sy, sm - 1, 1);
  const end = new Date(ey, em - 1, 1);
  while (cur <= end && buckets.length < 120) {
    const mk = `${cur.getFullYear()}-${pad2(cur.getMonth() + 1)}`;
    buckets.push({
      key: mk,
      label: `${String(cur.getFullYear()).slice(2)}/${pad2(cur.getMonth() + 1)}`,
      fullLabel: `${cur.getFullYear()} 年 ${cur.getMonth() + 1} 月`,
      isAnchor: mk === today.slice(0, 7)
    });
    cur.setMonth(cur.getMonth() + 1);
  }
  return {
    buckets,
    granularity: 'month',
    subtitle: '歷月收支趨勢',
    bucketMin: null,
    bucketMax: null
  };
}

// ---------- Category Hierarchy Helpers ----------

function buildCatLookup(categories) {
  const activeCats = (categories || []).filter((c) => c && !c.deletedAt);
  const hiddenIds = buildHiddenCategoryIdSet(activeCats);
  const visibleCats = activeCats.filter((c) => !hiddenIds.has(c.id));
  const byId = new Map();
  const bySyncId = new Map();
  for (const c of visibleCats) {
    byId.set(c.id, c);
    if (c.syncId) bySyncId.set(c.syncId, c);
  }

  const getParent = (cat) => {
    if (!cat || !cat.parentSyncId) return null;
    const p = bySyncId.get(cat.parentSyncId);
    if (!p || p.parentSyncId) return null; // enforce max 2 levels
    return p;
  };

  const hasSubCategoriesByKind = { expense: false, income: false };
  const childrenByParentSync = new Map();
  for (const c of visibleCats) {
    const p = getParent(c);
    if (p) {
      const k = p.kind === 'income' ? 'income' : 'expense';
      hasSubCategoriesByKind[k] = true;
      if (!childrenByParentSync.has(p.syncId)) childrenByParentSync.set(p.syncId, []);
      childrenByParentSync.get(p.syncId).push(c);
    }
  }

  return {
    activeCats,
    visibleCats,
    hiddenIds,
    byId,
    bySyncId,
    getParent,
    childrenByParentSync,
    hasSubCategoriesByKind
  };
}

function toDetailEntry(entry, catLookup) {
  const cat = entry.categoryId != null ? catLookup.byId.get(entry.categoryId) : null;
  const parent = cat ? catLookup.getParent(cat) : null;
  const categoryName = cat ? cat.name : '未分類';
  const categoryFullName = cat ? (parent ? `${parent.name} / ${cat.name}` : cat.name) : '未分類';
  const categoryColor = cat ? (cat.color || (parent && parent.color) || UNCAT_COLOR) : UNCAT_COLOR;
  return {
    id: entry.id,
    entryDate: entry.entryDate || '',
    amount: roundMoney2(entry.amount),
    currency: String(entry.currency || 'NTD').toUpperCase(),
    originalAmount: entry.originalAmount != null ? roundMoney2(entry.originalAmount) : roundMoney2(entry.amount),
    originalCurrency: String(entry.originalCurrency || entry.currency || 'NTD').toUpperCase(),
    isConverted: Boolean(entry.isConverted),
    fxRate: entry.fxRate != null ? entry.fxRate : 1,
    entryType: entry.entryType === 'income' ? 'income' : 'expense',
    status: entry.status === 'planned' ? 'planned' : 'actual',
    categoryId: cat ? cat.id : null,
    categoryName,
    categoryFullName,
    categoryColor,
    refCode: entry.refCode || '',
    notes: entry.notes || '',
    repeatCurrentIndex: entry.repeatCurrentIndex ?? null,
    repeatMaxCount: entry.repeatMaxCount ?? null
  };
}

function matchesStatusScope(entry, statusScope) {
  const st = entry.status === 'planned' ? 'planned' : 'actual';
  if (statusScope === 'actual') return st === 'actual';
  if (statusScope === 'planned') return st === 'planned';
  return true;
}

function resolveCurrencySelection(windowVisibleEntries, requestedCurrency, defaultCurrency) {
  const countMap = new Map();
  for (const e of windowVisibleEntries) {
    const cur = String(e.currency || defaultCurrency || 'NTD').toUpperCase();
    countMap.set(cur, (countMap.get(cur) || 0) + 1);
  }
  const availableCurrencies = [...countMap.entries()]
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .map(([cur]) => cur);

  const def = String(defaultCurrency || 'NTD').toUpperCase();
  const defNorm = normalizeFxCode(def);
  const hasForeign = availableCurrencies.some((c) => normalizeFxCode(c) !== defNorm);
  const canConvertAll = availableCurrencies.length > 1 || hasForeign;

  const rawReq = requestedCurrency && requestedCurrency !== 'all'
    ? String(requestedCurrency).trim().toUpperCase()
    : null;

  if (rawReq === ALL_CONVERTED_CURRENCY && canConvertAll) {
    return {
      availableCurrencies,
      canConvertAll,
      isConvertedMode: true,
      activeCurrency: ALL_CONVERTED_CURRENCY,
      displayCurrency: def
    };
  }

  if (rawReq && rawReq !== ALL_CONVERTED_CURRENCY) {
    const picked = (availableCurrencies.length === 0 || availableCurrencies.includes(rawReq))
      ? rawReq
      : (canConvertAll ? ALL_CONVERTED_CURRENCY : availableCurrencies[0]);
    if (picked === ALL_CONVERTED_CURRENCY) {
      return {
        availableCurrencies,
        canConvertAll,
        isConvertedMode: true,
        activeCurrency: ALL_CONVERTED_CURRENCY,
        displayCurrency: def
      };
    }
    return {
      availableCurrencies,
      canConvertAll,
      isConvertedMode: false,
      activeCurrency: picked,
      displayCurrency: picked
    };
  }

  // Default: when multiple currencies or foreign currency exist, default to converted ALL
  if (canConvertAll) {
    return {
      availableCurrencies,
      canConvertAll,
      isConvertedMode: true,
      activeCurrency: ALL_CONVERTED_CURRENCY,
      displayCurrency: def
    };
  }

  const single = availableCurrencies[0] || def;
  return {
    availableCurrencies,
    canConvertAll: false,
    isConvertedMode: false,
    activeCurrency: single,
    displayCurrency: single
  };
}

function convertEntriesForMode(rawEntries, isConvertedMode, targetCurrency, fxSnapshot, fxOverrides) {
  const targetCur = String(targetCurrency || 'NTD').toUpperCase();
  const targetNorm = normalizeFxCode(targetCur);
  if (!isConvertedMode) {
    return {
      entries: rawEntries.map((e) => ({
        ...e,
        originalAmount: roundMoney2(e.amount),
        originalCurrency: String(e.currency || targetCur).toUpperCase(),
        isConverted: false,
        fxRate: 1
      })),
      usedFxPairs: [],
      unsupportedCurrencies: []
    };
  }

  const usedMap = new Map();
  const unsupportedSet = new Set();
  const out = [];

  for (const e of rawEntries) {
    const origCur = String(e.currency || targetCur).toUpperCase();
    const origNorm = normalizeFxCode(origCur);
    const origAmt = roundMoney2(e.amount);
    const conv = convertAmount(origAmt, origCur, targetCur, fxSnapshot, fxOverrides);
    if (!conv.ok || conv.unsupported) {
      unsupportedSet.add(origCur);
      continue;
    }
    const isForeign = origNorm !== targetNorm;
    if (isForeign && !usedMap.has(origCur)) {
      usedMap.set(origCur, {
        currency: origCur,
        rate: conv.rate,
        isManual: Boolean(conv.isManual)
      });
    }
    out.push({
      ...e,
      amount: roundMoney2(conv.amount),
      currency: targetCur,
      originalAmount: origAmt,
      originalCurrency: origCur,
      isConverted: isForeign,
      fxRate: conv.rate
    });
  }

  return {
    entries: out,
    usedFxPairs: [...usedMap.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    unsupportedCurrencies: [...unsupportedSet].sort()
  };
}

function finalizePieItems(items, total) {
  const sorted = items
    .filter((it) => it.value > 0)
    .sort((a, b) => (b.value - a.value) || String(a.name).localeCompare(String(b.name)));
  return sorted.map((it) => ({
    ...it,
    value: roundMoney2(it.value),
    percent: total > 0 ? Math.round((it.value / total) * 1000) / 10 : 0
  }));
}

function buildCategoryChartForType(targetEntries, kind, catLookup, includeUncat) {
  const scoped = targetEntries.filter((e) => (e.entryType === 'income' ? 'income' : 'expense') === kind);
  const groupMap = new Map();
  const flatMap = new Map();
  let total = 0;

  for (const e of scoped) {
    const amt = Math.max(0, roundMoney2(e.amount));
    if (amt <= 0) continue;
    const cat = e.categoryId != null ? catLookup.byId.get(e.categoryId) : null;
    if (!cat && !includeUncat) continue;
    const det = toDetailEntry(e, catLookup);
    total = roundMoney2(total + amt);

    if (!cat) {
      const gKey = '__uncat__';
      if (!groupMap.has(gKey)) {
        groupMap.set(gKey, {
          key: gKey,
          name: '未分類',
          color: UNCAT_COLOR,
          value: 0,
          count: 0,
          isUncat: true,
          parentSyncId: null,
          hasChildren: false,
          children: [],
          entries: []
        });
      }
      const g = groupMap.get(gKey);
      g.value = roundMoney2(g.value + amt);
      g.count += 1;
      g.entries.push(det);

      if (!flatMap.has(gKey)) {
        flatMap.set(gKey, {
          key: gKey,
          name: '未分類',
          color: UNCAT_COLOR,
          value: 0,
          count: 0,
          isUncat: true,
          entries: []
        });
      }
      const f = flatMap.get(gKey);
      f.value = roundMoney2(f.value + amt);
      f.count += 1;
      f.entries.push(det);
      continue;
    }

    const parent = catLookup.getParent(cat);
    const topCat = parent || cat;
    const topKey = getCatFilterKey(topCat);
    const topKids = catLookup.childrenByParentSync.get(topCat.syncId) || [];
    const hasKids = topKids.length > 0;

    if (!groupMap.has(topKey)) {
      groupMap.set(topKey, {
        key: topKey,
        name: topCat.name,
        color: topCat.color || (kind === 'income' ? INCOME_COLOR : EXPENSE_COLOR),
        value: 0,
        count: 0,
        isUncat: false,
        parentSyncId: topCat.syncId || null,
        hasChildren: hasKids,
        childrenMap: new Map(),
        entries: []
      });
    }
    const g = groupMap.get(topKey);
    g.value = roundMoney2(g.value + amt);
    g.count += 1;
    g.entries.push(det);

    const childKey = parent ? getCatFilterKey(cat) : `${topKey}__direct`;
    const childName = parent
      ? cat.name
      : (hasKids ? `${topCat.name}(其他)` : topCat.name);
    const childColor = parent ? (cat.color || topCat.color || UNCAT_COLOR) : (topCat.color || UNCAT_COLOR);

    if (!g.childrenMap.has(childKey)) {
      g.childrenMap.set(childKey, {
        key: childKey,
        name: childName,
        color: childColor,
        value: 0,
        count: 0,
        isDirectParent: !parent && hasKids,
        entries: []
      });
    }
    const ch = g.childrenMap.get(childKey);
    ch.value = roundMoney2(ch.value + amt);
    ch.count += 1;
    ch.entries.push(det);

    const flatKey = parent ? getCatFilterKey(cat) : (hasKids ? `${topKey}__direct` : topKey);
    const flatName = parent
      ? `${topCat.name} / ${cat.name}`
      : (hasKids ? `${topCat.name}(其他)` : topCat.name);
    if (!flatMap.has(flatKey)) {
      flatMap.set(flatKey, {
        key: flatKey,
        name: flatName,
        color: childColor,
        value: 0,
        count: 0,
        entries: []
      });
    }
    const f = flatMap.get(flatKey);
    f.value = roundMoney2(f.value + amt);
    f.count += 1;
    f.entries.push(det);
  }

  const groupItems = finalizePieItems(
    [...groupMap.values()].map(({ childrenMap, ...rest }) => ({
      ...rest,
      children: finalizePieItems([...(childrenMap ? childrenMap.values() : [])], rest.value)
    })),
    total
  );

  const flatItems = finalizePieItems([...flatMap.values()], total);

  return {
    total,
    groupItems,
    flatItems,
    hasSubCategories: Boolean(catLookup.hasSubCategoriesByKind[kind])
  };
}

function buildTagChartForEntries(scopedEntries, catLookup) {
  const tagMap = new Map();
  let hasMultiTag = false;
  let taggedEntryCount = 0;
  let dedupTotal = 0;

  for (const e of scopedEntries) {
    const amt = Math.max(0, roundMoney2(e.amount));
    if (amt <= 0) continue;
    const tags = extractHashTags(e.refCode);
    if (!tags.length) continue;
    taggedEntryCount += 1;
    dedupTotal = roundMoney2(dedupTotal + amt);
    if (tags.length > 1) hasMultiTag = true;
    const det = toDetailEntry(e, catLookup);

    for (const tag of tags) {
      const k = tag.toLowerCase();
      if (!tagMap.has(k)) {
        tagMap.set(k, { key: k, name: `#${tag}`, rawTag: tag, value: 0, count: 0, entries: [], seenIds: new Set() });
      }
      const item = tagMap.get(k);
      item.value = roundMoney2(item.value + amt);
      item.count += 1;
      if (!item.seenIds.has(det.id)) {
        item.seenIds.add(det.id);
        item.entries.push(det);
      }
    }
  }

  const sorted = [...tagMap.values()].sort((a, b) => (b.value - a.value) || a.name.localeCompare(b.name));
  const top6 = sorted.slice(0, 6);
  const rest = sorted.slice(6);

  const rawItems = top6.map((it, idx) => ({
    key: it.key,
    name: it.name,
    color: TAG_PALETTE[idx % TAG_PALETTE.length],
    value: roundMoney2(it.value),
    count: it.count,
    entries: it.entries
  }));

  if (rest.length > 0) {
    const otherSeen = new Set();
    const otherEntries = [];
    let otherVal = 0;
    let otherCount = 0;
    for (const r of rest) {
      otherVal = roundMoney2(otherVal + r.value);
      otherCount += r.count;
      for (const det of r.entries) {
        if (!otherSeen.has(det.id)) {
          otherSeen.add(det.id);
          otherEntries.push(det);
        }
      }
    }
    rawItems.push({
      key: '__other__',
      name: `其他 (${rest.length})`,
      color: OTHER_COLOR,
      value: otherVal,
      count: otherCount,
      entries: otherEntries
    });
  }

  const total = roundMoney2(rawItems.reduce((acc, it) => acc + it.value, 0));
  const withPct = rawItems.map((it) => ({
    ...it,
    value: roundMoney2(it.value),
    percent: total > 0 ? Math.round((it.value / total) * 1000) / 10 : 0
  }));
  return {
    items: withPct,
    total,
    dedupTotal: roundMoney2(dedupTotal),
    hasMultiTag,
    taggedEntryCount
  };
}

// ---------- Main Overview Aggregation ----------

export function computeLedgerStatsData({
  categories = [],
  entries = [],
  range = 'monthly',
  anchorDate = null,
  dateFrom = null,
  dateTo = null,
  todayStr = null,
  currency = null,
  defaultCurrency = 'NTD',
  statusScope = 'actual',
  includeUncat = true,
  fxSnapshot = null,
  fxOverrides = null
} = {}) {
  const today = parseYmdLocal(todayStr) ? todayStr : formatYmdLocal(new Date());
  const catLookup = buildCatLookup(categories);
  const win = getLedgerStatsWindow({ range, anchorDate, dateFrom, dateTo, todayStr: today });

  // Exclude deleted entries and hidden categories (including children of hidden parents)
  const visibleEntries = (entries || []).filter((e) => {
    if (!e || e.deletedAt) return false;
    if (e.categoryId != null && catLookup.hiddenIds.has(e.categoryId)) return false;
    if (e.categoryId != null && !catLookup.byId.has(e.categoryId)) {
      // Deleted/missing category behaves as uncategorized
      return true;
    }
    return true;
  });

  const windowVisible = visibleEntries.filter((e) => entryInWindow(e, win));
  const {
    availableCurrencies,
    canConvertAll,
    isConvertedMode,
    activeCurrency,
    displayCurrency
  } = resolveCurrencySelection(windowVisible, currency, defaultCurrency);

  const byCurrencyRaw = isConvertedMode
    ? visibleEntries
    : visibleEntries.filter(
        (e) => String(e.currency || defaultCurrency || 'NTD').toUpperCase() === activeCurrency
      );
  const byCurrencyConv = convertEntriesForMode(byCurrencyRaw, isConvertedMode, displayCurrency, fxSnapshot, fxOverrides);
  const byCurrency = byCurrencyConv.entries;
  const winCurrencyEntries = byCurrency.filter((e) => entryInWindow(e, win));
  const winRawConv = convertEntriesForMode(windowVisible, isConvertedMode, displayCurrency, fxSnapshot, fxOverrides);
  const usedFxPairs = isConvertedMode ? winRawConv.usedFxPairs : [];
  const unsupportedCurrencies = isConvertedMode ? winRawConv.unsupportedCurrencies : [];

  const filterUncat = (e) => {
    const hasValidCat = e.categoryId != null && catLookup.byId.has(e.categoryId);
    return includeUncat || hasValidCat;
  };

  const targetEntries = winCurrencyEntries.filter((e) => matchesStatusScope(e, statusScope) && filterUncat(e));

  // KPI
  let totalExpense = 0;
  let totalIncome = 0;
  let expenseCount = 0;
  let incomeCount = 0;
  for (const e of targetEntries) {
    const amt = Math.max(0, roundMoney2(e.amount));
    if (e.entryType === 'income') {
      totalIncome = roundMoney2(totalIncome + amt);
      incomeCount += 1;
    } else {
      totalExpense = roundMoney2(totalExpense + amt);
      expenseCount += 1;
    }
  }
  const netBalance = roundMoney2(totalIncome - totalExpense);
  const savingsRate = totalIncome > 0 ? Math.round((netBalance / totalIncome) * 1000) / 10 : null;

  let windowDays = 1;
  if (win.startDate && win.endDate) {
    windowDays = diffDaysInclusive(win.startDate, win.endDate);
  } else if (targetEntries.length > 0) {
    const sortedDates = targetEntries.map((e) => e.entryDate).filter(Boolean).sort();
    windowDays = sortedDates.length > 1 ? diffDaysInclusive(sortedDates[0], sortedDates[sortedDates.length - 1]) : 1;
  }
  const avgDailyExpense = roundMoney2(totalExpense / Math.max(1, windowDays));
  const avgExpensePerEntry = expenseCount > 0 ? roundMoney2(totalExpense / expenseCount) : 0;

  // Planned hint when viewing actual only
  let plannedHint = null;
  if (statusScope === 'actual') {
    let pExp = 0;
    let pInc = 0;
    let pCnt = 0;
    let pExpCnt = 0;
    let pIncCnt = 0;
    for (const e of winCurrencyEntries) {
      if (e.status !== 'planned' || !filterUncat(e)) continue;
      const amt = Math.max(0, roundMoney2(e.amount));
      if (e.entryType === 'income') {
        pInc = roundMoney2(pInc + amt);
        pIncCnt += 1;
      } else {
        pExp = roundMoney2(pExp + amt);
        pExpCnt += 1;
      }
      pCnt += 1;
    }
    if (pCnt > 0) {
      plannedHint = { expense: pExp, income: pInc, count: pCnt, expenseCount: pExpCnt, incomeCount: pIncCnt };
    }
  }

  // Category Charts (expense / income)
  const categoryCharts = {
    expense: buildCategoryChartForType(targetEntries, 'expense', catLookup, includeUncat),
    income: buildCategoryChartForType(targetEntries, 'income', catLookup, includeUncat)
  };

  // Tag Charts (expense / income)
  const tagCharts = {
    expense: buildTagChartForEntries(
      targetEntries.filter((e) => e.entryType !== 'income'),
      catLookup
    ),
    income: buildTagChartForEntries(
      targetEntries.filter((e) => e.entryType === 'income'),
      catLookup
    )
  };

  // Trend Points
  const trendCandidates = byCurrency.filter((e) => matchesStatusScope(e, statusScope) && filterUncat(e));
  const { buckets, granularity, subtitle, bucketMin, bucketMax } = resolveTrendBuckets(win, trendCandidates, today);
  const bucketMap = new Map();
  for (const b of buckets) {
    bucketMap.set(b.key, { ...b, expense: 0, income: 0, net: 0, count: 0, expenseCount: 0 });
  }
  for (const e of trendCandidates) {
    const d = e.entryDate;
    if (!d) continue;
    if (bucketMin && d < bucketMin) continue;
    if (bucketMax && d > bucketMax) continue;
    const key = granularity === 'month' ? d.slice(0, 7) : d;
    const slot = bucketMap.get(key);
    if (!slot) continue;
    const amt = Math.max(0, roundMoney2(e.amount));
    if (e.entryType === 'income') {
      slot.income = roundMoney2(slot.income + amt);
    } else {
      slot.expense = roundMoney2(slot.expense + amt);
      slot.expenseCount += 1;
    }
    slot.net = roundMoney2(slot.income - slot.expense);
    slot.count += 1;
  }

  return {
    window: win,
    availableCurrencies,
    canConvertAll,
    isConvertedMode,
    activeCurrency,
    displayCurrency,
    usedFxPairs,
    unsupportedCurrencies,
    statusScope,
    includeUncat,
    kpi: {
      totalExpense,
      totalIncome,
      netBalance,
      savingsRate,
      expenseCount,
      incomeCount,
      totalCount: expenseCount + incomeCount,
      avgDailyExpense,
      avgExpensePerEntry,
      windowDays
    },
    plannedHint,
    categoryCharts,
    tagCharts,
    trend: {
      granularity,
      subtitle,
      points: buckets.map((b) => bucketMap.get(b.key))
    }
  };
}

// ---------- SVG Donut Chart Renderer ----------

export function renderLedgerDonutChartHTML({
  chartKey,
  items = [],
  total = 0,
  currency = 'NTD',
  activeIndex = -1,
  emptyText = '此區間尚無收支紀錄',
  emptyHint = '',
  footnote = '',
  showDrillSlot = false,
  centerSubLabel = '總金額',
  centerTotal = null,
  showAmount = true
} = {}) {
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
  const effTotal = centerTotal !== null ? centerTotal : total;
  const centerMain = showAmount
    ? (activeItem
      ? formatMoney(activeItem.value, currency, { compact: true })
      : formatMoney(effTotal, currency, { compact: true }))
    : (activeItem ? `${activeItem.percent}%` : '••••');
  const centerSub = activeItem ? activeItem.name : centerSubLabel;
  const centerPct = (showAmount && activeItem) ? `${activeItem.percent}%` : '';

  const legendRows = items.map((item, idx) => {
    const isActive = activeIndex === idx;
    const hasDrill = Boolean(showDrillSlot || (item.hasChildren && item.parentSyncId));
    const drillBtn = item.hasChildren && item.parentSyncId
      ? `<span class="stats-drill-trigger" role="button" tabindex="0" data-ld-drill-parent="${escapeHtml(item.parentSyncId)}" title="檢視「${escapeHtml(item.name)}」細項">細項 ›</span>`
      : (showDrillSlot
          ? `<span class="stats-drill-trigger disabled" aria-disabled="true" title="此分類無子細項">細項 ›</span>`
          : '');
    const titleText = showAmount
      ? `${item.name}：${formatMoney(item.value, currency)} (${item.percent}%)`
      : `${item.name}：${item.percent}%`;
    return `
      <div class="stats-legend-row${hasDrill ? ' has-drill' : ''}">
        <button
          type="button"
          class="stats-legend-item${isActive ? ' active' : ''}"
          data-chart="${escapeHtml(chartKey)}"
          data-slice-idx="${idx}"
          title="${escapeHtml(titleText)}"
        >
          <span class="stats-legend-dot" style="background:${escapeHtml(item.color)}"></span>
          <span class="stats-legend-name">${escapeHtml(item.name)}</span>
          ${showAmount ? `<span class="stats-legend-val">${escapeHtml(formatMoney(item.value, currency, { compact: true }))}</span>` : ''}
          <span class="stats-legend-pct">${item.percent}%</span>
        </button>
        ${drillBtn}
      </div>
    `;
  }).join('');

  return `
    <div class="stats-donut-wrap">
      <div class="stats-donut-svg-box">
        <svg viewBox="0 0 ${size} ${size}" class="stats-donut-svg" role="img" aria-label="佔比圓餅圖">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#eef1f6" stroke-width="${strokeWidth}" />
          ${circles}
        </svg>
        <div class="stats-donut-center">
          <div class="stats-donut-center-val">${escapeHtml(centerMain)}</div>
          <div class="stats-donut-center-sub" title="${escapeHtml(centerSub)}">${escapeHtml(centerSub)}</div>
          ${centerPct ? `<div class="stats-donut-center-pct">${escapeHtml(centerPct)}</div>` : ''}
        </div>
      </div>
      <div class="stats-legend-grid">
        ${legendRows}
      </div>
      ${footnote ? `<div class="stats-chart-footnote">${escapeHtml(footnote)}</div>` : ''}
    </div>
  `;
}

// ---------- SVG Trend Line Chart Renderer ----------

function computeNiceBounds(values, allowNegative = false) {
  let minV = allowNegative ? Math.min(0, ...values) : 0;
  let maxV = Math.max(0, ...values);
  if (minV === 0 && maxV === 0) return { min: 0, max: 100 };

  const span = Math.max(1, maxV - minV);
  const rawStep = span / 3;
  const pow = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const frac = rawStep / pow;
  let niceFrac = 1;
  if (frac <= 1) niceFrac = 1;
  else if (frac <= 2) niceFrac = 2;
  else if (frac <= 2.5) niceFrac = 2.5;
  else if (frac <= 5) niceFrac = 5;
  else niceFrac = 10;
  const step = niceFrac * pow;

  const niceMin = allowNegative ? Math.floor(minV / step) * step : 0;
  const niceMax = Math.ceil(maxV / step) * step;
  return {
    min: niceMin,
    max: niceMax === niceMin ? niceMin + step : niceMax
  };
}

export function renderLedgerTrendChartHTML({
  points = [],
  mode = 'compare', // compare | expense | income | net
  currency = 'NTD',
  activeIndex = -1,
  hitAttr = 'data-ltrend-idx',
  expenseOnly = false,
  showAmount = true
} = {}) {
  if (!points.length) {
    return `<div class="stats-empty-box"><div class="stats-empty-title">此區間尚無趨勢資料</div></div>`;
  }
  const effectiveMode = expenseOnly ? 'expense' : mode;

  const allVals = [];
  for (const p of points) {
    if (effectiveMode === 'compare') {
      allVals.push(p.expense, p.income);
    } else if (effectiveMode === 'expense') {
      allVals.push(p.expense);
    } else if (effectiveMode === 'income') {
      allVals.push(p.income);
    } else {
      allVals.push(p.net);
    }
  }

  const hasAnyNonZero = allVals.some((v) => Math.abs(Number(v) || 0) > 1e-9);
  if (!hasAnyNonZero) {
    return `<div class="stats-empty-box"><div class="stats-empty-title">${expenseOnly ? '此區間尚無支出金額紀錄' : '此區間尚無金額紀錄'}</div></div>`;
  }

  const allowNeg = effectiveMode === 'net';
  const { min: yMin, max: yMax } = computeNiceBounds(allVals, allowNeg);

  const W = 600;
  const H = 210;
  const padL = 52;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = points.length;

  const xAt = (i) => (n === 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW);
  const yAt = (v) => padT + plotH - ((v - yMin) / Math.max(1e-9, yMax - yMin)) * plotH;

  const yTicks = [0, 1, 2, 3].map((step) => {
    const val = yMin + ((yMax - yMin) * step) / 3;
    const y = padT + plotH - (step / 3) * plotH;
    return { val, y, label: formatAxisMoney(val) };
  });

  const gridLines = yTicks.map((t) => `
    <line x1="${padL}" y1="${t.y.toFixed(1)}" x2="${W - padR}" y2="${t.y.toFixed(1)}" class="trend-grid-line" />
    ${showAmount ? `<text x="${padL - 8}" y="${(t.y + 3.5).toFixed(1)}" text-anchor="end" class="trend-axis-label">${escapeHtml(t.label)}</text>` : ''}
  `).join('');

  const showZeroLine = allowNeg && yMin < 0 && yMax > 0;
  const zeroY = yAt(0);
  const zeroLineSvg = showZeroLine
    ? `<line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" class="trend-zero-line" />`
    : '';

  const maxXLabels = n <= 12 ? n : 8;
  const stepX = n <= maxXLabels ? 1 : Math.ceil((n - 1) / (maxXLabels - 1));
  const xLabels = points.map((p, i) => {
    const show = i === 0 || i === n - 1 || i % stepX === 0 || p.isAnchor;
    if (!show) return '';
    return `<text x="${xAt(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="trend-axis-label${p.isAnchor ? ' is-anchor' : ''}">${escapeHtml(p.label)}</text>`;
  }).join('');

  const buildPath = (getter) => points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(getter(p)).toFixed(1)}`).join(' ');
  const buildArea = (getter, baseVal = 0) => {
    if (n === 0) return '';
    const line = buildPath(getter);
    const by = yAt(baseVal).toFixed(1);
    return `${line} L${xAt(n - 1).toFixed(1)},${by} L${xAt(0).toFixed(1)},${by} Z`;
  };

  let bodySvg = '';
  let legendHtml = '';

  if (effectiveMode === 'compare') {
    const expPath = buildPath((p) => p.expense);
    const incPath = buildPath((p) => p.income);
    bodySvg += `<path d="${expPath}" fill="none" stroke="${EXPENSE_COLOR}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />`;
    bodySvg += `<path d="${incPath}" fill="none" stroke="${INCOME_COLOR}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />`;
    if (n <= 31) {
      for (let i = 0; i < n; i++) {
        const p = points[i];
        const isAct = i === activeIndex;
        if (p.expense > 0 || isAct || p.isAnchor) {
          bodySvg += `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(p.expense).toFixed(1)}" r="${isAct ? 5 : (p.isAnchor ? 4 : 2.6)}" fill="${EXPENSE_COLOR}" stroke="#fff" stroke-width="1.4" />`;
        }
        if (p.income > 0 || isAct || p.isAnchor) {
          bodySvg += `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(p.income).toFixed(1)}" r="${isAct ? 5 : (p.isAnchor ? 4 : 2.6)}" fill="${INCOME_COLOR}" stroke="#fff" stroke-width="1.4" />`;
        }
      }
    }
    legendHtml = `
      <div class="ltrend-inline-legend">
        <span class="ltrend-leg-item"><i style="background:${EXPENSE_COLOR}"></i>支出</span>
        <span class="ltrend-leg-item"><i style="background:${INCOME_COLOR}"></i>收入</span>
      </div>
    `;
  } else if (effectiveMode === 'expense' || effectiveMode === 'income') {
    const col = effectiveMode === 'income' ? INCOME_COLOR : EXPENSE_COLOR;
    const fillCol = effectiveMode === 'income' ? 'rgba(110,158,131,0.16)' : 'rgba(208,99,79,0.16)';
    const getter = effectiveMode === 'income' ? (p) => p.income : (p) => p.expense;
    bodySvg += `<path d="${buildArea(getter, 0)}" fill="${fillCol}" />`;
    bodySvg += `<path d="${buildPath(getter)}" fill="none" stroke="${col}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />`;
    for (let i = 0; i < n; i++) {
      const p = points[i];
      const isAct = i === activeIndex;
      if (n <= 31 || isAct || p.isAnchor) {
        bodySvg += `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(getter(p)).toFixed(1)}" r="${isAct ? 5 : (p.isAnchor ? 4 : 2.8)}" fill="${col}" stroke="#fff" stroke-width="1.5" />`;
      }
    }
  } else {
    // net mode
    const getter = (p) => p.net;
    bodySvg += `<path d="${buildPath(getter)}" fill="none" stroke="#6685B2" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />`;
    for (let i = 0; i < n; i++) {
      const p = points[i];
      const isAct = i === activeIndex;
      const dotCol = p.net < 0 ? EXPENSE_COLOR : INCOME_COLOR;
      if (n <= 31 || isAct || p.isAnchor) {
        bodySvg += `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(p.net).toFixed(1)}" r="${isAct ? 5.2 : (p.isAnchor ? 4.2 : 3)}" fill="${dotCol}" stroke="#fff" stroke-width="1.5" />`;
      }
    }
  }

  const guideX = activeIndex >= 0 && activeIndex < n ? xAt(activeIndex) : null;
  const guideSvg = guideX !== null
    ? `<line x1="${guideX.toFixed(1)}" y1="${padT}" x2="${guideX.toFixed(1)}" y2="${padT + plotH}" class="trend-guide-line" />`
    : '';

  const hitW = n === 1 ? plotW : Math.max(12, plotW / Math.max(1, n - 1));
  const hitRects = points.map((p, i) => {
    const x = Math.max(padL, xAt(i) - hitW / 2);
    const w = Math.min(W - padR - x, hitW);
    return `<rect x="${x.toFixed(1)}" y="${padT}" width="${Math.max(4, w).toFixed(1)}" height="${plotH + padB}" fill="transparent" ${hitAttr}="${i}" class="trend-hit-area" />`;
  }).join('');

  const ap = activeIndex >= 0 && points[activeIndex] ? points[activeIndex] : null;
  let tooltipHtml = '';
  if (ap) {
    if (!showAmount) {
      const cnt = expenseOnly ? (ap.expenseCount != null ? ap.expenseCount : ap.count) : ap.count;
      tooltipHtml = `
        <div class="ltrend-tooltip-bar">
          <strong>${escapeHtml(ap.fullLabel || ap.label)}</strong>
          <span class="is-cnt">${cnt} 筆（已隱藏金額）</span>
        </div>
      `;
    } else if (expenseOnly) {
      const expCnt = ap.expenseCount != null ? ap.expenseCount : ap.count;
      tooltipHtml = `
        <div class="ltrend-tooltip-bar">
          <strong>${escapeHtml(ap.fullLabel || ap.label)}</strong>
          <span class="is-exp">支出 ${escapeHtml(formatMoney(ap.expense, currency))}</span>
          <span class="is-cnt">${expCnt} 筆</span>
        </div>
      `;
    } else {
      tooltipHtml = `
        <div class="ltrend-tooltip-bar">
          <strong>${escapeHtml(ap.fullLabel || ap.label)}</strong>
          <span class="is-exp">支出 ${escapeHtml(formatMoney(ap.expense, currency))}</span>
          <span class="is-inc">收入 ${escapeHtml(formatMoney(ap.income, currency))}</span>
          <span class="${ap.net < 0 ? 'is-exp' : 'is-inc'}">結餘 ${escapeHtml(formatMoney(ap.net, currency, { signed: true }))}</span>
          <span class="is-cnt">${ap.count} 筆</span>
        </div>
      `;
    }
  } else {
    tooltipHtml = `<div class="ltrend-tooltip-bar is-hint">${!showAmount ? '滑過或點擊節點檢視走勢' : (expenseOnly ? '滑過或點擊節點可檢視單期支出明細' : '滑過或點擊節點可檢視單期收支明細')}</div>`;
  }

  return `
    ${legendHtml}
    <div class="stats-trend-svg-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="stats-trend-svg" preserveAspectRatio="xMidYMid meet" aria-label="${expenseOnly ? '支出趨勢折線圖' : '收支趨勢折線圖'}">
        ${gridLines}
        ${zeroLineSvg}
        ${guideSvg}
        ${bodySvg}
        ${xLabels}
        ${hitRects}
      </svg>
    </div>
    ${tooltipHtml}
  `;
}

export function renderLedgerMultiTrendLineHTML({
  buckets = [],
  series = [],
  currency = 'NTD',
  activeIndex = -1,
  emptyText = '此篩選條件下尚無趨勢紀錄',
  hitAttr = 'data-lcustom-trend-idx',
  showAmount = true
} = {}) {
  if (!buckets.length || !series.length) {
    return `<div class="stats-empty-box"><div class="stats-empty-title">${escapeHtml(emptyText)}</div></div>`;
  }
  const allVals = [];
  for (const s of series) {
    for (const p of s.points) allVals.push(p.value || 0);
  }
  if (!allVals.some((v) => v > 0)) {
    return `<div class="stats-empty-box"><div class="stats-empty-title">${escapeHtml(emptyText)}</div></div>`;
  }

  const { min: yMin, max: yMax } = computeNiceBounds(allVals, false);
  const W = 600;
  const H = 210;
  const padL = 52;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = buckets.length;

  const xAt = (i) => (n <= 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW);
  const yAt = (v) => padT + plotH - ((v - yMin) / Math.max(1e-9, yMax - yMin)) * plotH;

  const gridLines = [0, 1, 2, 3].map((step) => {
    const val = yMin + ((yMax - yMin) * step) / 3;
    const y = padT + plotH - (step / 3) * plotH;
    return `
      <line x1="${padL}" y1="${tToFixed(y)}" x2="${W - padR}" y2="${tToFixed(y)}" class="trend-grid-line" />
      ${showAmount ? `<text x="${padL - 8}" y="${tToFixed(y + 3.5)}" text-anchor="end" class="trend-axis-label">${escapeHtml(formatAxisMoney(val))}</text>` : ''}
    `;
  }).join('');

  const maxXLabels = n <= 12 ? n : 8;
  const stepX = n <= maxXLabels ? 1 : Math.ceil((n - 1) / (maxXLabels - 1));
  const xLabels = buckets.map((b, i) => {
    if (!(i === 0 || i === n - 1 || i % stepX === 0 || b.isAnchor)) return '';
    return `<text x="${tToFixed(xAt(i))}" y="${H - 8}" text-anchor="middle" class="trend-axis-label${b.isAnchor ? ' is-anchor' : ''}">${escapeHtml(b.label)}</text>`;
  }).join('');

  const linesSvg = series.map((s) => {
    const d = s.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${tToFixed(xAt(i))},${tToFixed(yAt(p.value || 0))}`).join(' ');
    let dots = '';
    if (n <= 24 || activeIndex >= 0) {
      s.points.forEach((p, i) => {
        if (i === activeIndex || (n <= 24 && (p.value || 0) > 0)) {
          dots += `<circle cx="${tToFixed(xAt(i))}" cy="${tToFixed(yAt(p.value || 0))}" r="${i === activeIndex ? 4.8 : 2.5}" fill="${escapeHtml(s.color)}" stroke="#fff" stroke-width="1.3" />`;
        }
      });
    }
    return `<path d="${d}" fill="none" stroke="${escapeHtml(s.color)}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" />${dots}`;
  }).join('');

  const guideSvg = activeIndex >= 0 && activeIndex < n
    ? `<line x1="${tToFixed(xAt(activeIndex))}" y1="${padT}" x2="${tToFixed(xAt(activeIndex))}" y2="${padT + plotH}" class="trend-guide-line" />`
    : '';

  const hitW = n === 1 ? plotW : Math.max(12, plotW / Math.max(1, n - 1));
  const hitRects = buckets.map((b, i) => {
    const x = Math.max(padL, xAt(i) - hitW / 2);
    const w = Math.min(W - padR - x, hitW);
    return `<rect x="${tToFixed(x)}" y="${padT}" width="${tToFixed(Math.max(4, w))}" height="${plotH + padB}" fill="transparent" ${hitAttr}="${i}" class="trend-hit-area" />`;
  }).join('');

  const legendHtml = `
    <div class="ltrend-inline-legend">
      ${series.map((s) => `<span class="ltrend-leg-item"><i style="background:${escapeHtml(s.color)}"></i>${escapeHtml(s.name)}</span>`).join('')}
    </div>
  `;

  let tooltipHtml = '';
  if (activeIndex >= 0 && activeIndex < n) {
    const b = buckets[activeIndex];
    if (!showAmount) {
      tooltipHtml = `<div class="ltrend-tooltip-bar"><strong>${escapeHtml(b.fullLabel || b.label)}</strong><span class="is-cnt">已隱藏金額</span></div>`;
    } else {
      const itemsText = series
        .map((s) => `<span style="color:${escapeHtml(s.color)}">${escapeHtml(s.name)} ${escapeHtml(formatMoney(s.points[activeIndex]?.value || 0, currency, { compact: true }))}</span>`)
        .join('');
      tooltipHtml = `<div class="ltrend-tooltip-bar"><strong>${escapeHtml(b.fullLabel || b.label)}</strong>${itemsText}</div>`;
    }
  } else {
    tooltipHtml = `<div class="ltrend-tooltip-bar is-hint">${showAmount ? '滑過或點擊節點可比較各項目當期金額' : '滑過或點擊節點檢視多線走勢'}</div>`;
  }

  return `
    ${legendHtml}
    <div class="stats-trend-svg-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="stats-trend-svg" preserveAspectRatio="xMidYMid meet" aria-label="多線比較趨勢圖">
        ${gridLines}
        ${guideSvg}
        ${linesSvg}
        ${xLabels}
        ${hitRects}
      </svg>
    </div>
    ${tooltipHtml}
  `;
}

function tToFixed(n) {
  return Number(n).toFixed(1);
}

// ---------- Drill-down Entry Detail Panel ----------

export function renderLedgerDetailPanelHTML({
  title = '',
  color = '#6685B2',
  entries = [],
  currency = 'NTD',
  sortBy = 'amount',
  panelKey = 'cat',
  showAmount = true
} = {}) {
  const list = [...(entries || [])];
  if (sortBy === 'date') {
    list.sort((a, b) => (b.entryDate || '').localeCompare(a.entryDate || '') || (b.amount - a.amount));
  } else {
    list.sort((a, b) => (b.amount - a.amount) || (b.entryDate || '').localeCompare(a.entryDate || ''));
  }

  const total = roundMoney2(list.reduce((acc, e) => acc + (Number(e.amount) || 0), 0));
  const rowsHtml = list.length
    ? list.map((e) => {
        const isInc = e.entryType === 'income';
        const isPlanned = e.status === 'planned';
        const metaParts = [];
        if (e.notes) metaParts.push(e.notes.split(/\r?\n/)[0].slice(0, 36));
        if (e.refCode) metaParts.push(e.refCode);
        const subText = metaParts.join(' · ');
        const amtCls = isInc ? (isPlanned ? 'is-inc is-planned' : 'is-inc') : (isPlanned ? 'is-exp is-planned' : 'is-exp');
        return `
          <div class="lstats-detail-row${isPlanned ? ' is-planned' : ''}">
            <div class="lstats-detail-date">${escapeHtml((e.entryDate || '').slice(2))}</div>
            <div class="lstats-detail-main">
              <div class="lstats-detail-cat">
                <span class="color-dot" style="background:${escapeHtml(e.categoryColor || UNCAT_COLOR)}"></span>
                <span>${escapeHtml(e.categoryFullName || e.categoryName || '未分類')}</span>
                ${isPlanned ? '<span class="lstats-planned-badge">預約</span>' : ''}
              </div>
              ${subText ? `<div class="lstats-detail-note">${escapeHtml(subText)}</div>` : ''}
            </div>
            <div class="lstats-detail-amt-col">
              <div class="lstats-detail-amt ${amtCls}">${showAmount ? `${e.isConverted ? '≈' : ''}${escapeHtml(formatMoney(e.amount, e.currency || currency))}` : '••••'}</div>
              ${showAmount && e.isConverted ? `<div class="lstats-detail-orig">${escapeHtml(formatMoney(e.originalAmount, e.originalCurrency))}</div>` : ''}
            </div>
          </div>
        `;
      }).join('')
    : `<div class="lstats-detail-empty">此項目目前無明細紀錄</div>`;

  return `
    <div class="lstats-drill-entries" data-lstats-detail-panel="${escapeHtml(panelKey)}">
      <div class="lstats-detail-head">
        <div class="lstats-detail-title">
          <span class="color-dot" style="background:${escapeHtml(color)}"></span>
          <strong>${escapeHtml(title)}</strong>
          <span class="lstats-detail-sum">${showAmount ? `${list.length} 筆 · ${escapeHtml(formatMoney(total, currency))}` : `${list.length} 筆`}</span>
        </div>
        <div class="lstats-detail-actions">
          <div class="lstats-sort-pills">
            <button type="button" class="lstats-sort-btn${sortBy === 'amount' ? ' active' : ''}" data-lstats-detail-sort="amount" data-detail-panel="${escapeHtml(panelKey)}">金額</button>
            <button type="button" class="lstats-sort-btn${sortBy === 'date' ? ' active' : ''}" data-lstats-detail-sort="date" data-detail-panel="${escapeHtml(panelKey)}">日期</button>
          </div>
          <button type="button" class="lstats-detail-close" data-lstats-detail-close="${escapeHtml(panelKey)}" aria-label="收合明細" title="收合明細">×</button>
        </div>
      </div>
      <div class="lstats-detail-list">${rowsHtml}</div>
    </div>
  `;
}

// ================================================================
// Custom Cross-Analysis Engine (Ledger)
// ================================================================

function normalizeTagMode(raw) {
  if (raw === 'and' || raw === 'nor' || raw === 'cmb') return raw;
  return 'or';
}

export function loadLedgerCustomPresets() {
  try {
    const raw = localStorage.getItem(LEDGER_CUSTOM_STATS_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p) => p && typeof p.name === 'string' && p.name.trim())
      .map((p) => ({
        id: String(p.id || `lpreset_${Date.now()}`),
        name: p.name.trim().slice(0, 30),
        typeFilter: p.typeFilter === 'expense' || p.typeFilter === 'income' ? p.typeFilter : 'all',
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

export function saveLedgerCustomPresets(presets) {
  try {
    localStorage.setItem(LEDGER_CUSTOM_STATS_PRESETS_KEY, JSON.stringify(presets || []));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLedgerCustomFilterState() {
  try {
    const raw = localStorage.getItem(LEDGER_CUSTOM_STATS_STATE_KEY);
    if (!raw) {
      return { typeFilter: 'expense', categoryKeys: [], tags: [], tagMode: 'or', tagGroups: [] };
    }
    const p = JSON.parse(raw);
    return {
      typeFilter: p?.typeFilter === 'income' || p?.typeFilter === 'all' ? p.typeFilter : 'expense',
      categoryKeys: Array.isArray(p?.categoryKeys) ? p.categoryKeys.map(String) : [],
      tags: Array.isArray(p?.tags) ? p.tags.map(String).filter(Boolean) : [],
      tagMode: normalizeTagMode(p?.tagMode),
      tagGroups: normalizeTagGroups(p?.tagGroups)
    };
  } catch {
    return { typeFilter: 'expense', categoryKeys: [], tags: [], tagMode: 'or', tagGroups: [] };
  }
}

export function saveLedgerCustomFilterState(state) {
  try {
    localStorage.setItem(LEDGER_CUSTOM_STATS_STATE_KEY, JSON.stringify({
      typeFilter: state?.typeFilter || 'expense',
      categoryKeys: Array.isArray(state?.categoryKeys) ? state.categoryKeys : [],
      tags: Array.isArray(state?.tags) ? state.tags : [],
      tagMode: normalizeTagMode(state?.tagMode),
      tagGroups: normalizeTagGroups(state?.tagGroups)
    }));
  } catch {
    // ignore
  }
}

export function collectAllLedgerHashTags(entries = [], categories = null) {
  const hiddenIds = categories ? buildHiddenCategoryIdSet(categories) : null;
  const meta = new Map();
  for (const e of entries || []) {
    if (!e || e.deletedAt || !e.refCode) continue;
    if (hiddenIds && e.categoryId != null && hiddenIds.has(e.categoryId)) continue;
    const tags = extractHashTags(e.refCode);
    if (!tags.length) continue;
    const ts = String(e.updatedAt || e.entryDate || '');
    for (const tag of tags) {
      const k = tag.toLowerCase();
      const prev = meta.get(k);
      if (!prev) meta.set(k, { display: tag, count: 1, lastUsed: ts });
      else {
        prev.count += 1;
        if (ts > prev.lastUsed) {
          prev.lastUsed = ts;
          prev.display = tag;
        }
      }
    }
  }
  return [...meta.values()]
    .sort((a, b) => (b.count - a.count) || b.lastUsed.localeCompare(a.lastUsed) || a.display.localeCompare(b.display))
    .map((m) => m.display);
}

export function collectLedgerRangeTopHashTags({
  entries = [],
  categories = [],
  window = null,
  currency = null,
  statusScope = 'actual',
  typeFilter = 'all',
  limit = 12
} = {}) {
  const hiddenIds = buildHiddenCategoryIdSet(categories);
  const meta = new Map();
  for (const e of entries || []) {
    if (!e || e.deletedAt || !e.refCode) continue;
    if (e.categoryId != null && hiddenIds.has(e.categoryId)) continue;
    if (window && !entryInWindow(e, window)) continue;
    if (currency && String(e.currency || '').toUpperCase() !== String(currency).toUpperCase()) continue;
    if (!matchesStatusScope(e, statusScope)) continue;
    if (typeFilter !== 'all' && (e.entryType === 'income' ? 'income' : 'expense') !== typeFilter) continue;

    const tags = extractHashTags(e.refCode);
    for (const tag of tags) {
      const k = tag.toLowerCase();
      const prev = meta.get(k);
      if (!prev) meta.set(k, { key: k, display: tag, tag, count: 1, amount: Math.max(0, Number(e.amount) || 0) });
      else {
        prev.count += 1;
        prev.amount = roundMoney2(prev.amount + Math.max(0, Number(e.amount) || 0));
      }
    }
  }
  return [...meta.values()]
    .sort((a, b) => (b.amount - a.amount) || (b.count - a.count) || a.tag.localeCompare(b.tag))
    .slice(0, limit);
}

export function buildLedgerCustomCategoryTree(categories = [], entries = [], selectedCategoryKeys = [], typeFilter = 'all') {
  const catLookup = buildCatLookup(categories);
  const selectedSet = new Set(selectedCategoryKeys || []);
  const kindList = typeFilter === 'expense' ? ['expense'] : (typeFilter === 'income' ? ['income'] : ['expense', 'income']);

  const sections = [];
  for (const kind of kindList) {
    const parents = catLookup.visibleCats
      .filter((c) => (c.kind === 'income' ? 'income' : 'expense') === kind && !c.parentSyncId);
    const parentGroups = parents.map((p) => {
      const pKey = getCatFilterKey(p);
      const kids = (catLookup.childrenByParentSync.get(p.syncId) || []).map((c) => ({
        key: getCatFilterKey(c),
        name: c.name,
        color: c.color || p.color || (kind === 'income' ? INCOME_COLOR : EXPENSE_COLOR),
        checked: selectedSet.has(getCatFilterKey(c))
      }));
      const groupKeys = kids.length > 0 ? [`${pKey}__direct`, ...kids.map((k) => k.key)] : [pKey];
      const checkedCount = groupKeys.filter((k) => selectedSet.has(k)).length;
      return {
        parentKey: pKey,
        name: p.name,
        kind,
        color: p.color || (kind === 'income' ? INCOME_COLOR : EXPENSE_COLOR),
        hasChildren: kids.length > 0,
        groupKeys,
        allChecked: checkedCount === groupKeys.length && groupKeys.length > 0,
        someChecked: checkedCount > 0 && checkedCount < groupKeys.length,
        directItem: kids.length > 0
          ? { key: `${pKey}__direct`, name: `${p.name}(其他)`, color: p.color || UNCAT_COLOR, checked: selectedSet.has(`${pKey}__direct`) }
          : null,
        children: kids
      };
    });
    sections.push({
      kind,
      label: kind === 'income' ? '收入分類' : '支出分類',
      groups: parentGroups
    });
  }

  return {
    sections,
    uncatChecked: selectedSet.has('uncat')
  };
}

function entryMatchesCategorySelection(entry, catLookup, selectedCatSet) {
  if (!selectedCatSet || selectedCatSet.size === 0) return true;
  const cat = entry.categoryId != null ? catLookup.byId.get(entry.categoryId) : null;
  if (!cat) return selectedCatSet.has('uncat');
  const parent = catLookup.getParent(cat);
  if (parent) {
    return selectedCatSet.has(getCatFilterKey(cat));
  }
  const topKey = getCatFilterKey(cat);
  const kids = catLookup.childrenByParentSync.get(cat.syncId) || [];
  if (kids.length > 0) {
    return selectedCatSet.has(`${topKey}__direct`) || selectedCatSet.has(topKey);
  }
  return selectedCatSet.has(topKey);
}

function entryMatchesTagSelection(entry, tagMode, cleanTagsLower, activeGroups) {
  if (tagMode === 'cmb') {
    if (!activeGroups.length) return true;
    const eTags = new Set(extractHashTags(entry.refCode).map((t) => t.toLowerCase()));
    return activeGroups.some((g) => {
      const gt = g.tags.map((t) => t.toLowerCase());
      if (g.logic === 'nor') return gt.every((t) => !eTags.has(t));
      return g.logic === 'and' ? gt.every((t) => eTags.has(t)) : gt.some((t) => eTags.has(t));
    });
  }
  if (!cleanTagsLower.length) return true;
  const eTags = new Set(extractHashTags(entry.refCode).map((t) => t.toLowerCase()));
  if (tagMode === 'nor') return cleanTagsLower.every((t) => !eTags.has(t));
  return tagMode === 'and'
    ? cleanTagsLower.every((t) => eTags.has(t))
    : cleanTagsLower.some((t) => eTags.has(t));
}

export function computeLedgerCustomStatsData({
  categories = [],
  entries = [],
  range = 'monthly',
  anchorDate = null,
  dateFrom = null,
  dateTo = null,
  todayStr = null,
  currency = null,
  defaultCurrency = 'NTD',
  statusScope = 'actual',
  typeFilter = 'expense', // all | expense | income
  categoryKeys = [],
  tags = [],
  tagMode = 'or',
  tagGroups = [],
  fxSnapshot = null,
  fxOverrides = null
} = {}) {
  const today = parseYmdLocal(todayStr) ? todayStr : formatYmdLocal(new Date());
  const catLookup = buildCatLookup(categories);
  const win = getLedgerStatsWindow({ range, anchorDate, dateFrom, dateTo, todayStr: today });
  const normMode = normalizeTagMode(tagMode);
  const cleanTags = (tags || []).map(normalizeTagInput).filter(Boolean);
  const cleanTagsLower = [...new Set(cleanTags.map((t) => t.toLowerCase()))];
  const activeGroups = normalizeTagGroups(tagGroups).filter((g) => g.tags.length > 0);
  const selectedCatSet = new Set(categoryKeys || []);

  const visibleEntries = (entries || []).filter((e) => {
    if (!e || e.deletedAt) return false;
    if (e.categoryId != null && catLookup.hiddenIds.has(e.categoryId)) return false;
    return true;
  });

  const windowVisible = visibleEntries.filter((e) => entryInWindow(e, win));
  const {
    availableCurrencies,
    canConvertAll,
    isConvertedMode,
    activeCurrency,
    displayCurrency
  } = resolveCurrencySelection(windowVisible, currency, defaultCurrency);

  const winRawConv = convertEntriesForMode(windowVisible, isConvertedMode, displayCurrency, fxSnapshot, fxOverrides);
  const usedFxPairs = isConvertedMode ? winRawConv.usedFxPairs : [];
  const unsupportedCurrencies = isConvertedMode ? winRawConv.unsupportedCurrencies : [];

  const hasAnyFilter = selectedCatSet.size > 0 || (
    normMode === 'cmb' ? activeGroups.length > 0 : cleanTagsLower.length > 0
  );

  const topRangeTags = collectLedgerRangeTopHashTags({
    entries,
    categories,
    window: win,
    currency: isConvertedMode ? null : activeCurrency,
    statusScope,
    typeFilter,
    limit: 12
  });

  if (!hasAnyFilter) {
    return {
      hasAnyFilter: false,
      window: win,
      availableCurrencies,
      canConvertAll,
      isConvertedMode,
      activeCurrency,
      displayCurrency,
      usedFxPairs,
      unsupportedCurrencies,
      statusScope,
      typeFilter,
      topRangeTags,
      rangeTopTags: topRangeTags,
      kpi: {
        totalAmount: 0,
        totalExpense: 0,
        totalIncome: 0,
        netBalance: 0,
        count: 0,
        expenseCount: 0,
        incomeCount: 0,
        avgAmount: 0
      },
      categoryChart: { items: [], total: 0 },
      tagChart: { items: [], total: 0, hasMultiTag: false, isCmbGroups: false, isAndCooccurrence: false, isNorExclude: false, subLabel: '' },
      trend: {
        granularity: 'day',
        subtitle: '',
        buckets: [],
        totalPoints: [],
        multiSeries: { category: [], tag: [] }
      }
    };
  }

  const allCurrencyPool = isConvertedMode
    ? convertEntriesForMode(visibleEntries, true, displayCurrency, fxSnapshot, fxOverrides).entries
    : convertEntriesForMode(
        visibleEntries.filter((e) => String(e.currency || defaultCurrency || 'NTD').toUpperCase() === activeCurrency),
        false,
        displayCurrency,
        fxSnapshot,
        fxOverrides
      ).entries;

  const filterEntry = (e) => {
    if (!matchesStatusScope(e, statusScope)) return false;
    if (typeFilter !== 'all' && (e.entryType === 'income' ? 'income' : 'expense') !== typeFilter) return false;
    if (!entryMatchesCategorySelection(e, catLookup, selectedCatSet)) return false;
    if (!entryMatchesTagSelection(e, normMode, cleanTagsLower, activeGroups)) return false;
    return true;
  };

  const matchedAll = allCurrencyPool.filter(filterEntry);
  const matchedInWindow = matchedAll.filter((e) => entryInWindow(e, win));

  // Deduplicated KPI
  let totalExpense = 0;
  let totalIncome = 0;
  let totalAmount = 0;
  let expenseCount = 0;
  let incomeCount = 0;
  for (const e of matchedInWindow) {
    const amt = Math.max(0, roundMoney2(e.amount));
    totalAmount = roundMoney2(totalAmount + amt);
    if (e.entryType === 'income') {
      totalIncome = roundMoney2(totalIncome + amt);
      incomeCount += 1;
    } else {
      totalExpense = roundMoney2(totalExpense + amt);
      expenseCount += 1;
    }
  }
  const netBalance = roundMoney2(totalIncome - totalExpense);
  const count = matchedInWindow.length;
  const avgAmount = count > 0 ? roundMoney2(totalAmount / count) : 0;

  // Category Donut (flat items with parent / child labels)
  const catBucketMap = new Map();
  for (const e of matchedInWindow) {
    const amt = Math.max(0, roundMoney2(e.amount));
    if (amt <= 0) continue;
    const cat = e.categoryId != null ? catLookup.byId.get(e.categoryId) : null;
    const det = toDetailEntry(e, catLookup);
    let key = 'uncat';
    let name = '未分類';
    let color = UNCAT_COLOR;
    if (cat) {
      const parent = catLookup.getParent(cat);
      const top = parent || cat;
      const kids = catLookup.childrenByParentSync.get(top.syncId) || [];
      if (parent) {
        key = getCatFilterKey(cat);
        name = `${top.name} / ${cat.name}`;
        color = cat.color || top.color || UNCAT_COLOR;
      } else if (kids.length > 0) {
        key = `${getCatFilterKey(top)}__direct`;
        name = `${top.name}(其他)`;
        color = top.color || UNCAT_COLOR;
      } else {
        key = getCatFilterKey(top);
        name = top.name;
        color = top.color || UNCAT_COLOR;
      }
    }
    if (!catBucketMap.has(key)) {
      catBucketMap.set(key, { key, name, color, value: 0, count: 0, entries: [] });
    }
    const slot = catBucketMap.get(key);
    slot.value = roundMoney2(slot.value + amt);
    slot.count += 1;
    slot.entries.push(det);
  }
  const catItemsAll = finalizePieItems([...catBucketMap.values()], totalAmount);

  // Tag / CMB Group Donut (matches Task Custom Analysis modes)
  let tagChart = { items: [], total: 0, dedupTotal: 0, hasMultiTag: false, isCmbGroups: false, isAndCooccurrence: false, subLabel: 'Top 6＋其他' };
  if (normMode === 'cmb' && activeGroups.length > 0) {
    let hasMultiMatch = false;
    let dedupTotal = 0;
    const gItems = activeGroups.map((g, idx) => ({
      key: g.id,
      name: getTagGroupDisplayName(g, idx),
      color: TAG_PALETTE[idx % TAG_PALETTE.length],
      value: 0,
      count: 0,
      entries: [],
      seenIds: new Set(),
      logic: g.logic,
      tagsLower: g.tags.map((t) => t.toLowerCase())
    }));
    for (const e of matchedInWindow) {
      const amt = Math.max(0, roundMoney2(e.amount));
      if (amt <= 0) continue;
      const eTags = new Set(extractHashTags(e.refCode).map((t) => t.toLowerCase()));
      const det = toDetailEntry(e, catLookup);
      let hits = 0;
      for (const gi of gItems) {
        const ok = gi.logic === 'nor'
          ? gi.tagsLower.every((t) => !eTags.has(t))
          : (gi.logic === 'and'
            ? gi.tagsLower.every((t) => eTags.has(t))
            : gi.tagsLower.some((t) => eTags.has(t)));
        if (ok) {
          hits += 1;
          gi.value = roundMoney2(gi.value + amt);
          gi.count += 1;
          if (!gi.seenIds.has(det.id)) {
            gi.seenIds.add(det.id);
            gi.entries.push(det);
          }
        }
      }
      if (hits > 0) dedupTotal = roundMoney2(dedupTotal + amt);
      if (hits > 1) hasMultiMatch = true;
    }
    const gTotal = roundMoney2(gItems.reduce((acc, g) => acc + g.value, 0));
    tagChart = {
      items: finalizePieItems(gItems.map(({ seenIds, tagsLower, logic, ...rest }) => rest), gTotal),
      total: gTotal,
      dedupTotal: roundMoney2(dedupTotal),
      hasMultiTag: hasMultiMatch,
      isCmbGroups: true,
      isAndCooccurrence: false,
      subLabel: '標籤組合對比'
    };
  } else if (normMode === 'and' && cleanTagsLower.length > 0) {
    const lockedSet = new Set(cleanTagsLower);
    const coMap = new Map();
    let hasMulti = false;
    let dedupTotal = 0;
    for (const e of matchedInWindow) {
      const amt = Math.max(0, roundMoney2(e.amount));
      if (amt <= 0) continue;
      const otherTags = extractHashTags(e.refCode).filter((t) => !lockedSet.has(t.toLowerCase()));
      if (!otherTags.length) continue;
      dedupTotal = roundMoney2(dedupTotal + amt);
      if (otherTags.length > 1) hasMulti = true;
      const det = toDetailEntry(e, catLookup);
      for (const tag of otherTags) {
        const k = tag.toLowerCase();
        if (!coMap.has(k)) {
          coMap.set(k, { key: k, name: `#${tag}`, rawTag: tag, value: 0, count: 0, entries: [], seenIds: new Set() });
        }
        const item = coMap.get(k);
        item.value = roundMoney2(item.value + amt);
        item.count += 1;
        if (!item.seenIds.has(det.id)) {
          item.seenIds.add(det.id);
          item.entries.push(det);
        }
      }
    }
    const sorted = [...coMap.values()].sort((a, b) => (b.value - a.value) || a.name.localeCompare(b.name));
    const top6 = sorted.slice(0, 6);
    const rest = sorted.slice(6);
    const rawItems = top6.map((it, idx) => ({
      key: it.key,
      name: it.name,
      color: TAG_PALETTE[idx % TAG_PALETTE.length],
      value: roundMoney2(it.value),
      count: it.count,
      entries: it.entries
    }));
    if (rest.length > 0) {
      const seen = new Set();
      const otherEntries = [];
      let otherVal = 0;
      let otherCnt = 0;
      for (const r of rest) {
        otherVal = roundMoney2(otherVal + r.value);
        otherCnt += r.count;
        for (const det of r.entries) {
          if (!seen.has(det.id)) {
            seen.add(det.id);
            otherEntries.push(det);
          }
        }
      }
      rawItems.push({
        key: '__other__',
        name: `其他 (${rest.length})`,
        color: OTHER_COLOR,
        value: otherVal,
        count: otherCnt,
        entries: otherEntries
      });
    }
    const coTotal = roundMoney2(rawItems.reduce((acc, it) => acc + it.value, 0));
    tagChart = {
      items: rawItems.map((it) => ({
        ...it,
        value: roundMoney2(it.value),
        percent: coTotal > 0 ? Math.round((it.value / coTotal) * 1000) / 10 : 0
      })),
      total: coTotal,
      dedupTotal: roundMoney2(dedupTotal),
      hasMultiTag: hasMulti,
      isCmbGroups: false,
      isAndCooccurrence: true,
      subLabel: '共現 #標籤'
    };
  } else if (normMode === 'or' && cleanTagsLower.length > 0) {
    const selSet = new Set(cleanTagsLower);
    const selMap = new Map();
    let hasMulti = false;
    let dedupTotal = 0;
    for (const e of matchedInWindow) {
      const amt = Math.max(0, roundMoney2(e.amount));
      if (amt <= 0) continue;
      const matchedTags = extractHashTags(e.refCode).filter((t) => selSet.has(t.toLowerCase()));
      if (!matchedTags.length) continue;
      dedupTotal = roundMoney2(dedupTotal + amt);
      if (matchedTags.length > 1) hasMulti = true;
      const det = toDetailEntry(e, catLookup);
      for (const tag of matchedTags) {
        const k = tag.toLowerCase();
        if (!selMap.has(k)) {
          selMap.set(k, { key: k, name: `#${tag}`, rawTag: tag, value: 0, count: 0, entries: [], seenIds: new Set() });
        }
        const item = selMap.get(k);
        item.value = roundMoney2(item.value + amt);
        item.count += 1;
        if (!item.seenIds.has(det.id)) {
          item.seenIds.add(det.id);
          item.entries.push(det);
        }
      }
    }
    const rawItems = [...selMap.values()]
      .sort((a, b) => (b.value - a.value) || a.name.localeCompare(b.name))
      .map((it, idx) => ({
        key: it.key,
        name: it.name,
        color: TAG_PALETTE[idx % TAG_PALETTE.length],
        value: roundMoney2(it.value),
        count: it.count,
        entries: it.entries
      }));
    const orTotal = roundMoney2(rawItems.reduce((acc, it) => acc + it.value, 0));
    tagChart = {
      items: finalizePieItems(rawItems, orTotal),
      total: orTotal,
      dedupTotal: roundMoney2(dedupTotal),
      hasMultiTag: hasMulti,
      isCmbGroups: false,
      isAndCooccurrence: false,
      subLabel: '已選標籤對比'
    };
  } else {
    const tc = buildTagChartForEntries(matchedInWindow, catLookup);
    const isNorExcl = normMode === 'nor' && cleanTagsLower.length > 0;
    tagChart = {
      ...tc,
      isCmbGroups: false,
      isAndCooccurrence: false,
      isNorExclude: isNorExcl,
      subLabel: isNorExcl ? '排除後 #標籤' : 'Top 6＋其他'
    };
  }

  // Trend (total & multi-line)
  const { buckets, granularity, subtitle, bucketMin, bucketMax } = resolveTrendBuckets(win, matchedAll, today);
  const bucketIdxMap = new Map();
  buckets.forEach((b, i) => bucketIdxMap.set(b.key, i));
  const totalPoints = buckets.map((b) => ({ ...b, expense: 0, income: 0, net: 0, total: 0, count: 0 }));

  const catSeriesMap = new Map();
  const tagSeriesMap = new Map();

  for (const e of matchedAll) {
    const d = e.entryDate;
    if (!d) continue;
    if (bucketMin && d < bucketMin) continue;
    if (bucketMax && d > bucketMax) continue;
    const key = granularity === 'month' ? d.slice(0, 7) : d;
    const idx = bucketIdxMap.get(key);
    if (idx === undefined) continue;
    const amt = Math.max(0, roundMoney2(e.amount));

    const tp = totalPoints[idx];
    if (e.entryType === 'income') tp.income = roundMoney2(tp.income + amt);
    else tp.expense = roundMoney2(tp.expense + amt);
    tp.net = roundMoney2(tp.income - tp.expense);
    tp.total = roundMoney2(tp.total + amt);
    tp.count += 1;

    // Multi-line by category
    const cat = e.categoryId != null ? catLookup.byId.get(e.categoryId) : null;
    const parent = cat ? catLookup.getParent(cat) : null;
    const top = parent || cat;
    const cKey = cat ? (parent ? getCatFilterKey(cat) : getCatFilterKey(top)) : 'uncat';
    const cName = cat ? (parent ? `${top.name}/${cat.name}` : top.name) : '未分類';
    const cCol = cat ? (cat.color || top.color || UNCAT_COLOR) : UNCAT_COLOR;
    if (!catSeriesMap.has(cKey)) {
      catSeriesMap.set(cKey, { key: cKey, name: cName, color: cCol, sum: 0, points: buckets.map(() => ({ value: 0 })) });
    }
    const cs = catSeriesMap.get(cKey);
    cs.sum = roundMoney2(cs.sum + amt);
    cs.points[idx].value = roundMoney2(cs.points[idx].value + amt);

    // Multi-line by tag or CMB group
    if (normMode === 'cmb' && activeGroups.length > 0) {
      const eTags = new Set(extractHashTags(e.refCode).map((t) => t.toLowerCase()));
      activeGroups.forEach((g, gi) => {
        const gt = g.tags.map((t) => t.toLowerCase());
        const ok = g.logic === 'nor'
          ? gt.every((t) => !eTags.has(t))
          : (g.logic === 'and' ? gt.every((t) => eTags.has(t)) : gt.some((t) => eTags.has(t)));
        if (!ok) return;
        if (!tagSeriesMap.has(g.id)) {
          tagSeriesMap.set(g.id, {
            key: g.id,
            name: getTagGroupDisplayName(g, gi),
            color: TAG_PALETTE[gi % TAG_PALETTE.length],
            sum: 0,
            points: buckets.map(() => ({ value: 0 }))
          });
        }
        const ts = tagSeriesMap.get(g.id);
        ts.sum = roundMoney2(ts.sum + amt);
        ts.points[idx].value = roundMoney2(ts.points[idx].value + amt);
      });
    } else {
      const eTags = extractHashTags(e.refCode);
      for (const tg of eTags) {
        const tk = tg.toLowerCase();
        if (!tagSeriesMap.has(tk)) {
          tagSeriesMap.set(tk, {
            key: tk,
            name: `#${tg}`,
            color: TAG_PALETTE[tagSeriesMap.size % TAG_PALETTE.length],
            sum: 0,
            points: buckets.map(() => ({ value: 0 }))
          });
        }
        const ts = tagSeriesMap.get(tk);
        ts.sum = roundMoney2(ts.sum + amt);
        ts.points[idx].value = roundMoney2(ts.points[idx].value + amt);
      }
    }
  }

  const topCatSeries = [...catSeriesMap.values()]
    .sort((a, b) => (b.sum - a.sum))
    .slice(0, 6);
  const topTagSeries = [...tagSeriesMap.values()]
    .sort((a, b) => (b.sum - a.sum))
    .slice(0, 6)
    .map((s, idx) => ({ ...s, color: TAG_PALETTE[idx % TAG_PALETTE.length] }));

  return {
    hasAnyFilter: true,
    window: win,
    availableCurrencies,
    canConvertAll,
    isConvertedMode,
    activeCurrency,
    displayCurrency,
    usedFxPairs,
    unsupportedCurrencies,
    statusScope,
    typeFilter,
    kpi: {
      totalAmount,
      totalExpense,
      totalIncome,
      netBalance,
      count,
      expenseCount,
      incomeCount,
      avgAmount
    },
    categoryChart: {
      items: catItemsAll,
      total: totalAmount
    },
    tagChart,
    topRangeTags,
    rangeTopTags: topRangeTags,
    trend: {
      granularity,
      subtitle,
      buckets,
      totalPoints,
      multiSeries: {
        category: topCatSeries,
        tag: topTagSeries
      }
    }
  };
}
