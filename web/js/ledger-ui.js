/**
 * PomodoroTaskWeb — Independent Ledger (記帳本) UI Controller (Phase 6.1)
 * Completely decoupled from task/pomodoro logic; mounted lazily into #ledgerViewMount.
 */

import { MORANDI_PALETTE, openColorPickerPopover, closeColorPickerPopover, normalizeHexColor } from './color-picker.js';
import { extractHashTags, resolveTagSuggestionList } from './stats-charts.js';
import { createDateRangePicker } from './date-range-picker.js';

const PRESET_CURRENCIES = ['NTD', 'JPY', 'USD', 'CNY', 'EUR', 'HKD'];
const COLOR_SWATCHES = MORANDI_PALETTE.map((c) => c.hex);

const REPEAT_LABELS = {
  none: '不重複',
  daily: '每天',
  weekly: '每週',
  monthly: '每月',
  yearly: '每年',
  custom_days: '自訂天數'
};

function formatAmount(num) {
  const n = Number(num) || 0;
  const rounded = Math.round(n * 10000) / 10000;
  const hasDecimal = Math.abs(rounded - Math.trunc(rounded)) > 1e-9;
  return rounded.toLocaleString('en-US', {
    minimumFractionDigits: hasDecimal ? 2 : 0,
    maximumFractionDigits: hasDecimal ? 4 : 0
  });
}

function currencyPrefix(cur) {
  const map = { NTD: 'NT$', USD: 'US$', JPY: '¥', CNY: '¥', EUR: '€', HKD: 'HK$' };
  return map[cur] || `${cur} `;
}

function normalizeCalcInput(raw) {
  return String(raw ?? '')
    .replace(/[\s,，]/g, '')
    .replace(/[×xX✕✖]/g, '*')
    .replace(/[÷／]/g, '/')
    .replace(/＋/g, '+')
    .replace(/[－−—]/g, '-');
}

function hasCalcOperator(raw) {
  const expr = normalizeCalcInput(raw);
  if (!expr) return false;
  const body = (expr[0] === '-' || expr[0] === '+') ? expr.slice(1) : expr;
  return /[+\-*/]/.test(body);
}

function formatPrettyExpr(raw) {
  const expr = normalizeCalcInput(raw);
  if (!expr) return '0';
  let out = '';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if ((ch === '+' || ch === '-' || ch === '*' || ch === '/') && i > 0) {
      const dispOp = ch === '*' ? '×' : (ch === '/' ? '÷' : ch);
      out += ` ${dispOp} `;
    } else {
      out += ch;
    }
  }
  return out;
}

function evaluateCalcExpression(raw, { allowTrailingOp = true } = {}) {
  let expr = normalizeCalcInput(raw);
  if (allowTrailingOp) {
    expr = expr.replace(/[+\-*/]+$/, '');
  }
  if (!expr) return { ok: false, empty: true, error: '請輸入金額' };
  if (/[^0-9.+\-*/]/.test(expr)) {
    return { ok: false, error: '金額算式格式不正確' };
  }

  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', value: ch });
      i++;
    } else {
      let numStr = '';
      let dotCount = 0;
      while (i < expr.length && (/[0-9]/.test(expr[i]) || expr[i] === '.')) {
        if (expr[i] === '.') {
          dotCount += 1;
          if (dotCount > 1) return { ok: false, error: '金額小數點格式不正確' };
        }
        numStr += expr[i];
        i++;
      }
      if (!numStr || numStr === '.') return { ok: false, error: '金額算式格式不正確' };
      const numVal = Number(numStr);
      if (!Number.isFinite(numVal)) return { ok: false, error: '金額數值無效' };
      tokens.push({ type: 'num', value: numVal });
    }
  }

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  const parseFactor = () => {
    const tok = peek();
    if (!tok) return { ok: false, error: '金額算式未完成' };
    if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      consume();
      const inner = parseFactor();
      if (!inner.ok) return inner;
      return { ok: true, value: tok.value === '-' ? -inner.value : inner.value };
    }
    if (tok.type === 'num') {
      consume();
      return { ok: true, value: tok.value };
    }
    return { ok: false, error: '金額算式格式不正確' };
  };

  const parseTerm = () => {
    let left = parseFactor();
    if (!left.ok) return left;
    while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parseFactor();
      if (!right.ok) return right;
      if (op === '*') {
        left = { ok: true, value: left.value * right.value };
      } else {
        if (Math.abs(right.value) < 1e-12) {
          return { ok: false, error: '除數不可為 0' };
        }
        left = { ok: true, value: left.value / right.value };
      }
    }
    return left;
  };

  const parseExpr = () => {
    let left = parseTerm();
    if (!left.ok) return left;
    while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      if (!right.ok) return right;
      left = { ok: true, value: op === '+' ? left.value + right.value : left.value - right.value };
    }
    return left;
  };

  const res = parseExpr();
  if (!res.ok) return res;
  if (pos < tokens.length) return { ok: false, error: '金額算式格式不正確' };
  if (!Number.isFinite(res.value)) return { ok: false, error: '金額計算結果超出範圍' };

  const rounded = Math.round((res.value + Number.EPSILON) * 100) / 100;
  const cleanVal = Object.is(rounded, -0) ? 0 : rounded;
  return { ok: true, value: cleanVal, formatted: String(cleanVal) };
}

function addDaysYmd(ymd, delta) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
  d.setDate(d.getDate() + delta);
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

function shiftAnchorDate(ymd, range, delta) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
  if (range === 'daily') d.setDate(d.getDate() + delta);
  else if (range === 'weekly') d.setDate(d.getDate() + delta * 7);
  else if (range === 'monthly') d.setMonth(d.getMonth() + delta);
  else if (range === 'yearly') d.setFullYear(d.getFullYear() + delta);
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

function mondayOfYmd(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

function diffDaysYmd(a, b) {
  const pa = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(a || ''));
  const pb = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(b || ''));
  if (!pa || !pb) return 0;
  const da = Date.UTC(Number(pa[1]), Number(pa[2]) - 1, Number(pa[3]));
  const db = Date.UTC(Number(pb[1]), Number(pb[2]) - 1, Number(pb[3]));
  return Math.round((da - db) / 86400000);
}

function extractActiveHashPrefix(text, cursorPos = null) {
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

function linkifyNotesHtml(text, escapeHtml) {
  const raw = String(text || '');
  const urlRe = /https?:\/\/[^\s<>"']+/g;
  let out = '';
  let lastIdx = 0;
  let m;
  while ((m = urlRe.exec(raw)) !== null) {
    if (m.index > lastIdx) {
      out += escapeHtml(raw.slice(lastIdx, m.index));
    }
    let url = m[0];
    let trailing = '';
    while (url.length > 0) {
      const lastChar = url[url.length - 1];
      if (/[.,;:!?。，；：！？、」』】》>\]}]/.test(lastChar)) {
        trailing = lastChar + trailing;
        url = url.slice(0, -1);
      } else if (lastChar === ')' && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length) {
        trailing = lastChar + trailing;
        url = url.slice(0, -1);
      } else {
        break;
      }
    }
    const safeUrl = escapeHtml(url);
    out += `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safeUrl}</a>${escapeHtml(trailing)}`;
    lastIdx = urlRe.lastIndex;
  }
  if (lastIdx < raw.length) {
    out += escapeHtml(raw.slice(lastIdx));
  }
  return out;
}

export function createLedgerUI(deps) {
  const {
    db,
    getSettings,
    getTodayStr,
    showToast,
    escapeHtml,
    confirmAction,
    onDrawerClosed = null,
    onOpenLedgerStats = null,
    onLedgerDataChanged = null
  } = deps;

  const LEDGER_LIST_PAGE_SIZE = 60;
  const state = {
    initialized: false,
    active: false,
    range: 'monthly', // daily | weekly | monthly | yearly | all
    anchorDate: null,
    entryTypes: [], // empty = all; subset of ['expense', 'income']
    statuses: [], // empty = all; subset of ['actual', 'planned']
    currency: 'all',
    dateFrom: null,
    dateTo: null,
    categoryIds: [], // empty = all
    tags: [],
    tagDisplayMap: new Map(),
    search: '',
    searchMode: 'or',
    remindersExpanded: true,
    categories: [],
    lastResult: null,
    visibleLimit: LEDGER_LIST_PAGE_SIZE,
    lastPaginationKey: '',
    // Quick add state (desktop)
    qaType: 'expense',
    qaStatus: 'actual',
    // Drawer state
    drawerOpen: false,
    editingId: null,
    drawerType: 'expense',
    drawerStatus: 'actual',
    drawerCategoryId: null,
    drawerCatExpanded: false,
    drawerNotesReadonly: false,
    drawerInitialSnapshot: null,
    calcOpen: false,
    // Category modal state
    catModalOpen: false,
    catModalKind: 'expense',
    // Mobile filter sheet
    filterSheetOpen: false,
    dateRangeExpanded: false,
    typeStatusExpanded: false,
    currencyExpanded: false
  };

  let mountEl = null;
  let searchTimer = null;
  let ledgerCalSuppressClickUntil = 0;
  let drawerCloseConfirmOpen = false;
  let drawerNotesReadonlyTimer = null;
  let drawerActionBusy = false;
  let mobileViewportResetTimers = [];
  let calcBsDelayTimer = null;
  let calcBsRepeatTimer = null;
  let catDraft = [];
  let catInitialSnap = '';
  let catTempIdSeq = -1;
  let catSaving = false;
  const ledgerCalState = {
    purpose: 'entry', // 'entry' | 'range' | 'filter'
    mode: 'day', // 'day' | 'week' | 'month' | 'year'
    viewYear: new Date().getFullYear(),
    viewMonth: new Date().getMonth(),
    currentDate: null,
    onPickDay: null
  };

  function getDefaultCurrency() {
    const s = getSettings ? getSettings() : null;
    return (s && s.defaultCurrency) ? s.defaultCurrency : 'NTD';
  }

  function getDayStartHour() {
    const s = getSettings ? getSettings() : null;
    return (s && s.dayStartHour) ? Number(s.dayStartHour) : 0;
  }

  function getAnchor() {
    if (!state.anchorDate) state.anchorDate = getTodayStr();
    return state.anchorDate;
  }

  function formatRangeLabel(res) {
    const anchor = getAnchor();
    if (state.range === 'daily') return anchor;
    if (state.range === 'weekly') {
      const s = res?.rangeStart || anchor;
      const e = res?.rangeEnd || anchor;
      return `${s.slice(2)} ~ ${e.slice(2)}`;
    }
    if (state.range === 'monthly') return anchor.slice(0, 7);
    if (state.range === 'yearly') return `${anchor.slice(0, 4)} 年`;
    return '全部收支';
  }

  function countActiveFilters() {
    let n = 0;
    if (state.dateFrom || state.dateTo) n += 1;
    if (state.entryTypes.length > 0) n += 1;
    if (state.statuses.length > 0) n += 1;
    if (state.currency !== 'all') n += 1;
    if (state.categoryIds.length > 0) n += 1;
    if (state.tags.length > 0) n += 1;
    if (state.search.trim()) n += 1;
    return n;
  }

  function computeDatePresetRange(preset, baseTodayYmd) {
    if (preset === 'clear') return { from: null, to: null };
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseTodayYmd || getTodayStr());
    const today = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
    const y = today.getFullYear();
    const mo = today.getMonth();
    const fmtD = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    if (preset === 'last7') return { from: fmtD(new Date(y, mo, today.getDate() - 6)), to: fmtD(today) };
    if (preset === 'last30') return { from: fmtD(new Date(y, mo, today.getDate() - 29)), to: fmtD(today) };
    if (preset === 'thisMonth') return { from: fmtD(new Date(y, mo, 1)), to: fmtD(new Date(y, mo + 1, 0)) };
    if (preset === 'lastMonth') return { from: fmtD(new Date(y, mo - 1, 1)), to: fmtD(new Date(y, mo, 0)) };
    return { from: null, to: null };
  }

  function detectActiveDatePreset(from, to, baseTodayYmd) {
    if (!from && !to) return 'clear';
    for (const key of ['last7', 'last30', 'thisMonth', 'lastMonth']) {
      const r = computeDatePresetRange(key, baseTodayYmd);
      if (r.from === from && r.to === to) return key;
    }
    return null;
  }

  function formatFilterDateRangeText(from, to, compact = false) {
    if (!from && !to) return '不限';
    const curYear = getTodayStr().slice(0, 4);
    const fmt = (s) => (compact && s && s.startsWith(curYear + '-')) ? s.slice(5).replace('-', '/') : s;
    if (from && to) {
      if (from === to) return fmt(from);
      return `${fmt(from)} ～ ${fmt(to)}`;
    }
    if (from) return `${fmt(from)} 起`;
    return `至 ${fmt(to)}`;
  }

  function formatCurrentLedgerRangeSummary() {
    const anchor = getAnchor();
    const fmtSlash = (ymd) => String(ymd || '').replace(/-/g, '/');
    if (state.range === 'daily') {
      return fmtSlash(anchor);
    }
    if (state.range === 'weekly') {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(anchor);
      const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
      const dow = d.getDay();
      const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (dow === 0 ? -6 : 1 - dow));
      const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
      const fmtD = (dt) => `${dt.getFullYear()}/${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getDate()).padStart(2, '0')}`;
      return `${fmtD(mon)} ～ ${fmtD(sun)}`;
    }
    if (state.range === 'monthly') {
      return anchor.slice(0, 7).replace('-', '/');
    }
    if (state.range === 'yearly') {
      return `${anchor.slice(0, 4)} 年`;
    }
    return '全部';
  }

  function setDateRange(nextFrom, nextTo) {
    let f = nextFrom && /^\d{4}-\d{2}-\d{2}$/.test(nextFrom) ? nextFrom : null;
    let t = nextTo && /^\d{4}-\d{2}-\d{2}$/.test(nextTo) ? nextTo : null;
    if (f && t && f > t) {
      const tmp = f;
      f = t;
      t = tmp;
    }
    state.dateFrom = f;
    state.dateTo = t;
    syncDateRangeUI();
    refresh();
  }

  function clearDateRange(silent = false) {
    state.dateFrom = null;
    state.dateTo = null;
    syncDateRangeUI();
    if (!silent) refresh();
  }

  let desktopLedgerDatePicker = null;
  let mobileLedgerDatePicker = null;

  function syncDateRangeUI() {
    const hasRange = Boolean(state.dateFrom || state.dateTo);
    const customText = formatFilterDateRangeText(state.dateFrom, state.dateTo, true);

    const sec = $('lmDateRangeSection');
    const body = $('lmDateRangeBody');
    const btn = $('btnToggleLmDateRange');
    const summaryEl = $('lmDateRangeSummary');
    if (sec) sec.classList.toggle('is-open', state.dateRangeExpanded);
    if (body) body.classList.toggle('hidden', !state.dateRangeExpanded);
    if (btn) btn.setAttribute('aria-expanded', state.dateRangeExpanded ? 'true' : 'false');
    if (summaryEl) {
      summaryEl.textContent = hasRange ? customText : formatCurrentLedgerRangeSummary();
      summaryEl.classList.toggle('has-value', hasRange);
    }

    const dtBtn = $('btnDesktopLedgerDateRange');
    const dtLabel = $('desktopLedgerDateRangeLabel');
    const dtClear = $('btnClearDesktopLedgerDateRange');
    if (dtBtn) dtBtn.classList.toggle('has-value', hasRange);
    if (dtLabel) dtLabel.textContent = hasRange ? customText : '起訖';
    if (dtClear) dtClear.classList.toggle('hidden', !hasRange);

    desktopLedgerDatePicker?.syncFromState();
    mobileLedgerDatePicker?.syncFromState();
  }

  function buildCategoryHierarchy(kindFilter = null) {
    const cats = state.categories.filter((c) => !c.isHidden && (!kindFilter || c.kind === kindFilter));
    const parents = cats.filter((c) => !c.parentSyncId);
    const childrenByParent = new Map();
    const orphanChildren = [];
    const parentSyncSet = new Set(parents.map((p) => p.syncId));

    for (const c of cats) {
      if (c.parentSyncId) {
        if (parentSyncSet.has(c.parentSyncId)) {
          if (!childrenByParent.has(c.parentSyncId)) childrenByParent.set(c.parentSyncId, []);
          childrenByParent.get(c.parentSyncId).push(c);
        } else {
          orphanChildren.push(c);
        }
      }
    }
    return { parents, childrenByParent, orphanChildren };
  }

  function getCategoryDisplay(catId) {
    if (catId == null) return { name: '未分類', color: '#94a3b8', fullName: '未分類' };
    const cat = state.categories.find((c) => c.id === catId);
    if (!cat) return { name: '未分類', color: '#94a3b8', fullName: '未分類' };
    if (cat.parentSyncId) {
      const parent = state.categories.find((c) => c.syncId === cat.parentSyncId);
      if (parent) {
        return {
          name: cat.name,
          color: cat.color || parent.color || '#4a89dc',
          fullName: `${parent.name} / ${cat.name}`
        };
      }
    }
    return { name: cat.name, color: cat.color || '#4a89dc', fullName: cat.name };
  }

  function buildCurrencyOptionsHtml(selectedVal, includeAll = false) {
    const cur = (selectedVal || getDefaultCurrency()).toUpperCase();
    const known = new Set([...PRESET_CURRENCIES]);
    if (state.lastResult?.availableCurrencies) {
      for (const c of state.lastResult.availableCurrencies) known.add(c);
    }
    const defCur = getDefaultCurrency();
    if (defCur) known.add(defCur);
    const isCustom = !includeAll && cur && !known.has(cur);

    let html = '';
    if (includeAll) {
      html += `<option value="all"${cur === 'ALL' ? ' selected' : ''}>全部幣別</option>`;
    }
    for (const c of known) {
      html += `<option value="${escapeHtml(c)}"${cur === c ? ' selected' : ''}>${escapeHtml(c)}</option>`;
    }
    if (!includeAll) {
      html += `<option value="__custom__"${isCustom ? ' selected' : ''}>自訂...</option>`;
    }
    return { html, isCustom };
  }

  function buildCategoryOptionsHtml(kind, selectedId) {
    const { parents, childrenByParent, orphanChildren } = buildCategoryHierarchy(kind);
    let html = `<option value="">未分類</option>`;
    for (const p of parents) {
      html += `<option value="${p.id}"${Number(selectedId) === p.id ? ' selected' : ''}>${escapeHtml(p.name)}</option>`;
      const kids = childrenByParent.get(p.syncId) || [];
      for (const k of kids) {
        html += `<option value="${k.id}"${Number(selectedId) === k.id ? ' selected' : ''}>　└ ${escapeHtml(k.name)}</option>`;
      }
    }
    for (const o of orphanChildren) {
      html += `<option value="${o.id}"${Number(selectedId) === o.id ? ' selected' : ''}>${escapeHtml(o.name)}</option>`;
    }
    return html;
  }

  function renderShell() {
    mountEl.innerHTML = `
      <section class="nav-bar ledger-nav-bar" id="ledgerNavBar">
        <div class="nav-row nav-row-top">
          <div class="ledger-top-left-row">
            <div class="range-tabs" id="ledgerRangeTabs">
              <button type="button" class="range-tab" data-lrange="daily">日</button>
              <button type="button" class="range-tab" data-lrange="weekly">週</button>
              <button type="button" class="range-tab active" data-lrange="monthly">月</button>
              <button type="button" class="range-tab" data-lrange="yearly">年</button>
              <button type="button" class="range-tab" data-lrange="all">全部</button>
            </div>
          </div>

          <div class="date-nav" id="ledgerDateNav">
            <button type="button" class="btn sm" id="btnLedgerPrev" title="上一區間">◀</button>
            <span class="date-picker-wrap" id="ledgerDatePickerWrap" title="選擇區間與日期（日／週／月／年／全部）">
              <span class="date-label" id="ledgerDateLabel"></span>
              <button type="button" class="btn sm icon-btn" id="btnLedgerDateJump" title="選擇指定日期">
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="4.5" width="14" height="12.5" rx="2"></rect>
                  <line x1="3" y1="8.5" x2="17" y2="8.5"></line>
                  <line x1="7" y1="2.5" x2="7" y2="5.5"></line>
                  <line x1="13" y1="2.5" x2="13" y2="5.5"></line>
                </svg>
              </button>
            </span>
            <button type="button" class="btn sm today-btn" id="btnLedgerToday">今天</button>
            <button type="button" class="btn sm" id="btnLedgerNext" title="下一區間">▶</button>
            <button type="button" class="btn sm mobile-inline-filter-btn" id="btnLedgerMobileFilter" aria-label="篩選收支" title="篩選收支">
              <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
              <span class="filter-count-badge hidden" id="ledgerMobileFilterBadge"></span>
            </button>
          </div>

          <div class="search-controls ledger-desktop-filters">
            <div class="desktop-search-input-wrap">
              <input type="text" id="ledgerSearchInput" placeholder="🔍 搜尋備註、金額或 #標籤..." autocomplete="off">
              <div class="desktop-tag-suggest-pop hidden" id="ledgerDesktopSearchTagPop" role="listbox" aria-label="標籤建議"></div>
            </div>
            <div class="search-mode-pills" id="ledgerSearchModePills" title="多關鍵字與 #標籤 搜尋邏輯（OR 任一 / AND 同時）">
              <button type="button" class="search-mode-btn active" data-lsearch-mode="or">OR</button>
              <button type="button" class="search-mode-btn" data-lsearch-mode="and">AND</button>
            </div>
            <select id="ledgerTypeFilter" title="收支類型">
              <option value="all">全部收支</option>
              <option value="expense">支出</option>
              <option value="income">收入</option>
            </select>
            <select id="ledgerStatusFilter" title="收支狀態">
              <option value="all">全部狀態</option>
              <option value="actual">已實收支</option>
              <option value="planned">預約收支</option>
            </select>
            <select id="ledgerCurrencyFilter" title="幣別篩選"></select>
            <div class="desktop-date-range-wrap" id="desktopLedgerDateRangeWrap">
              <button type="button" class="btn sm desktop-date-range-btn" id="btnDesktopLedgerDateRange" aria-haspopup="dialog" aria-expanded="false" title="篩選起訖日期">
                <svg class="ui-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="3" y="4.5" width="14" height="12.5" rx="2"></rect>
                  <line x1="3" y1="8.5" x2="17" y2="8.5"></line>
                  <line x1="7" y1="2.5" x2="7" y2="5.5"></line>
                  <line x1="13" y1="2.5" x2="13" y2="5.5"></line>
                </svg>
                <span id="desktopLedgerDateRangeLabel">起訖</span>
                <span class="desktop-dr-clear hidden" id="btnClearDesktopLedgerDateRange" role="button" aria-label="清除起訖日期" title="清除起訖日期">×</span>
              </button>
              <div class="desktop-date-range-pop is-ledger-theme hidden" id="desktopLedgerDateRangePop" role="dialog" aria-label="記帳起訖日期篩選"></div>
            </div>
          </div>
        </div>

        <div class="nav-row nav-row-bottom ledger-cat-row">
          <div class="category-bar-wrap">
            <button type="button" class="chip cat-fixed-left active" id="ledgerCatAll">全部</button>
            <div class="category-scroll-shell">
              <div class="category-chips" id="ledgerCategoryChips"></div>
            </div>
            <button type="button" class="chip manage-chip cat-fixed-right" id="btnLedgerManageCats">+ 管理分類</button>
          </div>
          <div class="stats-pill ledger-summary-pill clickable" id="ledgerSummaryPill" role="button" tabindex="0" title="點擊開啟記帳統計報表">本區間尚無紀錄</div>
        </div>

        <div class="mobile-active-filters hidden" id="ledgerMobileActiveFilters">
          <div class="mobile-active-filter-chips" id="ledgerMobileActiveFilterChips"></div>
          <button type="button" class="mobile-clear-filters-btn" id="btnLedgerMobileClearFilters">清除</button>
        </div>

        <div class="ledger-mobile-summary-bar" id="ledgerMobileSummaryBar" role="button" tabindex="0" title="點擊開啟記帳統計報表"></div>
      </section>

      <main class="main-body ledger-main-body">
        <section class="task-pane ledger-pane">
          <!-- Desktop Quick Add Bar -->
          <form class="quick-add ledger-quick-add" id="ledgerQuickAddForm">
            <div class="ledger-seg-group" id="qaTypeGroup">
              <button type="button" class="ledger-seg-btn active expense" data-qa-type="expense">支出</button>
              <button type="button" class="ledger-seg-btn income" data-qa-type="income">收入</button>
            </div>
            <div class="ledger-seg-group" id="qaStatusGroup">
              <button type="button" class="ledger-seg-btn active" data-qa-status="actual">已實</button>
              <button type="button" class="ledger-seg-btn" data-qa-status="planned">預約</button>
            </div>
            <input type="text" id="qaLedgerAmount" class="ledger-amount-input" inputmode="decimal" autocomplete="off" placeholder="輸入金額..." required>
            <select id="qaLedgerCurrency" class="ledger-currency-select" title="幣別"></select>
            <input type="text" id="qaLedgerCurrencyCustom" class="ledger-currency-custom hidden" maxlength="8" placeholder="代碼">
            <select id="qaLedgerCategory" class="ledger-cat-select" title="帳本分類"></select>
            <input type="date" id="qaLedgerDate" class="ledger-date-input" title="收支日期">
            <input type="text" id="qaLedgerNotes" class="ledger-notes-input" placeholder="備註或 #標籤（選填）">
            <button type="submit" class="btn primary">+ 記一筆</button>
          </form>

          <!-- Scrollable Reminders + Entries List (Quick Add fixed above) -->
          <div class="ledger-list-scroll" id="ledgerListScroll">
            <!-- Due / Upcoming Planned Bill Reminders -->
            <div class="ledger-reminders-box hidden" id="ledgerRemindersBox"></div>

            <!-- Entries List -->
            <div class="ledger-list-mount" id="ledgerListMount"></div>
          </div>
        </section>

        <!-- Detail Slide-over / Bottom Sheet (inside main-body, aligned 1:1 with Task Detail Drawer) -->
        <div class="drawer-backdrop hidden" id="ledgerDrawerBackdrop"></div>
        <aside class="detail-drawer ledger-detail-drawer hidden" id="ledgerDetailDrawer" aria-label="收支詳情">
        <div class="drawer-handle-bar" id="ledgerDrawerHandle" aria-hidden="true"><span></span></div>
        <div class="drawer-header" id="ledgerDrawerHeader">
          <h3 id="ledgerDrawerTitle">收支詳情</h3>
          <button type="button" class="icon-close-btn" id="btnCloseLedgerDrawer" aria-label="關閉收支詳情" title="關閉">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <form class="ledger-detail-form-wrap" id="ledgerDetailForm">
          <div class="drawer-body">
            <!-- Row 1: Type + Status (equal height pill segments) -->
            <div class="detail-field-pair ledger-pair-2">
              <div class="field">
                <label>收支類型</label>
                <div class="ledger-seg-group full" id="ldTypeGroup">
                  <button type="button" class="ledger-seg-btn active expense" data-ld-type="expense">支出</button>
                  <button type="button" class="ledger-seg-btn income" data-ld-type="income">收入</button>
                </div>
              </div>
              <div class="field">
                <label>狀態</label>
                <div class="ledger-seg-group full" id="ldStatusGroup">
                  <button type="button" class="ledger-seg-btn active" data-ld-status="actual">已實</button>
                  <button type="button" class="ledger-seg-btn" data-ld-status="planned">預約</button>
                </div>
              </div>
            </div>

            <!-- Row 2: Collapsible Single-select Category Chips (expanded on create, collapsed on edit) -->
            <div class="field filter-collapsible ledger-drawer-cat-collapsible" id="ldCatSection">
              <button type="button" class="filter-collapse-head" id="btnToggleLdCat" aria-expanded="false">
                <span class="filter-section-label">帳本分類</span>
                <span class="filter-collapse-summary">
                  <span class="filter-collapse-chevron" aria-hidden="true">›</span>
                  <span class="filter-collapse-val" id="ldCatSummary">未分類</span>
                </span>
              </button>
              <div class="filter-collapse-body hidden" id="ldCatBody">
                <div class="filter-category-chips ledger-drawer-cat-chips" id="ldCatChips"></div>
                <div class="ledger-drawer-cat-foot">
                  <button type="button" class="filter-manage-link" id="btnLdManageCats">+ 管理分類</button>
                </div>
              </div>
            </div>

            <!-- Row 3: Unified Amount + Calc Toggle (Desktop) + Divider + (Optional Custom Currency) + Currency Select -->
            <div class="field">
              <label for="ldAmount">金額與幣別</label>
              <div class="ledger-unified-amount-box" id="ldUnifiedAmountBox">
                <input type="text" id="ldAmount" class="ledger-unified-amount-input" autocomplete="off" placeholder="0">
                <button type="button" class="ledger-calc-toggle-btn" id="btnLdCalcToggle" title="開啟計算機鍵盤" aria-label="開啟計算機鍵盤">
                  <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="11" x2="8.01" y2="11"/><line x1="12" y1="11" x2="12.01" y2="11"/><line x1="16" y1="11" x2="16.01" y2="11"/><line x1="8" y1="15" x2="8.01" y2="15"/><line x1="12" y1="15" x2="12.01" y2="15"/><line x1="16" y1="15" x2="16.01" y2="15"/><line x1="8" y1="19" x2="8.01" y2="19"/><line x1="12" y1="19" x2="16" y2="19"/></svg>
                </button>
                <span class="ledger-unified-divider" aria-hidden="true"></span>
                <input type="text" id="ldCurrencyCustom" class="ledger-unified-custom-cur hidden" maxlength="8" autocomplete="off" placeholder="代碼">
                <select id="ldCurrency" class="ledger-unified-cur-select" aria-label="幣別"></select>
              </div>
            </div>

            <!-- Row 3: Entry Date + Repeat Rule (matches Task Scheduled Time + Repeat Rule) -->
            <div class="detail-field-pair ledger-pair-2">
              <div class="field">
                <label for="btnLdDateTrigger">收支日期</label>
                <input type="hidden" id="ldDate">
                <button type="button" id="btnLdDateTrigger" class="ledger-date-display" aria-haspopup="dialog" aria-expanded="false">
                  <span id="ldDateDisplayText">2026-12-17</span>
                  <span class="cs-caret" aria-hidden="true">▾</span>
                </button>
              </div>
              <div class="field">
                <label for="ldRepeatRule">週期</label>
                <select id="ldRepeatRule">
                  <option value="none">不重複</option>
                  <option value="daily">每天</option>
                  <option value="weekly">每週</option>
                  <option value="monthly">每月</option>
                  <option value="yearly">每年</option>
                  <option value="custom_days">自訂每 N 天</option>
                </select>
              </div>
            </div>

            <div class="field-row repeat-interval-row hidden" id="ldRepeatIntervalWrap">
              <span style="font-size:13px;">每</span>
              <input type="number" id="ldRepeatInterval" min="1" max="365" value="30" inputmode="numeric" style="width:72px;">
              <span style="font-size:13px;">天重複一次</span>
            </div>

            <!-- Conditional Installment Count + Current Index (matches Task est-input-wrap & touch picker) -->
            <div class="detail-field-pair ledger-pair-2 hidden" id="ldInstallmentRow">
              <div class="field">
                <label for="ldRepeatMaxCount">分期總期數</label>
                <div class="est-input-wrap full-width">
                  <input type="number" id="ldRepeatMaxCount" class="est-input detail-est-desktop" min="1" max="999" inputmode="numeric" placeholder="無">
                  <button type="button" id="ldRepeatMaxTrigger" class="est-touch-trigger" aria-haspopup="listbox" aria-expanded="false" title="點選或長按上下滑動選擇分期總期數">
                    <span id="ldRepeatMaxTriggerText">無</span>
                    <span class="cs-caret" aria-hidden="true">▾</span>
                  </button>
                </div>
              </div>
              <div class="field">
                <label for="ldRepeatCurrentIndex">目前第幾期</label>
                <div class="est-input-wrap full-width">
                  <input type="number" id="ldRepeatCurrentIndex" class="est-input detail-est-desktop" min="1" max="999" inputmode="numeric" placeholder="無">
                  <button type="button" id="ldRepeatCurTrigger" class="est-touch-trigger" aria-haspopup="listbox" aria-expanded="false" title="點選或長按上下滑動選擇目前第幾期">
                    <span id="ldRepeatCurTriggerText">無</span>
                    <span class="cs-caret" aria-hidden="true">▾</span>
                  </button>
                </div>
              </div>
            </div>

            <!-- Conditional Reminder Days (when status === 'planned') -->
            <div class="field hidden" id="ldRemindWrap">
              <label for="ldRemindDays">提前提醒</label>
              <div class="est-input-wrap full-width">
                <input type="number" id="ldRemindDays" class="est-input detail-est-desktop" min="0" max="365" inputmode="numeric" placeholder="不提示（0＝當天）">
                <button type="button" id="ldRemindTrigger" class="est-touch-trigger" aria-haspopup="listbox" aria-expanded="false" title="點選或長按上下滑動選擇提前提醒時間">
                  <span id="ldRemindTriggerText">當天</span>
                  <span class="cs-caret" aria-hidden="true">▾</span>
                </button>
              </div>
            </div>

            <!-- Row 5: RefCode / #Tags (matches Task .ref-tag-suggestions horizontal scroll) -->
            <div class="field">
              <label for="ldRefCode">編號 / #標籤（選填）</label>
              <input type="text" id="ldRefCode" maxlength="64" placeholder="例如 #信用卡 #日本旅遊 或發票/單號">
              <div class="ref-tag-suggestions hidden" id="ldTagSuggestRow" aria-label="常用標籤建議"></div>
            </div>

            <!-- Row 6: Notes (matches Task notes-label-row actions & readonly view) -->
            <div class="field">
              <div class="notes-label-row">
                <label for="ldNotes">備註</label>
                <div class="notes-actions-group">
                  <button type="button" class="copy-notes-link" id="btnLdToggleNotesMode" title="切換唯讀模式（方便選取文字與點擊網址）">[轉唯讀]</button>
                  <button type="button" class="copy-notes-link" id="btnLdCopyNotes" title="複製備註內容">[複製]</button>
                  <button type="button" class="copy-notes-link" id="btnLdClearNotes" title="清空備註內容">[清空]</button>
                </div>
              </div>
              <textarea id="ldNotes" placeholder="記錄消費明細、店家或參考連結...勿輸入敏感資訊"></textarea>
              <div id="ldNotesReadonly" class="detail-notes-readonly hidden" aria-label="備註唯讀檢視"></div>
            </div>

            <div class="drawer-tagline ledger-tagline">錢錢沒有不見·它即將要翻本獲利</div>
          </div>

          <div class="drawer-footer">
            <div class="field-row">
              <button type="button" class="btn danger sm hidden" id="btnLdDelete"><svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg> 刪除</button>
              <button type="button" class="btn sm hidden" id="btnLdCopy" title="保留原紀錄不動，將目前表單內容存成一筆新紀錄"><svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> 另存新紀錄</button>
              <button type="button" class="ledger-paid-pill-btn hidden" id="btnLdMarkPaid"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg><span>轉已實</span></button>
            </div>
            <button type="submit" class="btn primary" id="btnLdSave">儲存變更</button>
          </div>
        </form>
      </aside>
      </main>

      <!-- Mobile FAB -->
      <button type="button" class="mobile-fab ledger-mobile-fab" id="btnLedgerMobileFab" aria-label="新增收支" title="新增收支">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      </button>

      <!-- Long-Press Number Slide Picker Popover (matches Task est-touch-popover UX) -->
      <div class="est-touch-popover hidden" id="ledgerNumTouchPopover" role="listbox" aria-label="選擇期數"></div>

      <!-- Mobile Filter Bottom Sheet (Notion-style, matching Task Filter Drawer) -->
      <div class="drawer-backdrop hidden" id="ledgerFilterSheetBackdrop"></div>
      <aside class="mobile-filter-drawer hidden" id="ledgerFilterSheet" aria-label="篩選與搜尋">
        <div class="drawer-handle-bar" aria-hidden="true"><span></span></div>
        <div class="drawer-header">
          <h3>篩選與搜尋</h3>
          <div class="filter-drawer-header-actions">
            <button type="button" class="filter-reset-link hidden" id="btnLmClearAll">重設</button>
            <button type="button" class="icon-close-btn" id="btnCloseLedgerFilterSheet" aria-label="關閉篩選" title="關閉">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>
        <div class="filter-drawer-body">
          <div class="filter-section">
            <div class="filter-section-head">
              <label class="filter-section-label" for="lmSearchInput">關鍵字 / #標籤搜尋</label>
              <div class="search-mode-pills mobile-search-mode-pills" id="lmSearchModePills">
                <button type="button" class="search-mode-btn active" data-lmsearch-mode="or">任一(OR)</button>
                <button type="button" class="search-mode-btn" data-lmsearch-mode="and">同時(AND)</button>
              </div>
            </div>
            <div class="mobile-search-input-wrap">
              <svg class="mobile-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.65" y2="16.65"/></svg>
              <input type="text" id="lmSearchInput" placeholder="搜尋備註、金額或 #標籤...">
              <button type="button" class="mobile-search-clear hidden" id="btnClearLmSearch" aria-label="清除搜尋">×</button>
            </div>
          </div>

          <div class="filter-section hidden" id="lmTagField">
            <div class="filter-section-head">
              <span class="filter-section-label">常用 #標籤（可複選）</span>
            </div>
            <div class="mobile-filter-tag-chips" id="lmTagChips"></div>
          </div>

          <div class="filter-section filter-collapsible" id="lmDateRangeSection">
            <button type="button" class="filter-collapse-head" id="btnToggleLmDateRange" aria-expanded="false">
              <span class="filter-section-label">日期區間</span>
              <span class="filter-collapse-summary">
                <span class="filter-collapse-chevron" aria-hidden="true">›</span>
                <span class="filter-collapse-val" id="lmDateRangeSummary">全部</span>
              </span>
            </button>
            <div class="filter-collapse-body hidden" id="lmDateRangeBody"></div>
          </div>

          <div class="filter-section filter-collapsible" id="lmTypeStatusSection">
            <button type="button" class="filter-collapse-head" id="btnToggleLmTypeStatus" aria-expanded="false">
              <span class="filter-section-label">收支類型與狀態</span>
              <span class="filter-collapse-summary">
                <span class="filter-collapse-chevron" aria-hidden="true">›</span>
                <span class="filter-collapse-val" id="lmTypeStatusSummary">全部</span>
              </span>
            </button>
            <div class="filter-collapse-body hidden" id="lmTypeStatusBody">
              <div class="filter-status-pills filter-status-pills-4" id="lmTypeStatusGroup">
                <button type="button" class="filter-pill" data-lm-type="expense">支出</button>
                <button type="button" class="filter-pill" data-lm-type="income">收入</button>
                <button type="button" class="filter-pill" data-lm-status="actual">已實</button>
                <button type="button" class="filter-pill" data-lm-status="planned">預約</button>
              </div>
            </div>
          </div>

          <div class="filter-section filter-collapsible" id="lmCurrencySection">
            <button type="button" class="filter-collapse-head" id="btnToggleLmCurrency" aria-expanded="false">
              <span class="filter-section-label">幣別</span>
              <span class="filter-collapse-summary">
                <span class="filter-collapse-chevron" aria-hidden="true">›</span>
                <span class="filter-collapse-val" id="lmCurrencySummary">全部幣別</span>
              </span>
            </button>
            <div class="filter-collapse-body hidden" id="lmCurrencyBody">
              <div class="filter-category-chips" id="lmCurrencyPills"></div>
            </div>
          </div>

          <div class="filter-section">
            <div class="filter-section-head">
              <span class="filter-section-label">帳本分類（可複選）</span>
              <button type="button" class="filter-manage-link" id="btnLmManageCats">管理分類</button>
            </div>
            <div class="filter-category-groups" id="lmCategoryChips"></div>
          </div>
        </div>
        <div class="filter-drawer-footer">
          <button type="button" class="btn primary filter-apply-btn" id="btnLmApply">查看結果</button>
        </div>
      </aside>

      <!-- Ledger Category Management Modal (aligned 1:1 with Task Category Manager, portaled to body) -->
      <div class="modal-backdrop ledger-cat-modal-backdrop hidden" id="ledgerCatModalBackdrop">
        <div class="modal sm cat-manage-modal ledger-cat-modal">
          <div class="modal-header">
            <h3 class="modal-title-with-icon">
              <svg class="ui-icon modal-title-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
              <span>管理帳本分類</span>
            </h3>
            <button type="button" class="icon-close-btn" id="btnCloseLedgerCatModal" aria-label="關閉分類管理" title="關閉">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
          <div class="ledger-cat-tabs-bar">
            <div class="ledger-seg-group full" id="lCatKindTabs">
              <button type="button" class="ledger-seg-btn active expense" data-lcat-kind="expense">支出分類</button>
              <button type="button" class="ledger-seg-btn income" data-lcat-kind="income">收入分類</button>
            </div>
          </div>
          <div class="modal-body">
            <div id="lCatList" style="display:flex;flex-direction:column;gap:2px;"></div>
          </div>
          <div class="cat-add-dock">
            <div class="setting-section-title" style="margin-bottom:6px;">新增分類（支援最多 2 層：大類 → 子分類）</div>
            <form class="cat-manage-row cat-add-row" id="lCatAddForm" novalidate>
              <button type="button" class="cat-color-btn" id="lCatNewColor" data-color="#6685b2" style="background:#6685b2;" title="選擇分類顏色" aria-label="選擇分類顏色"></button>
              <input type="text" id="lCatNewName" placeholder="輸入分類名稱（例如：外食、咖啡）" maxlength="40">
              <select id="lCatNewParent" class="cat-parent-select" title="上層大類（選填）">
                <option value="">設為大類</option>
              </select>
              <button type="button" class="btn primary sm" id="btnAddLedgerCatSubmit">+ 新增</button>
            </form>
          </div>
          <div class="modal-footer cat-manage-footer">
            <button type="button" class="btn" id="btnCancelLedgerCategories">取消</button>
            <button type="button" class="btn primary" id="btnSaveLedgerCategories" disabled>存檔</button>
          </div>
        </div>
      </div>

      <!-- 1-Tap Ledger Date Picker Calendar Popover (portaled to body) -->
      <div class="popover-backdrop ledger-date-backdrop hidden" id="ledgerDatePopoverBackdrop"></div>
      <div class="schedule-popover ledger-date-popover hidden" id="ledgerDatePopover" role="dialog" aria-label="選擇收支日期"></div>

      <!-- Built-in Arithmetic Calculator Keypad (portaled to body) -->
      <div class="ledger-calc-keypad hidden" id="ledgerCalcKeypad" role="region" aria-label="金額計算機鍵盤">
        <div class="ledger-calc-bar">
          <span class="ledger-calc-expr" id="ldCalcExprPreview">0</span>
          <span class="ledger-calc-preview" id="ldCalcResultPreview"></span>
          <button type="button" class="ledger-calc-close" id="btnLdCalcClose" aria-label="收起計算機" title="收起鍵盤">▾</button>
        </div>
        <div class="ledger-calc-grid">
          <button type="button" class="calc-key calc-key-util" data-calc-key="C">C</button>
          <button type="button" class="calc-key calc-key-op" data-calc-key="/">÷</button>
          <button type="button" class="calc-key calc-key-op" data-calc-key="*">×</button>
          <button type="button" class="calc-key calc-key-util" data-calc-key="BS" aria-label="倒退">⌫</button>

          <button type="button" class="calc-key" data-calc-key="7">7</button>
          <button type="button" class="calc-key" data-calc-key="8">8</button>
          <button type="button" class="calc-key" data-calc-key="9">9</button>
          <button type="button" class="calc-key calc-key-op" data-calc-key="-">−</button>

          <button type="button" class="calc-key" data-calc-key="4">4</button>
          <button type="button" class="calc-key" data-calc-key="5">5</button>
          <button type="button" class="calc-key" data-calc-key="6">6</button>
          <button type="button" class="calc-key calc-key-op" data-calc-key="+">+</button>

          <button type="button" class="calc-key" data-calc-key="1">1</button>
          <button type="button" class="calc-key" data-calc-key="2">2</button>
          <button type="button" class="calc-key" data-calc-key="3">3</button>
          <button type="button" class="calc-key calc-key-action" id="btnLdCalcAction" data-calc-key="ACTION">完成</button>

          <button type="button" class="calc-key" data-calc-key="00">00</button>
          <button type="button" class="calc-key" data-calc-key="0">0</button>
          <button type="button" class="calc-key" data-calc-key=".">.</button>
        </div>
      </div>
    `;

    // Portal fixed modals & popovers to document.body to avoid drawer transform/compositing hit-test bugs on iOS
    ['ledgerCatModalBackdrop', 'ledgerDatePopoverBackdrop', 'ledgerDatePopover', 'ledgerCalcKeypad'].forEach((pid) => {
      const existingGlobal = document.getElementById(pid);
      const localNode = mountEl.querySelector(`#${pid}`);
      if (existingGlobal && existingGlobal !== localNode) {
        existingGlobal.remove();
      }
      if (localNode) {
        document.body.appendChild(localNode);
      }
    });

    bindEvents();
  }

  function $(id) {
    return (mountEl ? mountEl.querySelector(`#${id}`) : null) || document.getElementById(id);
  }

  function bindEvents() {
    // Range tabs
    mountEl.querySelectorAll('[data-lrange]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dateFrom = null;
        state.dateTo = null;
        state.range = btn.dataset.lrange;
        syncDateRangeUI();
        refresh();
      });
    });

    // Date navigation
    $('btnLedgerPrev').addEventListener('click', () => {
      if (state.dateFrom || state.dateTo) return;
      state.anchorDate = shiftAnchorDate(getAnchor(), state.range, -1);
      syncDateRangeUI();
      refresh();
    });
    $('btnLedgerNext').addEventListener('click', () => {
      if (state.dateFrom || state.dateTo) return;
      state.anchorDate = shiftAnchorDate(getAnchor(), state.range, 1);
      syncDateRangeUI();
      refresh();
    });
    $('btnLedgerToday').addEventListener('click', () => {
      state.dateFrom = null;
      state.dateTo = null;
      if (state.range === 'all') state.range = 'daily';
      state.anchorDate = getTodayStr();
      syncDateRangeUI();
      refresh();
    });
    $('ledgerDatePickerWrap').addEventListener('click', (e) => {
      e.stopPropagation();
      const pop = $('ledgerDatePopover');
      if (pop && !pop.classList.contains('hidden') && ledgerCalState.purpose === 'range') {
        closeLedgerDatePopover();
      } else {
        openLedgerDatePopover('range', e.currentTarget);
      }
    });

    // Desktop search & filters
    const ledgerSearchEl = $('ledgerSearchInput');
    const ledgerTagPop = $('ledgerDesktopSearchTagPop');
    const renderLedgerDesktopSearchTagPop = () => {
      if (!ledgerSearchEl || !ledgerTagPop) return;
      const activePrefix = extractActiveHashPrefix(ledgerSearchEl.value, ledgerSearchEl.selectionStart);
      if (!activePrefix) {
        ledgerTagPop.classList.add('hidden');
        ledgerTagPop.innerHTML = '';
        return;
      }
      const pLower = activePrefix.prefix.toLowerCase();
      const source = state.lastResult?.allTags || state.lastResult?.topTags || [];
      const matches = source.filter((t) => String(t.key || '').startsWith(pLower)).slice(0, 12);
      if (!matches.length) {
        ledgerTagPop.classList.add('hidden');
        ledgerTagPop.innerHTML = '';
        return;
      }
      ledgerTagPop.innerHTML = matches.map((t) =>
        `<button type="button" class="desktop-tag-suggest-chip" data-ldt-tag="${escapeHtml(t.tag)}">${escapeHtml(t.tag)}</button>`
      ).join('');
      ledgerTagPop.classList.remove('hidden');
    };
    ledgerSearchEl.addEventListener('input', (e) => {
      state.search = e.target.value;
      renderLedgerDesktopSearchTagPop();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => refresh(), 160);
    });
    ledgerSearchEl.addEventListener('focus', renderLedgerDesktopSearchTagPop);
    ledgerSearchEl.addEventListener('blur', () => {
      setTimeout(() => ledgerTagPop?.classList.add('hidden'), 120);
    });
    ledgerSearchEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') ledgerTagPop?.classList.add('hidden');
    });
    ledgerTagPop?.addEventListener('mousedown', (e) => {
      const chip = e.target.closest('[data-ldt-tag]');
      if (!chip) return;
      e.preventDefault();
      const fullTag = chip.dataset.ldtTag;
      const val = ledgerSearchEl.value || '';
      const activePrefix = extractActiveHashPrefix(val, ledgerSearchEl.selectionStart);
      let caret = null;
      if (activePrefix) {
        const before = val.slice(0, activePrefix.start);
        const after = val.slice(activePrefix.end);
        const sep = after && !/^\s/.test(after) ? ' ' : (after ? '' : ' ');
        state.search = `${before}${fullTag}${sep}${after}`;
        caret = (before + fullTag + sep).length;
      } else {
        state.search = val.trim() ? `${val.trim()} ${fullTag} ` : `${fullTag} `;
        caret = state.search.length;
      }
      ledgerSearchEl.value = state.search;
      if (caret !== null && typeof ledgerSearchEl.setSelectionRange === 'function') {
        ledgerSearchEl.setSelectionRange(caret, caret);
      }
      ledgerTagPop.classList.add('hidden');
      clearTimeout(searchTimer);
      refresh();
    });
    mountEl.querySelectorAll('[data-lsearch-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.searchMode = btn.dataset.lsearchMode;
        refresh();
      });
    });
    $('ledgerTypeFilter').addEventListener('change', (e) => {
      const val = e.target.value;
      state.entryTypes = val === 'all' ? [] : [val];
      refresh();
    });
    $('ledgerStatusFilter').addEventListener('change', (e) => {
      const val = e.target.value;
      state.statuses = val === 'all' ? [] : [val];
      refresh();
    });
    $('ledgerCurrencyFilter').addEventListener('change', (e) => {
      state.currency = e.target.value;
      refresh();
    });

    $('ledgerCatAll').addEventListener('click', () => {
      state.categoryIds = [];
      refresh();
    });
    $('btnLedgerManageCats').addEventListener('click', () => openCategoryModal(
      state.entryTypes.length === 1 && state.entryTypes[0] === 'income' ? 'income' : 'expense'
    ));

    // Mobile filter button & active filter clear
    $('btnLedgerMobileFilter').addEventListener('click', openFilterSheet);
    $('btnLedgerMobileClearFilters').addEventListener('click', clearAllFilters);

    // Phase 6.2: Summary pill / bar direct entry to ledger stats report
    const openReport = () => {
      if (typeof onOpenLedgerStats === 'function') onOpenLedgerStats('overview');
    };
    $('ledgerSummaryPill')?.addEventListener('click', openReport);
    $('ledgerSummaryPill')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openReport();
      }
    });
    const mobileSumBar = $('ledgerMobileSummaryBar');
    if (mobileSumBar) {
      let sbStartX = 0;
      let sbStartScrollLeft = 0;
      let sbMoved = false;
      let sbSuppressClickUntil = 0;
      mobileSumBar.addEventListener('touchstart', (e) => {
        sbMoved = false;
        if (!e.touches || e.touches.length !== 1) return;
        sbStartX = e.touches[0].clientX;
        const textEl = mobileSumBar.querySelector('.ledger-mobile-summary-text');
        sbStartScrollLeft = textEl ? textEl.scrollLeft : 0;
      }, { passive: true });
      mobileSumBar.addEventListener('touchmove', (e) => {
        if (!e.touches || e.touches.length !== 1) return;
        const dx = Math.abs(e.touches[0].clientX - sbStartX);
        const textEl = mobileSumBar.querySelector('.ledger-mobile-summary-text');
        const scrolled = textEl ? Math.abs(textEl.scrollLeft - sbStartScrollLeft) > 2 : false;
        if (dx > 8 || scrolled) {
          sbMoved = true;
        }
      }, { passive: true });
      mobileSumBar.addEventListener('touchend', () => {
        if (sbMoved) {
          sbSuppressClickUntil = Date.now() + 320;
          sbMoved = false;
        }
      }, { passive: true });
      mobileSumBar.addEventListener('touchcancel', () => {
        sbMoved = false;
      }, { passive: true });
      mobileSumBar.addEventListener('click', (e) => {
        if (e.target.closest('.ledger-mobile-summary-report-hint')) {
          openReport();
          return;
        }
        if (Date.now() < sbSuppressClickUntil) return;
        openReport();
      });
      mobileSumBar.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openReport();
        }
      });
    }

    // Desktop Quick Add
    mountEl.querySelectorAll('[data-qa-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.qaType = btn.dataset.qaType;
        syncQuickAddControls();
      });
    });
    mountEl.querySelectorAll('[data-qa-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.qaStatus = btn.dataset.qaStatus;
        syncQuickAddControls();
      });
    });
    $('qaLedgerCurrency').addEventListener('change', (e) => {
      const customEl = $('qaLedgerCurrencyCustom');
      if (e.target.value === '__custom__') {
        customEl.classList.remove('hidden');
        customEl.focus();
      } else {
        customEl.classList.add('hidden');
      }
    });
    $('ledgerQuickAddForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const rawAmt = $('qaLedgerAmount').value.trim();
      const curSel = $('qaLedgerCurrency').value;
      const currency = curSel === '__custom__' ? $('qaLedgerCurrencyCustom').value.trim() : curSel;
      const catVal = $('qaLedgerCategory').value;
      const entryDate = $('qaLedgerDate').value || getTodayStr();
      const rawNote = $('qaLedgerNotes').value.trim();

      // Auto-extract leading/inline #tags into refCode if user typed #tag in quick note
      const tagMatches = rawNote.match(/#[^\s#]+/g);
      const refCode = tagMatches ? tagMatches.join(' ') : null;

      try {
        await db.createLedgerEntry({
          entryType: state.qaType,
          status: state.qaStatus,
          amount: rawAmt,
          currency: currency || getDefaultCurrency(),
          entryDate,
          categoryId: catVal ? Number(catVal) : null,
          refCode,
          notes: rawNote
        });
        $('qaLedgerAmount').value = '';
        $('qaLedgerNotes').value = '';
        $('qaLedgerDate').value = getTodayStr();
        showToast('已新增收支紀錄 ✓');
        await refresh();
      } catch (err) {
        showToast(err.message || '新增失敗');
      }
    });

    // Mobile FAB
    $('btnLedgerMobileFab').addEventListener('click', () => openDrawer(null));

    // Drawer events (guard close button against iOS keyboard-collapse layout shift before click fires)
    const closeBtn = $('btnCloseLedgerDrawer');
    const handleCloseTap = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (drawerCloseConfirmOpen) return;
      requestCloseDrawer();
    };
    closeBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    closeBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
    }, { passive: false });
    closeBtn.addEventListener('touchend', handleCloseTap, { passive: false });
    closeBtn.addEventListener('click', handleCloseTap);
    $('ledgerDrawerBackdrop').addEventListener('click', requestCloseDrawer);
    $('btnLdDateTrigger').addEventListener('click', (e) => {
      e.stopPropagation();
      const pop = $('ledgerDatePopover');
      if (pop && !pop.classList.contains('hidden') && ledgerCalState.purpose === 'entry') {
        closeLedgerDatePopover();
      } else {
        openLedgerDatePopover('entry', e.currentTarget);
      }
    });
    const ledgerPopEl = $('ledgerDatePopover');
    ledgerPopEl.addEventListener('click', (e) => {
      if (Date.now() < ledgerCalSuppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);
    ledgerPopEl.addEventListener('click', (e) => e.stopPropagation());
    {
      let lcSx = 0;
      let lcSy = 0;
      let lcSt = 0;
      let lcSwipeValid = false;
      ledgerPopEl.addEventListener('touchstart', (e) => {
        if (!e.touches || e.touches.length !== 1) {
          lcSwipeValid = false;
          return;
        }
        const t = e.touches[0];
        lcSx = t.clientX;
        lcSy = t.clientY;
        lcSt = Date.now();
        lcSwipeValid = true;
      }, { passive: true });
      ledgerPopEl.addEventListener('touchend', (e) => {
        if (!lcSwipeValid || !e.changedTouches || !e.changedTouches.length) return;
        lcSwipeValid = false;
        const t = e.changedTouches[0];
        const dx = t.clientX - lcSx;
        const dy = t.clientY - lcSy;
        const dt = Date.now() - lcSt;
        if (dt < 600 && Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.3) {
          ledgerCalSuppressClickUntil = Date.now() + 280;
          shiftLedgerCalView(dx < 0 ? 1 : -1);
        }
      }, { passive: true });
      ledgerPopEl.addEventListener('touchcancel', () => {
        lcSwipeValid = false;
      }, { passive: true });
    }
    $('ledgerDatePopoverBackdrop').addEventListener('click', closeLedgerDatePopover);
    document.addEventListener('click', (e) => {
      const pop = $('ledgerDatePopover');
      const trigEntry = $('btnLdDateTrigger');
      const trigRange = $('ledgerDatePickerWrap');
      if (
        pop
        && !pop.classList.contains('hidden')
        && !pop.contains(e.target)
        && e.target !== trigEntry && !trigEntry?.contains(e.target)
        && e.target !== trigRange && !trigRange?.contains(e.target)
      ) {
        closeLedgerDatePopover();
      }
    });

    mountEl.querySelectorAll('[data-ld-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const prevCatId = state.drawerCategoryId;
        state.drawerType = btn.dataset.ldType;
        syncDrawerTypeUI();
        if (prevCatId != null && state.drawerCategoryId == null) {
          state.drawerCatExpanded = true;
          closeCalcKeypad();
          syncDrawerCatCollapseUI();
        }
      });
    });
    mountEl.querySelectorAll('[data-ld-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.drawerStatus = btn.dataset.ldStatus === 'planned' ? 'planned' : 'actual';
        syncDrawerStatusUI();
        syncDrawerRepeatUI();
        syncInstallmentTriggers();
      });
    });
    $('ldCurrency').addEventListener('change', (e) => {
      const customEl = $('ldCurrencyCustom');
      if (e.target.value === '__custom__') {
        customEl.classList.remove('hidden');
        customEl.focus();
      } else {
        customEl.classList.add('hidden');
      }
    });
    const syncMaxCountToCurrentIndex = () => {
      const maxRaw = $('ldRepeatMaxCount').value.trim();
      const maxNum = maxRaw ? Number(maxRaw) : null;
      const curEl = $('ldRepeatCurrentIndex');
      if (Number.isFinite(maxNum) && maxNum >= 1) {
        const clampedMax = Math.max(1, Math.min(999, Math.round(maxNum)));
        const curRaw = curEl.value.trim();
        if (!curRaw) {
          curEl.value = '1';
        } else {
          const curNum = Number(curRaw);
          if (Number.isFinite(curNum) && curNum > clampedMax) {
            curEl.value = String(clampedMax);
          }
        }
      }
      syncInstallmentTriggers();
    };

    $('ldRepeatRule').addEventListener('change', () => {
      syncDrawerRepeatUI();
      syncMaxCountToCurrentIndex();
    });

    $('ldRepeatMaxCount').addEventListener('input', syncMaxCountToCurrentIndex);
    $('ldRepeatMaxCount').addEventListener('change', syncMaxCountToCurrentIndex);
    $('ldRepeatCurrentIndex').addEventListener('input', syncInstallmentTriggers);
    $('ldRepeatCurrentIndex').addEventListener('change', syncInstallmentTriggers);
    $('ldRemindDays').addEventListener('input', syncInstallmentTriggers);
    $('ldRemindDays').addEventListener('change', syncInstallmentTriggers);

    // Tap + Long-press touch slide pickers for installment max count, current index & reminder days
    wireEstStyleTouchTrigger({
      trigEl: $('ldRepeatMaxTrigger'),
      inputEl: $('ldRepeatMaxCount'),
      getOptions: () => {
        const opts = [{ value: '', label: '無' }];
        for (let i = 1; i <= 12; i++) opts.push({ value: String(i), label: `${i} 期` });
        opts.push({ value: '__manual__', label: '手動輸入…' });
        return opts;
      },
      onManualPrompt: () => {
        const cur = $('ldRepeatMaxCount').value.trim();
        const raw = window.prompt('請輸入分期總期數（1～999，留空為無上限）：', cur);
        if (raw === null) return;
        const t = raw.trim();
        if (!t) {
          $('ldRepeatMaxCount').value = '';
        } else {
          const n = Math.max(1, Math.min(999, Math.round(Number(t))));
          if (Number.isFinite(n)) $('ldRepeatMaxCount').value = String(n);
        }
        syncMaxCountToCurrentIndex();
      }
    });
    wireEstStyleTouchTrigger({
      trigEl: $('ldRepeatCurTrigger'),
      inputEl: $('ldRepeatCurrentIndex'),
      getOptions: () => {
        const maxRaw = $('ldRepeatMaxCount').value.trim();
        const maxNum = maxRaw ? Number(maxRaw) : NaN;
        const hasMax = Number.isFinite(maxNum) && maxNum >= 1;
        const opts = [];
        if (!hasMax) {
          opts.push({ value: '', label: '無（不計期數）' });
        }
        const upper = hasMax ? Math.min(24, Math.round(maxNum)) : 12;
        for (let i = 1; i <= upper; i++) opts.push({ value: String(i), label: `第 ${i} 期` });
        if (!hasMax || Math.round(maxNum) > 24) {
          opts.push({ value: '__manual__', label: '手動輸入…' });
        }
        return opts;
      },
      onManualPrompt: () => {
        const maxRaw = $('ldRepeatMaxCount').value.trim();
        const maxNum = maxRaw ? Number(maxRaw) : NaN;
        const hasMax = Number.isFinite(maxNum) && maxNum >= 1;
        const cur = $('ldRepeatCurrentIndex').value.trim();
        const raw = window.prompt(
          hasMax ? `請輸入目前第幾期（1～${Math.round(maxNum)}）：` : '請輸入目前第幾期（1～999，留空為不計期數）：',
          cur
        );
        if (raw === null) return;
        const t = raw.trim();
        if (!t) {
          $('ldRepeatCurrentIndex').value = hasMax ? '1' : '';
        } else {
          const limit = hasMax ? Math.min(999, Math.round(maxNum)) : 999;
          const n = Math.max(1, Math.min(limit, Math.round(Number(t))));
          if (Number.isFinite(n)) $('ldRepeatCurrentIndex').value = String(n);
        }
        syncInstallmentTriggers();
      }
    });
    wireEstStyleTouchTrigger({
      trigEl: $('ldRemindTrigger'),
      inputEl: $('ldRemindDays'),
      getOptions: () => [
        { value: '', label: '不提示' },
        { value: '0', label: '當天' },
        { value: '1', label: '前一天' },
        { value: '2', label: '前二天' },
        { value: '3', label: '前三天' },
        { value: '4', label: '前四天' },
        { value: '5', label: '前五天' },
        { value: '6', label: '前六天' },
        { value: '7', label: '前七天' },
        { value: '14', label: '前 14 天' },
        { value: '30', label: '前 30 天' },
        { value: '__manual__', label: '手動輸入…' }
      ],
      onManualPrompt: () => {
        const cur = $('ldRemindDays').value.trim();
        const raw = window.prompt('請輸入提前提醒天數（0 為當天，1～365 為前 N 天，留空為不提示）：', cur);
        if (raw === null) return;
        const t = raw.trim();
        if (!t) {
          $('ldRemindDays').value = '';
        } else {
          const n = Math.max(0, Math.min(365, Math.round(Number(t))));
          if (Number.isFinite(n)) $('ldRemindDays').value = String(n);
        }
        syncInstallmentTriggers();
      }
    });

    // Horizontal swipe on ledger list to switch prev/next range
    wireListSwipeNav();
    // Pull down to dismiss drawer on mobile
    wireDrawerSwipeDismiss();

    // Category chips toggle, manage link & calculator keypad events
    $('btnToggleLdCat')?.addEventListener('click', () => {
      state.drawerCatExpanded = !state.drawerCatExpanded;
      if (state.drawerCatExpanded) closeCalcKeypad();
      syncDrawerCatCollapseUI();
    });
    $('btnLdManageCats')?.addEventListener('click', () => {
      closeCalcKeypad();
      openCategoryModal(state.drawerType);
    });
    const ldRefEl = $('ldRefCode');
    ldRefEl?.addEventListener('input', () => {
      clearTimeout(ldRefBlurTimer);
      renderDrawerTagSuggestions();
    });
    ldRefEl?.addEventListener('focus', () => {
      clearTimeout(ldRefBlurTimer);
      renderDrawerTagSuggestions();
    });
    ldRefEl?.addEventListener('blur', () => {
      clearTimeout(ldRefBlurTimer);
      ldRefBlurTimer = setTimeout(() => renderDrawerTagSuggestions(), 120);
    });
    $('ldTagSuggestRow')?.addEventListener('mousedown', (e) => {
      if (e.target.closest('[data-insert-tag]')) e.preventDefault();
    });

    const ldAmtEl = $('ldAmount');
    ldAmtEl.addEventListener('click', (e) => {
      if (isMobileViewport()) {
        e.preventDefault();
        ldAmtEl.blur();
        openCalcKeypad();
      }
    });
    ldAmtEl.addEventListener('focus', () => {
      if (isMobileViewport()) {
        ldAmtEl.blur();
        openCalcKeypad();
      }
    });
    ldAmtEl.addEventListener('input', () => {
      syncCalcDisplay();
    });
    ldAmtEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && hasCalcOperator(ldAmtEl.value)) {
        e.preventDefault();
        const res = evaluateCalcExpression(ldAmtEl.value);
        if (!res.ok) {
          showToast(res.error || '金額算式格式不正確');
          return;
        }
        ldAmtEl.value = res.formatted;
        syncCalcDisplay();
      }
    });
    ldAmtEl.addEventListener('blur', () => {
      if (!state.calcOpen && hasCalcOperator(ldAmtEl.value)) {
        const res = evaluateCalcExpression(ldAmtEl.value);
        if (res.ok) {
          ldAmtEl.value = res.formatted;
          syncCalcDisplay();
        }
      }
    });

    $('btnLdCalcToggle')?.addEventListener('mousedown', (e) => e.preventDefault());
    $('btnLdCalcToggle')?.addEventListener('click', () => {
      if (state.calcOpen) closeCalcKeypad();
      else openCalcKeypad();
    });
    $('btnLdCalcClose')?.addEventListener('mousedown', (e) => e.preventDefault());
    $('btnLdCalcClose')?.addEventListener('click', closeCalcKeypad);
    $('ledgerCalcKeypad')?.querySelectorAll('[data-calc-key]').forEach((btn) => {
      const release = () => {
        btn.classList.remove('is-pressed');
        clearCalcBsRepeat();
      };
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        btn.classList.add('is-pressed');
        const key = btn.dataset.calcKey;
        handleCalcKey(key);
        if (key === 'BS') {
          clearCalcBsRepeat();
          calcBsDelayTimer = setTimeout(() => {
            calcBsRepeatTimer = setInterval(() => handleCalcKey('BS'), 75);
          }, 350);
        }
      });
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('pointerleave', release);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
    });

    // Close calc keypad when interacting with other drawer fields
    ['ldCurrency', 'ldCurrencyCustom', 'ldRepeatRule', 'ldRepeatInterval', 'ldRefCode', 'ldNotes'].forEach((fid) => {
      $(fid)?.addEventListener('focus', closeCalcKeypad);
    });
    ['ldCurrencyCustom', 'ldRepeatInterval', 'ldRefCode', 'ldNotes'].forEach((fid) => {
      $(fid)?.addEventListener('blur', resetMobileViewportScrollSoon);
    });
    ['btnLdDateTrigger', 'ldRepeatMaxTrigger', 'ldRepeatCurTrigger', 'ldRemindTrigger'].forEach((bid) => {
      $(bid)?.addEventListener('click', closeCalcKeypad);
    });

    $('btnLdToggleNotesMode').addEventListener('click', () => {
      closeCalcKeypad();
      const ta = $('ldNotes');
      if (!state.drawerNotesReadonly && (!ta || !ta.value.trim())) {
        showToast('備註目前為空', { duration: 2000 });
        return;
      }
      state.drawerNotesReadonly = !state.drawerNotesReadonly;
      syncDrawerNotesMode({ deferHideIfFocused: true });
      if (!state.drawerNotesReadonly) {
        ta?.focus();
      }
    });
    $('btnLdCopyNotes').addEventListener('click', async () => {
      const txt = $('ldNotes').value || '';
      if (!txt) {
        showToast('備註目前為空');
        return;
      }
      try {
        await navigator.clipboard.writeText(txt);
        showToast('已複製備註內容 ✓');
      } catch (_) {
        showToast('無法存取剪貼簿');
      }
    });
    $('btnLdClearNotes').addEventListener('click', async () => {
      if (state.drawerNotesReadonly || !$('ldNotes').value) return;
      blurActiveInside($('ledgerDetailDrawer'));
      const ok = typeof confirmAction === 'function'
        ? await confirmAction({
            message: '是否清空備註？',
            backLabel: '取消',
            okLabel: '確認',
            okClass: 'primary'
          })
        : window.confirm('是否清空備註？');
      if (!ok) return;
      $('ldNotes').value = '';
      syncDrawerNotesMode();
      showToast('已清空備註');
    });

    $('ledgerDetailForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (drawerActionBusy) return;
      const rawAmt = $('ldAmount').value.trim();
      if (!rawAmt) {
        showToast('請輸入金額');
        if (isMobileViewport()) openCalcKeypad();
        else $('ldAmount')?.focus();
        return;
      }
      const evalRes = evaluateCalcExpression(rawAmt);
      if (!evalRes.ok) {
        showToast(evalRes.error || '請輸入正確的金額');
        if (isMobileViewport()) openCalcKeypad();
        else $('ldAmount')?.focus();
        return;
      }
      if (!(evalRes.value > 0)) {
        showToast('請輸入大於 0 的金額');
        if (isMobileViewport()) openCalcKeypad();
        else $('ldAmount')?.focus();
        return;
      }
      $('ldAmount').value = evalRes.formatted;
      closeCalcKeypad();
      blurActiveInside($('ledgerDetailDrawer'));

      const curSel = $('ldCurrency').value;
      const currency = curSel === '__custom__' ? $('ldCurrencyCustom').value.trim() : curSel;
      const repeatRule = $('ldRepeatRule').value;
      const payload = {
        entryType: state.drawerType,
        status: state.drawerStatus,
        amount: evalRes.value,
        currency: currency || getDefaultCurrency(),
        entryDate: $('ldDate').value || getTodayStr(),
        categoryId: state.drawerCategoryId != null ? Number(state.drawerCategoryId) : null,
        refCode: $('ldRefCode').value.trim() || null,
        notes: $('ldNotes').value,
        repeatRule,
        repeatInterval: repeatRule === 'custom_days' ? Number($('ldRepeatInterval').value || 30) : 1,
        repeatMaxCount: repeatRule !== 'none' && $('ldRepeatMaxCount').value ? Number($('ldRepeatMaxCount').value) : null,
        repeatCurrentIndex: repeatRule !== 'none' && $('ldRepeatCurrentIndex').value ? Number($('ldRepeatCurrentIndex').value) : null,
        remindDaysBefore: state.drawerStatus === 'planned' && $('ldRemindDays').value !== '' ? Number($('ldRemindDays').value) : null
      };

      drawerActionBusy = true;
      try {
        if (state.editingId) {
          const saved = await db.updateLedgerEntry({ id: state.editingId, ...payload });
          if (saved && saved._spawnedNextEntry) {
            const ne = saved._spawnedNextEntry;
            const idxText = ne.repeatMaxCount
              ? `（第 ${ne.repeatCurrentIndex}/${ne.repeatMaxCount} 期）`
              : (ne.repeatCurrentIndex != null ? `（第 ${ne.repeatCurrentIndex} 期）` : '');
            showToast(`已轉為已實收支 ✓ 並自動產生下一期 ${ne.entryDate}${idxText}`, { duration: 3500 });
          } else {
            showToast('已更新收支紀錄 ✓');
          }
        } else {
          await db.createLedgerEntry(payload);
          showToast('已新增收支紀錄 ✓');
        }
        closeDrawer();
        await refresh();
      } catch (err) {
        showToast(err.message || '儲存失敗');
      } finally {
        drawerActionBusy = false;
      }
    });

    $('btnLdCopy').addEventListener('click', () => {
      state.editingId = null;
      $('ledgerDrawerTitle').textContent = '另存新收支';
      $('ldDate').value = getTodayStr();
      syncDrawerDateDisplay();
      $('btnLdSave').textContent = '新增收支';
      $('btnLdCopy').classList.add('hidden');
      $('btnLdDelete').classList.add('hidden');
      $('btnLdMarkPaid').classList.add('hidden');
      showToast('已切換為另存草稿，可修改後儲存');
    });

    $('btnLdDelete').addEventListener('click', async () => {
      if (!state.editingId || drawerActionBusy) return;
      const delId = state.editingId;
      blurActiveInside($('ledgerDetailDrawer'));
      const ok = typeof confirmAction === 'function'
        ? await confirmAction({
            message: '確定要刪除此筆收支紀錄嗎？刪除後將無法復原。',
            backLabel: '取消',
            okLabel: '確認刪除',
            okClass: 'danger'
          })
        : window.confirm('確定要刪除此筆收支紀錄嗎？');
      if (!ok || state.editingId !== delId || drawerActionBusy) return;
      drawerActionBusy = true;
      try {
        await db.deleteLedgerEntry(delId);
        closeDrawer();
        showToast('已刪除收支紀錄');
        await refresh();
      } catch (err) {
        showToast(err.message || '刪除失敗');
      } finally {
        drawerActionBusy = false;
      }
    });

    $('btnLdMarkPaid').addEventListener('click', async () => {
      if (!state.editingId) return;
      const done = await handleMarkPaid(state.editingId);
      if (done) closeDrawer();
    });

    // Mobile Filter Sheet
    $('btnCloseLedgerFilterSheet').addEventListener('click', closeFilterSheet);
    $('ledgerFilterSheetBackdrop').addEventListener('click', closeFilterSheet);
    let lmSearchBlurTimer = null;
    const lmSearchEl = $('lmSearchInput');
    lmSearchEl.addEventListener('input', (e) => {
      clearTimeout(lmSearchBlurTimer);
      state.search = e.target.value;
      $('btnClearLmSearch').classList.toggle('hidden', !state.search.trim());
      syncFilterSheetUI();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => refresh(), 160);
    });
    lmSearchEl.addEventListener('focus', () => {
      clearTimeout(lmSearchBlurTimer);
      syncFilterSheetUI();
    });
    lmSearchEl.addEventListener('blur', () => {
      clearTimeout(lmSearchBlurTimer);
      lmSearchBlurTimer = setTimeout(() => syncFilterSheetUI(), 120);
    });
    $('lmTagChips')?.addEventListener('mousedown', (e) => {
      if (e.target.closest('[data-lm-tag]')) e.preventDefault();
    });
    $('btnClearLmSearch').addEventListener('click', () => {
      state.search = '';
      $('lmSearchInput').value = '';
      $('btnClearLmSearch').classList.add('hidden');
      syncFilterSheetUI();
      refresh();
    });
    mountEl.querySelectorAll('[data-lmsearch-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.searchMode = btn.dataset.lmsearchMode;
        syncFilterSheetUI();
        refresh();
      });
    });
    $('btnToggleLmTypeStatus').addEventListener('click', () => {
      state.typeStatusExpanded = !state.typeStatusExpanded;
      syncFilterSheetUI();
    });
    $('btnToggleLmCurrency').addEventListener('click', () => {
      state.currencyExpanded = !state.currencyExpanded;
      syncFilterSheetUI();
    });
    mountEl.querySelectorAll('[data-lm-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.lmType;
        if (state.entryTypes.includes(val)) {
          state.entryTypes = state.entryTypes.filter((x) => x !== val);
        } else {
          state.entryTypes = [...state.entryTypes, val];
        }
        syncFilterSheetUI();
        refresh();
      });
    });
    mountEl.querySelectorAll('[data-lm-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.lmStatus;
        if (state.statuses.includes(val)) {
          state.statuses = state.statuses.filter((x) => x !== val);
        } else {
          state.statuses = [...state.statuses, val];
        }
        syncFilterSheetUI();
        refresh();
      });
    });
    $('btnLmManageCats').addEventListener('click', () => {
      closeFilterSheet();
      openCategoryModal(state.entryTypes.length === 1 && state.entryTypes[0] === 'income' ? 'income' : 'expense');
    });
    $('btnLmClearAll').addEventListener('click', () => {
      clearAllFilters();
      $('lmSearchInput').value = '';
      $('btnClearLmSearch').classList.add('hidden');
      syncFilterSheetUI();
    });
    $('btnToggleLmDateRange')?.addEventListener('click', () => {
      state.dateRangeExpanded = !state.dateRangeExpanded;
      if (state.dateRangeExpanded) {
        mobileLedgerDatePicker?.syncFromState({ resetView: true });
      }
      syncDateRangeUI();
    });

    const dtLdBtn = $('btnDesktopLedgerDateRange');
    const dtLdPop = $('desktopLedgerDateRangePop');
    const closeDesktopLdDrPop = () => {
      dtLdPop?.classList.add('hidden');
      dtLdBtn?.setAttribute('aria-expanded', 'false');
      desktopLedgerDatePicker?.resetPicking();
    };
    const applyLedgerDatePickerChange = (next) => {
      state.range = next.range;
      state.anchorDate = next.anchorDate || getTodayStr();
      state.dateFrom = next.dateFrom || null;
      state.dateTo = next.dateTo || null;
      syncDateRangeUI();
      refresh();
    };
    const getLedgerDatePickerState = () => ({
      range: state.range,
      anchorDate: state.anchorDate || getTodayStr(),
      dateFrom: state.dateFrom,
      dateTo: state.dateTo
    });

    desktopLedgerDatePicker = createDateRangePicker({
      containerEl: dtLdPop,
      theme: 'ledger',
      mode: 'popover',
      getTodayStr,
      getState: getLedgerDatePickerState,
      onChange: applyLedgerDatePickerChange,
      onRequestClose: closeDesktopLdDrPop
    });

    mobileLedgerDatePicker = createDateRangePicker({
      containerEl: $('lmDateRangeBody'),
      theme: 'ledger',
      mode: 'inline',
      getTodayStr,
      getState: getLedgerDatePickerState,
      onChange: applyLedgerDatePickerChange
    });

    dtLdBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target.closest('#btnClearDesktopLedgerDateRange')) return;
      const isHidden = dtLdPop?.classList.contains('hidden');
      if (isHidden) {
        desktopLedgerDatePicker?.syncFromState({ resetView: true });
        dtLdPop.classList.remove('hidden');
        dtLdBtn.setAttribute('aria-expanded', 'true');
      } else {
        closeDesktopLdDrPop();
      }
    });
    dtLdPop?.addEventListener('click', (e) => e.stopPropagation());
    $('btnClearDesktopLedgerDateRange')?.addEventListener('click', (e) => {
      e.stopPropagation();
      clearDateRange();
    });
    document.addEventListener('click', (e) => {
      const pop = $('desktopLedgerDateRangePop');
      const trig = $('btnDesktopLedgerDateRange');
      if (
        pop && !pop.classList.contains('hidden') &&
        !e.target.closest('#desktopLedgerDateRangeWrap')
      ) {
        closeDesktopLdDrPop();
        trig?.setAttribute('aria-expanded', 'false');
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeDesktopLdDrPop();
      }
    });
    $('btnLmApply').addEventListener('click', () => {
      state.search = $('lmSearchInput').value;
      closeFilterSheet();
      refresh();
    });

    // Category Modal (draft + cross-tab snapshot + Cancel/Save double confirm)
    const catCloseBtn = $('btnCloseLedgerCatModal');
    catCloseBtn.addEventListener('mousedown', (e) => e.preventDefault());
    catCloseBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      requestCloseCategoryModal();
    });

    const catCancelBtn = $('btnCancelLedgerCategories');
    catCancelBtn.addEventListener('mousedown', (e) => e.preventDefault());
    catCancelBtn.addEventListener('click', (e) => {
      e.preventDefault();
      requestCloseCategoryModal();
    });

    const catSaveBtn = $('btnSaveLedgerCategories');
    catSaveBtn.addEventListener('mousedown', (e) => e.preventDefault());
    catSaveBtn.addEventListener('click', handleSaveLedgerCategories);

    $('ledgerCatModalBackdrop').addEventListener('click', (e) => {
      if (e.target === $('ledgerCatModalBackdrop')) requestCloseCategoryModal();
    });

    $('ledgerCatModalBackdrop').querySelectorAll('[data-lcat-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.catModalKind === btn.dataset.lcatKind) return;
        state.catModalKind = btn.dataset.lcatKind === 'income' ? 'income' : 'expense';
        setLedgerNewColorBtn('#6685b2');
        const newParentEl = $('lCatNewParent');
        if (newParentEl) newParentEl.value = '';
        renderCategoryModalBody();
      });
    });

    const handleAddLedgerCategory = () => {
      const nameInput = $('lCatNewName');
      const name = nameInput.value.trim();
      const color = normalizeHexColor($('lCatNewColor')?.dataset.color, '#6685b2');
      const parentSyncId = $('lCatNewParent').value || null;
      if (!name) {
        showToast('請輸入分類名稱');
        nameInput.focus();
        return;
      }
      const sameGroup = catDraft.filter(
        (c) => c.kind === state.catModalKind && (c.parentSyncId || null) === parentSyncId
      );
      if (sameGroup.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) {
        showToast('同層已有相同名稱的帳本分類');
        nameInput.focus();
        return;
      }
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      resetMobileViewportScrollSoon();

      const seqNum = Math.abs(catTempIdSeq);
      const tmpSyncId = `tmp_lcat_${Date.now()}_${seqNum}`;
      const newId = catTempIdSeq--;
      const maxOrder = sameGroup.reduce((m, c) => Math.max(m, Number(c.sortOrder) || 0), 0);
      catDraft.push({
        id: newId,
        syncId: tmpSyncId,
        name: name.slice(0, 100),
        kind: state.catModalKind,
        color,
        isHidden: false,
        parentSyncId,
        sortOrder: maxOrder + 10
      });
      nameInput.value = '';
      renderCategoryModalBody();
      const addedKey = `tmp:${tmpSyncId}`;
      const addedRow = Array.from($('lCatList')?.querySelectorAll('.cat-manage-row') || [])
        .find((r) => r.dataset.catKey === addedKey);
      if (addedRow) addedRow.scrollIntoView({ block: 'nearest' });
      showToast('已加入清單（請點「存檔」生效）');
    };

    const addCatBtn = $('btnAddLedgerCatSubmit');
    addCatBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
    });
    addCatBtn.addEventListener('click', handleAddLedgerCategory);
    $('lCatAddForm').addEventListener('submit', (e) => {
      e.preventDefault();
      handleAddLedgerCategory();
    });
    $('lCatNewName')?.addEventListener('blur', resetMobileViewportScrollSoon);
    $('lCatNewParent')?.addEventListener('change', resetMobileViewportScrollSoon);
    $('lCatNewParent')?.addEventListener('blur', resetMobileViewportScrollSoon);
    $('lCatNewColor')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      openColorPickerPopover({
        anchorEl: btn,
        value: btn.dataset.color || '#6685b2',
        theme: 'ledger',
        onSelect: (hex) => {
          setLedgerNewColorBtn(hex);
        }
      });
    });
  }

  function clearAllFilters() {
    state.entryTypes = [];
    state.statuses = [];
    state.currency = 'all';
    state.dateFrom = null;
    state.dateTo = null;
    state.categoryIds = [];
    state.tags = [];
    state.search = '';
    state.searchMode = 'or';
    syncDateRangeUI();
    refresh();
  }

  async function reloadCategories() {
    state.categories = await db.listLedgerCategories();
  }

  function syncQuickAddControls() {
    mountEl.querySelectorAll('[data-qa-type]').forEach((b) => {
      b.classList.toggle('active', b.dataset.qaType === state.qaType);
    });
    mountEl.querySelectorAll('[data-qa-status]').forEach((b) => {
      b.classList.toggle('active', b.dataset.qaStatus === state.qaStatus);
    });
    const catEl = $('qaLedgerCategory');
    if (catEl) {
      const prev = catEl.value;
      catEl.innerHTML = buildCategoryOptionsHtml(state.qaType, prev);
    }
    const curEl = $('qaLedgerCurrency');
    if (curEl) {
      const prev = curEl.value || getDefaultCurrency();
      const { html } = buildCurrencyOptionsHtml(prev === '__custom__' ? getDefaultCurrency() : prev, false);
      curEl.innerHTML = html;
    }
    const dateEl = $('qaLedgerDate');
    if (dateEl && !dateEl.value) {
      dateEl.value = getTodayStr();
    }
  }

  function syncDrawerTypeUI(selectedCatId = undefined) {
    mountEl.querySelectorAll('[data-ld-type]').forEach((b) => {
      b.classList.toggle('active', b.dataset.ldType === state.drawerType);
    });
    if (selectedCatId !== undefined) {
      state.drawerCategoryId = (selectedCatId === null || selectedCatId === '') ? null : Number(selectedCatId);
    }
    // Reset category if current category belongs to the other kind
    if (state.drawerCategoryId != null) {
      const curCat = state.categories.find((c) => c.id === state.drawerCategoryId);
      if (!curCat || curCat.kind !== state.drawerType) {
        state.drawerCategoryId = null;
      }
    }
    renderLedgerCategoryChips();
  }

  function syncDrawerStatusUI() {
    mountEl.querySelectorAll('[data-ld-status]').forEach((b) => {
      b.classList.toggle('active', b.dataset.ldStatus === state.drawerStatus);
    });
  }

  function getOrderedKindCategories(kind) {
    const cats = state.categories.filter((c) => c.kind === kind);
    const parents = cats.filter((c) => !c.parentSyncId);
    const parentSyncSet = new Set(parents.map((p) => p.syncId));
    const childrenByParent = new Map();
    for (const c of cats) {
      if (c.parentSyncId && parentSyncSet.has(c.parentSyncId)) {
        if (!childrenByParent.has(c.parentSyncId)) childrenByParent.set(c.parentSyncId, []);
        childrenByParent.get(c.parentSyncId).push(c);
      }
    }
    const ordered = [];
    for (const p of parents) {
      const kids = childrenByParent.get(p.syncId) || [];
      ordered.push({ cat: p, isChild: false, parent: null, hasChildren: kids.length > 0 });
      for (const k of kids) {
        ordered.push({ cat: k, isChild: true, parent: p, hasChildren: false });
      }
    }
    for (const c of cats) {
      if (c.parentSyncId && !parentSyncSet.has(c.parentSyncId)) {
        ordered.push({ cat: c, isChild: false, parent: null, hasChildren: false });
      }
    }
    return ordered;
  }

  function isMobileViewport() {
    return window.matchMedia && window.matchMedia('(max-width: 900px)').matches;
  }

  function syncAmountInputMode() {
    const amtEl = $('ldAmount');
    if (!amtEl) return;
    const mobile = isMobileViewport();
    amtEl.readOnly = mobile;
    amtEl.inputMode = mobile ? 'none' : 'decimal';
  }

  function syncCalcDisplay() {
    const raw = $('ldAmount')?.value || '';
    const hasOp = hasCalcOperator(raw);
    const exprEl = $('ldCalcExprPreview');
    const previewEl = $('ldCalcResultPreview');
    const actionBtn = $('btnLdCalcAction');

    if (exprEl) {
      exprEl.textContent = raw.trim() ? formatPrettyExpr(raw) : '0';
    }
    if (previewEl) {
      if (hasOp) {
        const res = evaluateCalcExpression(raw, { allowTrailingOp: true });
        if (res.ok) {
          previewEl.textContent = `= ${res.formatted}`;
          previewEl.classList.remove('is-error');
        } else {
          previewEl.textContent = res.error || '錯誤';
          previewEl.classList.add('is-error');
        }
      } else {
        previewEl.textContent = '';
        previewEl.classList.remove('is-error');
      }
    }
    if (actionBtn) {
      actionBtn.textContent = hasOp ? '=' : '完成';
      actionBtn.classList.toggle('is-eval', hasOp);
    }
  }

  function openCalcKeypad() {
    const keypad = $('ledgerCalcKeypad');
    if (!keypad) return;
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    closeLedgerDatePopover();
    state.calcOpen = true;
    keypad.classList.remove('hidden');
    $('ledgerDetailDrawer')?.classList.add('calc-open');
    $('ldUnifiedAmountBox')?.classList.add('calc-focused');
    syncCalcDisplay();
    setTimeout(() => {
      $('ldUnifiedAmountBox')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  }

  function clearCalcBsRepeat() {
    if (calcBsDelayTimer) {
      clearTimeout(calcBsDelayTimer);
      calcBsDelayTimer = null;
    }
    if (calcBsRepeatTimer) {
      clearInterval(calcBsRepeatTimer);
      calcBsRepeatTimer = null;
    }
  }

  function closeCalcKeypad() {
    clearCalcBsRepeat();
    state.calcOpen = false;
    $('ledgerCalcKeypad')?.classList.add('hidden');
    $('ledgerDetailDrawer')?.classList.remove('calc-open');
    $('ldUnifiedAmountBox')?.classList.remove('calc-focused');
  }

  function handleCalcKey(key) {
    const amtEl = $('ldAmount');
    if (!amtEl) return;
    let cur = normalizeCalcInput(amtEl.value).replace(/[*/]/g, (m) => (m === '*' ? '×' : '÷'));

    if (key === 'C') {
      amtEl.value = '';
      syncCalcDisplay();
      return;
    }
    if (key === 'BS') {
      amtEl.value = cur.slice(0, -1);
      syncCalcDisplay();
      return;
    }
    if (key === 'ACTION') {
      if (hasCalcOperator(cur)) {
        const res = evaluateCalcExpression(cur, { allowTrailingOp: true });
        if (!res.ok) {
          showToast(res.error || '金額算式格式不正確');
          return;
        }
        amtEl.value = res.formatted;
        syncCalcDisplay();
      } else {
        if (cur.trim()) {
          const res = evaluateCalcExpression(cur, { allowTrailingOp: true });
          if (res.ok) amtEl.value = res.formatted;
        }
        closeCalcKeypad();
      }
      return;
    }

    if (key === '+' || key === '-' || key === '*' || key === '/') {
      const dispOp = key === '*' ? '×' : (key === '/' ? '÷' : key);
      if (!cur) return;
      if (/[+\-×÷]$/.test(cur)) {
        cur = cur.slice(0, -1) + dispOp;
      } else if (cur.endsWith('.')) {
        cur = cur.slice(0, -1) + dispOp;
      } else {
        cur += dispOp;
      }
      amtEl.value = cur;
      syncCalcDisplay();
      return;
    }

    const segments = cur.split(/[+\-×÷]/);
    const lastSeg = segments[segments.length - 1] || '';

    if (key === '.') {
      if (lastSeg.includes('.')) return;
      cur += lastSeg === '' ? '0.' : '.';
      amtEl.value = cur;
      syncCalcDisplay();
      return;
    }

    if (key === '00') {
      if (lastSeg === '') {
        cur += '0';
      } else if (lastSeg !== '0') {
        cur += '00';
      }
      amtEl.value = cur;
      syncCalcDisplay();
      return;
    }

    if (/^[0-9]$/.test(key)) {
      if (lastSeg === '0') {
        cur = cur.slice(0, -1) + key;
      } else {
        cur += key;
      }
      amtEl.value = cur;
      syncCalcDisplay();
    }
  }

  function syncDrawerCatCollapseUI() {
    const sec = $('ldCatSection');
    const body = $('ldCatBody');
    const btn = $('btnToggleLdCat');
    const summaryEl = $('ldCatSummary');
    if (sec) sec.classList.toggle('is-open', state.drawerCatExpanded);
    if (body) body.classList.toggle('hidden', !state.drawerCatExpanded);
    if (btn) btn.setAttribute('aria-expanded', state.drawerCatExpanded ? 'true' : 'false');
    if (summaryEl) {
      const hasCat = state.drawerCategoryId != null && state.categories.some((c) => c.id === state.drawerCategoryId);
      if (hasCat) {
        const disp = getCategoryDisplay(state.drawerCategoryId);
        summaryEl.innerHTML = `<span class="color-dot" style="background:${escapeHtml(disp.color)}"></span><span class="ld-cat-summary-text">${escapeHtml(disp.fullName)}</span>`;
        summaryEl.classList.add('has-value');
      } else {
        summaryEl.textContent = '未分類';
        summaryEl.classList.remove('has-value');
      }
    }
  }

  function renderLedgerCategoryChips() {
    const containerEl = $('ldCatChips');
    if (!containerEl) return;
    const kind = state.drawerType;
    const selectedId = state.drawerCategoryId;
    const ordered = getOrderedKindCategories(kind).filter(
      (item) => (!item.cat.isHidden && !(item.parent && item.parent.isHidden)) || item.cat.id === selectedId
    );

    if (!ordered.length) {
      containerEl.innerHTML = `<div style="color:#646e82;font-size:12.5px;">尚無${kind === 'income' ? '收入' : '支出'}分類，可點下方「+ 管理分類」新增</div>`;
      syncDrawerCatCollapseUI();
      return;
    }

    containerEl.innerHTML = ordered.map((item) => {
      const c = item.cat;
      const isSel = selectedId === c.id;
      const childClass = item.isChild ? ' chip-child' : (item.hasChildren ? ' chip-parent' : '');
      const prefix = item.isChild ? '<span class="chip-child-arrow">↳</span>' : '';
      return `
        <button type="button" class="chip${childClass}${isSel ? ' active' : ''}" data-ld-cat="${c.id}">
          ${prefix}<span class="color-dot" style="background:${escapeHtml(c.color || '#4a89dc')}"></span>
          ${escapeHtml(c.name)}
        </button>
      `;
    }).join('');

    containerEl.querySelectorAll('[data-ld-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = Number(btn.dataset.ldCat);
        if (state.drawerCategoryId === cid) {
          state.drawerCategoryId = null;
          state.drawerCatExpanded = false;
          renderLedgerCategoryChips();
          return;
        }
        state.drawerCategoryId = cid;
        state.drawerCatExpanded = false;
        renderLedgerCategoryChips();
        if (!state.editingId && !$('ldAmount')?.value.trim()) {
          if (isMobileViewport()) {
            openCalcKeypad();
          } else {
            $('ldAmount')?.focus();
          }
        }
      });
    });

    syncDrawerCatCollapseUI();
  }

  function formatRemindDaysLabel(rawVal) {
    const s = String(rawVal ?? '').trim();
    if (!s) return '不提示';
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0) return '不提示';
    const d = Math.round(n);
    const fixed = {
      0: '當天',
      1: '前一天',
      2: '前二天',
      3: '前三天',
      4: '前四天',
      5: '前五天',
      6: '前六天',
      7: '前七天'
    };
    return fixed[d] || `前 ${d} 天`;
  }

  function syncInstallmentTriggers() {
    const maxInput = $('ldRepeatMaxCount');
    const maxText = $('ldRepeatMaxTriggerText');
    if (maxInput && maxText) {
      const rawMax = maxInput.value.trim();
      maxText.textContent = rawMax ? `${rawMax} 期` : '無';
    }
    const curInput = $('ldRepeatCurrentIndex');
    const curText = $('ldRepeatCurTriggerText');
    if (curInput && curText) {
      const rawCur = curInput.value.trim();
      curText.textContent = rawCur ? `第 ${rawCur} 期` : '無';
    }
    const remInput = $('ldRemindDays');
    const remText = $('ldRemindTriggerText');
    if (remInput && remText) {
      remText.textContent = formatRemindDaysLabel(remInput.value);
    }
  }

  function syncDrawerRepeatUI() {
    const rule = $('ldRepeatRule').value;
    const isRepeat = rule !== 'none';
    const isPlanned = state.drawerStatus === 'planned';
    $('ldRepeatIntervalWrap').classList.toggle('hidden', rule !== 'custom_days');
    $('ldInstallmentRow').classList.toggle('hidden', !isRepeat);
    $('ldRemindWrap').classList.toggle('hidden', !isPlanned);
  }

  let isEntryDragging = false;
  let suppressNextRowClick = false;

  function wireEstStyleTouchTrigger({ trigEl, inputEl, getOptions, onManualPrompt }) {
    if (!trigEl || !inputEl) return;
    const popEl = $('ledgerNumTouchPopover');
    if (!popEl) return;

    let lpTimer = null;
    let isLongPressDragging = false;
    let suppressNextClick = false;
    let startX = 0;
    let startY = 0;
    let currentHoverVal = null;

    const closePop = () => {
      popEl.classList.add('hidden');
      popEl.classList.remove('anchored-fixed', 'drag-mode', 'open-up');
      popEl.style.top = '';
      popEl.style.left = '';
      popEl.style.width = '';
      popEl.innerHTML = '';
      trigEl.setAttribute('aria-expanded', 'false');
    };

    const commitVal = (val) => {
      closePop();
      if (val === '__manual__' && typeof onManualPrompt === 'function') {
        onManualPrompt();
        return;
      }
      inputEl.value = val;
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
      syncInstallmentTriggers();
    };

    const openPop = (isDragMode = false) => {
      const opts = getOptions();
      const curVal = String(inputEl.value ?? '').trim();
      currentHoverVal = curVal;
      popEl.innerHTML = opts.map((o) => {
        const isSel = o.value === curVal;
        const isHov = isDragMode && isSel;
        return `<button type="button" class="est-touch-opt${isSel ? ' selected' : ''}${isHov ? ' hover-active' : ''}" role="option" aria-selected="${isSel ? 'true' : 'false'}" data-est-val="${escapeHtml(o.value)}">${escapeHtml(o.label)}</button>`;
      }).join('');

      popEl.classList.remove('hidden', 'open-up');
      popEl.classList.toggle('drag-mode', Boolean(isDragMode));
      popEl.classList.add('anchored-fixed');
      trigEl.setAttribute('aria-expanded', 'true');

      const trigRect = trigEl.getBoundingClientRect();
      const popW = Math.max(120, Math.round(trigRect.width));
      popEl.style.width = `${popW}px`;
      popEl.style.left = `${Math.max(8, Math.min(window.innerWidth - popW - 8, Math.round(trigRect.left)))}px`;

      const selOpt = popEl.querySelector('.est-touch-opt.selected');
      const popH = Math.min(248, popEl.scrollHeight || 220);
      const margin = 12;

      if (isDragMode && selOpt) {
        const targetScroll = Math.max(0, selOpt.offsetTop - (popH - selOpt.offsetHeight) / 2);
        popEl.scrollTop = targetScroll;
        const optCenterInPop = (selOpt.offsetTop - popEl.scrollTop) + selOpt.offsetHeight / 2;
        const trigCenterY = trigRect.top + trigRect.height / 2;
        let desiredTop = trigCenterY - optCenterInPop;
        desiredTop = Math.max(margin, Math.min(window.innerHeight - popH - margin, desiredTop));
        popEl.style.top = `${Math.round(desiredTop)}px`;
      } else {
        const spaceBelow = window.innerHeight - trigRect.bottom - 16;
        let desiredTop = trigRect.bottom + 4;
        if (spaceBelow < popH && trigRect.top - 16 > spaceBelow) {
          desiredTop = Math.max(margin, trigRect.top - popH - 4);
        }
        popEl.style.top = `${Math.round(desiredTop)}px`;
        if (selOpt) selOpt.scrollIntoView({ block: 'nearest' });
      }

      if (!isDragMode) {
        popEl.querySelectorAll('.est-touch-opt').forEach((btn) => {
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            commitVal(btn.dataset.estVal ?? '');
          });
        });
      }
    };

    const highlightAtPoint = (clientX, clientY) => {
      const el = document.elementFromPoint(clientX, clientY);
      const opt = el ? el.closest('.est-touch-opt') : null;
      if (!opt || !popEl.contains(opt)) return;
      const nextVal = opt.dataset.estVal ?? '';
      if (nextVal !== currentHoverVal) {
        currentHoverVal = nextVal;
        popEl.querySelectorAll('.est-touch-opt').forEach((n) => n.classList.toggle('hover-active', n === opt));
      }
    };

    trigEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (suppressNextClick) {
        suppressNextClick = false;
        return;
      }
      const isHidden = popEl.classList.contains('hidden');
      closePop();
      if (isHidden) openPop(false);
    });

    trigEl.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      isLongPressDragging = false;
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => {
        isLongPressDragging = true;
        suppressNextClick = true;
        openPop(true);
        if (navigator.vibrate) {
          try { navigator.vibrate(14); } catch (_) {}
        }
      }, 220);
    }, { passive: true });

    trigEl.addEventListener('touchmove', (e) => {
      if (!e.touches.length) return;
      const t = e.touches[0];
      if (!isLongPressDragging) {
        if (Math.hypot(t.clientX - startX, t.clientY - startY) > 10) {
          clearTimeout(lpTimer);
        }
        return;
      }
      e.preventDefault();
      highlightAtPoint(t.clientX, t.clientY);
    }, { passive: false });

    const finishTouch = (commit) => {
      clearTimeout(lpTimer);
      if (isLongPressDragging) {
        isLongPressDragging = false;
        const val = currentHoverVal;
        closePop();
        if (commit && val !== null) commitVal(val);
        setTimeout(() => { suppressNextClick = false; }, 220);
      }
    };

    trigEl.addEventListener('touchend', () => finishTouch(true), { passive: true });
    trigEl.addEventListener('touchcancel', () => finishTouch(false), { passive: true });

    document.addEventListener('click', (e) => {
      if (!popEl.classList.contains('hidden') && !popEl.contains(e.target) && e.target !== trigEl) {
        closePop();
      }
    });
  }

  function wireDrawerSwipeDismiss() {
    const drawerEl = $('ledgerDetailDrawer');
    const backdropEl = $('ledgerDrawerBackdrop');
    if (!drawerEl || !backdropEl) return;
    const dragZones = [$('ledgerDrawerHandle'), $('ledgerDrawerHeader')].filter(Boolean);
    let startY = 0;
    let startX = 0;
    let startTime = 0;
    let lastY = 0;
    let candidate = false;
    let dragging = false;

    const onTouchStart = (e) => {
      candidate = false;
      dragging = false;
      if (window.innerWidth > 900 || drawerEl.classList.contains('hidden')) return;
      if (!e.touches || e.touches.length !== 1) return;
      if (e.target.closest('button, input, textarea, select')) return;
      const t = e.touches[0];
      startY = t.clientY;
      startX = t.clientX;
      lastY = t.clientY;
      startTime = Date.now();
      candidate = true;
    };

    const onTouchMove = (e) => {
      if (!candidate || !e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dy = t.clientY - startY;
      const dx = t.clientX - startX;
      if (!dragging) {
        if (dy < 0) {
          candidate = false;
          return;
        }
        if (Math.abs(dx) > 12 && Math.abs(dx) > dy) {
          candidate = false;
          return;
        }
        if (dy > 8) {
          dragging = true;
          drawerEl.classList.add('sheet-dragging');
        }
      }
      if (dragging) {
        if (e.cancelable) e.preventDefault();
        lastY = t.clientY;
        const offset = Math.max(0, dy);
        drawerEl.style.transform = `translateY(${offset}px)`;
        backdropEl.style.opacity = String(Math.max(0.15, 1 - offset / 420));
      }
    };

    const finish = () => {
      if (!dragging) {
        candidate = false;
        return;
      }
      const dy = Math.max(0, lastY - startY);
      const dt = Math.max(1, Date.now() - startTime);
      drawerEl.classList.remove('sheet-dragging');
      candidate = false;
      dragging = false;
      if (dy > 110 || (dy > 45 && dy / dt > 0.45)) {
        const isDirty = state.drawerInitialSnapshot !== null && captureLedgerDetailSnapshot() !== state.drawerInitialSnapshot;
        if (isDirty) {
          drawerEl.style.transform = '';
          backdropEl.style.opacity = '';
          requestCloseDrawer();
        } else {
          drawerEl.style.transform = 'translateY(100%)';
          backdropEl.style.opacity = '0';
          setTimeout(() => closeDrawer(), 180);
        }
      } else {
        drawerEl.style.transform = '';
        backdropEl.style.opacity = '';
      }
    };

    dragZones.forEach((zone) => {
      zone.addEventListener('touchstart', onTouchStart, { passive: true });
      zone.addEventListener('touchmove', onTouchMove, { passive: false });
      zone.addEventListener('touchend', finish, { passive: true });
      zone.addEventListener('touchcancel', finish, { passive: true });
    });
  }

  function wireListSwipeNav() {
    const scroller = mountEl.querySelector('.ledger-pane');
    if (!scroller) return;
    let sx = 0;
    let sy = 0;
    let st = 0;
    let valid = false;

    scroller.addEventListener('touchstart', (e) => {
      if (isEntryDragging || state.range === 'all' || state.dateFrom || state.dateTo || e.touches.length !== 1) {
        valid = false;
        return;
      }
      const t = e.touches[0];
      if (t.clientX < 28 || t.clientX > window.innerWidth - 28) {
        valid = false;
        return;
      }
      if (e.target && e.target.closest('input, select, textarea, button')) {
        valid = false;
        return;
      }
      sx = t.clientX;
      sy = t.clientY;
      st = Date.now();
      valid = true;
    }, { passive: true });

    scroller.addEventListener('touchend', (e) => {
      if (!valid || isEntryDragging || !e.changedTouches.length) return;
      valid = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      const dt = Date.now() - st;
      if (dt < 550 && Math.abs(dx) >= 64 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        const delta = dx < 0 ? 1 : -1;
        state.anchorDate = shiftAnchorDate(getAnchor(), state.range, delta);
        refresh();
      }
    }, { passive: true });
  }

  function wireEntryLongPressDrag(listMount) {
    const groups = listMount.querySelectorAll('.ledger-date-group-items');
    groups.forEach((container) => {
      const rows = [...container.querySelectorAll('.ledger-row')];
      if (rows.length < 2) return;

      rows.forEach((row) => {
        let lpTimer = null;
        let dragActive = false;
        let startX = 0;
        let startY = 0;

        const cleanup = async (commit) => {
          clearTimeout(lpTimer);
          if (!dragActive) return;
          dragActive = false;
          isEntryDragging = false;
          document.body.classList.remove('is-dragging-ledger');
          row.classList.remove('ledger-row-dragging');
          suppressNextRowClick = true;
          setTimeout(() => { suppressNextRowClick = false; }, 220);

          if (commit) {
            const orderedIds = [...container.querySelectorAll('.ledger-row')]
              .map((el) => Number(el.dataset.entryId))
              .filter((id) => Number.isFinite(id));
            if (orderedIds.length > 0) {
              await db.reorderLedgerEntries(orderedIds);
              await refresh();
            }
          }
        };

        row.addEventListener('contextmenu', (e) => {
          if (window.innerWidth <= 900) e.preventDefault();
        });

        row.addEventListener('touchstart', (e) => {
          if (e.touches.length !== 1) return;
          if (e.target && e.target.closest('button')) return;
          const t = e.touches[0];
          startX = t.clientX;
          startY = t.clientY;
          clearTimeout(lpTimer);
          lpTimer = setTimeout(() => {
            dragActive = true;
            isEntryDragging = true;
            document.body.classList.add('is-dragging-ledger');
            row.classList.add('ledger-row-dragging');
            if (navigator.vibrate) {
              try { navigator.vibrate(18); } catch (_) {}
            }
          }, 280);
        }, { passive: true });

        row.addEventListener('touchmove', (e) => {
          if (!e.touches.length) return;
          const t = e.touches[0];
          if (!dragActive) {
            if (Math.hypot(t.clientX - startX, t.clientY - startY) > 10) {
              clearTimeout(lpTimer);
            }
            return;
          }
          e.preventDefault();
          const siblings = [...container.querySelectorAll('.ledger-row:not(.ledger-row-dragging)')];
          let inserted = false;
          for (const sib of siblings) {
            const rect = sib.getBoundingClientRect();
            if (t.clientY < rect.top + rect.height / 2) {
              container.insertBefore(row, sib);
              inserted = true;
              break;
            }
          }
          if (!inserted) container.appendChild(row);
        }, { passive: false });

        row.addEventListener('touchend', () => { cleanup(true); }, { passive: true });
        row.addEventListener('touchcancel', () => { cleanup(false); }, { passive: true });
      });
    });
  }

  function syncDrawerNotesMode(opts = {}) {
    if (drawerNotesReadonlyTimer) {
      clearTimeout(drawerNotesReadonlyTimer);
      drawerNotesReadonlyTimer = null;
    }
    const drawerEl = $('ledgerDetailDrawer');
    const ta = $('ldNotes');
    const ro = $('ldNotesReadonly');
    const btn = $('btnLdToggleNotesMode');
    const clearBtn = $('btnLdClearNotes');
    if (state.drawerNotesReadonly) {
      btn.textContent = '[回編輯]';
      btn.classList.add('is-readonly');
      if (clearBtn) clearBtn.disabled = true;
      ro.innerHTML = linkifyNotesHtml(ta.value, escapeHtml) || '（無備註）';

      const active = document.activeElement;
      const activeTag = active ? String(active.tagName || '').toUpperCase() : '';
      const wasFocused = Boolean(
        active
        && drawerEl
        && drawerEl.contains(active)
        && (active === ta || activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT')
      );

      const commitReadonlyDom = () => {
        if (!state.drawerNotesReadonly) return;
        ro.innerHTML = linkifyNotesHtml(ta.value, escapeHtml) || '（無備註）';
        ta.classList.add('hidden');
        ro.classList.remove('hidden');
        if (window.innerWidth <= 900) {
          resetMobileViewportScrollSoon();
          nudgeDrawerBodyScroll(drawerEl);
        }
      };

      if (wasFocused && opts.deferHideIfFocused) {
        if (typeof active.blur === 'function') active.blur();
        resetMobileViewportScrollSoon();
        drawerNotesReadonlyTimer = setTimeout(() => {
          drawerNotesReadonlyTimer = null;
          commitReadonlyDom();
        }, 120);
      } else {
        commitReadonlyDom();
      }
    } else {
      ta.classList.remove('hidden');
      ro.classList.add('hidden');
      btn.textContent = '[轉唯讀]';
      btn.classList.remove('is-readonly');
      if (clearBtn) clearBtn.disabled = false;
    }
  }

  function syncTagSuggestionChipsActive() {
    const row = $('ldTagSuggestRow');
    const input = $('ldRefCode');
    if (!row || !input) return;
    const raw = input.value || '';
    const existingKeys = new Set(
      (raw.match(/#[^\s#]+/g) || []).map((t) => t.toLowerCase())
    );
    row.querySelectorAll('.ref-tag-chip').forEach((chip) => {
      const tagLower = (chip.dataset.insertTag || '').toLowerCase();
      chip.classList.toggle('active', Boolean(tagLower && existingKeys.has(tagLower)));
    });
  }

  let ldRefBlurTimer = null;
  let drawerTagSuggestMode = 'frequent';
  let mobileFilterTagSuggestMode = 'frequent';

  function renderDrawerTagSuggestions() {
    const row = $('ldTagSuggestRow');
    const input = $('ldRefCode');
    if (!row || !input) return;
    const isFocused = document.activeElement === input;
    const selectedTags = extractHashTags(input.value);
    const allTags = (state.lastResult?.allTags || state.lastResult?.topTags || []).map((t) => String(t.tag || '').replace(/^#+/, ''));
    const frequentTags = (state.lastResult?.topTags || []).map((t) => String(t.tag || '').replace(/^#+/, ''));
    const resolved = resolveTagSuggestionList({
      text: input.value,
      cursorPos: input.selectionStart,
      isFocused,
      allTags,
      frequentTags,
      selectedTags,
      limit: 12
    });
    drawerTagSuggestMode = resolved.mode;
    const displayTags = resolved.tags.map((tg) => ({ key: tg.toLowerCase(), tag: `#${tg}` }));
    if (displayTags.length === 0) {
      row.innerHTML = '';
      row.classList.add('hidden');
      return;
    }
    row.classList.remove('hidden');
    row.innerHTML = displayTags
      .map((t) => `<button type="button" class="ref-tag-chip" data-insert-tag="${escapeHtml(t.tag)}">${escapeHtml(t.tag)}</button>`)
      .join('');
    row.querySelectorAll('[data-insert-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearTimeout(ldRefBlurTimer);
        const tag = btn.dataset.insertTag;
        if (!tag) return;
        const curVal = input.value || '';
        const tagLower = tag.toLowerCase();
        const bareLower = tagLower.replace(/^#+/, '');
        const existingMatches = curVal.match(/#[^\s,，、;；#]+/g) || [];
        const hasTag = existingMatches.some((tok) => tok.toLowerCase() === tagLower);

        if (hasTag) {
          const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const re = new RegExp(`(^|[\\s,，、;；])${escaped}(?=$|[\\s,，、;；#])`, 'gi');
          const cleaned = curVal.replace(re, '$1').replace(/\s{2,}/g, ' ').trim();
          const next = cleaned ? (cleaned.length < 64 ? `${cleaned} ` : cleaned) : '';
          input.value = next;
          if (typeof input.setSelectionRange === 'function') {
            input.setSelectionRange(next.length, next.length);
          }
          renderDrawerTagSuggestions();
          return;
        }

        const curPrefix = drawerTagSuggestMode === 'prefix'
          ? extractActiveHashPrefix(curVal, input.selectionStart)
          : null;
        if (curPrefix && bareLower.startsWith(curPrefix.prefix.toLowerCase())) {
          const before = curVal.slice(0, curPrefix.start);
          const after = curVal.slice(curPrefix.end);
          const needSep = !after || !/^[\s,，、;；]/.test(after);
          const base = `${before}${tag}${after}`;
          if (base.length > 64) {
            showToast('編號／標籤欄位最多 64 字元');
            return;
          }
          const sep = needSep && base.length + 1 <= 64 ? ' ' : '';
          const candidate = `${before}${tag}${sep}${after}`;
          input.value = candidate;
          const caret = Math.min(candidate.length, (before + tag + sep).length);
          if (typeof input.setSelectionRange === 'function') {
            input.setSelectionRange(caret, caret);
          }
          renderDrawerTagSuggestions();
          return;
        }

        const raw = curVal.trim();
        const base = raw ? `${raw} ${tag}` : tag;
        if (base.length > 64) {
          showToast('編號／標籤欄位最多 64 字元');
          return;
        }
        const next = base.length + 1 <= 64 ? `${base} ` : base;
        input.value = next;
        if (typeof input.setSelectionRange === 'function') {
          input.setSelectionRange(next.length, next.length);
        }
        renderDrawerTagSuggestions();
      });
    });
    syncTagSuggestionChipsActive();
  }

  function syncSelectedRowHighlight() {
    if (!mountEl) return;
    const activeId = state.drawerOpen && state.editingId != null ? String(state.editingId) : null;
    mountEl.querySelectorAll('.ledger-row[data-entry-id]').forEach((row) => {
      row.classList.toggle('selected', activeId !== null && row.dataset.entryId === activeId);
    });
  }

  function captureLedgerDetailSnapshot() {
    const curSel = $('ldCurrency').value;
    const rule = $('ldRepeatRule').value;
    return JSON.stringify({
      entryType: state.drawerType,
      status: state.drawerStatus,
      amount: $('ldAmount').value.trim(),
      currency: curSel,
      currencyCustom: curSel === '__custom__' ? $('ldCurrencyCustom').value.trim() : '',
      entryDate: $('ldDate').value,
      categoryId: state.drawerCategoryId ?? null,
      refCode: $('ldRefCode').value.trim(),
      notes: $('ldNotes').value,
      repeatRule: rule,
      repeatInterval: rule === 'custom_days' ? String($('ldRepeatInterval').value || '') : '',
      repeatMaxCount: rule !== 'none' ? String($('ldRepeatMaxCount').value || '') : '',
      repeatCurrentIndex: rule !== 'none' ? String($('ldRepeatCurrentIndex').value || '') : '',
      remindDaysBefore: state.drawerStatus === 'planned' ? String($('ldRemindDays').value) : ''
    });
  }

  async function requestCloseDrawer() {
    if (!state.drawerOpen) return true;
    if (drawerCloseConfirmOpen) return false;
    const drawerEl = $('ledgerDetailDrawer');
    const backdropEl = $('ledgerDrawerBackdrop');
    if (state.drawerInitialSnapshot !== null && captureLedgerDetailSnapshot() !== state.drawerInitialSnapshot) {
      closeCalcKeypad();
      if (typeof confirmAction === 'function') {
        drawerCloseConfirmOpen = true;
        const ok = await confirmAction({
          message: '尚有未儲存的編輯內容，確定放棄並離開？',
          backLabel: '繼續編輯',
          okLabel: '放棄並離開',
          okClass: 'danger'
        });
        drawerCloseConfirmOpen = false;
        if (!ok) {
          if (drawerEl) drawerEl.style.transform = '';
          if (backdropEl) backdropEl.style.opacity = '';
          return false;
        }
      }
    }
    closeDrawer();
    return true;
  }

  function openDrawer(entry) {
    state.drawerOpen = true;
    state.editingId = entry ? entry.id : null;
    state.drawerType = entry ? entry.entryType : 'expense';
    state.drawerStatus = entry ? entry.status : 'actual';
    state.drawerNotesReadonly = false;

    const drawerEl = $('ledgerDetailDrawer');
    const backdropEl = $('ledgerDrawerBackdrop');
    if (drawerEl) {
      drawerEl.style.transform = '';
      drawerEl.classList.remove('sheet-dragging');
    }
    if (backdropEl) backdropEl.style.opacity = '';

    $('ledgerDrawerTitle').textContent = entry ? '收支詳情' : '新增收支';
    $('btnLdSave').textContent = entry ? '儲存變更' : '新增收支';
    $('ldAmount').value = entry ? String(entry.amount) : '';
    syncAmountInputMode();
    closeCalcKeypad();

    const curVal = entry ? entry.currency : getDefaultCurrency();
    const { html, isCustom } = buildCurrencyOptionsHtml(curVal, false);
    $('ldCurrency').innerHTML = html;
    const customCur = $('ldCurrencyCustom');
    if (isCustom) {
      customCur.value = curVal;
      customCur.classList.remove('hidden');
    } else {
      customCur.value = '';
      customCur.classList.add('hidden');
    }

    $('ldDate').value = entry ? entry.entryDate : getTodayStr();
    syncDrawerDateDisplay();
    $('ldRefCode').value = entry ? (entry.refCode || '') : '';
    $('ldNotes').value = entry ? (entry.notes || '') : '';

    syncDrawerStatusUI();

    $('ldRepeatRule').value = entry ? (entry.repeatRule || 'none') : 'none';
    $('ldRepeatInterval').value = entry ? (entry.repeatInterval || 30) : 30;
    $('ldRepeatMaxCount').value = entry && entry.repeatMaxCount != null ? String(entry.repeatMaxCount) : '';
    $('ldRepeatCurrentIndex').value = entry && entry.repeatCurrentIndex != null ? String(entry.repeatCurrentIndex) : '';
    $('ldRemindDays').value = (!entry || entry.status !== 'planned')
      ? '0'
      : (entry.remindDaysBefore != null ? String(entry.remindDaysBefore) : '');

    state.drawerCatExpanded = !entry;
    syncDrawerTypeUI(entry ? (entry.categoryId ?? null) : null);
    syncDrawerRepeatUI();
    syncInstallmentTriggers();
    syncDrawerNotesMode();
    renderDrawerTagSuggestions();

    $('btnLdCopy').classList.toggle('hidden', !entry);
    $('btnLdDelete').classList.toggle('hidden', !entry);
    $('btnLdMarkPaid').classList.toggle('hidden', !(entry && entry.status === 'planned'));

    state.drawerInitialSnapshot = captureLedgerDetailSnapshot();
    backdropEl.classList.remove('hidden');
    drawerEl.classList.remove('hidden');
    document.body.classList.add('drawer-sheet-open');
    syncSelectedRowHighlight();
    const drawerBody = drawerEl?.querySelector('.drawer-body');
    if (drawerBody) drawerBody.scrollTop = 0;
  }

  function syncDrawerDateDisplay() {
    const dateEl = $('ldDate');
    const dispEl = $('ldDateDisplayText');
    if (dateEl && dispEl) {
      dispEl.textContent = dateEl.value || getTodayStr();
    }
  }

  function closeLedgerDatePopover() {
    const pop = $('ledgerDatePopover');
    const backdrop = $('ledgerDatePopoverBackdrop');
    const trig = $('btnLdDateTrigger');
    if (pop) pop.classList.add('hidden');
    if (backdrop) backdrop.classList.add('hidden');
    if (trig) trig.setAttribute('aria-expanded', 'false');
  }

  function shiftLedgerCalView(delta) {
    const isDayOrWeek = ledgerCalState.purpose !== 'range' || ledgerCalState.mode === 'day' || ledgerCalState.mode === 'week';
    if (isDayOrWeek) {
      ledgerCalState.viewMonth += delta;
      if (ledgerCalState.viewMonth < 0) {
        ledgerCalState.viewMonth = 11;
        ledgerCalState.viewYear -= 1;
      } else if (ledgerCalState.viewMonth > 11) {
        ledgerCalState.viewMonth = 0;
        ledgerCalState.viewYear += 1;
      }
    } else if (ledgerCalState.mode === 'month') {
      ledgerCalState.viewYear += delta;
    } else if (ledgerCalState.mode === 'year') {
      ledgerCalState.viewYear += delta * 12;
    }
    renderLedgerDatePopover();
  }

  function renderLedgerDatePopover() {
    const pop = $('ledgerDatePopover');
    if (!pop) return;
    const today = getTodayStr();
    const thisMonday = mondayOfYmd(today);
    const isRangeMode = ledgerCalState.purpose === 'range';
    const isFilterMode = ledgerCalState.purpose === 'filter';
    const mode = isRangeMode ? ledgerCalState.mode : 'day';
    const { viewYear, viewMonth } = ledgerCalState;
    const anchor = getAnchor();
    const entrySelectedDate = isFilterMode ? (ledgerCalState.currentDate || '') : ($('ldDate')?.value || today);

    let html = '';
    if (isRangeMode) {
      const isAllActive = state.range === 'all';
      html += `
        <div class="sp-modes">
          <button type="button" class="sp-mode-btn ${!isAllActive && mode === 'day' ? 'active' : ''}" data-lcal-mode="day">日</button>
          <button type="button" class="sp-mode-btn ${!isAllActive && mode === 'week' ? 'active' : ''}" data-lcal-mode="week">週</button>
          <button type="button" class="sp-mode-btn ${!isAllActive && mode === 'month' ? 'active' : ''}" data-lcal-mode="month">月</button>
          <button type="button" class="sp-mode-btn ${!isAllActive && mode === 'year' ? 'active' : ''}" data-lcal-mode="year">年</button>
          <button type="button" class="sp-mode-btn ${isAllActive ? 'active' : ''}" data-lcal-mode="all">全部</button>
        </div>
      `;
    }

    if (mode === 'day' || mode === 'week') {
      html += `
        <div class="sp-nav">
          <button type="button" class="btn sm" id="ldCalPrev">◀</button>
          <span class="sp-nav-title">${viewYear} 年 ${viewMonth + 1} 月</span>
          <button type="button" class="btn sm" id="ldCalNext">▶</button>
        </div>
        <div class="sp-weekdays">
          <span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span>
        </div>
        <div class="sp-days-grid ${mode === 'week' ? 'week-mode' : 'day-mode'}">
      `;

      const firstOfMonth = new Date(viewYear, viewMonth, 1);
      const firstDayOffset = (firstOfMonth.getDay() + 6) % 7;
      const gridStart = new Date(viewYear, viewMonth, 1 - firstDayOffset);
      const curRangeMon = mondayOfYmd(anchor);

      for (let w = 0; w < 6; w++) {
        const weekMonDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + w * 7);
        const wmY = weekMonDate.getFullYear();
        const wmM = String(weekMonDate.getMonth() + 1).padStart(2, '0');
        const wmD = String(weekMonDate.getDate()).padStart(2, '0');
        const weekMonYmd = `${wmY}-${wmM}-${wmD}`;
        const isSelWeek = isRangeMode && mode === 'week' && state.range === 'weekly' && weekMonYmd === curRangeMon;

        html += `<div class="cal-week-row ${isSelWeek ? 'selected-week' : ''}" data-lcal-monday="${weekMonYmd}">`;
        for (let i = 0; i < 7; i++) {
          const cellDate = new Date(weekMonDate.getFullYear(), weekMonDate.getMonth(), weekMonDate.getDate() + i);
          const y = cellDate.getFullYear();
          const m = String(cellDate.getMonth() + 1).padStart(2, '0');
          const d = String(cellDate.getDate()).padStart(2, '0');
          const cellYmd = `${y}-${m}-${d}`;
          const isOther = cellDate.getMonth() !== viewMonth;
          const isToday = cellYmd === today;
          const isSelDay = mode === 'day' && (
            isRangeMode ? (state.range === 'daily' && cellYmd === anchor) : (cellYmd === entrySelectedDate)
          );
          html += `<div class="cal-day ${isOther ? 'other-month' : ''} ${isToday ? 'today' : ''} ${isSelDay ? 'selected-day' : ''}" data-ld-day="${cellYmd}">${cellDate.getDate()}</div>`;
        }
        html += `</div>`;
      }

      html += `
        </div>
        <div class="sp-footer">
          <button type="button" class="btn sm" id="ldCalToday">${mode === 'week' ? '選擇本週' : '選擇今天'}</button>
          ${isRangeMode ? '<button type="button" class="btn sm" id="ldCalShowAll">顯示全部</button>' : (isFilterMode ? '<button type="button" class="btn sm" id="ldCalClearDate">清除此日期</button>' : '')}
        </div>
      `;
    } else if (mode === 'month') {
      const selectedYm = state.range === 'monthly' ? anchor.slice(0, 7) : '';
      html += `
        <div class="sp-nav">
          <button type="button" class="btn sm" id="ldCalPrev">◀</button>
          <span class="sp-nav-title">${viewYear} 年</span>
          <button type="button" class="btn sm" id="ldCalNext">▶</button>
        </div>
        <div class="sp-grid-4">
      `;
      for (let m = 1; m <= 12; m++) {
        const ym = `${viewYear}-${String(m).padStart(2, '0')}`;
        const isSel = ym === selectedYm;
        html += `<button type="button" class="sp-cell-btn ${isSel ? 'selected' : ''}" data-lcal-month="${ym}">${m} 月</button>`;
      }
      html += `
        </div>
        <div class="sp-footer">
          <button type="button" class="btn sm" id="ldCalToday">選擇本月</button>
          <button type="button" class="btn sm" id="ldCalShowAll">顯示全部</button>
        </div>
      `;
    } else if (mode === 'year') {
      const startY = Math.floor(viewYear / 12) * 12;
      const selectedYear = state.range === 'yearly' ? anchor.slice(0, 4) : '';
      html += `
        <div class="sp-nav">
          <button type="button" class="btn sm" id="ldCalPrev">◀</button>
          <span class="sp-nav-title">${startY} ～ ${startY + 11}</span>
          <button type="button" class="btn sm" id="ldCalNext">▶</button>
        </div>
        <div class="sp-grid-4">
      `;
      for (let y = startY; y < startY + 12; y++) {
        const ys = String(y);
        const isSel = ys === selectedYear;
        html += `<button type="button" class="sp-cell-btn ${isSel ? 'selected' : ''}" data-lcal-year="${ys}">${y}</button>`;
      }
      html += `
        </div>
        <div class="sp-footer">
          <button type="button" class="btn sm" id="ldCalToday">選擇今年</button>
          <button type="button" class="btn sm" id="ldCalShowAll">顯示全部</button>
        </div>
      `;
    }

    pop.innerHTML = html;

    if (isRangeMode) {
      pop.querySelectorAll('.sp-mode-btn[data-lcal-mode]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const nextMode = btn.dataset.lcalMode;
          if (nextMode === 'all') {
            state.dateFrom = null;
            state.dateTo = null;
            state.range = 'all';
            syncDateRangeUI();
            closeLedgerDatePopover();
            refresh();
            return;
          }
          ledgerCalState.mode = nextMode;
          renderLedgerDatePopover();
        });
      });
    }

    pop.querySelector('#ldCalPrev')?.addEventListener('click', (e) => {
      e.stopPropagation();
      shiftLedgerCalView(-1);
    });

    pop.querySelector('#ldCalNext')?.addEventListener('click', (e) => {
      e.stopPropagation();
      shiftLedgerCalView(1);
    });

    if (mode === 'day') {
      pop.querySelectorAll('.cal-day[data-ld-day]').forEach((cell) => {
        cell.addEventListener('click', (e) => {
          e.stopPropagation();
          const pickedYmd = cell.dataset.ldDay;
          if (isRangeMode) {
            state.dateFrom = null;
            state.dateTo = null;
            state.range = 'daily';
            state.anchorDate = pickedYmd;
            syncDateRangeUI();
            closeLedgerDatePopover();
            refresh();
          } else if (isFilterMode) {
            const cb = ledgerCalState.onPickDay;
            closeLedgerDatePopover();
            if (typeof cb === 'function') cb(pickedYmd);
          } else {
            $('ldDate').value = pickedYmd;
            syncDrawerDateDisplay();
            closeLedgerDatePopover();
          }
        });
      });
    } else if (mode === 'week') {
      pop.querySelectorAll('.cal-week-row[data-lcal-monday]').forEach((row) => {
        row.addEventListener('click', (e) => {
          e.stopPropagation();
          state.dateFrom = null;
          state.dateTo = null;
          state.range = 'weekly';
          state.anchorDate = row.dataset.lcalMonday;
          syncDateRangeUI();
          closeLedgerDatePopover();
          refresh();
        });
      });
    } else if (mode === 'month') {
      pop.querySelectorAll('.sp-cell-btn[data-lcal-month]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.dateFrom = null;
          state.dateTo = null;
          state.range = 'monthly';
          state.anchorDate = `${btn.dataset.lcalMonth}-01`;
          syncDateRangeUI();
          closeLedgerDatePopover();
          refresh();
        });
      });
    } else if (mode === 'year') {
      pop.querySelectorAll('.sp-cell-btn[data-lcal-year]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.dateFrom = null;
          state.dateTo = null;
          state.range = 'yearly';
          state.anchorDate = `${btn.dataset.lcalYear}-01-01`;
          syncDateRangeUI();
          closeLedgerDatePopover();
          refresh();
        });
      });
    }

    pop.querySelector('#ldCalToday')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isFilterMode) {
        const cb = ledgerCalState.onPickDay;
        closeLedgerDatePopover();
        if (typeof cb === 'function') cb(today);
        return;
      }
      if (!isRangeMode) {
        $('ldDate').value = today;
        syncDrawerDateDisplay();
        closeLedgerDatePopover();
        return;
      }
      state.dateFrom = null;
      state.dateTo = null;
      if (mode === 'day') {
        state.range = 'daily';
        state.anchorDate = today;
      } else if (mode === 'week') {
        state.range = 'weekly';
        state.anchorDate = thisMonday;
      } else if (mode === 'month') {
        state.range = 'monthly';
        state.anchorDate = `${today.slice(0, 7)}-01`;
      } else if (mode === 'year') {
        state.range = 'yearly';
        state.anchorDate = `${today.slice(0, 4)}-01-01`;
      }
      syncDateRangeUI();
      closeLedgerDatePopover();
      refresh();
    });

    pop.querySelector('#ldCalClearDate')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const cb = ledgerCalState.onPickDay;
      closeLedgerDatePopover();
      if (typeof cb === 'function') cb(null);
    });

    pop.querySelector('#ldCalShowAll')?.addEventListener('click', (e) => {
      e.stopPropagation();
      state.dateFrom = null;
      state.dateTo = null;
      state.range = 'all';
      syncDateRangeUI();
      closeLedgerDatePopover();
      refresh();
    });
  }

  function openLedgerDatePopover(purpose = 'entry', triggerEl = null, options = {}) {
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    closeCalcKeypad();
    const pop = $('ledgerDatePopover');
    const backdrop = $('ledgerDatePopoverBackdrop');
    const trig = triggerEl || (purpose === 'range' ? $('ledgerDatePickerWrap') : $('btnLdDateTrigger'));
    if (!pop || !trig) return;

    ledgerCalState.purpose = purpose;
    ledgerCalState.currentDate = options.currentDate || null;
    ledgerCalState.onPickDay = typeof options.onPickDay === 'function' ? options.onPickDay : null;
    if (purpose === 'range') {
      const rangeToMode = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year', all: 'day' };
      ledgerCalState.mode = rangeToMode[state.range] || 'month';
      const cur = getAnchor();
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cur);
      if (m) {
        ledgerCalState.viewYear = Number(m[1]);
        ledgerCalState.viewMonth = Number(m[2]) - 1;
      } else {
        const now = new Date();
        ledgerCalState.viewYear = now.getFullYear();
        ledgerCalState.viewMonth = now.getMonth();
      }
    } else if (purpose === 'filter') {
      ledgerCalState.mode = 'day';
      const cur = options.currentDate || getTodayStr();
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cur);
      if (m) {
        ledgerCalState.viewYear = Number(m[1]);
        ledgerCalState.viewMonth = Number(m[2]) - 1;
      } else {
        const now = new Date();
        ledgerCalState.viewYear = now.getFullYear();
        ledgerCalState.viewMonth = now.getMonth();
      }
    } else {
      ledgerCalState.mode = 'day';
      const cur = $('ldDate')?.value || getTodayStr();
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cur);
      if (m) {
        ledgerCalState.viewYear = Number(m[1]);
        ledgerCalState.viewMonth = Number(m[2]) - 1;
      } else {
        const now = new Date();
        ledgerCalState.viewYear = now.getFullYear();
        ledgerCalState.viewMonth = now.getMonth();
      }
    }

    renderLedgerDatePopover();
    pop.classList.remove('hidden');
    if (purpose === 'entry') {
      $('btnLdDateTrigger')?.setAttribute('aria-expanded', 'true');
    }

    if (window.innerWidth <= 900) {
      if (backdrop) backdrop.classList.remove('hidden');
      pop.style.left = '';
      pop.style.top = '';
    } else {
      if (backdrop) backdrop.classList.add('hidden');
      const rect = trig.getBoundingClientRect();
      const popW = pop.offsetWidth || 280;
      const popH = pop.offsetHeight || 310;
      const left = Math.max(8, Math.min(window.innerWidth - popW - 8, Math.round(rect.left)));
      let top = Math.round(rect.bottom + 6);
      if (top + popH > window.innerHeight - 10) {
        top = Math.max(8, Math.round(rect.top - popH - 6));
      }
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    }
  }

  function closeDrawer() {
    if (drawerNotesReadonlyTimer) {
      clearTimeout(drawerNotesReadonlyTimer);
      drawerNotesReadonlyTimer = null;
    }
    closeLedgerDatePopover();
    closeCalcKeypad();
    if (!state.drawerOpen) return;
    const drawerEl = $('ledgerDetailDrawer');
    const backdropEl = $('ledgerDrawerBackdrop');
    blurActiveInside(drawerEl);
    state.drawerOpen = false;
    state.editingId = null;
    state.drawerInitialSnapshot = null;
    syncSelectedRowHighlight();
    if (drawerEl) {
      drawerEl.style.transform = '';
      drawerEl.classList.remove('sheet-dragging');
      drawerEl.classList.add('hidden');
    }
    if (backdropEl) {
      backdropEl.style.opacity = '';
      backdropEl.classList.add('hidden');
    }
    document.body.classList.remove('drawer-sheet-open');
    if (window.innerWidth <= 900) {
      resetMobileViewportScrollSoon();
      if (typeof onDrawerClosed === 'function') onDrawerClosed();
    }
  }

  async function handleMarkPaid(id) {
    const entry = (state.lastResult?.entries || []).find((x) => x.id === id)
      || (state.lastResult?.dueReminders || []).find((x) => x.id === id);
    const disp = entry ? getCategoryDisplay(entry.categoryId) : null;
    const sign = entry?.entryType === 'income' ? '+' : '-';
    const summary = entry
      ? `${disp.fullName} ${sign}${currencyPrefix(entry.currency)}${formatAmount(entry.amount)}`
      : '此筆預約';
    const isRepeat = Boolean(entry && entry.repeatRule && entry.repeatRule !== 'none');
    const msg = isRepeat
      ? `確認將此筆預約轉為已實收支？\n${summary}（日期將更新為今天，並自動產生下一期預約）`
      : `確認將此筆預約轉為已實收支？\n${summary}（日期將更新為今天）`;

    if (typeof confirmAction === 'function') {
      const ok = await confirmAction({
        message: msg,
        backLabel: '取消',
        okLabel: '確認轉已實',
        okClass: 'primary'
      });
      if (!ok) return false;
    }

    try {
      const today = getTodayStr();
      const { nextEntry } = await db.markLedgerEntryPaid(id, today);
      if (nextEntry) {
        const idxText = nextEntry.repeatMaxCount
          ? `（第 ${nextEntry.repeatCurrentIndex}/${nextEntry.repeatMaxCount} 期）`
          : (nextEntry.repeatCurrentIndex != null ? `（第 ${nextEntry.repeatCurrentIndex} 期）` : '');
        showToast(`已轉為已實收支 ✓ 並自動產生下一期 ${nextEntry.entryDate}${idxText}`, { duration: 3500 });
      } else {
        showToast('已轉為已實收支 ✓');
      }
      await refresh();
      return true;
    } catch (err) {
      showToast(err.message || '操作失敗');
      return false;
    }
  }

  function openFilterSheet() {
    state.filterSheetOpen = true;
    state.dateRangeExpanded = false;
    state.typeStatusExpanded = false;
    state.currencyExpanded = false;
    $('lmSearchInput').value = state.search;
    $('btnClearLmSearch').classList.toggle('hidden', !state.search.trim());
    syncDateRangeUI();
    syncFilterSheetUI();
    $('ledgerFilterSheetBackdrop').classList.remove('hidden');
    $('ledgerFilterSheet').classList.remove('hidden');
  }

  function closeFilterSheet() {
    state.filterSheetOpen = false;
    $('ledgerFilterSheetBackdrop').classList.add('hidden');
    $('ledgerFilterSheet').classList.add('hidden');
  }

  function syncFilterSheetUI() {
    $('btnLmClearAll').classList.toggle('hidden', countActiveFilters() === 0);
    mountEl.querySelectorAll('[data-lmsearch-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lmsearchMode === state.searchMode);
    });

    // Collapsible Type & Status
    const tsSec = $('lmTypeStatusSection');
    const tsBody = $('lmTypeStatusBody');
    const tsBtn = $('btnToggleLmTypeStatus');
    const tsSummary = $('lmTypeStatusSummary');
    if (tsSec) tsSec.classList.toggle('is-open', state.typeStatusExpanded);
    if (tsBody) tsBody.classList.toggle('hidden', !state.typeStatusExpanded);
    if (tsBtn) tsBtn.setAttribute('aria-expanded', state.typeStatusExpanded ? 'true' : 'false');
    if (tsSummary) {
      const selectedLabels = [];
      if (state.entryTypes.includes('expense')) selectedLabels.push('支出');
      if (state.entryTypes.includes('income')) selectedLabels.push('收入');
      if (state.statuses.includes('actual')) selectedLabels.push('已實');
      if (state.statuses.includes('planned')) selectedLabels.push('預約');
      tsSummary.textContent = selectedLabels.length > 0 ? selectedLabels.join('、') : '全部';
      tsSummary.classList.toggle('has-value', selectedLabels.length > 0);
    }

    mountEl.querySelectorAll('[data-lm-type]').forEach((b) => {
      b.classList.toggle('active', state.entryTypes.includes(b.dataset.lmType));
    });
    mountEl.querySelectorAll('[data-lm-status]').forEach((b) => {
      b.classList.toggle('active', state.statuses.includes(b.dataset.lmStatus));
    });

    // Tags (Plan A: smart prefix filter only while focused & typing, else pinned selected + 30-day top 12)
    const tagBox = $('lmTagChips');
    const lmInput = $('lmSearchInput');
    const isLmFocused = document.activeElement === lmInput;
    const allTags = state.lastResult?.allTags || state.lastResult?.topTags || [];
    const topTags = state.lastResult?.topTags || [];
    for (const t of allTags) {
      state.tagDisplayMap.set(t.key, t.tag);
    }
    const resolvedLm = resolveTagSuggestionList({
      text: lmInput?.value || state.search,
      cursorPos: lmInput?.selectionStart,
      isFocused: isLmFocused,
      allTags: allTags.map((t) => String(t.tag || '').replace(/^#+/, '')),
      frequentTags: topTags.map((t) => String(t.tag || '').replace(/^#+/, '')),
      selectedTags: state.tags.map((k) => String(state.tagDisplayMap.get(k) || k).replace(/^#+/, '')),
      limit: 12
    });
    mobileFilterTagSuggestMode = resolvedLm.mode;
    const combinedTags = resolvedLm.tags.map((tg) => ({
      key: tg.toLowerCase(),
      tag: `#${tg}`
    }));
    $('lmTagField').classList.toggle('hidden', combinedTags.length === 0);
    tagBox.innerHTML = combinedTags.map((t) => {
      const active = state.tags.includes(t.key);
      return `<button type="button" class="chip mobile-tag-chip${active ? ' active' : ''}" data-lm-tag="${escapeHtml(t.key)}">${escapeHtml(t.tag)}</button>`;
    }).join('');
    tagBox.querySelectorAll('[data-lm-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.lmTag;
        const curInput = $('lmSearchInput');
        const curPrefix = mobileFilterTagSuggestMode === 'prefix'
          ? extractActiveHashPrefix(curInput?.value || state.search, curInput?.selectionStart)
          : null;
        if (curPrefix && key.startsWith(curPrefix.prefix.toLowerCase())) {
          const val = curInput?.value || state.search;
          state.search = `${val.slice(0, curPrefix.start)}${val.slice(curPrefix.end)}`.replace(/\s{2,}/g, ' ').trim();
          if (curInput) curInput.value = state.search;
          $('btnClearLmSearch')?.classList.toggle('hidden', !state.search.trim());
          if (state.tags.includes(key)) {
            state.tags = state.tags.filter((x) => x !== key);
          } else {
            state.tags = [...state.tags, key];
          }
        } else if (state.tags.includes(key)) {
          state.tags = state.tags.filter((x) => x !== key);
        } else {
          state.tags = [...state.tags, key];
        }
        syncFilterSheetUI();
        refresh();
      });
    });

    // Collapsible Currency pills
    const curSec = $('lmCurrencySection');
    const curBody = $('lmCurrencyBody');
    const curBtn = $('btnToggleLmCurrency');
    const curSummary = $('lmCurrencySummary');
    if (curSec) curSec.classList.toggle('is-open', state.currencyExpanded);
    if (curBody) curBody.classList.toggle('hidden', !state.currencyExpanded);
    if (curBtn) curBtn.setAttribute('aria-expanded', state.currencyExpanded ? 'true' : 'false');
    if (curSummary) {
      curSummary.textContent = state.currency === 'all' ? '全部幣別' : state.currency;
      curSummary.classList.toggle('has-value', state.currency !== 'all');
    }

    const curBox = $('lmCurrencyPills');
    const curList = [...new Set([getDefaultCurrency(), ...PRESET_CURRENCIES, ...(state.lastResult?.availableCurrencies || [])])];
    curBox.innerHTML = [
      `<button type="button" class="chip${state.currency === 'all' ? ' active' : ''}" data-lm-cur="all">全部幣別</button>`,
      ...curList.map((c) => `<button type="button" class="chip${state.currency === c ? ' active' : ''}" data-lm-cur="${escapeHtml(c)}">${escapeHtml(c)}</button>`)
    ].join('');
    curBox.querySelectorAll('[data-lm-cur]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.currency = btn.dataset.lmCur;
        syncFilterSheetUI();
        refresh();
      });
    });

    // Categories (2-level Task-matched hierarchy, split into Expense / Income sections)
    const catBox = $('lmCategoryChips');
    const showExpense = state.entryTypes.length === 0 || state.entryTypes.includes('expense');
    const showIncome = state.entryTypes.length === 0 || state.entryTypes.includes('income');

    const renderKindChips = (kind) => {
      const visible = getOrderedKindCategories(kind).filter(
        (item) => !item.cat.isHidden && !(item.parent && item.parent.isHidden)
      );
      if (!visible.length) return '';
      return visible.map((item) => {
        const c = item.cat;
        const active = state.categoryIds.includes(c.id);
        const childClass = item.isChild ? ' chip-child' : (item.hasChildren ? ' chip-parent' : '');
        const prefix = item.isChild ? '<span class="chip-child-arrow">↳</span>' : '';
        return `<button type="button" class="chip${childClass}${active ? ' active' : ''}" data-lm-cat="${c.id}">${prefix}<span class="color-dot" style="background:${escapeHtml(c.color || '#4a89dc')}"></span>${escapeHtml(c.name)}</button>`;
      }).join('');
    };

    const expHtml = showExpense ? renderKindChips('expense') : '';
    const incHtml = showIncome ? renderKindChips('income') : '';

    const sectionsHtml = [
      `<div class="filter-category-chips">
        <button type="button" class="chip${state.categoryIds.length === 0 ? ' active' : ''}" data-lm-cat="all">全部</button>
        <button type="button" class="chip${state.categoryIds.includes(-1) ? ' active' : ''}" data-lm-cat="-1">未分類</button>
      </div>`
    ];
    if (expHtml) {
      sectionsHtml.push(`
        <div class="filter-cat-subgroup">
          <div class="filter-cat-sublabel">支出分類</div>
          <div class="filter-category-chips">${expHtml}</div>
        </div>
      `);
    }
    if (incHtml) {
      sectionsHtml.push(`
        <div class="filter-cat-subgroup">
          <div class="filter-cat-sublabel">收入分類</div>
          <div class="filter-category-chips">${incHtml}</div>
        </div>
      `);
    }
    catBox.innerHTML = sectionsHtml.join('');
    catBox.querySelectorAll('[data-lm-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.lmCat;
        if (raw === 'all') {
          state.categoryIds = [];
        } else {
          const cid = Number(raw);
          if (state.categoryIds.includes(cid)) state.categoryIds = state.categoryIds.filter((x) => x !== cid);
          else state.categoryIds = [...state.categoryIds, cid];
        }
        syncFilterSheetUI();
        refresh();
      });
    });

    const total = state.lastResult?.entries?.length ?? 0;
    $('btnLmApply').textContent = `查看結果（${total} 筆）`;
  }

  function blurActiveInside(containerEl) {
    const active = document.activeElement;
    if (active && containerEl && containerEl.contains(active) && typeof active.blur === 'function') {
      active.blur();
    }
  }

  function nudgeDrawerBodyScroll(drawerEl) {
    if (!drawerEl || typeof requestAnimationFrame !== 'function') return;
    const bodyEl = drawerEl.querySelector('.drawer-body');
    if (!bodyEl) return;
    requestAnimationFrame(() => {
      const top = bodyEl.scrollTop;
      bodyEl.scrollTop = top;
    });
  }

  function resetMobileViewportScrollSoon() {
    if (mobileViewportResetTimers.length) {
      for (const tid of mobileViewportResetTimers) clearTimeout(tid);
      mobileViewportResetTimers = [];
    }
    const resetOnce = () => {
      const active = document.activeElement;
      const tag = active ? String(active.tagName || '').toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (
        window.scrollY !== 0
        || window.scrollX !== 0
        || document.documentElement.scrollTop !== 0
        || document.body.scrollTop !== 0
      ) {
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      }
    };
    mobileViewportResetTimers.push(setTimeout(resetOnce, 60));
    mobileViewportResetTimers.push(setTimeout(resetOnce, 280));
  }

  function getLedgerCatKey(c) {
    return Number(c.id) > 0 ? `id:${c.id}` : `tmp:${c.syncId}`;
  }

  function cloneLedgerCatDraft(list = state.categories) {
    return (list || []).map((c, idx) => ({
      id: Number(c.id) || 0,
      syncId: c.syncId || `lcat_${c.id || idx}`,
      name: String(c.name || ''),
      kind: c.kind === 'income' ? 'income' : 'expense',
      color: normalizeHexColor(c.color, '#6685b2'),
      isHidden: Boolean(c.isHidden),
      parentSyncId: c.parentSyncId ? String(c.parentSyncId) : null,
      sortOrder: Number.isFinite(Number(c.sortOrder)) ? Number(c.sortOrder) : ((idx + 1) * 10)
    }));
  }

  function getOrderedKindCategoriesFrom(list, kind) {
    const cats = (list || [])
      .filter((c) => c.kind === kind)
      .map((c, idx) => ({ c, idx }))
      .sort((a, b) => ((Number(a.c.sortOrder) || 0) - (Number(b.c.sortOrder) || 0)) || (a.idx - b.idx))
      .map((x) => x.c);
    const parents = cats.filter((c) => !c.parentSyncId);
    const parentSyncSet = new Set(parents.map((p) => p.syncId));
    const childrenByParent = new Map();
    for (const c of cats) {
      if (c.parentSyncId && parentSyncSet.has(c.parentSyncId)) {
        if (!childrenByParent.has(c.parentSyncId)) childrenByParent.set(c.parentSyncId, []);
        childrenByParent.get(c.parentSyncId).push(c);
      }
    }
    const ordered = [];
    for (const p of parents) {
      const kids = childrenByParent.get(p.syncId) || [];
      ordered.push({ cat: p, isChild: false, parent: null, hasChildren: kids.length > 0 });
      for (const k of kids) {
        ordered.push({ cat: k, isChild: true, parent: p, hasChildren: false });
      }
    }
    for (const c of cats) {
      if (c.parentSyncId && !parentSyncSet.has(c.parentSyncId)) {
        ordered.push({ cat: c, isChild: false, parent: null, hasChildren: false });
      }
    }
    return ordered;
  }

  function serializeLedgerCatDraft(list = catDraft) {
    const result = {};
    for (const kind of ['expense', 'income']) {
      const ordered = getOrderedKindCategoriesFrom(list, kind);
      const keyBySyncId = new Map(ordered.map(({ cat }) => [cat.syncId, getLedgerCatKey(cat)]));
      let rootRank = 0;
      const childRankByParent = new Map();
      result[kind] = ordered.map(({ cat, isChild }) => {
        const pSync = isChild && cat.parentSyncId ? cat.parentSyncId : '';
        let rank = 0;
        if (isChild) {
          rank = childRankByParent.get(pSync) || 0;
          childRankByParent.set(pSync, rank + 1);
        } else {
          rank = rootRank;
          rootRank += 1;
        }
        return {
          k: getLedgerCatKey(cat),
          n: String(cat.name || '').trim(),
          c: String(cat.color || '#4a89dc').toLowerCase(),
          h: Boolean(cat.isHidden),
          p: pSync ? (keyBySyncId.get(pSync) || pSync) : '',
          r: rank
        };
      });
    }
    return JSON.stringify(result);
  }

  function isLedgerCatDirty() {
    return serializeLedgerCatDraft(catDraft) !== catInitialSnap;
  }

  function updateLedgerCatSaveBtn() {
    const saveBtn = $('btnSaveLedgerCategories');
    if (saveBtn) {
      saveBtn.disabled = catSaving || !isLedgerCatDirty();
    }
  }

  function moveDraftLedgerCategoryUp(catKey, kind) {
    const ordered = getOrderedKindCategoriesFrom(catDraft, kind);
    const targetWrap = ordered.find(({ cat }) => getLedgerCatKey(cat) === catKey);
    if (!targetWrap) return false;
    const target = targetWrap.cat;
    const targetParent = targetWrap.isChild ? (target.parentSyncId || '') : '';
    const siblings = ordered
      .filter((x) => (x.isChild ? (x.cat.parentSyncId || '') : '') === targetParent)
      .map((x) => x.cat);
    const idx = siblings.findIndex((c) => getLedgerCatKey(c) === catKey);
    if (idx <= 0) return false;
    [siblings[idx - 1], siblings[idx]] = [siblings[idx], siblings[idx - 1]];
    siblings.forEach((c, i) => { c.sortOrder = (i + 1) * 10; });
    return true;
  }

  async function handleSaveLedgerCategories() {
    if (catSaving || !isLedgerCatDirty()) return;

    const groupKeys = new Set();
    for (const c of catDraft) {
      const cleanName = String(c.name || '').trim().slice(0, 100);
      if (!cleanName) {
        showToast('分類名稱不可空白');
        return;
      }
      const gKey = `${c.kind}::${c.parentSyncId || ''}::${cleanName.toLowerCase()}`;
      if (groupKeys.has(gKey)) {
        showToast(`同層已有相同名稱的帳本分類「${cleanName}」`);
        return;
      }
      groupKeys.add(gKey);
    }

    if (typeof confirmAction === 'function') {
      const confirmed = await confirmAction({
        message: '確認儲存此次設定變更？',
        okLabel: '確認儲存',
        okClass: 'primary'
      });
      if (!confirmed) return;
    }

    catSaving = true;
    updateLedgerCatSaveBtn();
    try {
      const result = await db.saveLedgerCategoriesBatch(catDraft);
      const deletedSet = new Set(result?.deletedIds || []);
      if (deletedSet.size > 0) {
        state.categoryIds = state.categoryIds.filter((x) => !deletedSet.has(x));
        if (state.drawerCategoryId != null && deletedSet.has(state.drawerCategoryId)) {
          state.drawerCategoryId = null;
        }
      }
      await reloadCategories();
      catDraft = cloneLedgerCatDraft(state.categories);
      catInitialSnap = serializeLedgerCatDraft(catDraft);
      renderCategoryModalBody();
      if (state.drawerOpen) syncDrawerTypeUI(state.drawerCategoryId);
      await refresh();
      showToast('已儲存分類設定變更 ✓');
    } catch (err) {
      showToast(String(err.message || err));
    } finally {
      catSaving = false;
      updateLedgerCatSaveBtn();
    }
  }

  function setLedgerNewColorBtn(hex) {
    const btn = $('lCatNewColor');
    const clean = normalizeHexColor(hex, '#6685b2');
    if (btn) {
      btn.dataset.color = clean;
      btn.style.background = clean;
    }
  }

  function openCategoryModal(kind = 'expense') {
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    closeLedgerDatePopover();
    closeCalcKeypad();
    catSaving = false;
    state.catModalOpen = true;
    state.catModalKind = kind === 'income' ? 'income' : 'expense';
    catDraft = cloneLedgerCatDraft(state.categories);
    catInitialSnap = serializeLedgerCatDraft(catDraft);

    const newNameEl = $('lCatNewName');
    if (newNameEl) newNameEl.value = '';
    const newParentEl = $('lCatNewParent');
    if (newParentEl) newParentEl.value = '';
    setLedgerNewColorBtn('#6685b2');

    const drawerEl = $('ledgerDetailDrawer');
    if (drawerEl) drawerEl.classList.add('modal-obscured');
    const backdropEl = $('ledgerCatModalBackdrop');
    renderCategoryModalBody();
    updateLedgerCatSaveBtn();
    if (backdropEl) {
      backdropEl.classList.remove('hidden');
      const bodyEl = backdropEl.querySelector('.modal-body');
      if (bodyEl) bodyEl.scrollTop = 0;
    }
  }

  async function requestCloseCategoryModal() {
    if (catSaving || !state.catModalOpen) return;
    if (isLedgerCatDirty() && typeof confirmAction === 'function') {
      const confirmed = await confirmAction({
        message: '確認取消此次設定變更？',
        okLabel: '確認取消',
        okClass: 'danger'
      });
      if (!confirmed) return;
    }
    catDraft = cloneLedgerCatDraft(state.categories);
    catInitialSnap = serializeLedgerCatDraft(catDraft);
    const newNameEl = $('lCatNewName');
    if (newNameEl) newNameEl.value = '';
    closeCategoryModal();
    resetMobileViewportScrollSoon();
  }

  function closeCategoryModal() {
    state.catModalOpen = false;
    closeColorPickerPopover();
    const backdropEl = $('ledgerCatModalBackdrop');
    if (backdropEl) {
      if (document.activeElement && backdropEl.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      backdropEl.classList.add('hidden');
    }
    const drawerEl = $('ledgerDetailDrawer');
    if (drawerEl) drawerEl.classList.remove('modal-obscured');
  }

  function renderCatHideIconSvg(isHidden) {
    if (isHidden) {
      return '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
    }
    return '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  }

  function renderCategoryModalBody() {
    const catBackdrop = $('ledgerCatModalBackdrop');
    catBackdrop?.querySelectorAll('[data-lcat-kind]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lcatKind === state.catModalKind);
    });

    const ordered = getOrderedKindCategoriesFrom(catDraft, state.catModalKind);
    const topRoots = ordered.filter((x) => !x.isChild).map((x) => x.cat);

    // Sync "Add new category" parent selector (matching Task #newCatParent)
    const parentSel = $('lCatNewParent');
    if (parentSel) {
      const prevVal = parentSel.value;
      parentSel.innerHTML = `<option value="">設為大類</option>` + topRoots
        .map((r) => `<option value="${escapeHtml(r.syncId)}">歸屬：${escapeHtml(r.name || '未命名')}</option>`)
        .join('');
      if (prevVal && topRoots.some((r) => r.syncId === prevVal)) {
        parentSel.value = prevVal;
      }
    }

    const listEl = $('lCatList');
    if (!ordered.length) {
      listEl.innerHTML = `<div style="color:#646e82;font-size:12px;">尚無${state.catModalKind === 'income' ? '收入' : '支出'}分類</div>`;
      updateLedgerCatSaveBtn();
      return;
    }

    let rootSeen = 0;
    const childSeenByParent = new Map();

    listEl.innerHTML = ordered.map(({ cat: c, isChild, hasChildren }) => {
      const catKey = getLedgerCatKey(c);
      const origParent = isChild ? (c.parentSyncId || '') : '';
      let isFirstInGroup = false;
      if (isChild) {
        const cnt = childSeenByParent.get(origParent) || 0;
        isFirstInGroup = cnt === 0;
        childSeenByParent.set(origParent, cnt + 1);
      } else {
        isFirstInGroup = rootSeen === 0;
        rootSeen += 1;
      }

      let parentSelectHtml = '';
      if (hasChildren) {
        parentSelectHtml = `<select class="edit-cat-parent cat-parent-select" disabled title="此大類底下已有子分類，不可改為子分類"><option value="">大類</option></select>`;
      } else {
        const opts = `<option value="">大類</option>` + topRoots
          .filter((r) => getLedgerCatKey(r) !== catKey)
          .map((r) => `<option value="${escapeHtml(r.syncId)}" ${origParent === r.syncId ? 'selected' : ''}>${escapeHtml(r.name || '未命名')}</option>`)
          .join('');
        parentSelectHtml = `<select class="edit-cat-parent cat-parent-select" title="選擇上層大類">${opts}</select>`;
      }

      const hidden = Boolean(c.isHidden);
      const itemColor = normalizeHexColor(c.color, '#6685b2');
      return `
        <div class="cat-manage-row${isChild ? ' is-child-row' : ''}${hidden ? ' is-hidden-cat' : ''}" data-cat-key="${escapeHtml(catKey)}">
          <button type="button" class="cat-move-up-btn" ${isFirstInGroup ? 'disabled' : ''} title="${isFirstInGroup ? '已為最前項' : '往上移動'}" aria-label="往上移動">↑</button>
          <button type="button" class="cat-hide-btn${hidden ? ' is-hidden' : ''}" aria-pressed="${hidden ? 'true' : 'false'}" title="${hidden ? '已隱藏（點擊改為顯示）' : '顯示中（點擊改為隱藏）'}" aria-label="${hidden ? '取消隱藏分類' : '隱藏分類'}">${renderCatHideIconSvg(hidden)}</button>
          ${isChild ? '<span class="cat-child-branch" aria-hidden="true">↳</span>' : ''}
          <button type="button" class="cat-color-btn edit-cat-color" data-color="${escapeHtml(itemColor)}" style="background:${escapeHtml(itemColor)};" title="選擇分類顏色" aria-label="選擇分類顏色"></button>
          <input type="text" class="edit-cat-name" value="${escapeHtml(c.name)}">
          ${parentSelectHtml}
          <button type="button" class="del-cat-btn" title="刪除分類" aria-label="刪除分類">
            <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
          </button>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.cat-manage-row').forEach((row) => {
      const catKey = row.dataset.catKey;
      const item = catDraft.find((c) => getLedgerCatKey(c) === catKey);
      if (!item) return;

      const upBtn = row.querySelector('.cat-move-up-btn');
      if (upBtn && !upBtn.disabled) {
        upBtn.addEventListener('click', () => {
          if (moveDraftLedgerCategoryUp(catKey, state.catModalKind)) {
            renderCategoryModalBody();
          }
        });
      }

      const nameInput = row.querySelector('.edit-cat-name');
      nameInput?.addEventListener('input', () => {
        item.name = nameInput.value;
        updateLedgerCatSaveBtn();
      });
      nameInput?.addEventListener('blur', resetMobileViewportScrollSoon);

      const colorBtn = row.querySelector('.edit-cat-color');
      colorBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        openColorPickerPopover({
          anchorEl: colorBtn,
          value: item.color || '#6685b2',
          theme: 'ledger',
          onSelect: (hex) => {
            item.color = hex;
            colorBtn.dataset.color = hex;
            colorBtn.style.background = hex;
            updateLedgerCatSaveBtn();
          }
        });
      });

      const hideBtn = row.querySelector('.cat-hide-btn');
      hideBtn?.addEventListener('click', () => {
        item.isHidden = !item.isHidden;
        const hidden = Boolean(item.isHidden);
        row.classList.toggle('is-hidden-cat', hidden);
        hideBtn.classList.toggle('is-hidden', hidden);
        hideBtn.setAttribute('aria-pressed', hidden ? 'true' : 'false');
        hideBtn.title = hidden ? '已隱藏（點擊改為顯示）' : '顯示中（點擊改為隱藏）';
        hideBtn.setAttribute('aria-label', hidden ? '取消隱藏分類' : '隱藏分類');
        hideBtn.innerHTML = renderCatHideIconSvg(hidden);
        updateLedgerCatSaveBtn();
      });

      const parentSel = row.querySelector('.edit-cat-parent');
      if (parentSel && !parentSel.disabled) {
        parentSel.addEventListener('change', () => {
          const nextParent = parentSel.value || null;
          item.parentSyncId = nextParent;
          const sameGroup = catDraft.filter(
            (c) => c !== item && c.kind === item.kind && (c.parentSyncId || null) === nextParent
          );
          const maxOrder = sameGroup.reduce((m, c) => Math.max(m, Number(c.sortOrder) || 0), 0);
          item.sortOrder = maxOrder + 10;
          resetMobileViewportScrollSoon();
          renderCategoryModalBody();
        });
        parentSel.addEventListener('blur', resetMobileViewportScrollSoon);
      }

      row.querySelector('.del-cat-btn')?.addEventListener('click', () => {
        catDraft = catDraft.filter((c) => getLedgerCatKey(c) !== catKey);
        let maxRootOrder = catDraft
          .filter((c) => c.kind === item.kind && !c.parentSyncId)
          .reduce((m, c) => Math.max(m, Number(c.sortOrder) || 0), 0);
        catDraft.forEach((c) => {
          if (c.parentSyncId && c.parentSyncId === item.syncId) {
            c.parentSyncId = null;
            maxRootOrder += 10;
            c.sortOrder = maxRootOrder;
          }
        });
        renderCategoryModalBody();
      });
    });

    updateLedgerCatSaveBtn();
  }

  function renderMarkPaidCircleBtnHtml(entryId) {
    return `<button type="button" class="ledger-paid-circle-btn" data-mark-paid="${entryId}" aria-label="轉為已實收支" title="轉為已實收支"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg></button>`;
  }

  function renderSummaryText(summaryByCurrency, expenseOnly = false) {
    if (!summaryByCurrency || summaryByCurrency.length === 0) {
      return expenseOnly ? '本區間尚無支出紀錄' : '本區間尚無紀錄';
    }
    const items = summaryByCurrency.map((s) => {
      const pfx = currencyPrefix(s.currency);
      const parts = [];
      if (expenseOnly) {
        if (s.actualExpense > 0) parts.push(`支 ${pfx}${formatAmount(s.actualExpense)}`);
        if (s.plannedExpense > 0) parts.push(`預約 -${pfx}${formatAmount(s.plannedExpense)}`);
      } else {
        if (s.actualExpense > 0) parts.push(`支 ${pfx}${formatAmount(s.actualExpense)}`);
        if (s.actualIncome > 0) parts.push(`收 ${pfx}${formatAmount(s.actualIncome)}`);
        const netSign = s.actualNet >= 0 ? '+' : '-';
        if (s.actualExpense > 0 || s.actualIncome > 0) {
          parts.push(`結餘 ${netSign}${pfx}${formatAmount(Math.abs(s.actualNet))}`);
        }
        if (s.plannedExpense > 0 || s.plannedIncome > 0) {
          const pTotal = s.plannedIncome - s.plannedExpense;
          const pSign = pTotal >= 0 ? '+' : '-';
          parts.push(`預約 ${pSign}${pfx}${formatAmount(Math.abs(pTotal))}`);
        }
      }
      if (parts.length === 0) return '';
      return `${s.currency}：${parts.join(' · ')}`;
    }).filter(Boolean);
    if (items.length === 0) {
      return expenseOnly ? '本區間尚無支出紀錄' : '本區間尚無紀錄';
    }
    return items.join(' ｜ ');
  }

  function renderCategoryBar() {
    $('ledgerCatAll').classList.toggle('active', state.categoryIds.length === 0);
    const chipsEl = $('ledgerCategoryChips');
    const visibleCats = state.categories.filter(
      (c) => !c.isHidden && (state.entryTypes.length === 0 || state.entryTypes.includes(c.kind))
    );
    const items = [
      `<button type="button" class="chip${state.categoryIds.includes(-1) ? ' active' : ''}" data-lcat-chip="-1">未分類</button>`
    ];
    for (const c of visibleCats) {
      const active = state.categoryIds.includes(c.id);
      const disp = getCategoryDisplay(c.id);
      items.push(
        `<button type="button" class="chip${active ? ' active' : ''}" data-lcat-chip="${c.id}"><span class="color-dot" style="background:${escapeHtml(disp.color)}"></span>${escapeHtml(disp.fullName)}</button>`
      );
    }
    chipsEl.innerHTML = items.join('');
    chipsEl.querySelectorAll('[data-lcat-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = Number(btn.dataset.lcatChip);
        if (state.categoryIds.includes(cid)) state.categoryIds = state.categoryIds.filter((x) => x !== cid);
        else state.categoryIds = [...state.categoryIds, cid];
        refresh();
      });
    });
  }

  function renderMobileActiveFilters() {
    const strip = $('ledgerMobileActiveFilters');
    const chipsBox = $('ledgerMobileActiveFilterChips');
    const pills = [];

    if (state.dateFrom || state.dateTo) {
      pills.push(`
        <button type="button" class="active-filter-chip" data-remove-lfilter="dateRange">
          <span class="active-filter-chip-text">📅 ${escapeHtml(formatFilterDateRangeText(state.dateFrom, state.dateTo, true))}</span>
          <span class="active-filter-chip-x" aria-hidden="true">×</span>
        </button>
      `);
    }

    for (const cid of state.categoryIds) {
      if (cid === -1) {
        pills.push(`
          <button type="button" class="active-filter-chip" data-remove-lfilter="category" data-remove-val="-1">
            <span class="active-filter-chip-text">未分類</span>
            <span class="active-filter-chip-x" aria-hidden="true">×</span>
          </button>
        `);
      } else {
        const cat = state.categories.find((c) => c.id === cid);
        if (cat) {
          const disp = getCategoryDisplay(cid);
          pills.push(`
            <button type="button" class="active-filter-chip" data-remove-lfilter="category" data-remove-val="${cid}">
              <span class="color-dot" style="background:${escapeHtml(disp.color)}"></span>
              <span class="active-filter-chip-text">${escapeHtml(cat.name)}</span>
              <span class="active-filter-chip-x" aria-hidden="true">×</span>
            </button>
          `);
        }
      }
    }

    for (const tk of state.tags) {
      const disp = state.tagDisplayMap.get(tk) || `#${tk}`;
      pills.push(`
        <button type="button" class="active-filter-chip" data-remove-lfilter="tag" data-remove-val="${escapeHtml(tk)}">
          <span class="active-filter-chip-text">${escapeHtml(disp)}</span>
          <span class="active-filter-chip-x" aria-hidden="true">×</span>
        </button>
      `);
    }

    for (const t of state.entryTypes) {
      const label = t === 'income' ? '收入' : '支出';
      pills.push(`
        <button type="button" class="active-filter-chip" data-remove-lfilter="entryType" data-remove-val="${escapeHtml(t)}">
          <span class="active-filter-chip-text">${label}</span>
          <span class="active-filter-chip-x" aria-hidden="true">×</span>
        </button>
      `);
    }

    for (const s of state.statuses) {
      const label = s === 'planned' ? '預約' : '已實';
      pills.push(`
        <button type="button" class="active-filter-chip" data-remove-lfilter="status" data-remove-val="${escapeHtml(s)}">
          <span class="active-filter-chip-text">${label}</span>
          <span class="active-filter-chip-x" aria-hidden="true">×</span>
        </button>
      `);
    }

    if (state.currency !== 'all') {
      pills.push(`
        <button type="button" class="active-filter-chip" data-remove-lfilter="currency">
          <span class="active-filter-chip-text">${escapeHtml(state.currency)}</span>
          <span class="active-filter-chip-x" aria-hidden="true">×</span>
        </button>
      `);
    }

    const kw = state.search.trim();
    if (kw) {
      pills.push(`
        <button type="button" class="active-filter-chip" data-remove-lfilter="search">
          <span class="active-filter-chip-text">「${escapeHtml(kw)}」</span>
          <span class="active-filter-chip-x" aria-hidden="true">×</span>
        </button>
      `);
    }

    if (pills.length === 0) {
      strip.classList.add('hidden');
      chipsBox.innerHTML = '';
    } else {
      chipsBox.innerHTML = pills.join('');
      strip.classList.remove('hidden');
      chipsBox.querySelectorAll('.active-filter-chip[data-remove-lfilter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const kind = btn.dataset.removeLfilter;
          const val = btn.dataset.removeVal;
          if (kind === 'dateRange') {
            state.dateFrom = null;
            state.dateTo = null;
            syncDateRangeUI();
          } else if (kind === 'category') {
            const cid = Number(val);
            state.categoryIds = state.categoryIds.filter((x) => x !== cid);
          } else if (kind === 'tag') {
            state.tags = state.tags.filter((x) => x !== val);
          } else if (kind === 'entryType') {
            state.entryTypes = state.entryTypes.filter((x) => x !== val);
          } else if (kind === 'status') {
            state.statuses = state.statuses.filter((x) => x !== val);
          } else if (kind === 'currency') {
            state.currency = 'all';
          } else if (kind === 'search') {
            state.search = '';
          }
          if (state.filterSheetOpen) syncFilterSheetUI();
          refresh();
        });
      });
    }

    const badge = $('ledgerMobileFilterBadge');
    const count = countActiveFilters();
    badge.classList.toggle('hidden', count === 0);
    badge.textContent = count > 0 ? String(count) : '';
    $('btnLedgerMobileFilter').classList.toggle('has-filters', count > 0);
  }

  function renderReminders(dueReminders, todayStr) {
    const box = $('ledgerRemindersBox');
    if (!dueReminders || dueReminders.length === 0) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');
    const rowsHtml = state.remindersExpanded
      ? `<div class="ledger-reminders-list">${dueReminders.map((e) => {
          const disp = getCategoryDisplay(e.categoryId);
          const diff = diffDaysYmd(e.entryDate, todayStr);
          const dueBadge = diff < 0
            ? `<span class="ledger-due-badge overdue">逾期 ${Math.abs(diff)} 天</span>`
            : (diff === 0
              ? `<span class="ledger-due-badge today">今日到期</span>`
              : `<span class="ledger-due-badge soon">${diff} 天後到期</span>`);
          const instBadge = e.repeatMaxCount
            ? `<span class="ledger-meta-tag">${e.repeatCurrentIndex || 1}/${e.repeatMaxCount}期</span>`
            : (e.repeatCurrentIndex != null
                ? `<span class="ledger-meta-tag">第 ${e.repeatCurrentIndex} 期</span>`
                : '');
          const notePreview = (e.notes || '').split('\n')[0].trim();
          const sign = e.entryType === 'income' ? '+' : '-';
          return `
            <div class="ledger-reminder-row" data-open-entry="${e.id}">
              <div class="ledger-reminder-info">
                <span class="color-dot" style="background:${escapeHtml(disp.color)}"></span>
                <strong>${escapeHtml(disp.fullName)}</strong>
                ${dueBadge}
                ${instBadge}
                <span class="ledger-reminder-date">${escapeHtml(e.entryDate)}</span>
                ${notePreview ? `<span class="ledger-reminder-note">${escapeHtml(notePreview)}</span>` : ''}
              </div>
              <div class="ledger-reminder-right">
                <span class="ledger-amt ${e.entryType}">${sign}${escapeHtml(currencyPrefix(e.currency))}${formatAmount(e.amount)}</span>
                ${renderMarkPaidCircleBtnHtml(e.id)}
              </div>
            </div>
          `;
        }).join('')}</div>`
      : '';

    box.innerHTML = `
      <div class="ledger-reminders-head" id="btnToggleLedgerReminders">
        <span class="ledger-reminders-title"><svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg><span>待繳／即將到期預約收支（${dueReminders.length} 筆）</span></span>
        <span class="caret">${state.remindersExpanded ? '▾' : '▸'}</span>
      </div>
      ${rowsHtml}
    `;

    $('btnToggleLedgerReminders').addEventListener('click', () => {
      state.remindersExpanded = !state.remindersExpanded;
      renderReminders(dueReminders, todayStr);
    });
    box.querySelectorAll('[data-mark-paid]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        handleMarkPaid(Number(btn.dataset.markPaid));
      });
    });
    box.querySelectorAll('[data-open-entry]').forEach((row) => {
      row.addEventListener('click', async () => {
        const id = Number(row.dataset.openEntry);
        if (state.drawerOpen) {
          const ok = await requestCloseDrawer();
          if (!ok) return;
          if (state.editingId === id) {
            return;
          }
        }
        const found = dueReminders.find((x) => x.id === id);
        if (found) openDrawer(found);
      });
    });
  }

  function renderEntriesList(res) {
    const listMount = $('ledgerListMount');
    if (state.range === 'yearly' && !res.isCustomDateRange) {
      const yearNum = getAnchor().slice(0, 4);
      listMount.innerHTML = `
        <div class="year-grid ledger-year-grid">
          ${res.monthSummaries.map((ms) => {
            const sumText = ms.summaryByCurrency.length > 0
              ? ms.summaryByCurrency.map((s) => {
                  const pfx = currencyPrefix(s.currency);
                  const netSign = s.actualNet >= 0 ? '+' : '-';
                  return `<div class="ledger-month-cur"><span>${escapeHtml(s.currency)}</span><span>支 ${pfx}${formatAmount(s.actualExpense)} / 收 ${pfx}${formatAmount(s.actualIncome)}</span><strong>${netSign}${pfx}${formatAmount(Math.abs(s.actualNet))}</strong></div>`;
                }).join('')
              : '<div class="muted">無紀錄</div>';
            return `
              <div class="month-card ledger-month-card" data-jump-month="${yearNum}-${String(ms.month).padStart(2, '0')}-01">
                <div class="month-card-head">
                  <strong>${ms.month} 月</strong>
                  <span>${ms.count} 筆</span>
                </div>
                <div class="ledger-month-body">${sumText}</div>
              </div>
            `;
          }).join('')}
        </div>
        <div class="list-end-tagline ledger-tagline">錢錢沒有不見·它即將要翻本獲利</div>
      `;
      listMount.querySelectorAll('[data-jump-month]').forEach((card) => {
        card.addEventListener('click', () => {
          state.range = 'monthly';
          state.anchorDate = card.dataset.jumpMonth;
          refresh();
        });
      });
      return;
    }

    if (!res.entries || res.entries.length === 0) {
      listMount.innerHTML = `
        <div class="empty-state ledger-empty">
          <div class="empty-title">此區間尚無收支紀錄</div>
          <div class="empty-sub"><span class="desktop-only-inline">可在上方快速新增收支，或切換其他日期／分類查看。</span><span class="mobile-only-inline">可點右下角「＋」新增收支，或左右滑動切換日期查看。</span></div>
          <div class="brand-tagline ledger-tagline">錢錢沒有不見·它即將要翻本獲利</div>
        </div>
      `;
      return;
    }

    // Group entries by entryDate
    const groups = [];
    const groupMap = new Map();
    for (const e of res.entries) {
      const d = e.entryDate || '未知日期';
      if (!groupMap.has(d)) {
        const g = { date: d, items: [] };
        groupMap.set(d, g);
        groups.push(g);
      }
      groupMap.get(d).items.push(e);
    }

    const paginationKey = [
      state.range,
      getAnchor(),
      state.dateFrom || '',
      state.dateTo || '',
      state.currency || '',
      state.search || '',
      state.searchMode || '',
      (state.entryTypes || []).slice().sort().join(','),
      (state.statuses || []).slice().sort().join(','),
      (state.categoryIds || []).slice().sort().join(','),
      (state.tags || []).slice().sort().join(',')
    ].join('|');
    if (paginationKey !== state.lastPaginationKey) {
      state.lastPaginationKey = paginationKey;
      state.visibleLimit = LEDGER_LIST_PAGE_SIZE;
    }

    const shouldPaginate = state.range === 'all' || Boolean(res.isCustomDateRange);
    const totalEntries = res.entries.length;
    let shownGroups = groups;
    let shownEntries = totalEntries;
    if (shouldPaginate && Number.isFinite(state.visibleLimit) && totalEntries > state.visibleLimit) {
      shownGroups = [];
      shownEntries = 0;
      for (const g of groups) {
        if (shownEntries >= state.visibleLimit && shownGroups.length > 0) break;
        shownGroups.push(g);
        shownEntries += g.items.length;
      }
    }

    const loadMoreHtml = (shownEntries < totalEntries)
      ? `
        <div class="list-load-more-bar">
          <button type="button" class="btn sm list-load-more-btn" id="btnLoadMoreLedger">顯示更多（已顯示 ${shownEntries} / 共 ${totalEntries} 筆）</button>
          <button type="button" class="btn sm list-load-all-btn" id="btnLoadAllLedger">展開全部</button>
        </div>
      `
      : '';

    listMount.innerHTML = shownGroups.map((g) => {
      // Per-day subtotal by currency
      const dayCur = new Map();
      for (const e of g.items) {
        if (e.status === 'planned') continue;
        const c = e.currency || 'NTD';
        const prev = dayCur.get(c) || 0;
        dayCur.set(c, prev + (e.entryType === 'income' ? Number(e.amount) : -Number(e.amount)));
      }
      const daySub = [...dayCur.entries()].map(([cur, net]) => {
        const sign = net >= 0 ? '+' : '-';
        return `${sign}${currencyPrefix(cur)}${formatAmount(Math.abs(net))}`;
      }).join(' · ');

      return `
        <div class="ledger-date-group">
          <div class="ledger-date-group-head">
            <span class="ledger-date-group-title">${escapeHtml(g.date)}</span>
            <span class="ledger-date-group-sub">${escapeHtml(daySub)}</span>
          </div>
          <div class="ledger-date-group-items">
            ${g.items.map((e) => {
              const disp = getCategoryDisplay(e.categoryId);
              const firstNote = (e.notes || '').split('\n')[0].trim();
              const sign = e.entryType === 'income' ? '+' : '-';
              const isPlanned = e.status === 'planned';
              const repeatSuffix = e.repeatMaxCount
                ? ` ${e.repeatCurrentIndex || 1}/${e.repeatMaxCount}期`
                : (e.repeatCurrentIndex != null ? ` 第${e.repeatCurrentIndex}期` : '');
              const repeatText = e.repeatRule && e.repeatRule !== 'none'
                ? `${REPEAT_LABELS[e.repeatRule] || e.repeatRule}${repeatSuffix}`
                : '';
              return `
                <div class="ledger-row${isPlanned ? ' is-planned' : ''}" data-entry-id="${e.id}">
                  <div class="ledger-row-left">
                    <div class="ledger-row-main">
                      <div class="ledger-row-top">
                        <span class="color-dot" style="background:${escapeHtml(disp.color)}"></span>
                        <span class="ledger-row-cat">${escapeHtml(disp.fullName)}</span>
                        ${isPlanned ? '<span class="ledger-status-badge planned">預約</span>' : ''}
                        ${repeatText ? `<span class="ledger-meta-tag">${escapeHtml(repeatText)}</span>` : ''}
                      </div>
                      ${(firstNote || e.refCode) ? `
                        <div class="ledger-row-sub">
                          ${firstNote ? `<span class="ledger-row-note">${escapeHtml(firstNote)}</span>` : ''}
                          ${e.refCode ? `<span class="ledger-row-ref">${escapeHtml(e.refCode)}</span>` : ''}
                        </div>
                      ` : ''}
                    </div>
                  </div>
                  <div class="ledger-row-right">
                    ${isPlanned ? renderMarkPaidCircleBtnHtml(e.id) : ''}
                    <span class="ledger-amt ${e.entryType}">${sign}${escapeHtml(currencyPrefix(e.currency))}${formatAmount(e.amount)}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }).join('') + loadMoreHtml + '<div class="list-end-tagline ledger-tagline">錢錢沒有不見·它即將要翻本獲利</div>';

    listMount.querySelector('#btnLoadMoreLedger')?.addEventListener('click', () => {
      state.visibleLimit += LEDGER_LIST_PAGE_SIZE;
      renderEntriesList(res);
    });
    listMount.querySelector('#btnLoadAllLedger')?.addEventListener('click', () => {
      state.visibleLimit = Infinity;
      renderEntriesList(res);
    });

    listMount.querySelectorAll('[data-mark-paid]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        handleMarkPaid(Number(btn.dataset.markPaid));
      });
    });
    listMount.querySelectorAll('[data-entry-id]').forEach((row) => {
      row.addEventListener('click', async () => {
        if (suppressNextRowClick) return;
        const id = Number(row.dataset.entryId);
        if (state.drawerOpen) {
          const ok = await requestCloseDrawer();
          if (!ok) return;
          if (state.editingId === id) {
            return;
          }
        }
        const found = res.entries.find((x) => x.id === id);
        if (found) openDrawer(found);
      });
    });
    syncSelectedRowHighlight();
    wireEntryLongPressDrag(listMount);
  }

  async function refresh() {
    if (!state.initialized) return;
    await reloadCategories();
    const res = await db.queryLedgerEntries({
      range: state.range,
      anchorDate: getAnchor(),
      dateFrom: state.dateFrom,
      dateTo: state.dateTo,
      entryTypes: state.entryTypes,
      statuses: state.statuses,
      currency: state.currency,
      categoryIds: state.categoryIds,
      tags: state.tags,
      search: state.search,
      searchMode: state.searchMode
    }, getDayStartHour());
    state.lastResult = res;

    // Update range tab active & counts
    const hasCustomRange = Boolean(state.dateFrom || state.dateTo);
    mountEl.querySelectorAll('[data-lrange]').forEach((btn) => {
      const r = btn.dataset.lrange;
      btn.classList.toggle('active', !hasCustomRange && r === state.range);
    });

    // Update date label & nav visibility
    $('ledgerDateLabel').textContent = hasCustomRange
      ? formatFilterDateRangeText(state.dateFrom, state.dateTo, window.innerWidth <= 900)
      : formatRangeLabel(res);
    $('ledgerDateNav').classList.toggle('all-mode', state.range === 'all' && !hasCustomRange);
    $('ledgerDateNav').classList.toggle('custom-range-mode', hasCustomRange);
    syncDateRangeUI();

    // Sync desktop filter controls
    if ($('ledgerSearchInput').value !== state.search) $('ledgerSearchInput').value = state.search;
    mountEl.querySelectorAll('[data-lsearch-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lsearchMode === state.searchMode);
    });
    $('ledgerTypeFilter').value = state.entryTypes.length === 1 ? state.entryTypes[0] : 'all';
    $('ledgerStatusFilter').value = state.statuses.length === 1 ? state.statuses[0] : 'all';
    const { html: curFilterHtml } = buildCurrencyOptionsHtml(state.currency, true);
    $('ledgerCurrencyFilter').innerHTML = curFilterHtml;

    // Summary pills (controlled by Settings -> showLedgerSummaryBar)
    const ledgerSettings = getSettings ? getSettings() : null;
    const showSummary = !(ledgerSettings?.showLedgerSummaryBar === false);
    const expenseOnly = Boolean(ledgerSettings?.ledgerSummaryExpenseOnly);
    const sumText = renderSummaryText(res.summaryByCurrency, expenseOnly);
    const desktopPill = $('ledgerSummaryPill');
    const mobileBar = $('ledgerMobileSummaryBar');
    if (desktopPill) {
      desktopPill.textContent = sumText;
      desktopPill.classList.toggle('hidden', !showSummary);
    }
    if (mobileBar) {
      const isEmptySummary = !res.entries || res.entries.length === 0 || sumText === '本區間尚無紀錄' || sumText === '本區間尚無支出紀錄';
      mobileBar.classList.toggle('is-empty', isEmptySummary);
      mobileBar.innerHTML = `
        <span class="ledger-mobile-summary-text">${escapeHtml(sumText)}</span>
        <span class="ledger-mobile-summary-report-hint${isEmptySummary ? ' is-muted' : ''}">
          <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
          <span>${isEmptySummary ? '報表 ›' : '報表'}</span>
        </span>
      `;
      mobileBar.classList.toggle('hidden', !showSummary);
    }

    syncQuickAddControls();
    renderCategoryBar();
    renderMobileActiveFilters();
    renderReminders(res.dueReminders, res.todayStr);
    renderEntriesList(res);
    if (state.filterSheetOpen) syncFilterSheetUI();
    if (typeof onLedgerDataChanged === 'function') onLedgerDataChanged();
  }

  async function init(targetEl) {
    mountEl = targetEl;
    if (!state.initialized) {
      await db.ensureDefaultLedgerCategories();
      renderShell();
      state.initialized = true;
    }
    await refresh();
  }

  async function activate(targetEl) {
    state.active = true;
    await init(targetEl);
  }

  function deactivate() {
    state.active = false;
    $('desktopLedgerDateRangePop')?.classList.add('hidden');
    $('btnDesktopLedgerDateRange')?.setAttribute('aria-expanded', 'false');
    closeLedgerDatePopover();
    closeCalcKeypad();
    if (state.drawerOpen) closeDrawer();
    if (state.filterSheetOpen) closeFilterSheet();
    if (state.catModalOpen) closeCategoryModal();
  }

  return {
    activate,
    deactivate,
    refresh: async () => {
      if (state.initialized) await refresh();
    },
    handleDayRollover: async (prevToday, nextToday) => {
      if (!state.initialized) return;
      if (!state.anchorDate || state.anchorDate === prevToday) {
        state.anchorDate = nextToday;
      }
      const qd = $('ldQuickDate');
      if (qd && qd.value === prevToday && document.activeElement !== qd) {
        qd.value = nextToday;
      }
      await refresh();
    },
    isActive: () => state.active,
    isInitialized: () => state.initialized,
    openNewEntry: () => {
      if (state.initialized) openDrawer(null);
    },
    getFilterContext: () => ({
      range: state.range || 'monthly',
      anchorDate: getAnchor(),
      dateFrom: state.dateFrom || null,
      dateTo: state.dateTo || null,
      currency: state.currency || 'all'
    })
  };
}
