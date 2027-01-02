/**
 * PomodoroTaskWeb — Main Application Controller
 * Pure static ES Module PWA (zero framework, zero Tauri IPC).
 */

import * as db from './storage-idb.js';
import { TimerEngine } from './timer-engine.js';
import { SyncClient } from './sync-client.js';
import { playSoundSlot, stopSound, unlockAudio } from './sound.js';
import { requestNotificationPermission } from './mobile-bridge.js';
import * as statsCharts from './stats-charts.js';
import { createStatsUI } from './stats-ui.js';
import * as ledgerStatsCharts from './ledger-stats-charts.js';
import { createLedgerStatsUI } from './ledger-stats-ui.js';
import { createLedgerUI } from './ledger-ui.js';
import { openColorPickerPopover, closeColorPickerPopover, normalizeHexColor } from './color-picker.js';
import { createDateRangePicker } from './date-range-picker.js';

// ---------- Unified 2D Flat Minimalist SVG Icons ----------
const UI_ICONS = {
  play: '<svg class="ui-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 5.25a1 1 0 0 1 1.52-.85l10.25 6.75a1 1 0 0 1 0 1.7L9.02 19.6a1 1 0 0 1-1.52-.85V5.25z"/></svg>',
  pause: '<svg class="ui-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.4"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.4"/></svg>',
  stop: '<svg class="ui-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.2"/></svg>',
  reset: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  skip: '<svg class="ui-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5.5 6.2a1 1 0 0 1 1.55-.83l7.45 5.05a1 1 0 0 1 0 1.66l-7.45 5.05a1 1 0 0 1-1.55-.83V6.2z"/><rect x="16.5" y="5.5" width="2.5" height="13" rx="1"/></svg>',
  tomato: '<svg class="ui-icon ui-icon-tomato" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5" fill="#e05a47"/><path d="M12 6.5c-1.8-2-4.2-2.2-5-1.2 1.8.4 3.2 1.3 4.2 2.4M12 6.5c1.8-2 4.2-2.2 5-1.2-1.8.4-3.2 1.3-4.2 2.4M12 6.5V3.8" fill="none" stroke="#2f9e73" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  calendar: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><line x1="3" y1="9.5" x2="21" y2="9.5"/><line x1="8" y1="2.5" x2="8" y2="6.5"/><line x1="16" y1="2.5" x2="16" y2="6.5"/></svg>',
  repeat: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
  stopwatch: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5"/><polyline points="12 10 12 13.5 14.8 15"/><line x1="9.5" y1="3" x2="14.5" y2="3"/></svg>',
  clock: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>',
  note: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><polyline points="14 3 14 8 19 8"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="13" y2="17"/></svg>',
  pin: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6a1 1 0 0 1 1-1h1V3H7v2h1a1 1 0 0 1 1 1z"/></svg>',
  moveToToday: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="12" x2="15" y2="12"/><polyline points="10.5 7.5 15 12 10.5 16.5"/><line x1="19" y1="6" x2="19" y2="18"/></svg>',
  chevronRight: '<svg class="ui-icon ui-icon-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>',
  chevronDown: '<svg class="ui-icon ui-icon-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>',
  subtask: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4v10a2 2 0 0 0 2 2h10"/><polyline points="14 12 18 16 14 20"/></svg>',
  copy: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  sortAsc: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="6 11 12 5 18 11"/></svg>',
  sortDesc: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><polyline points="6 13 12 19 18 13"/></svg>',
  unlink: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18.84 12.25l1.72-1.71a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M5.16 11.75l-1.72 1.71a5 5 0 0 0 7.07 7.07l1.72-1.71"/><line x1="8" y1="2" x2="8" y2="5"/><line x1="2" y1="8" x2="5" y2="8"/><line x1="16" y1="19" x2="16" y2="22"/><line x1="19" y1="16" x2="22" y2="16"/></svg>'
};

// ---------- App UI State ----------
let timer = null;
let syncClient = null;
let syncAuthMode = 'login'; // 'login' | 'register'
let pomoSnap = null;
let pomoSettings = { ...db.DEFAULT_SETTINGS };
let categories = [];
let queryResult = null;

let currentRange = 'daily'; // daily | weekly | monthly | yearly | all
let anchorDate = db.logicalTodayStr(0);
let selectedCategoryFilters = new Set(); // empty = all, -1 = uncategorized, >0 = category id
let selectedTagFilters = new Set(); // lowercase `#tag` keys for quick tag filter in mobile drawer
let selectedTagFilterDisplay = new Map(); // lowerKey -> display casing
let statusFilter = 'all';
let searchKeyword = '';
let searchMode = 'or'; // 'or' | 'and' for multi-keyword & `#tag` search in main task list
let filterDateFrom = null;
let filterDateTo = null;
let selectedTaskId = null;
let drawerMode = 'edit'; // 'edit' | 'copy'
let detailInitialSnapshot = null;
let detailCloseConfirmOpen = false;
let todayCompletedPomodoros = 0;
let newTaskCatId = null;
let detailCatId = null;
let detailCatExpanded = false;
let newTaskSchedule = { type: 'day', date: anchorDate };
let detailSchedule = { type: 'none', date: null };
let activePopoverCallback = null;
let popoverState = {
  mode: 'day',
  viewYear: new Date().getFullYear(),
  viewMonth: new Date().getMonth(),
  selectedType: 'day',
  selectedDate: anchorDate,
  noneLabel: '未排期',
  footerNoneLabel: '設為未排期'
};
let spSuppressClickUntil = 0;
let overdueExpanded = true;
let workedOtherExpanded = true;
const TASK_LIST_PAGE_SIZE = 60;
let taskListVisibleLimit = TASK_LIST_PAGE_SIZE;
let lastTaskListPaginationKey = '';
let detailOpenedAsOverdue = false;
let detailActionBusy = false;
let expandedFamilyParents = new Set(); // parentSyncId set expanded in week/month/year/all views
let detailParentSyncId = null;
let detailParentExpanded = false;
let detailParentCandidates = [];
let detailCurrentChildren = [];
let detailCurrentFamilySummary = null;
let detailSubtaskSchedule = { type: 'day', date: anchorDate };
let detailSubtasksExpanded = false;
let detailSubtasksDoneExpanded = false;
let detailLinkSubtaskOpen = false;
let detailLinkSubtaskCandidates = [];
const SUBTASK_SORT_DIR_KEY = 'ptw_subtask_sort_dir';
let detailSubtaskSortDir = (() => {
  try {
    return localStorage.getItem(SUBTASK_SORT_DIR_KEY) === 'desc' ? 'desc' : 'asc';
  } catch (_) {
    return 'asc';
  }
})();
let toastTimer = null;
const DISMISSED_QUALITY_KEY = 'ptw_dismissed_quality_sid';
let dismissedQualitySessionId = (() => {
  try {
    const raw = localStorage.getItem(DISMISSED_QUALITY_KEY);
    const n = raw ? Number(raw) : null;
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch (_) {
    return null;
  }
})();
function persistDismissedQualitySessionId(sid) {
  dismissedQualitySessionId = sid || null;
  try {
    if (dismissedQualitySessionId) {
      localStorage.setItem(DISMISSED_QUALITY_KEY, String(dismissedQualitySessionId));
    } else {
      localStorage.removeItem(DISMISSED_QUALITY_KEY);
    }
  } catch (_) {}
}
let pendingSoundSlot = null;
let pendingImportMode = 'merge';
let detailNotesReadonly = false;
let detailNotesReadonlyTimer = null;
let mobileBottomNavSuppressUntil = 0;
let mobileViewportResetTimers = [];
let lastLogicalToday = db.logicalTodayStr(0);
let dayRolloverTimer = null;
let dayRolloverInFlight = false;

function msUntilNextLogicalRollover(dayStartHour) {
  const now = new Date();
  const h = Math.max(0, Math.min(6, Number(dayStartHour) || 0));
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, 0, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return Math.max(2000, Math.min(86405000, next.getTime() - now.getTime() + 1500));
}

function scheduleNextDayRollover() {
  if (dayRolloverTimer) {
    clearTimeout(dayRolloverTimer);
    dayRolloverTimer = null;
  }
  const waitMs = msUntilNextLogicalRollover(pomoSettings ? pomoSettings.dayStartHour : 0);
  dayRolloverTimer = setTimeout(() => {
    dayRolloverTimer = null;
    checkLogicalDayRollover('timer');
  }, waitMs);
}

async function checkLogicalDayRollover(source = 'event') {
  const nextToday = todayStr();
  if (nextToday === lastLogicalToday) {
    if (source === 'timer' || !dayRolloverTimer) {
      scheduleNextDayRollover();
    }
    return;
  }
  if (dayRolloverInFlight) return;
  dayRolloverInFlight = true;
  const prevToday = lastLogicalToday;
  lastLogicalToday = nextToday;
  scheduleNextDayRollover();

  try {
    // Advance anchorDate ONLY if user was on yesterday's "today" (don't disrupt historical browsing)
    if (anchorDate === prevToday) {
      anchorDate = nextToday;
    }
    if (newTaskSchedule && newTaskSchedule.type === 'day' && newTaskSchedule.date === prevToday) {
      newTaskSchedule = { type: 'day', date: nextToday };
      const btnNewSched = document.getElementById('btnNewTaskSchedule');
      if (btnNewSched) renderScheduleButton(btnNewSched, newTaskSchedule);
    }
    if (mobileTaskOverviewOverride && mobileTaskOverviewOverride.anchorDate === prevToday) {
      mobileTaskOverviewOverride = { ...mobileTaskOverviewOverride, anchorDate: nextToday };
    }
    if (mobileLedgerOverviewOverride && mobileLedgerOverviewOverride.anchorDate === prevToday) {
      mobileLedgerOverviewOverride = { ...mobileLedgerOverviewOverride, anchorDate: nextToday };
    }
    // Update copyright year if calendar year rolled over
    const yr = formatCopyrightYear();
    document.querySelectorAll('.sig-year').forEach((el) => {
      if (el.textContent !== yr) el.textContent = yr;
    });

    // Silently refresh task list, ledger, stats & overview without closing open detail drawers or interrupting timer
    await refreshTasks();
    if (ledgerUI && typeof ledgerUI.handleDayRollover === 'function') {
      await ledgerUI.handleDayRollover(prevToday, nextToday);
    }
    statsUI.invalidateStatsSnapshot();
    ledgerStatsUI.invalidateSnapshot();
    if (ledgerStatsUI.isOpen()) {
      await ledgerStatsUI.refreshIfOpen();
    } else if (mobileOverviewDomain === 'ledger') {
      await ledgerStatsUI.renderMobileLedgerOverview(document.getElementById('mobileStatsOverviewCard'));
    } else {
      await statsUI.refreshStatsViews();
    }
  } catch (err) {
    console.warn('[dayRollover] refresh failed:', err);
  } finally {
    dayRolloverInFlight = false;
  }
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

function suppressBottomNavClicks(ms = 360) {
  mobileBottomNavSuppressUntil = Math.max(mobileBottomNavSuppressUntil, Date.now() + ms);
}

function linkifyNotesHtml(rawText) {
  const text = String(rawText || '');
  const urlRe = /https?:\/\/[^\s<>"']+/g;
  let out = '';
  let lastIdx = 0;
  let m;
  while ((m = urlRe.exec(text)) !== null) {
    if (m.index > lastIdx) {
      out += escapeHtml(text.slice(lastIdx, m.index));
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
  if (lastIdx < text.length) {
    out += escapeHtml(text.slice(lastIdx));
  }
  return out;
}

function setDetailNotesReadonly(isReadonly, opts = {}) {
  if (detailNotesReadonlyTimer) {
    clearTimeout(detailNotesReadonlyTimer);
    detailNotesReadonlyTimer = null;
  }
  detailNotesReadonly = Boolean(isReadonly);
  const drawerEl = document.getElementById('detailDrawer');
  const notesEl = document.getElementById('detailNotes');
  const readonlyEl = document.getElementById('detailNotesReadonly');
  const toggleBtn = document.getElementById('btnToggleDetailNotesReadonly');
  const clearBtn = document.getElementById('btnClearDetailNotes');

  if (detailNotesReadonly) {
    if (toggleBtn) {
      toggleBtn.textContent = '[回編輯]';
      toggleBtn.classList.add('is-readonly');
      toggleBtn.title = '切回編輯模式';
    }
    if (clearBtn) clearBtn.disabled = true;
    if (readonlyEl && notesEl) {
      readonlyEl.innerHTML = linkifyNotesHtml(notesEl.value);
    }

    const active = document.activeElement;
    const activeTag = active ? String(active.tagName || '').toUpperCase() : '';
    const wasFocused = Boolean(
      active
      && drawerEl
      && drawerEl.contains(active)
      && (active === notesEl || activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT')
    );

    const commitReadonlyDom = () => {
      if (!detailNotesReadonly) return;
      if (readonlyEl && notesEl) {
        readonlyEl.innerHTML = linkifyNotesHtml(notesEl.value);
        readonlyEl.classList.remove('hidden');
      }
      notesEl?.classList.add('hidden');
      if (window.innerWidth <= 900) {
        resetMobileViewportScrollSoon();
        nudgeDrawerBodyScroll(drawerEl);
      }
    };

    if (wasFocused && opts.deferHideIfFocused) {
      if (typeof active.blur === 'function') active.blur();
      resetMobileViewportScrollSoon();
      detailNotesReadonlyTimer = setTimeout(() => {
        detailNotesReadonlyTimer = null;
        commitReadonlyDom();
      }, 120);
    } else {
      commitReadonlyDom();
    }
  } else {
    readonlyEl?.classList.add('hidden');
    notesEl?.classList.remove('hidden');
    if (toggleBtn) {
      toggleBtn.textContent = '[轉唯讀]';
      toggleBtn.classList.remove('is-readonly');
      toggleBtn.title = '切換唯讀模式（方便選取文字與點擊網址）';
    }
    if (clearBtn) clearBtn.disabled = false;
  }
}

const CALENDAR_SVG = `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="14" height="12.5" rx="2"></rect><line x1="3" y1="8.5" x2="17" y2="8.5"></line><line x1="7" y1="2.5" x2="7" y2="5.5"></line><line x1="13" y1="2.5" x2="13" y2="5.5"></line><circle cx="7" cy="12" r="0.9" fill="currentColor" stroke="none"></circle><circle cx="10" cy="12" r="0.9" fill="currentColor" stroke="none"></circle><circle cx="13" cy="12" r="0.9" fill="currentColor" stroke="none"></circle><circle cx="7" cy="14.6" r="0.9" fill="currentColor" stroke="none"></circle><circle cx="10" cy="14.6" r="0.9" fill="currentColor" stroke="none"></circle></svg>`;

// ---------- Date & Format Helpers ----------
function todayStr() {
  return db.logicalTodayStr(pomoSettings ? pomoSettings.dayStartHour : 0);
}

function parseYmdSafe(s) {
  return db.parseYmd(s) || db.parseYmd(todayStr()) || new Date();
}

function weekdayZh(ymd) {
  const names = ['日', '一', '二', '三', '四', '五', '六'];
  return names[parseYmdSafe(ymd).getDay()];
}

function mondayOfYmd(ymd) {
  const d = parseYmdSafe(ymd);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return db.formatYmd(d);
}

function formatWeekRangeShort(mondayYmd) {
  const mon = parseYmdSafe(mondayYmd);
  const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
  const m1 = String(mon.getMonth() + 1).padStart(2, '0');
  const d1 = String(mon.getDate()).padStart(2, '0');
  const m2 = String(sun.getMonth() + 1).padStart(2, '0');
  const d2 = String(sun.getDate()).padStart(2, '0');
  return `${m1}/${d1}～${m2}/${d2}`;
}

function formatScheduleLabel(type, date) {
  if (!date || type === 'none') return '未排期';
  if (type === 'week') return `${formatWeekRangeShort(date)} (週)`;
  if (type === 'month') {
    const [y, m] = date.split('-');
    return `${y}年${Number(m)}月`;
  }
  if (type === 'year') return `${date.slice(0, 4)}年`;
  return date;
}

function formatRepeatLabel(rule, interval) {
  switch (rule) {
    case 'daily': return '每天';
    case 'weekdays': return '週一～五';
    case 'weekly': return '每週';
    case 'monthly': return '每月';
    case 'yearly': return '每年';
    case 'custom_days': return `每 ${Math.max(1, Number(interval) || 1)} 天`;
    default: return '';
  }
}

function formatCountdown(secs) {
  const s = Math.max(0, Math.floor(secs || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function formatDurationZh(mins) {
  const m = Math.max(0, Math.round(Number(mins) || 0));
  if (m < 60) return `${m}分`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r > 0 ? `${h}小時${r}分` : `${h}小時`;
}

function formatDurationShortZh(mins) {
  const m = Math.max(0, Math.round(Number(mins) || 0));
  if (m < 60) return `${m}分`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r > 0 ? `${h}時${r}分` : `${h}時`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function downloadBlob(content, fileName, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showToast(msg, options) {
  const el = document.getElementById('toast');
  if (!el) return;
  const opts = options || {};
  const actions = Array.isArray(opts.actions) ? opts.actions : [];
  const duration = typeof opts.duration === 'number'
    ? opts.duration
    : (actions.length > 0 ? 8000 : 2600);

  el.innerHTML = '';
  const msgSpan = document.createElement('span');
  msgSpan.textContent = msg;
  el.appendChild(msgSpan);

  if (actions.length > 0) {
    const wrap = document.createElement('span');
    wrap.className = 'toast-actions';
    for (const act of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action-btn';
      btn.textContent = act.label;
      btn.addEventListener('click', async () => {
        if (toastTimer) clearTimeout(toastTimer);
        el.classList.add('hidden');
        if (typeof act.onClick === 'function') {
          await act.onClick();
        }
      });
      wrap.appendChild(btn);
    }
    el.appendChild(wrap);
  }

  el.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
}

// ---------- Schedule Popover ----------
function renderScheduleButton(btnEl, sched) {
  if (!btnEl) return;
  const label = formatScheduleLabel(sched.type, sched.date);
  btnEl.innerHTML = `${CALENDAR_SVG}<span>${escapeHtml(label)}</span>`;
}

function closeSchedulePopover() {
  const pop = document.getElementById('schedulePopover');
  const backdrop = document.getElementById('popoverBackdrop');
  if (pop) {
    pop.classList.add('hidden');
    pop.classList.remove('is-ledger-theme');
  }
  if (backdrop) backdrop.classList.add('hidden');
  activePopoverCallback = null;
}

function openSchedulePopover(anchorBtn, currentSched, onApply, options = {}) {
  closeAllCustomDropdowns();
  const pop = document.getElementById('schedulePopover');
  const backdrop = document.getElementById('popoverBackdrop');
  if (!pop) return;

  activePopoverCallback = onApply;
  const baseDate = currentSched.date
    ? (currentSched.type === 'year'
      ? `${currentSched.date.slice(0, 4)}-01-01`
      : currentSched.type === 'month'
        ? `${currentSched.date.slice(0, 7)}-01`
        : currentSched.date)
    : anchorDate;
  const d = parseYmdSafe(baseDate);

  popoverState = {
    mode: options.dayOnly ? 'day' : (currentSched.type === 'none' ? 'day' : currentSched.type),
    viewYear: d.getFullYear(),
    viewMonth: d.getMonth(),
    selectedType: currentSched.type,
    selectedDate: currentSched.date,
    noneLabel: options.noneLabel || '未排期',
    footerNoneLabel: options.footerNoneLabel || '設為未排期',
    dayOnly: Boolean(options.dayOnly)
  };

  renderSchedulePopover();
  pop.classList.toggle('is-ledger-theme', options.theme === 'ledger');
  pop.classList.remove('hidden');

  if (window.innerWidth <= 900) {
    if (backdrop) backdrop.classList.remove('hidden');
    pop.style.left = '';
    pop.style.top = '';
  } else {
    if (backdrop) backdrop.classList.add('hidden');
    const rect = anchorBtn.getBoundingClientRect();
    const popW = pop.offsetWidth || 280;
    const popH = pop.offsetHeight || 300;
    let left = rect.left;
    let top = rect.bottom + 5;
    if (left + popW > window.innerWidth - 10) {
      left = Math.max(10, window.innerWidth - popW - 10);
    }
    if (top + popH > window.innerHeight - 10) {
      top = Math.max(10, rect.top - popH - 5);
    }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }
}

function shiftSchedulePopoverView(delta) {
  const mode = popoverState.mode;
  if (mode === 'day' || mode === 'week') {
    popoverState.viewMonth += delta;
    if (popoverState.viewMonth < 0) {
      popoverState.viewMonth = 11;
      popoverState.viewYear -= 1;
    } else if (popoverState.viewMonth > 11) {
      popoverState.viewMonth = 0;
      popoverState.viewYear += 1;
    }
  } else if (mode === 'month') {
    popoverState.viewYear += delta;
  } else if (mode === 'year') {
    popoverState.viewYear += delta * 12;
  }
  renderSchedulePopover();
}

function renderSchedulePopover() {
  const pop = document.getElementById('schedulePopover');
  if (!pop) return;

  const { viewYear, viewMonth, selectedType, selectedDate, dayOnly } = popoverState;
  const mode = dayOnly ? 'day' : popoverState.mode;
  const noneLabel = escapeHtml(popoverState.noneLabel || '未排期');
  const footerNoneLabel = escapeHtml(popoverState.footerNoneLabel || '設為未排期');
  const today = todayStr();
  const thisMonday = mondayOfYmd(today);

  let html = dayOnly ? '' : `
    <div class="sp-modes">
      <button type="button" class="sp-mode-btn ${mode === 'day' ? 'active' : ''}" data-sp-mode="day">日</button>
      <button type="button" class="sp-mode-btn ${mode === 'week' ? 'active' : ''}" data-sp-mode="week">週</button>
      <button type="button" class="sp-mode-btn ${mode === 'month' ? 'active' : ''}" data-sp-mode="month">月</button>
      <button type="button" class="sp-mode-btn ${mode === 'year' ? 'active' : ''}" data-sp-mode="year">年</button>
      <button type="button" class="sp-mode-btn ${selectedType === 'none' ? 'active' : ''}" data-sp-mode="none">${noneLabel}</button>
    </div>
  `;

  if (mode === 'day' || mode === 'week') {
    html += `
      <div class="sp-nav">
        <button type="button" class="btn sm" id="spPrev">◀</button>
        <span class="sp-nav-title">${viewYear} 年 ${viewMonth + 1} 月</span>
        <button type="button" class="btn sm" id="spNext">▶</button>
      </div>
      <div class="sp-weekdays">
        <span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span>
      </div>
      <div class="sp-days-grid ${mode === 'week' ? 'week-mode' : 'day-mode'}">
    `;

    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const firstDayOffset = (firstOfMonth.getDay() + 6) % 7;
    const gridStart = new Date(viewYear, viewMonth, 1 - firstDayOffset);

    for (let w = 0; w < 6; w++) {
      const weekMon = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + w * 7);
      const weekMonYmd = db.formatYmd(weekMon);
      const isSelectedWeek = mode === 'week' && selectedType === 'week' && selectedDate === weekMonYmd;

      html += `<div class="cal-week-row ${isSelectedWeek ? 'selected-week' : ''}" data-monday="${weekMonYmd}">`;
      for (let i = 0; i < 7; i++) {
        const cellDate = new Date(weekMon.getFullYear(), weekMon.getMonth(), weekMon.getDate() + i);
        const cellYmd = db.formatYmd(cellDate);
        const isOther = cellDate.getMonth() !== viewMonth;
        const isToday = cellYmd === today;
        const isSelDay = mode === 'day' && selectedType === 'day' && selectedDate === cellYmd;
        html += `
          <div class="cal-day ${isOther ? 'other-month' : ''} ${isToday ? 'today' : ''} ${isSelDay ? 'selected-day' : ''}"
               data-day="${cellYmd}">
            ${cellDate.getDate()}
          </div>
        `;
      }
      html += `</div>`;
    }
    html += `</div>`;
    html += `
      <div class="sp-footer">
        <button type="button" class="btn sm" id="spQuickNow">${mode === 'week' ? '選擇本週' : '選擇今天'}</button>
        <button type="button" class="btn sm" id="spSetNone">${footerNoneLabel}</button>
      </div>
    `;
  } else if (mode === 'month') {
    html += `
      <div class="sp-nav">
        <button type="button" class="btn sm" id="spPrev">◀</button>
        <span class="sp-nav-title">${viewYear} 年</span>
        <button type="button" class="btn sm" id="spNext">▶</button>
      </div>
      <div class="sp-grid-4">
    `;
    for (let m = 1; m <= 12; m++) {
      const ym = `${viewYear}-${String(m).padStart(2, '0')}`;
      const isSel = selectedType === 'month' && selectedDate === ym;
      html += `<button type="button" class="sp-cell-btn ${isSel ? 'selected' : ''}" data-month="${ym}">${m} 月</button>`;
    }
    html += `
      </div>
      <div class="sp-footer">
        <button type="button" class="btn sm" id="spQuickNow">選擇本月</button>
        <button type="button" class="btn sm" id="spSetNone">${footerNoneLabel}</button>
      </div>
    `;
  } else if (mode === 'year') {
    const startY = Math.floor(viewYear / 12) * 12;
    html += `
      <div class="sp-nav">
        <button type="button" class="btn sm" id="spPrev">◀</button>
        <span class="sp-nav-title">${startY} ～ ${startY + 11}</span>
        <button type="button" class="btn sm" id="spNext">▶</button>
      </div>
      <div class="sp-grid-4">
    `;
    for (let y = startY; y < startY + 12; y++) {
      const ys = String(y);
      const isSel = selectedType === 'year' && selectedDate === ys;
      html += `<button type="button" class="sp-cell-btn ${isSel ? 'selected' : ''}" data-year="${ys}">${y}</button>`;
    }
    html += `
      </div>
      <div class="sp-footer">
        <button type="button" class="btn sm" id="spQuickNow">選擇今年</button>
        <button type="button" class="btn sm" id="spSetNone">${footerNoneLabel}</button>
      </div>
    `;
  }

  pop.innerHTML = html;

  pop.querySelectorAll('.sp-mode-btn[data-sp-mode]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const m = btn.dataset.spMode;
      if (m === 'none') {
        if (activePopoverCallback) activePopoverCallback({ type: 'none', date: null });
        closeSchedulePopover();
        return;
      }
      popoverState.mode = m;
      renderSchedulePopover();
    });
  });

  const prevBtn = document.getElementById('spPrev');
  const nextBtn = document.getElementById('spNext');
  if (prevBtn) {
    prevBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      shiftSchedulePopoverView(-1);
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      shiftSchedulePopoverView(1);
    });
  }

  if (mode === 'day') {
    pop.querySelectorAll('.cal-day[data-day]').forEach((cell) => {
      cell.addEventListener('click', (e) => {
        e.stopPropagation();
        if (activePopoverCallback) activePopoverCallback({ type: 'day', date: cell.dataset.day });
        closeSchedulePopover();
      });
    });
  } else if (mode === 'week') {
    pop.querySelectorAll('.cal-week-row[data-monday]').forEach((row) => {
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        if (activePopoverCallback) activePopoverCallback({ type: 'week', date: row.dataset.monday });
        closeSchedulePopover();
      });
    });
  } else if (mode === 'month') {
    pop.querySelectorAll('.sp-cell-btn[data-month]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (activePopoverCallback) activePopoverCallback({ type: 'month', date: btn.dataset.month });
        closeSchedulePopover();
      });
    });
  } else if (mode === 'year') {
    pop.querySelectorAll('.sp-cell-btn[data-year]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (activePopoverCallback) activePopoverCallback({ type: 'year', date: btn.dataset.year });
        closeSchedulePopover();
      });
    });
  }

  const quickNow = document.getElementById('spQuickNow');
  if (quickNow) {
    quickNow.addEventListener('click', (e) => {
      e.stopPropagation();
      const nowD = new Date();
      if (mode === 'day') {
        if (activePopoverCallback) activePopoverCallback({ type: 'day', date: today });
      } else if (mode === 'week') {
        if (activePopoverCallback) activePopoverCallback({ type: 'week', date: thisMonday });
      } else if (mode === 'month') {
        const ym = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}`;
        if (activePopoverCallback) activePopoverCallback({ type: 'month', date: ym });
      } else if (mode === 'year') {
        if (activePopoverCallback) activePopoverCallback({ type: 'year', date: String(nowD.getFullYear()) });
      }
      closeSchedulePopover();
    });
  }

  const setNone = document.getElementById('spSetNone');
  if (setNone) {
    setNone.addEventListener('click', (e) => {
      e.stopPropagation();
      if (activePopoverCallback) activePopoverCallback({ type: 'none', date: null });
      closeSchedulePopover();
    });
  }
}

// ---------- Focus Quality 3-State Toggle ----------
function renderQualityToggleHtml(sessionId, currentQuality, mini) {
  const q = currentQuality || '';
  const opts = [
    { key: 'distracted', label: '分心' },
    { key: 'normal', label: '普通' },
    { key: 'flow', label: '心流' }
  ];
  const buttons = opts.map((o) => `
    <button type="button"
            class="q-seg ${q === o.key ? 'active' : ''}"
            data-quality="${o.key}"
            title="${q === o.key ? '再次點擊可清除紀錄' : `標記為「${o.label}」（可拖曳滑選）`}">${o.label}</button>
  `).join('');
  return `<div class="quality-toggle ${mini ? 'mini' : ''}" data-session-id="${sessionId}" data-current-quality="${escapeHtml(q)}">${buttons}</div>`;
}

function wireQualityToggles(rootEl, onUpdated) {
  if (!rootEl) return;
  rootEl.querySelectorAll('.quality-toggle[data-session-id]').forEach((wrap) => {
    const sessionId = Number(wrap.dataset.sessionId);
    if (!sessionId) return;

    const applyQuality = async (nextQuality) => {
      try {
        const updated = await db.updateSessionFocusQuality(sessionId, nextQuality);
        timer.syncLastWorkSessionQuality(sessionId, updated.focusQuality);
        const val = updated.focusQuality || '';
        wrap.dataset.currentQuality = val;
        wrap.querySelectorAll('.q-seg').forEach((seg) => {
          const isAct = seg.dataset.quality === val;
          seg.classList.toggle('active', isAct);
          seg.title = isAct ? '再次點擊可清除紀錄' : `標記為「${seg.textContent}」（可拖曳滑選）`;
        });
        if (onUpdated) onUpdated(updated);
      } catch (err) {
        showToast(String(err.message || err));
      }
    };

    const segFromPoint = (clientX) => {
      const segs = [...wrap.querySelectorAll('.q-seg')];
      for (const seg of segs) {
        const rect = seg.getBoundingClientRect();
        if (clientX >= rect.left && clientX <= rect.right) return seg;
      }
      return null;
    };

    wrap.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();

      const startSeg = e.target.closest('.q-seg') || segFromPoint(e.clientX);
      if (!startSeg) return;
      const startQuality = startSeg.dataset.quality;
      const origQuality = wrap.dataset.currentQuality || '';
      let hoveredQuality = startQuality;
      let dragged = false;

      const highlightPreview = (q) => {
        wrap.querySelectorAll('.q-seg').forEach((seg) => {
          seg.classList.toggle('active', seg.dataset.quality === q);
        });
      };

      const onMove = (me) => {
        const overSeg = segFromPoint(me.clientX);
        if (overSeg && overSeg.dataset.quality !== hoveredQuality) {
          hoveredQuality = overSeg.dataset.quality;
          dragged = true;
          highlightPreview(hoveredQuality);
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);

        const finalQuality = (!dragged && origQuality === startQuality) ? null : hoveredQuality;
        applyQuality(finalQuality);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  });
}

// ---------- Pomodoro Header Rendering ----------
function renderPomodoro() {
  if (!pomoSnap) return;

  const timerEl = document.getElementById('timerDisplay');
  const toggleBtn = document.getElementById('btnPomoToggle');
  const fillEl = document.getElementById('pomoProgressFill');
  const activeLabel = document.getElementById('activeTaskLabel');
  const cycleInfo = document.getElementById('cycleInfo');

  timerEl.textContent = formatCountdown(pomoSnap.remainingSeconds);

  const isBreak = pomoSnap.phase === 'shortBreak' || pomoSnap.phase === 'longBreak';
  const stateColorClass = pomoSnap.status === 'paused' ? 'paused' : (isBreak ? 'break' : 'work');
  timerEl.className = 'timer-display ' + stateColorClass;

  // Sync mobile running mini-bar & bottom tab indicator
  const pomoHeaderEl = document.getElementById('pomoHeader');
  const shouldShowBreakQuality = isBreak
    && Boolean(pomoSnap.lastWorkSessionId)
    && dismissedQualitySessionId !== pomoSnap.lastWorkSessionId
    && !pomoSnap.lastWorkSessionQuality;
  const hasActiveTimer = pomoSnap.status !== 'idle' || shouldShowBreakQuality;
  if (pomoHeaderEl) {
    pomoHeaderEl.classList.toggle('has-active-timer', hasActiveTimer);
  }
  const tabDotEl = document.getElementById('tabTimerRunningDot');
  const tabLabelEl = document.getElementById('tabTimerLabel');
  if (tabDotEl) {
    tabDotEl.className = 'tab-running-dot ' + stateColorClass + (pomoSnap.status === 'idle' ? ' hidden' : '');
  }
  if (tabLabelEl) {
    tabLabelEl.textContent = pomoSnap.status !== 'idle'
      ? formatCountdown(pomoSnap.remainingSeconds)
      : '番茄鐘';
  }

  const miniTimerEl = document.getElementById('miniTimerDisplay');
  const miniDotEl = document.getElementById('miniPhaseDot');
  const miniTaskEl = document.getElementById('miniActiveTask');
  const miniToggleBtn = document.getElementById('btnMiniPomoToggle');
  if (miniTimerEl) {
    miniTimerEl.textContent = formatCountdown(pomoSnap.remainingSeconds);
    miniTimerEl.className = 'mini-timer-display ' + stateColorClass;
  }
  if (miniDotEl) {
    miniDotEl.className = 'mini-phase-dot ' + stateColorClass;
  }
  if (miniTaskEl) {
    if (pomoSnap.activeTaskId && pomoSnap.activeTaskTitle) {
      miniTaskEl.textContent = pomoSnap.activeTaskTitle;
    } else if (pomoSnap.phase === 'shortBreak') {
      miniTaskEl.textContent = '短休息';
    } else if (pomoSnap.phase === 'longBreak') {
      miniTaskEl.textContent = '長休息';
    } else {
      miniTaskEl.textContent = '自由專注';
    }
  }
  if (miniToggleBtn) {
    miniToggleBtn.innerHTML = pomoSnap.status === 'running' ? UI_ICONS.pause : UI_ICONS.play;
    miniToggleBtn.className = 'btn mini-play-btn ' + (isBreak ? 'break-btn' : 'work-btn');
  }
  const miniAuxBtn = document.getElementById('btnMiniPomoAux');
  if (miniAuxBtn) {
    const elapsedMini = Math.max(0, (pomoSnap.totalSeconds || 0) - (pomoSnap.remainingSeconds || 0));
    if (isBreak) {
      miniAuxBtn.dataset.auxMode = 'skip';
      miniAuxBtn.title = '跳過休息，回到專注階段';
      miniAuxBtn.innerHTML = `${UI_ICONS.skip}<span>跳過</span>`;
    } else if (pomoSnap.status !== 'idle' && elapsedMini >= 60) {
      miniAuxBtn.dataset.auxMode = 'settle';
      miniAuxBtn.title = '提前結算並記錄已專注分鐘數';
      miniAuxBtn.innerHTML = `${UI_ICONS.stop}<span>結算</span>`;
    } else {
      miniAuxBtn.dataset.auxMode = 'reset';
      miniAuxBtn.title = '重設目前專注階段';
      miniAuxBtn.innerHTML = `${UI_ICONS.reset}<span>重設</span>`;
    }
  }

  document.querySelectorAll('#phaseTabs .phase-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.phase === pomoSnap.phase);
  });

  if (pomoSnap.status === 'running') {
    toggleBtn.innerHTML = `${UI_ICONS.pause} 暫停`;
  } else if (pomoSnap.status === 'paused') {
    toggleBtn.innerHTML = `${UI_ICONS.play} 繼續`;
  } else {
    toggleBtn.innerHTML = `${UI_ICONS.play} 開始`;
  }
  toggleBtn.className = 'btn ' + (isBreak ? 'break-btn' : 'work-btn');

  const elapsed = Math.max(0, (pomoSnap.totalSeconds || 0) - (pomoSnap.remainingSeconds || 0));
  const canSettle = pomoSnap.phase === 'work' && pomoSnap.status !== 'idle' && elapsed >= 60;
  const settleBtn = document.getElementById('btnPomoSettle');
  if (settleBtn) {
    settleBtn.classList.toggle('hidden', !canSettle);
  }

  const total = Math.max(1, pomoSnap.totalSeconds || 1);
  const doneRatio = Math.max(0, Math.min(1, 1 - (pomoSnap.remainingSeconds / total)));
  fillEl.style.width = `${(doneRatio * 100).toFixed(1)}%`;
  fillEl.style.backgroundColor = pomoSnap.status === 'paused'
    ? '#cfa055'
    : (isBreak ? '#6e9e83' : '#d0634f');

  if (pomoSnap.activeTaskId && pomoSnap.activeTaskTitle) {
    const hasEst = pomoSnap.activeTaskEstimatedPomodoros !== null && pomoSnap.activeTaskEstimatedPomodoros !== undefined;
    const estPart = hasEst ? `/${pomoSnap.activeTaskEstimatedPomodoros}` : '';
    activeLabel.innerHTML = `
      <span class="active-task-badge">
        <span title="${escapeHtml(pomoSnap.activeTaskTitle)}">${escapeHtml(pomoSnap.activeTaskTitle)}</span>
        <small>${UI_ICONS.tomato} ${pomoSnap.activeTaskCompletedPomodoros}${estPart}</small>
        <button type="button" class="unbind-btn" id="btnUnbindTask" title="解除綁定（切換回自由專注）">✕</button>
      </span>
    `;
    const unbindBtn = document.getElementById('btnUnbindTask');
    if (unbindBtn) {
      unbindBtn.addEventListener('click', async () => {
        await timer.selectTask(null, false);
        renderTaskList();
      });
    }
  } else {
    activeLabel.textContent = '自由專注（未綁定任務）';
  }

  const interval = pomoSettings ? pomoSettings.longBreakInterval : 4;
  const cycleText = (pomoSettings && pomoSettings.longBreakEnabled)
    ? `本輪進度：${pomoSnap.completedCyclesInRound} / ${interval} 顆番茄`
    : `本日番茄輪次：${todayCompletedPomodoros} 顆番茄`;
  cycleInfo.textContent = cycleText;

  const mobileCycleEl = document.getElementById('mobileCycleInfo');
  const mobileSettleBtn = document.getElementById('btnMobilePomoSettle');
  const mobileSettleLabel = document.getElementById('mobileSettleLabel');
  if (mobileCycleEl) {
    mobileCycleEl.textContent = cycleText;
    mobileCycleEl.classList.toggle('hidden', canSettle);
  }
  if (mobileSettleBtn) {
    mobileSettleBtn.classList.toggle('hidden', !canSettle);
  }
  if (mobileSettleLabel && canSettle) {
    mobileSettleLabel.textContent = (pomoSettings && pomoSettings.longBreakEnabled)
      ? `提前結算 · ${pomoSnap.completedCyclesInRound}/${interval}`
      : '提前結算';
  }

  const breakQualityRow = document.getElementById('breakQualityRow');
  if (breakQualityRow) {
    if (shouldShowBreakQuality) {
      const taskLabel = pomoSnap.lastWorkSessionTitle
        ? `剛才專注「${pomoSnap.lastWorkSessionTitle}」品質：`
        : '剛才這輪專注品質：';
      const curSid = Number(breakQualityRow.dataset.renderedSid || 0);
      const curQ = breakQualityRow.dataset.renderedQ || '';
      const nextQ = pomoSnap.lastWorkSessionQuality || '';
      if (breakQualityRow.classList.contains('hidden') || curSid !== pomoSnap.lastWorkSessionId || curQ !== nextQ) {
        breakQualityRow.dataset.renderedSid = String(pomoSnap.lastWorkSessionId);
        breakQualityRow.dataset.renderedQ = nextQ;
        breakQualityRow.innerHTML = `
          <span class="break-quality-label" title="${escapeHtml(taskLabel)}">✨ ${escapeHtml(taskLabel)}</span>
          <div class="break-quality-actions">
            ${renderQualityToggleHtml(pomoSnap.lastWorkSessionId, nextQ, false)}
            <button type="button" class="break-quality-close" id="btnDismissBreakQuality" title="略過並關閉">✕</button>
          </div>
        `;
        breakQualityRow.classList.remove('hidden');
        document.getElementById('btnDismissBreakQuality')?.addEventListener('click', () => {
          persistDismissedQualitySessionId(pomoSnap.lastWorkSessionId);
          breakQualityRow.classList.add('hidden');
          if (pomoHeaderEl && pomoSnap.status === 'idle') {
            pomoHeaderEl.classList.remove('has-active-timer');
          }
        });
        wireQualityToggles(breakQualityRow, (updated) => {
          breakQualityRow.dataset.renderedQ = updated.focusQuality || '';
          if (updated.focusQuality) {
            persistDismissedQualitySessionId(updated.id);
            setTimeout(() => {
              breakQualityRow.classList.add('hidden');
              if (pomoHeaderEl && pomoSnap && pomoSnap.status === 'idle') {
                pomoHeaderEl.classList.remove('has-active-timer');
              }
            }, 220);
          }
        });
      }
    } else {
      breakQualityRow.classList.add('hidden');
      breakQualityRow.dataset.renderedSid = '';
      breakQualityRow.dataset.renderedQ = '';
    }
  }
}

// ---------- Categories Rendering ----------
function getCategoryById(id) {
  return categories.find((c) => c.id === id) || null;
}

function getOrderedCategoriesHierarchy(list = categories) {
  const active = list || [];
  const bySyncId = new Map(active.filter((c) => c.syncId).map((c) => [c.syncId, c]));
  const childrenByParent = new Map();
  const roots = [];

  for (const c of active) {
    const parent = c.parentSyncId ? bySyncId.get(c.parentSyncId) : null;
    if (parent && parent.syncId !== c.syncId && !parent.parentSyncId) {
      if (!childrenByParent.has(parent.syncId)) childrenByParent.set(parent.syncId, []);
      childrenByParent.get(parent.syncId).push(c);
    } else {
      roots.push(c);
    }
  }

  const ordered = [];
  for (const root of roots) {
    const kids = childrenByParent.get(root.syncId) || [];
    ordered.push({ cat: root, isChild: false, parent: null, hasChildren: kids.length > 0 });
    for (const child of kids) {
      ordered.push({ cat: child, isChild: true, parent: root, hasChildren: false });
    }
  }
  return ordered;
}

function closeAllCustomDropdowns() {
  document.querySelectorAll('.custom-select-menu').forEach((m) => m.classList.add('hidden'));
}

function renderCustomCategoryDropdown(containerEl, selectedId, includeManage, onSelect) {
  if (!containerEl) return;
  const selectedCat = selectedId ? getCategoryById(selectedId) : null;
  const parentOfSelected = selectedCat && selectedCat.parentSyncId
    ? categories.find((c) => c.syncId === selectedCat.parentSyncId)
    : null;
  const triggerDot = selectedCat
    ? `<span class="color-dot" style="background:${escapeHtml(selectedCat.color)}"></span>`
    : '';
  const triggerLabel = selectedCat
    ? escapeHtml(parentOfSelected ? `${parentOfSelected.name} › ${selectedCat.name}` : selectedCat.name)
    : '無分類';

  let optionsHtml = `
    <div class="custom-select-option ${selectedId === null ? 'selected' : ''}" data-val="">
      <span>無分類</span>
    </div>
  `;
  const ordered = getOrderedCategoriesHierarchy(categories);
  for (const item of ordered) {
    const c = item.cat;
    const prefix = item.isChild ? '<span class="cs-child-prefix">↳</span>' : '';
    optionsHtml += `
      <div class="custom-select-option ${item.isChild ? 'is-child-opt' : 'is-root-opt'} ${selectedId === c.id ? 'selected' : ''}" data-val="${c.id}">
        ${prefix}
        <span class="color-dot" style="background:${escapeHtml(c.color)}"></span>
        <span>${escapeHtml(c.name)}</span>
      </div>
    `;
  }
  if (includeManage) {
    optionsHtml += `
      <div class="custom-select-option manage-opt" data-val="__manage__">
        <span>+ 管理分類…</span>
      </div>
    `;
  }

  containerEl.innerHTML = `
    <button type="button" class="custom-select-trigger">
      ${triggerDot}
      <span class="cs-label">${triggerLabel}</span>
    </button>
    <div class="custom-select-menu hidden">${optionsHtml}</div>
  `;

  const trigger = containerEl.querySelector('.custom-select-trigger');
  const menu = containerEl.querySelector('.custom-select-menu');

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasHidden = menu.classList.contains('hidden');
    closeAllCustomDropdowns();
    if (wasHidden) menu.classList.remove('hidden');
  });

  menu.querySelectorAll('.custom-select-option').forEach((opt) => {
    opt.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.classList.add('hidden');
      const raw = opt.dataset.val;
      if (raw === '__manage__') onSelect('__manage__');
      else if (raw === '') onSelect(null);
      else onSelect(Number(raw));
    });
  });
}

function renderCategoryUI() {
  const chipsEl = document.getElementById('categoryChips');
  const allChipEl = document.getElementById('catChipAll');
  const ordered = getOrderedCategoriesHierarchy(categories);
  const visibleOrdered = ordered.filter((item) => !item.cat.isHidden && !(item.parent && item.parent.isHidden));

  if (allChipEl) {
    allChipEl.classList.toggle('active', selectedCategoryFilters.size === 0);
  }

  let html = `
    <button type="button" class="chip ${selectedCategoryFilters.has(-1) ? 'active' : ''}" data-cat="none">未分類</button>
  `;
  for (const item of visibleOrdered) {
    const c = item.cat;
    const isAct = selectedCategoryFilters.has(c.id);
    const childClass = item.isChild ? ' chip-child' : (item.hasChildren ? ' chip-parent' : '');
    const titleAttr = item.parent ? ` title="${escapeHtml(item.parent.name)} › ${escapeHtml(c.name)}"` : '';
    const prefix = item.isChild ? '<span class="chip-child-arrow">↳</span>' : '';
    html += `
      <button type="button" class="chip${childClass} ${isAct ? 'active' : ''}" data-cat="${c.id}"${titleAttr}>
        ${prefix}<span class="color-dot" style="background:${escapeHtml(c.color)}"></span>
        ${escapeHtml(c.name)}
      </button>
    `;
  }
  chipsEl.innerHTML = html;

  const toggleCategoryFilterValue = (val) => {
    if (val === 'all') {
      selectedCategoryFilters.clear();
    } else {
      const id = val === 'none' ? -1 : Number(val);
      if (selectedCategoryFilters.has(id)) selectedCategoryFilters.delete(id);
      else selectedCategoryFilters.add(id);
    }
    renderCategoryUI();
    refreshTasks();
  };

  chipsEl.querySelectorAll('.chip[data-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      toggleCategoryFilterValue(btn.dataset.cat);
    });
  });

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(updateCategoryScrollArrows);
  } else {
    updateCategoryScrollArrows();
  }

  // Sync mobile filter bottom sheet category chips (multi-select)
  const mobileChipsEl = document.getElementById('mobileFilterCategoryChips');
  if (mobileChipsEl) {
    let mHtml = `
      <button type="button" class="chip ${selectedCategoryFilters.size === 0 ? 'active' : ''}" data-cat="all">全部</button>
      <button type="button" class="chip ${selectedCategoryFilters.has(-1) ? 'active' : ''}" data-cat="none">未分類</button>
    `;
    for (const item of visibleOrdered) {
      const c = item.cat;
      const isAct = selectedCategoryFilters.has(c.id);
      const childClass = item.isChild ? ' chip-child' : (item.hasChildren ? ' chip-parent' : '');
      const prefix = item.isChild ? '<span class="chip-child-arrow">↳</span>' : '';
      mHtml += `
        <button type="button" class="chip${childClass} ${isAct ? 'active' : ''}" data-cat="${c.id}">
          ${prefix}<span class="color-dot" style="background:${escapeHtml(c.color)}"></span>
          ${escapeHtml(c.name)}
        </button>
      `;
    }
    mobileChipsEl.innerHTML = mHtml;
    mobileChipsEl.querySelectorAll('.chip[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        toggleCategoryFilterValue(btn.dataset.cat);
      });
    });
  }

  renderMobileFilterTagChips();

  renderMobileActiveFilters();

  if (newTaskCatId !== null && !getCategoryById(newTaskCatId)) newTaskCatId = null;
  if (detailCatId !== null && !getCategoryById(detailCatId)) detailCatId = null;

  renderCustomCategoryDropdown(
    document.getElementById('newTaskCatDropdown'),
    newTaskCatId,
    true,
    (val) => {
      if (val === '__manage__') openCategoryModal();
      else {
        newTaskCatId = val;
        renderCategoryUI();
      }
    }
  );
  renderDetailCategoryChips();
}

function syncDetailCatCollapseUI() {
  const sec = document.getElementById('detailCatSection');
  const body = document.getElementById('detailCatBody');
  const btn = document.getElementById('btnToggleDetailCat');
  const summaryEl = document.getElementById('detailCatSummary');
  if (sec) sec.classList.toggle('is-open', detailCatExpanded);
  if (body) body.classList.toggle('hidden', !detailCatExpanded);
  if (btn) btn.setAttribute('aria-expanded', detailCatExpanded ? 'true' : 'false');
  if (summaryEl) {
    const cat = detailCatId != null ? getCategoryById(detailCatId) : null;
    if (cat) {
      const parent = cat.parentSyncId ? categories.find((c) => c.syncId === cat.parentSyncId) : null;
      const fullLabel = parent ? `${parent.name} / ${cat.name}` : cat.name;
      summaryEl.innerHTML = `<span class="color-dot" style="background:${escapeHtml(cat.color || '#4a89dc')}"></span><span class="ld-cat-summary-text">${escapeHtml(fullLabel)}</span>`;
      summaryEl.classList.add('has-value');
    } else {
      summaryEl.textContent = '未分類';
      summaryEl.classList.remove('has-value');
    }
  }
}

function renderDetailCategoryChips() {
  const containerEl = document.getElementById('detailCatChips');
  if (!containerEl) return;
  const ordered = getOrderedCategoriesHierarchy(categories).filter(
    (item) => (!item.cat.isHidden && !(item.parent && item.parent.isHidden)) || item.cat.id === detailCatId
  );

  if (!ordered.length) {
    containerEl.innerHTML = `<div style="color:#646e82;font-size:12.5px;">尚無自訂分類，可點下方「+ 管理分類」新增</div>`;
    syncDetailCatCollapseUI();
    return;
  }

  containerEl.innerHTML = ordered.map((item) => {
    const c = item.cat;
    const isSel = detailCatId === c.id;
    const childClass = item.isChild ? ' chip-child' : (item.hasChildren ? ' chip-parent' : '');
    const prefix = item.isChild ? '<span class="chip-child-arrow">↳</span>' : '';
    return `
      <button type="button" class="chip${childClass}${isSel ? ' active' : ''}" data-detail-cat="${c.id}">
        ${prefix}<span class="color-dot" style="background:${escapeHtml(c.color || '#4a89dc')}"></span>
        ${escapeHtml(c.name)}
      </button>
    `;
  }).join('');

  containerEl.querySelectorAll('[data-detail-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cid = Number(btn.dataset.detailCat);
      if (detailCatId === cid) {
        detailCatId = null;
        detailCatExpanded = false;
      } else {
        detailCatId = cid;
        detailCatExpanded = false;
      }
      renderDetailCategoryChips();
    });
  });

  syncDetailCatCollapseUI();
}

function updateCategoryScrollArrows() {
  const el = document.getElementById('categoryChips');
  const leftBtn = document.getElementById('btnCatScrollLeft');
  const rightBtn = document.getElementById('btnCatScrollRight');
  if (!el || !leftBtn || !rightBtn) return;
  const maxScroll = el.scrollWidth - el.clientWidth;
  if (maxScroll <= 2) {
    leftBtn.classList.add('hidden');
    rightBtn.classList.add('hidden');
    return;
  }
  leftBtn.classList.toggle('hidden', el.scrollLeft <= 2);
  rightBtn.classList.toggle('hidden', el.scrollLeft >= maxScroll - 2);
}

let isTaskDragging = false;

// ---------- Task List Rendering ----------
function computeDatePresetRange(preset, baseTodayYmd) {
  if (preset === 'clear') return { from: null, to: null };
  const today = parseYmdSafe(baseTodayYmd || todayStr());
  const y = today.getFullYear();
  const m = today.getMonth();
  if (preset === 'last7') {
    const start = new Date(y, m, today.getDate() - 6);
    return { from: db.formatYmd(start), to: db.formatYmd(today) };
  }
  if (preset === 'last30') {
    const start = new Date(y, m, today.getDate() - 29);
    return { from: db.formatYmd(start), to: db.formatYmd(today) };
  }
  if (preset === 'thisMonth') {
    const first = new Date(y, m, 1);
    const last = new Date(y, m + 1, 0);
    return { from: db.formatYmd(first), to: db.formatYmd(last) };
  }
  if (preset === 'lastMonth') {
    const first = new Date(y, m - 1, 1);
    const last = new Date(y, m, 0);
    return { from: db.formatYmd(first), to: db.formatYmd(last) };
  }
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
  const curYear = todayStr().slice(0, 4);
  const fmt = (s) => (compact && s && s.startsWith(curYear + '-')) ? s.slice(5).replace('-', '/') : s;
  if (from && to) {
    if (from === to) return fmt(from);
    return `${fmt(from)} ～ ${fmt(to)}`;
  }
  if (from) return `${fmt(from)} 起`;
  return `至 ${fmt(to)}`;
}

function formatCurrentTaskRangeSummary() {
  const fmtSlash = (ymd) => String(ymd || '').replace(/-/g, '/');
  if (currentRange === 'daily') {
    return fmtSlash(anchorDate);
  }
  if (currentRange === 'weekly') {
    const mon = mondayOfYmd(anchorDate);
    const monDate = parseYmdSafe(mon);
    monDate.setDate(monDate.getDate() + 6);
    const sun = db.formatYmd(monDate);
    return `${fmtSlash(mon)} ～ ${fmtSlash(sun)}`;
  }
  if (currentRange === 'monthly') {
    return anchorDate.slice(0, 7).replace('-', '/');
  }
  if (currentRange === 'yearly') {
    return `${anchorDate.slice(0, 4)} 年`;
  }
  return '全部';
}

function setTaskFilterDateRange(nextFrom, nextTo) {
  let f = nextFrom && /^\d{4}-\d{2}-\d{2}$/.test(nextFrom) ? nextFrom : null;
  let t = nextTo && /^\d{4}-\d{2}-\d{2}$/.test(nextTo) ? nextTo : null;
  if (f && t && f > t) {
    const tmp = f;
    f = t;
    t = tmp;
  }
  filterDateFrom = f;
  filterDateTo = t;
  syncTaskDateRangeUI();
  syncRangeTabsUI();
  renderMobileActiveFilters();
  refreshTasks();
}

function clearTaskFilterDateRange(silent = false) {
  filterDateFrom = null;
  filterDateTo = null;
  syncTaskDateRangeUI();
  syncRangeTabsUI();
  renderMobileActiveFilters();
  if (!silent) refreshTasks();
}

let desktopTaskDatePicker = null;
let mobileTaskDatePicker = null;

function setMobileDateRangeSectionOpen(open) {
  const sec = document.getElementById('mobileDateRangeSection');
  const body = document.getElementById('mobileDateRangeBody');
  const btn = document.getElementById('btnToggleMobileDateRange');
  if (sec) sec.classList.toggle('is-open', Boolean(open));
  if (body) body.classList.toggle('hidden', !open);
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) mobileTaskDatePicker?.syncFromState({ resetView: true });
}

function syncTaskDateRangeUI() {
  const hasRange = Boolean(filterDateFrom || filterDateTo);
  const customText = formatFilterDateRangeText(filterDateFrom, filterDateTo, true);
  const summaryEl = document.getElementById('mobileDateRangeSummary');
  if (summaryEl) {
    summaryEl.textContent = hasRange ? customText : formatCurrentTaskRangeSummary();
    summaryEl.classList.toggle('has-value', hasRange);
  }
  const dtBtn = document.getElementById('btnDesktopTaskDateRange');
  const dtLabel = document.getElementById('desktopTaskDateRangeLabel');
  const dtClear = document.getElementById('btnClearDesktopTaskDateRange');
  if (dtBtn) dtBtn.classList.toggle('has-value', hasRange);
  if (dtLabel) dtLabel.textContent = hasRange ? customText : '起訖';
  if (dtClear) dtClear.classList.toggle('hidden', !hasRange);

  desktopTaskDatePicker?.syncFromState();
  mobileTaskDatePicker?.syncFromState();
}

function shiftAnchor(delta) {
  if (filterDateFrom || filterDateTo) return;
  const d = parseYmdSafe(anchorDate);
  if (currentRange === 'daily') d.setDate(d.getDate() + delta);
  else if (currentRange === 'weekly') d.setDate(d.getDate() + delta * 7);
  else if (currentRange === 'monthly') d.setMonth(d.getMonth() + delta);
  else if (currentRange === 'yearly') d.setFullYear(d.getFullYear() + delta);
  anchorDate = db.formatYmd(d);
  syncTaskDateRangeUI();
  syncQuickAddDateDefault();
  refreshTasks();
}

function renderDateNav() {
  const navEl = document.getElementById('dateNav');
  const labelEl = document.getElementById('dateRangeLabel');

  if (!navEl || !labelEl) return;
  const hasCustomRange = Boolean(filterDateFrom || filterDateTo);
  navEl.classList.remove('hidden');
  navEl.classList.toggle('all-mode', currentRange === 'all' && !hasCustomRange);
  navEl.classList.toggle('custom-range-mode', hasCustomRange);

  if (hasCustomRange) {
    labelEl.textContent = formatFilterDateRangeText(filterDateFrom, filterDateTo, window.innerWidth <= 900);
    return;
  }

  if (currentRange === 'all') {
    labelEl.textContent = '全部任務';
    return;
  }

  const d = parseYmdSafe(anchorDate);
  if (currentRange === 'daily') {
    const isToday = anchorDate === todayStr();
    labelEl.textContent = `${anchorDate} (${weekdayZh(anchorDate)})${isToday ? ' 今天' : ''}`;
  } else if (currentRange === 'weekly' && queryResult) {
    if (window.innerWidth <= 900) {
      const s = queryResult.rangeStart ? queryResult.rangeStart.slice(2) : '';
      const e = queryResult.rangeEnd ? queryResult.rangeEnd.slice(2) : '';
      labelEl.textContent = `${s} ~ ${e}`;
    } else {
      labelEl.textContent = `${queryResult.rangeStart} ～ ${queryResult.rangeEnd}`;
    }
  } else if (currentRange === 'monthly') {
    labelEl.textContent = `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
  } else if (currentRange === 'yearly') {
    labelEl.textContent = `${d.getFullYear()} 年`;
  }
}

function formatCompactScheduleDest(stype, sdate) {
  if (stype === 'day' && sdate) {
    const curY = todayStr().slice(0, 4);
    return sdate.startsWith(`${curY}-`) ? sdate.slice(5).replace('-', '/') : sdate;
  }
  return formatScheduleLabel(stype, sdate);
}

function getFamilyChildrenForParent(parentSyncId) {
  if (!parentSyncId || !queryResult || !queryResult.familyChildrenByParentSyncId) return [];
  return queryResult.familyChildrenByParentSyncId[parentSyncId] || [];
}

function getFamilyParentBySyncId(parentSyncId) {
  if (!parentSyncId || !queryResult || !queryResult.familyParentsBySyncId) return null;
  return queryResult.familyParentsBySyncId[parentSyncId] || null;
}

function renderTaskRowHtml(t, showDate, opts = {}) {
  const isWorkedOther = Boolean(opts && opts.isWorkedOther);
  const dayWork = isWorkedOther ? (t._dayWorkInfo || null) : null;
  const cat = t.categoryId ? getCategoryById(t.categoryId) : null;
  const isSelected = selectedTaskId === t.id;
  const isWorkSessionActive = Boolean(
    pomoSnap
    && pomoSnap.phase === 'work'
    && (pomoSnap.status === 'running' || pomoSnap.status === 'paused')
  );
  const isActivePomo = Boolean(isWorkSessionActive && pomoSnap.activeTaskId === t.id);
  const isActiveRunning = Boolean(isActivePomo && pomoSnap.status === 'running');
  const isPlayDisabled = Boolean(isWorkSessionActive && !isActivePomo);
  const stype = t.scheduleType || (t.scheduledDate ? 'day' : 'none');

  if (isWorkedOther) {
    const firstBadge = dayWork?.isFirstDay
      ? `<span class="worked-first-day-badge" title="此任務最早的專注／補記實作日期">首日</span>`
      : '';
    const durText = formatDurationShortZh(dayWork?.dayMinutes || 0);
    const statText = dayWork && dayWork.dayPomodoros > 0
      ? `${UI_ICONS.tomato} ${dayWork.dayPomodoros} · ${escapeHtml(durText)}`
      : escapeHtml(durText);
    const destText = formatCompactScheduleDest(stype, t.scheduledDate);
    return `
      <div class="task-item ${t.isCompleted ? 'completed' : ''} ${isSelected ? 'selected' : ''} ${isActivePomo ? 'active-pomo' : ''} worked-other-item"
           data-task-id="${t.id}"
           data-sched-date=""
           data-draggable="false">
        <div class="task-main">
          <div class="task-title">${escapeHtml(t.title)}</div>
          <div class="task-meta">
            ${firstBadge}
            <span class="worked-day-stat-badge">${statText}</span>
            <span class="worked-dest-text">→ ${escapeHtml(destText)}</span>
          </div>
        </div>
      </div>
    `;
  }

  const playBtnTitle = isActiveRunning
    ? '暫停目前專注計時'
    : (isActivePomo
      ? '繼續目前專注計時'
      : (isPlayDisabled
        ? '專注進行中，請先結算或重置後再切換任務'
        : (t.isCompleted ? '繼續綁定此已完成任務並開始專注' : '綁定此任務並開始番茄鐘')));
  const playBtnIcon = isActiveRunning ? UI_ICONS.pause : UI_ICONS.play;
  const hasEst = t.estimatedPomodoros !== null && t.estimatedPomodoros !== undefined;
  const isZeroEst = t.estimatedPomodoros === 0;
  const estText = (hasEst && !isZeroEst) ? `/${t.estimatedPomodoros}` : '';
  const pomoText = (t.completedPomodoros > 0 || (hasEst && t.estimatedPomodoros > 0))
    ? `${UI_ICONS.tomato}<span>${t.completedPomodoros}${estText}</span>`
    : '';
  const schedLabel = formatScheduleLabel(stype, t.scheduledDate);
  const repeatLabel = formatRepeatLabel(t.repeatRule, t.repeatInterval);
  const isPastDay = Boolean(stype === 'day' && t.scheduledDate && t.scheduledDate < todayStr());

  const isFamilyHead = Boolean(opts && opts.isFamilyHead);
  const isFamilyChild = Boolean(opts && opts.isFamilyChild);
  const isContextParent = Boolean(opts && opts.isContextParent);
  const familyCollapsible = Boolean(opts && opts.collapsible);
  const familyExpanded = Boolean(opts && opts.expanded);
  const allKids = (!t.parentSyncId && t.syncId) ? getFamilyChildrenForParent(t.syncId) : [];
  const totalKids = allKids.length;
  const doneKids = totalKids > 0 ? allKids.filter((k) => k.isCompleted).length : 0;
  const childSpan = totalKids > 0 ? db.computeChildDateSpan(allKids) : null;

  const hideRedundantCat = Boolean(
    isFamilyChild && opts.parentCategoryId != null && t.categoryId === opts.parentCategoryId
  );

  // Overdue standalone child shows subtle parent breadcrumb when not inside a family card
  const standaloneParentBreadcrumb = (!isFamilyChild && !isFamilyHead && t.parentSyncId)
    ? getFamilyParentBySyncId(t.parentSyncId)
    : null;

  const defaultCanDrag = !t.isCompleted && stype === 'day' && Boolean(t.scheduledDate);
  const canDrag = opts.canDrag !== undefined ? Boolean(opts.canDrag) : defaultCanDrag;
  const dragSchedDate = opts.dragSchedDate !== undefined
    ? (opts.dragSchedDate || '')
    : (stype === 'day' ? (t.scheduledDate || '') : '');
  const dragScope = opts.dragScope || (canDrag ? 'top' : '');
  const dragIds = opts.dragIds || (canDrag ? String(t.id) : '');

  let rightActionBtnHtml = '';
  if (isActivePomo) {
    rightActionBtnHtml = `<button type="button" class="play-task-btn" data-play-id="${t.id}" title="${playBtnTitle}">${playBtnIcon}</button>`;
  } else if (isPastDay) {
    if (!t.isCompleted) {
      rightActionBtnHtml = `<button type="button" class="move-today-icon-btn" data-move-today-id="${t.id}" title="延到今天" aria-label="延到今天">${UI_ICONS.moveToToday}</button>`;
    }
  } else if (!isZeroEst) {
    rightActionBtnHtml = `<button type="button" class="play-task-btn" data-play-id="${t.id}" ${isPlayDisabled ? 'disabled' : ''} title="${playBtnTitle}">${playBtnIcon}</button>`;
  }

  const chevronBtnHtml = (isFamilyHead && familyCollapsible && totalKids > 0)
    ? `<button type="button" class="family-toggle-btn" data-family-toggle="${escapeHtml(t.syncId)}" aria-expanded="${familyExpanded ? 'true' : 'false'}" title="${familyExpanded ? '收合子任務' : '展開子任務'}">${familyExpanded ? UI_ICONS.chevronDown : UI_ICONS.chevronRight}</button>`
    : '';

  const extraClass = [
    opts.extraClass || '',
    isFamilyHead ? 'task-family-head' : '',
    isFamilyChild ? 'task-family-child' : '',
    isContextParent ? 'is-context-parent' : ''
  ].filter(Boolean).join(' ');

  const parentSchedPill = (isContextParent && stype !== 'none' && t.scheduledDate)
    ? `<span class="family-parent-sched-badge" title="母任務排定時間">${escapeHtml(formatCompactScheduleDest(stype, t.scheduledDate))}</span>`
    : '';
  const familyProgressPill = totalKids > 0
    ? `<span class="family-progress-badge ${doneKids === totalKids ? 'is-all-done' : ''}" title="子任務進度 ${doneKids}/${totalKids}">${doneKids}/${totalKids}</span>`
    : '';
  const hideChildSpan = Boolean(opts && opts.hideChildSpan);
  const familySpanPill = (!hideChildSpan && totalKids > 0 && childSpan && childSpan.label)
    ? `<span class="family-span-badge" title="子任務排期跨度">${escapeHtml(childSpan.label)}</span>`
    : '';

  const catBadgeHtml = (cat && !hideRedundantCat)
    ? `<span class="cat-badge"><span class="color-dot" style="background:${escapeHtml(cat.color)}"></span>${escapeHtml(cat.name)}</span>`
    : '';

  let taskMainInnerHtml;
  if (isContextParent) {
    // 3.b: Compact single-line context-parent header (title + category + schedule + right-aligned progress)
    taskMainInnerHtml = `
      <div class="task-title-row is-context-row">
        <div class="task-title-inline-group">
          <div class="task-title">${escapeHtml(t.title)}</div>
          ${catBadgeHtml}
          ${parentSchedPill}
        </div>
        ${familyProgressPill}
      </div>
    `;
  } else {
    const metaParts = [
      standaloneParentBreadcrumb ? `<span class="task-parent-crumb" title="所屬母任務">${UI_ICONS.subtask} ${escapeHtml(standaloneParentBreadcrumb.title)}</span>` : '',
      familySpanPill,
      showDate ? `<span class="task-meta-item">${UI_ICONS.calendar} ${escapeHtml(schedLabel)}</span>` : '',
      catBadgeHtml,
      t.refCode ? `<span class="ref-code-badge" title="編號 / 單號">${escapeHtml(t.refCode.startsWith('#') ? t.refCode : ('#' + t.refCode))}</span>` : '',
      t.workMinutes ? (isZeroEst
        ? `<span class="other-min-badge" title="非專注預計耗時">${UI_ICONS.clock} ${formatDurationZh(t.workMinutes)}</span>`
        : `<span class="work-min-badge" title="自訂單顆專注時長">${UI_ICONS.stopwatch} ${t.workMinutes}分</span>`) : '',
      repeatLabel ? `<span class="repeat-badge">${UI_ICONS.repeat} ${escapeHtml(repeatLabel)}</span>` : '',
      t.notes ? `<span class="task-meta-item">${UI_ICONS.note} 有備註</span>` : ''
    ].filter(Boolean);
    taskMainInnerHtml = `
      <div class="task-title-row">
        <div class="task-title">${escapeHtml(t.title)}</div>
        ${familyProgressPill}
      </div>
      ${metaParts.length > 0 ? `<div class="task-meta">${metaParts.join('')}</div>` : ''}
    `;
  }

  return `
    <div class="task-item ${t.isCompleted ? 'completed' : ''} ${isSelected ? 'selected' : ''} ${isActivePomo ? 'active-pomo' : ''} ${extraClass}"
         data-task-id="${t.id}"
         data-sched-date="${escapeHtml(dragSchedDate)}"
         data-draggable="${canDrag ? 'true' : 'false'}"
         data-drag-scope="${escapeHtml(dragScope)}"
         data-drag-ids="${escapeHtml(dragIds)}">
      ${chevronBtnHtml}
      <input type="checkbox" class="task-cb" ${t.isCompleted ? 'checked' : ''} data-toggle-id="${t.id}">
      <div class="task-main">
        ${taskMainInnerHtml}
      </div>
      ${pomoText ? `<span class="pomo-count">${pomoText}</span>` : ''}
      <button type="button" class="copy-task-btn" data-copy-id="${t.id}" title="複製任務（預覽後按儲存才建立）" aria-label="複製任務">${UI_ICONS.copy}</button>
      ${rightActionBtnHtml}
    </div>
  `;
}

function renderFamilyCardHtml(parentTask, childTasks, opts = {}) {
  const collapsible = Boolean(opts.collapsible);
  const expanded = collapsible ? expandedFamilyParents.has(parentTask.syncId) : true;
  const isContextParent = Boolean(opts.isContextParent);
  const showDateOnParent = Boolean(opts.showDateOnParent);
  const showDateOnChild = Boolean(opts.showDateOnChild);
  const hideChildSpan = Boolean(opts.hideChildSpan);
  const dailyDate = opts.dailyDate || '';

  let headCanDrag = false;
  let headDragIds = '';
  let headDragSchedDate = '';
  if (!collapsible && dailyDate) {
    const memberIds = [];
    if (!isContextParent && !parentTask.isCompleted && parentTask.scheduleType === 'day' && parentTask.scheduledDate === dailyDate) {
      memberIds.push(parentTask.id);
    }
    for (const c of childTasks) {
      if (!c.isCompleted && c.scheduleType === 'day' && c.scheduledDate === dailyDate) {
        memberIds.push(c.id);
      }
    }
    if (memberIds.length > 0) {
      headCanDrag = true;
      headDragIds = memberIds.join(',');
      headDragSchedDate = dailyDate;
    }
  }

  const headHtml = renderTaskRowHtml(parentTask, showDateOnParent, {
    isFamilyHead: true,
    isContextParent,
    collapsible,
    expanded,
    hideChildSpan,
    canDrag: headCanDrag,
    dragScope: headCanDrag ? 'top' : '',
    dragIds: headDragIds,
    dragSchedDate: headDragSchedDate
  });

  let childrenHtml = '';
  if (expanded && childTasks.length > 0) {
    const childScope = (!collapsible && dailyDate && parentTask.syncId)
      ? `child:${parentTask.syncId}`
      : '';
    childrenHtml = `<div class="task-family-children">${childTasks.map((c) => {
      const childCanDrag = Boolean(
        !collapsible && dailyDate && !c.isCompleted && c.scheduleType === 'day' && c.scheduledDate === dailyDate
      );
      return renderTaskRowHtml(c, showDateOnChild, {
        isFamilyChild: true,
        parentCategoryId: parentTask.categoryId ?? null,
        canDrag: childCanDrag,
        dragScope: childCanDrag ? childScope : '',
        dragIds: childCanDrag ? String(c.id) : '',
        dragSchedDate: childCanDrag ? dailyDate : ''
      });
    }).join('')}</div>`;
  }

  const collapsedCls = (collapsible && !expanded) ? ' is-collapsed' : '';
  const contextCls = isContextParent ? ' is-context-family' : '';
  return `<div class="task-family-group${collapsedCls}${contextCls}" data-family-parent="${escapeHtml(parentTask.syncId || '')}">${headHtml}${childrenHtml}</div>`;
}

function renderDailyFamilyListHtml(tasks, dailyDate) {
  const inListParentSyncIds = new Set(
    tasks.filter((t) => !t.parentSyncId && t.syncId).map((t) => t.syncId)
  );
  const childrenByParentInList = new Map();
  for (const t of tasks) {
    if (t.parentSyncId) {
      if (!childrenByParentInList.has(t.parentSyncId)) childrenByParentInList.set(t.parentSyncId, []);
      childrenByParentInList.get(t.parentSyncId).push(t);
    }
  }
  const renderedContextParents = new Set();
  let html = '';

  for (const t of tasks) {
    if (!t.parentSyncId) {
      const todayKids = t.syncId ? (childrenByParentInList.get(t.syncId) || []) : [];
      if (todayKids.length > 0) {
        html += renderFamilyCardHtml(t, todayKids, {
          collapsible: false,
          isContextParent: false,
          showDateOnParent: false,
          showDateOnChild: false,
          hideChildSpan: true,
          dailyDate
        });
      } else {
        html += renderTaskRowHtml(t, false, {
          hideChildSpan: true,
          dragScope: (!t.isCompleted && t.scheduleType === 'day' && t.scheduledDate) ? 'top' : '',
          dragIds: String(t.id)
        });
      }
    } else if (inListParentSyncIds.has(t.parentSyncId)) {
      // Already rendered glued beneath its parent in today's list
      continue;
    } else {
      if (renderedContextParents.has(t.parentSyncId)) continue;
      const parent = getFamilyParentBySyncId(t.parentSyncId);
      if (parent) {
        renderedContextParents.add(t.parentSyncId);
        const todayKids = childrenByParentInList.get(t.parentSyncId) || [t];
        html += renderFamilyCardHtml(parent, todayKids, {
          collapsible: false,
          isContextParent: true,
          showDateOnParent: false,
          showDateOnChild: false,
          hideChildSpan: true,
          dailyDate
        });
      } else {
        html += renderTaskRowHtml(t, false, {
          hideChildSpan: true,
          dragScope: (!t.isCompleted && t.scheduleType === 'day' && t.scheduledDate) ? 'top' : '',
          dragIds: String(t.id)
        });
      }
    }
  }
  return html;
}

function buildCollapsibleDisplayItems(list, allRangeTasks) {
  const inRangeParentSyncIds = new Set(
    (allRangeTasks || list).filter((t) => !t.parentSyncId && t.syncId).map((t) => t.syncId)
  );
  const childrenInRangeByParent = new Map();
  for (const t of (allRangeTasks || list)) {
    if (t.parentSyncId) {
      if (!childrenInRangeByParent.has(t.parentSyncId)) childrenInRangeByParent.set(t.parentSyncId, []);
      childrenInRangeByParent.get(t.parentSyncId).push(t);
    }
  }
  return { inRangeParentSyncIds, childrenInRangeByParent };
}

function renderCollapsibleTaskItemsHtml(list, ctx, opts = {}) {
  const { inRangeParentSyncIds, childrenInRangeByParent, renderedContextParents } = ctx;
  const showDateOnSolo = Boolean(opts.showDateOnSolo);
  const showDateOnParent = Boolean(opts.showDateOnParent);
  const showDateOnChild = opts.showDateOnChild !== undefined ? Boolean(opts.showDateOnChild) : true;
  const limit = (opts.limit != null && Number.isFinite(opts.limit) && opts.limit > 0) ? opts.limit : Infinity;
  let html = '';
  let count = 0;
  let renderedCount = 0;

  for (const t of list) {
    if (!t.parentSyncId) {
      if (renderedCount < limit) {
        const allVisibleKids = t.syncId ? getFamilyChildrenForParent(t.syncId) : [];
        if (allVisibleKids.length > 0) {
          html += renderFamilyCardHtml(t, allVisibleKids, {
            collapsible: true,
            isContextParent: false,
            showDateOnParent,
            showDateOnChild
          });
        } else {
          html += renderTaskRowHtml(t, showDateOnSolo, { canDrag: false });
        }
        renderedCount += 1;
      }
      count += 1;
    } else if (inRangeParentSyncIds.has(t.parentSyncId)) {
      // Absorbed into its in-range parent's collapsible family card
      continue;
    } else {
      if (renderedContextParents.has(t.parentSyncId)) continue;
      const parent = getFamilyParentBySyncId(t.parentSyncId);
      if (parent) {
        renderedContextParents.add(t.parentSyncId);
        if (renderedCount < limit) {
          const rangeKids = childrenInRangeByParent.get(t.parentSyncId) || [t];
          html += renderFamilyCardHtml(parent, rangeKids, {
            collapsible: true,
            isContextParent: true,
            showDateOnParent: false,
            showDateOnChild
          });
          renderedCount += 1;
        }
        count += 1;
      } else {
        if (renderedCount < limit) {
          html += renderTaskRowHtml(t, showDateOnSolo, { canDrag: false });
          renderedCount += 1;
        }
        count += 1;
      }
    }
  }
  return { html, count, renderedCount };
}

function renderTaskLoadMoreBarHtml(renderedCount, totalCount) {
  if (renderedCount >= totalCount) return '';
  return `
    <div class="list-load-more-bar">
      <button type="button" class="btn sm list-load-more-btn" id="btnLoadMoreTasks">顯示更多（已顯示 ${renderedCount} / 共 ${totalCount} 項）</button>
      <button type="button" class="btn sm list-load-all-btn" id="btnLoadAllTasks">展開全部</button>
    </div>
  `;
}

function renderTaskList() {
  if (!queryResult) return;
  renderDateNav();

  const statsEl = document.getElementById('rangeStatsPill');
  const rc = queryResult.rangeCounts ? queryResult.rangeCounts[currentRange] : null;
  const estTotal = rc ? (rc.estimatedPomodoros || 0) : 0;
  const pomoPart = estTotal > 0
    ? `${UI_ICONS.tomato} ${queryResult.totalPomodorosInRange}/${estTotal}`
    : `${UI_ICONS.tomato} ${queryResult.totalPomodorosInRange}`;
  const actualFocusSecs = queryResult.totalFocusSecondsInRange != null
    ? queryResult.totalFocusSecondsInRange
    : (queryResult.totalFocusMinutesInRange || 0) * 60;
  const actualManualSecs = queryResult.totalManualSecondsInRange != null
    ? queryResult.totalManualSecondsInRange
    : (queryResult.totalManualMinutesInRange || 0) * 60;
  const actualBreakSecs = queryResult.totalBreakSecondsInRange != null
    ? queryResult.totalBreakSecondsInRange
    : (queryResult.totalBreakMinutesInRange || 0) * 60;
  const estFocusMin = rc ? (rc.estimatedFocusMinutes || 0) : 0;
  const estOtherMin = rc ? (rc.estimatedOtherMinutes || 0) : 0;

  const isCycleMode = Boolean(pomoSettings && pomoSettings.statsTimeMode === 'cycle');
  const actualTotalSecs = isCycleMode
    ? (actualFocusSecs + actualManualSecs + actualBreakSecs)
    : (actualFocusSecs + actualManualSecs);
  const actualDisplayMin = Math.round(actualTotalSecs / 60);
  let estBreakMin = 0;
  if (isCycleMode && estTotal > 0) {
    const shortBreak = (pomoSettings && Number(pomoSettings.shortBreakMinutes)) || 5;
    const longBreakEnabled = pomoSettings ? pomoSettings.longBreakEnabled !== false : true;
    const longBreak = (pomoSettings && Number(pomoSettings.longBreakMinutes)) || 15;
    const longInterval = Math.max(2, (pomoSettings && Number(pomoSettings.longBreakInterval)) || 4);
    const longBreakCount = longBreakEnabled ? Math.floor(estTotal / longInterval) : 0;
    estBreakMin = estTotal * shortBreak + longBreakCount * Math.max(0, longBreak - shortBreak);
  }
  const estWorkTotalMin = estFocusMin + estOtherMin;
  const estDisplayMin = isCycleMode ? (estWorkTotalMin + estBreakMin) : estWorkTotalMin;

  const timePart = estDisplayMin > 0
    ? `${UI_ICONS.clock} ${formatDurationShortZh(actualDisplayMin)}/${formatDurationShortZh(estDisplayMin)}`
    : `${UI_ICONS.clock} ${formatDurationShortZh(actualDisplayMin)}`;

  const statSegments = [];
  if (rc) statSegments.push(`<span class="stats-seg">任務 ${rc.completed}/${rc.total}</span>`);
  statSegments.push(`<span class="stats-seg">${pomoPart}</span>`);
  statSegments.push(`<span class="stats-seg">${timePart}</span>`);
  statsEl.innerHTML = statSegments.join('<span class="stats-sep">｜</span>');

  const container = document.getElementById('taskListContainer');
  let html = '';

  if (currentRange === 'daily') {
    const wkCount = queryResult.weekUnassignedCount || 0;
    const moCount = queryResult.monthUnassignedCount || 0;
    if (wkCount > 0 || moCount > 0) {
      const parts = [];
      if (wkCount > 0) {
        parts.push(`<button type="button" class="reminder-jump-btn" data-jump-range="weekly">本週尚有 <strong>${wkCount}</strong> 項</button>`);
      }
      if (moCount > 0) {
        parts.push(`<button type="button" class="reminder-jump-btn" data-jump-range="monthly">本月尚有 <strong>${moCount}</strong> 項</button>`);
      }
      html += `
        <div class="unassigned-reminder-banner">
          <span class="reminder-icon">${UI_ICONS.pin}</span>
          <span class="reminder-label">待安排提醒：</span>
          ${parts.join('<span class="reminder-sep">｜</span>')}
        </div>
      `;
    }
  }

  const isCustomDate = Boolean(queryResult.isCustomDateRange);
  if (!isCustomDate && currentRange === 'yearly' && queryResult.monthSummaries.length === 12) {
    const year = parseYmdSafe(anchorDate).getFullYear();
    html += `<div class="year-grid">`;
    for (const ms of queryResult.monthSummaries) {
      html += `
        <div class="month-card" data-jump-month="${year}-${String(ms.month).padStart(2, '0')}-01">
          <div class="month-card-title">${ms.month} 月</div>
          <div class="month-card-stats">
            <span>任務 ${ms.completedTasks}/${ms.totalTasks}</span>
            <span class="task-meta-item">${UI_ICONS.tomato} ${ms.totalPomodoros}</span>
          </div>
        </div>
      `;
    }
    html += `</div>`;
  }

  const tasks = queryResult.tasks || [];
  const paginationKey = [
    currentRange,
    anchorDate || '',
    filterDateFrom || '',
    filterDateTo || '',
    statusFilter || '',
    searchKeyword || '',
    searchMode || '',
    [...selectedCategoryFilters].sort().join(','),
    [...selectedTagFilters].sort().join(',')
  ].join('|');
  if (paginationKey !== lastTaskListPaginationKey) {
    lastTaskListPaginationKey = paginationKey;
    taskListVisibleLimit = TASK_LIST_PAGE_SIZE;
  }

  const workedOther = (!isCustomDate && currentRange === 'daily') ? (queryResult.workedOtherTasks || []) : [];
  const overdue = queryResult.overdueTasks || [];
  const visibleCount = tasks.length + workedOther.length + overdue.length;
  const applyFilterBtn = document.getElementById('btnApplyMobileFilters');
  if (applyFilterBtn) {
    applyFilterBtn.textContent = `查看結果（${visibleCount} 筆）`;
  }
  if (tasks.length === 0 && workedOther.length === 0 && overdue.length === 0) {
    html += `<div class="empty-state">目前這個區間沒有符合條件的任務。<br><span class="desktop-only-inline">可在上方直接新增任務，或切換其他日期／分類查看。</span><span class="mobile-only-inline">可點右下角「＋」新增任務，或左右滑動切換日期查看。</span><div class="brand-tagline task-tagline">生活常有疲倦·釋出待辦重展活力</div></div>`;
  } else if (isCustomDate) {
    const ctx = { ...buildCollapsibleDisplayItems(tasks, tasks), renderedContextParents: new Set() };
    const sec = renderCollapsibleTaskItemsHtml(tasks, ctx, { showDateOnSolo: true, showDateOnParent: true, showDateOnChild: true, limit: taskListVisibleLimit });
    html += sec.html + renderTaskLoadMoreBarHtml(sec.renderedCount, sec.count);
  } else if (currentRange === 'weekly') {
    const ctx = { ...buildCollapsibleDisplayItems(tasks, tasks), renderedContextParents: new Set() };
    const weekUnassignedActive = tasks.filter((t) => t.scheduleType === 'week' && !t.isCompleted);
    const weekUnassignedDone = tasks.filter((t) => t.scheduleType === 'week' && t.isCompleted);
    const dayTasks = tasks.filter((t) => t.scheduleType === 'day');
    if (weekUnassignedActive.length > 0) {
      const sec = renderCollapsibleTaskItemsHtml(weekUnassignedActive, ctx, { showDateOnSolo: false, showDateOnParent: false, showDateOnChild: true });
      if (sec.count > 0) {
        html += `<div class="group-header"><span class="group-header-title">${UI_ICONS.pin} 本週待安排（尚未指定日期）</span><span>${sec.count} 項</span></div>`;
        html += sec.html;
      }
    }
    const groups = new Map();
    for (const t of dayTasks) {
      const key = t.scheduledDate || '未排定日期';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    for (const [dateKey, list] of groups.entries()) {
      const sec = renderCollapsibleTaskItemsHtml(list, ctx, { showDateOnSolo: false, showDateOnParent: false, showDateOnChild: true });
      if (sec.count > 0) {
        const label = dateKey === '未排定日期' ? dateKey : `${dateKey} (${weekdayZh(dateKey)})`;
        html += `<div class="group-header"><span>${label}</span><span>${sec.count} 項</span></div>`;
        html += sec.html;
      }
    }
    if (weekUnassignedDone.length > 0) {
      const sec = renderCollapsibleTaskItemsHtml(weekUnassignedDone, ctx, { showDateOnSolo: false, showDateOnParent: false, showDateOnChild: true });
      if (sec.count > 0) {
        html += `<div class="group-header"><span>已完成（未指定日期）</span><span>${sec.count} 項</span></div>`;
        html += sec.html;
      }
    }
  } else if (currentRange === 'monthly') {
    const ctx = { ...buildCollapsibleDisplayItems(tasks, tasks), renderedContextParents: new Set() };
    const monthUnassignedActive = tasks.filter((t) => (t.scheduleType === 'month' || t.scheduleType === 'week') && !t.isCompleted);
    const monthUnassignedDone = tasks.filter((t) => (t.scheduleType === 'month' || t.scheduleType === 'week') && t.isCompleted);
    const dayTasks = tasks.filter((t) => t.scheduleType === 'day');
    if (monthUnassignedActive.length > 0) {
      const sec = renderCollapsibleTaskItemsHtml(monthUnassignedActive, ctx, { showDateOnSolo: false, showDateOnParent: false, showDateOnChild: true });
      if (sec.count > 0) {
        html += `<div class="group-header"><span class="group-header-title">${UI_ICONS.pin} 本月待安排（尚未指定日期）</span><span>${sec.count} 項</span></div>`;
        html += sec.html;
      }
    }
    const groups = new Map();
    for (const t of dayTasks) {
      const key = t.scheduledDate || '未排定日期';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    for (const [dateKey, list] of groups.entries()) {
      const sec = renderCollapsibleTaskItemsHtml(list, ctx, { showDateOnSolo: false, showDateOnParent: false, showDateOnChild: true });
      if (sec.count > 0) {
        const label = dateKey === '未排定日期' ? dateKey : `${dateKey} (${weekdayZh(dateKey)})`;
        html += `<div class="group-header"><span>${label}</span><span>${sec.count} 項</span></div>`;
        html += sec.html;
      }
    }
    if (monthUnassignedDone.length > 0) {
      const sec = renderCollapsibleTaskItemsHtml(monthUnassignedDone, ctx, { showDateOnSolo: false, showDateOnParent: false, showDateOnChild: true });
      if (sec.count > 0) {
        html += `<div class="group-header"><span>已完成（未指定日期）</span><span>${sec.count} 項</span></div>`;
        html += sec.html;
      }
    }
  } else if (currentRange === 'yearly') {
    const ctx = { ...buildCollapsibleDisplayItems(tasks, tasks), renderedContextParents: new Set() };
    const yearUnassignedActive = tasks.filter((t) => t.scheduleType === 'year' && !t.isCompleted);
    const yearUnassignedDone = tasks.filter((t) => t.scheduleType === 'year' && t.isCompleted);
    const otherYearTasks = tasks.filter((t) => t.scheduleType !== 'year');
    if (yearUnassignedActive.length > 0) {
      const sec = renderCollapsibleTaskItemsHtml(yearUnassignedActive, ctx, { showDateOnSolo: false, showDateOnParent: false, showDateOnChild: true });
      if (sec.count > 0) {
        html += `<div class="group-header"><span class="group-header-title">${UI_ICONS.pin} 本年待安排</span><span>${sec.count} 項</span></div>`;
        html += sec.html;
      }
    }
    if (otherYearTasks.length > 0) {
      const sec = renderCollapsibleTaskItemsHtml(otherYearTasks, ctx, { showDateOnSolo: true, showDateOnParent: true, showDateOnChild: true, limit: taskListVisibleLimit });
      if (sec.count > 0) {
        html += `<div class="group-header"><span>年度已排期任務</span><span>${sec.count} 項</span></div>`;
        html += sec.html + renderTaskLoadMoreBarHtml(sec.renderedCount, sec.count);
      }
    }
    if (yearUnassignedDone.length > 0) {
      const sec = renderCollapsibleTaskItemsHtml(yearUnassignedDone, ctx, { showDateOnSolo: false, showDateOnParent: false, showDateOnChild: true });
      if (sec.count > 0) {
        html += `<div class="group-header"><span>已完成（未指定日期）</span><span>${sec.count} 項</span></div>`;
        html += sec.html;
      }
    }
  } else if (currentRange === 'daily') {
    html += renderDailyFamilyListHtml(tasks, queryResult.rangeStart || anchorDate);
  } else {
    const ctx = { ...buildCollapsibleDisplayItems(tasks, tasks), renderedContextParents: new Set() };
    const sec = renderCollapsibleTaskItemsHtml(tasks, ctx, { showDateOnSolo: true, showDateOnParent: true, showDateOnChild: true, limit: taskListVisibleLimit });
    html += sec.html + renderTaskLoadMoreBarHtml(sec.renderedCount, sec.count);
  }

  if (workedOther.length > 0) {
    html += `
      <div class="group-header worked-other" id="workedOtherToggleHeader" style="cursor:pointer;">
        <span class="group-header-title">${workedOtherExpanded ? '▾' : '▸'} ${UI_ICONS.stopwatch} 跨日實作 (${workedOther.length})</span>
        <span>點擊展開/收合</span>
      </div>
    `;
    if (workedOtherExpanded) {
      for (const t of workedOther) html += renderTaskRowHtml(t, true, { isWorkedOther: true });
    }
  }

  if (overdue.length > 0) {
    html += `
      <div class="group-header overdue" id="overdueToggleHeader" style="cursor:pointer;">
        <span>${overdueExpanded ? '▾' : '▸'} 逾期未完成 (${overdue.length})</span>
        <span>點擊展開/收合</span>
      </div>
    `;
    if (overdueExpanded) {
      for (const t of overdue) html += renderTaskRowHtml(t, true, { isOverdue: true });
    }
  }

  if (tasks.length > 0 || workedOther.length > 0 || overdue.length > 0) {
    html += `<div class="list-end-tagline task-tagline">生活常有疲倦·釋出待辦重展活力</div>`;
  }

  container.innerHTML = html;

  container.querySelectorAll('.reminder-jump-btn[data-jump-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentRange = btn.dataset.jumpRange;
      syncTaskDateRangeUI();
      syncRangeTabsUI();
      syncQuickAddDateDefault();
      refreshTasks();
    });
  });

  container.querySelectorAll('.month-card[data-jump-month]').forEach((card) => {
    card.addEventListener('click', () => {
      anchorDate = card.dataset.jumpMonth;
      currentRange = 'monthly';
      syncTaskDateRangeUI();
      syncRangeTabsUI();
      refreshTasks();
    });
  });

  const workedOtherHeader = document.getElementById('workedOtherToggleHeader');
  if (workedOtherHeader) {
    workedOtherHeader.addEventListener('click', () => {
      workedOtherExpanded = !workedOtherExpanded;
      renderTaskList();
    });
  }

  const overdueHeader = document.getElementById('overdueToggleHeader');
  if (overdueHeader) {
    overdueHeader.addEventListener('click', () => {
      overdueExpanded = !overdueExpanded;
      renderTaskList();
    });
  }

  document.getElementById('btnLoadMoreTasks')?.addEventListener('click', () => {
    taskListVisibleLimit += TASK_LIST_PAGE_SIZE;
    renderTaskList();
  });
  document.getElementById('btnLoadAllTasks')?.addEventListener('click', () => {
    taskListVisibleLimit = Infinity;
    renderTaskList();
  });

  container.querySelectorAll('.move-today-icon-btn[data-move-today-id]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = Number(btn.dataset.moveTodayId);
      const tToday = todayStr();
      try {
        await db.rescheduleTask(id, 'day', tToday);
        if (selectedTaskId === id && drawerMode === 'edit') {
          detailOpenedAsOverdue = false;
          detailSchedule = { type: 'day', date: tToday };
          renderScheduleButton(document.getElementById('btnDetailSchedule'), detailSchedule);
          syncQuickPostponeButtonUI();
          detailInitialSnapshot = captureTaskDetailSnapshot();
        }
        await refreshTasks();
        showToast('已延到今天 ✓', { duration: 2000 });
      } catch (err) {
        showToast(String(err.message || err));
      }
    });
  });

  container.querySelectorAll('.family-toggle-btn[data-family-toggle]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const psid = btn.dataset.familyToggle;
      if (!psid) return;
      if (expandedFamilyParents.has(psid)) {
        expandedFamilyParents.delete(psid);
      } else {
        expandedFamilyParents.add(psid);
      }
      renderTaskList();
    });
  });

  container.querySelectorAll('.task-cb[data-toggle-id]').forEach((cb) => {
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', async () => {
      const id = Number(cb.dataset.toggleId);
      const task = findLoadedTask(id);
      if (!cb.checked && task && task.isCompleted) {
        cb.checked = true;
        openClearCompletedModal(async () => {
          try {
            await db.toggleTaskCompleted(id);
            await refreshTasks();
            if (selectedTaskId === id && drawerMode === 'edit') {
              document.getElementById('detailCompleted').checked = false;
              renderDetailCompletedAt(null);
            }
            showToast('已清除完成紀錄', { duration: 2000 });
          } catch (err) {
            showToast(String(err.message || err));
          }
        });
        return;
      }
      try {
        const toggled = await db.toggleTaskCompleted(id);
        await refreshTasks();
        if (selectedTaskId === id && drawerMode === 'edit') {
          const updated = findLoadedTask(id);
          if (updated) {
            document.getElementById('detailCompleted').checked = updated.isCompleted;
            renderDetailCompletedAt(updated);
          }
        }
        if (toggled && toggled._allSubtasksCompletedParentTitle) {
          showToast(`「${toggled._allSubtasksCompletedParentTitle}」子任務已全數完成`, { duration: 3500 });
        } else if (toggled && toggled._spawnedTask) {
          const nextSched = formatScheduleLabel(toggled._spawnedTask.scheduleType, toggled._spawnedTask.scheduledDate);
          showToast(`已完成 ✓ 並自動建立下次任務（${nextSched}）`, { duration: 3500 });
        }
      } catch (err) {
        cb.checked = Boolean(task && task.isCompleted);
        const msg = String(err.message || err);
        if (msg === '尚有未完成的子任務') {
          await openNoticeModal(msg);
        } else {
          showToast(msg);
        }
      }
    });
  });

  container.querySelectorAll('.play-task-btn[data-play-id]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (btn.disabled) return;
      const id = Number(btn.dataset.playId);
      const isSameActiveWork = Boolean(
        pomoSnap
        && pomoSnap.phase === 'work'
        && (pomoSnap.status === 'running' || pomoSnap.status === 'paused')
        && pomoSnap.activeTaskId === id
      );
      try {
        if (isSameActiveWork) {
          await timer.toggle();
          renderTaskList();
        } else {
          await timer.selectTask(id, true);
          renderTaskList();
          showToast('已綁定任務並開始專注 🍅');
        }
      } catch (err) {
        showToast(String(err.message || err));
      }
    });
  });

  container.querySelectorAll('.copy-task-btn[data-copy-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = Number(btn.dataset.copyId);
      const task = findLoadedTask(id);
      if (task) openCopyDraftDrawer(task);
    });
  });

  container.querySelectorAll('.task-item[data-task-id]').forEach((row) => {
    row.addEventListener('click', async () => {
      const suppressUntil = Number(row.dataset.suppressClickUntil || 0);
      if (Date.now() < suppressUntil) return;
      const id = Number(row.dataset.taskId);
      const drawerOpen = !document.getElementById('detailDrawer').classList.contains('hidden');
      if (drawerOpen) {
        const ok = await requestCloseDetailDrawer();
        if (!ok) return;
        if (drawerMode === 'edit' && selectedTaskId === id) {
          return;
        }
      }
      openDetailDrawer(id);
    });

    // Same-day drag-reorder: immediate on .drag-handle, or ~280ms long-press anywhere on the row
    if (row.dataset.draggable === 'true') {
      const handle = row.querySelector('.drag-handle');
      if (handle) {
        handle.addEventListener('click', (e) => e.stopPropagation());
      }

      const startDragSession = (startEvt, pointerId) => {
        const srcId = Number(row.dataset.taskId);
        const srcDate = row.dataset.schedDate || null;
        const srcScope = row.dataset.dragScope || 'top';
        const srcVisualEl = (srcScope === 'top' && row.classList.contains('task-family-head'))
          ? (row.closest('.task-family-group') || row)
          : row;
        if (!srcId || !srcDate) return;

        isTaskDragging = true;
        srcVisualEl.classList.add('dragging');
        document.body.classList.add('is-dragging-task');
        try {
          window.getSelection?.()?.removeAllRanges?.();
        } catch (_) {}
        if (startEvt.pointerType === 'touch' && navigator.vibrate) {
          try { navigator.vibrate(15); } catch (_) {}
        }

        let currentTargetRow = null;
        let currentInsertBefore = true;

        const clearIndicators = () => {
          container.querySelectorAll('.task-item, .task-family-group').forEach((el) => {
            el.classList.remove('drag-over-top', 'drag-over-bottom');
          });
        };

        const getScopeRows = () => [...container.querySelectorAll('.task-item[data-draggable="true"]')]
          .filter((el) => (el.dataset.schedDate || null) === srcDate && (el.dataset.dragScope || 'top') === srcScope);

        const updateDropTarget = (clientY) => {
          clearIndicators();
          currentTargetRow = null;
          const sameScopeRows = getScopeRows();

          for (const candidate of sameScopeRows) {
            const visualCand = (srcScope === 'top' && candidate.classList.contains('task-family-head'))
              ? (candidate.closest('.task-family-group') || candidate)
              : candidate;
            const rect = visualCand.getBoundingClientRect();
            if (clientY >= rect.top - 6 && clientY <= rect.bottom + 6) {
              const candId = Number(candidate.dataset.taskId);
              if (candId === srcId) break;
              currentTargetRow = candidate;
              currentInsertBefore = (clientY - rect.top) < rect.height / 2;
              visualCand.classList.add(currentInsertBefore ? 'drag-over-top' : 'drag-over-bottom');
              break;
            }
          }
        };

        const onPointerMove = (moveEvt) => {
          if (pointerId != null && moveEvt.pointerId !== pointerId) return;
          updateDropTarget(moveEvt.clientY);
        };

        const onTouchMovePrevent = (tEvt) => {
          if (tEvt.cancelable) tEvt.preventDefault();
          if (tEvt.touches && tEvt.touches[0]) {
            updateDropTarget(tEvt.touches[0].clientY);
          }
        };

        const onPointerUp = async (upEvt) => {
          if (pointerId != null && upEvt && upEvt.pointerId !== undefined && upEvt.pointerId !== pointerId) return;
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', onPointerUp);
          window.removeEventListener('pointercancel', onPointerUp);
          window.removeEventListener('touchmove', onTouchMovePrevent, { passive: false });

          isTaskDragging = false;
          srcVisualEl.classList.remove('dragging');
          clearIndicators();
          document.body.classList.remove('is-dragging-task');
          row.dataset.suppressClickUntil = String(Date.now() + 380);

          if (!currentTargetRow) return;
          const targetId = Number(currentTargetRow.dataset.taskId);
          if (!targetId || targetId === srcId) return;

          const scopeRows = getScopeRows();
          const unitEntries = scopeRows.map((el) => ({
            keyId: Number(el.dataset.taskId),
            ids: String(el.dataset.dragIds || el.dataset.taskId)
              .split(',')
              .map((n) => Number(n))
              .filter((n) => Number.isFinite(n) && n > 0)
          }));

          const fromIdx = unitEntries.findIndex((u) => u.keyId === srcId);
          if (fromIdx === -1) return;
          const [movedUnit] = unitEntries.splice(fromIdx, 1);

          let toIdx = unitEntries.findIndex((u) => u.keyId === targetId);
          if (toIdx === -1) return;
          if (!currentInsertBefore) toIdx += 1;
          unitEntries.splice(toIdx, 0, movedUnit);

          const orderedIds = unitEntries.flatMap((u) => u.ids);

          try {
            await db.reorderTasks(orderedIds);
            await refreshTasks();
          } catch (err) {
            showToast(String(err.message || err));
          }
        };

        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerUp);
        window.addEventListener('touchmove', onTouchMovePrevent, { passive: false });
      };

      row.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (e.target.closest('input, button, a, select, textarea')) return;

        const isHandle = Boolean(e.target.closest('.drag-handle'));
        if (isHandle) {
          e.preventDefault();
          e.stopPropagation();
          startDragSession(e, e.pointerId);
          return;
        }

        // Long-press anywhere on the row (~280ms without moving > 8px)
        const startX = e.clientX;
        const startY = e.clientY;
        const pid = e.pointerId;
        let armed = true;

        const cancelArm = () => {
          if (!armed) return;
          armed = false;
          clearTimeout(timerId);
          window.removeEventListener('pointermove', onArmMove);
          window.removeEventListener('pointerup', cancelArm);
          window.removeEventListener('pointercancel', cancelArm);
        };

        const onArmMove = (moveEvt) => {
          if (moveEvt.pointerId !== pid) return;
          if (Math.hypot(moveEvt.clientX - startX, moveEvt.clientY - startY) > 8) {
            cancelArm();
          }
        };

        const timerId = setTimeout(() => {
          if (!armed) return;
          cancelArm();
          startDragSession(e, pid);
        }, 280);

        window.addEventListener('pointermove', onArmMove);
        window.addEventListener('pointerup', cancelArm);
        window.addEventListener('pointercancel', cancelArm);
      });
    }
  });
}

// ---------- Detail Drawer / Bottom Sheet ----------
function findLoadedTask(id) {
  if (!queryResult) return null;
  const direct = (queryResult.tasks || []).find((t) => t.id === id)
    || (queryResult.workedOtherTasks || []).find((t) => t.id === id)
    || (queryResult.overdueTasks || []).find((t) => t.id === id);
  if (direct) return direct;
  if (queryResult.familyParentsBySyncId) {
    for (const p of Object.values(queryResult.familyParentsBySyncId)) {
      if (p && p.id === id) return p;
    }
  }
  if (queryResult.familyChildrenByParentSyncId) {
    for (const list of Object.values(queryResult.familyChildrenByParentSyncId)) {
      const found = (list || []).find((c) => c && c.id === id);
      if (found) return found;
    }
  }
  return null;
}

function formatCopyrightYear(year = new Date().getFullYear()) {
  const y = Number(year) || 2027;
  return y > 2027 ? `2027-${y}` : '2027';
}

function tomorrowStr() {
  const d = parseYmdSafe(todayStr());
  d.setDate(d.getDate() + 1);
  return db.formatYmd(d);
}

function syncRepeatIntervalVisibility() {
  const rule = document.getElementById('detailRepeatRule').value;
  document.getElementById('detailRepeatIntervalRow').classList.toggle('hidden', rule !== 'custom_days');
}

function defaultEstInputStr() {
  if (!pomoSettings) return '1';
  const v = pomoSettings.defaultEstimatedPomodoros;
  return (v !== null && v !== undefined && v !== '') ? String(v) : '';
}

const EST_TOUCH_BASE_OPTIONS = ['', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

function formatEstOptionLabel(val) {
  const s = String(val ?? '').trim();
  if (s === '') return '不設目標';
  if (s === '0') return '0 顆（純待辦）';
  return `${s} 顆`;
}

function renderDetailEstPopoverOptions(activeVal, hoverVal = null) {
  const popEl = document.getElementById('detailEstPopover');
  if (!popEl) return;
  const valStr = String(activeVal ?? '').trim();
  const opts = EST_TOUCH_BASE_OPTIONS.slice();
  if (valStr !== '' && !opts.includes(valStr)) {
    opts.push(valStr);
  }
  popEl.innerHTML = opts.map((optVal) => {
    const isSelected = optVal === valStr;
    const isHover = hoverVal !== null && optVal === hoverVal;
    return `<button type="button" class="est-touch-opt${isSelected ? ' selected' : ''}${isHover ? ' hover-active' : ''}" role="option" aria-selected="${isSelected ? 'true' : 'false'}" data-est-val="${escapeHtml(optVal)}">${escapeHtml(formatEstOptionLabel(optVal))}</button>`;
  }).join('');
}

function closeDetailEstPopover() {
  const popEl = document.getElementById('detailEstPopover');
  const trigEl = document.getElementById('detailEstTrigger');
  if (popEl) {
    popEl.classList.add('hidden');
    popEl.classList.remove('anchored-fixed', 'drag-mode', 'open-up');
    popEl.style.top = '';
    popEl.style.left = '';
    popEl.style.width = '';
  }
  if (trigEl) trigEl.setAttribute('aria-expanded', 'false');
}

function openDetailEstPopover(isDragMode = false) {
  const estEl = document.getElementById('detailEst');
  const popEl = document.getElementById('detailEstPopover');
  const trigEl = document.getElementById('detailEstTrigger');
  if (!estEl || !popEl || !trigEl) return;

  const curVal = estEl.value.trim();
  renderDetailEstPopoverOptions(curVal, isDragMode ? curVal : null);
  popEl.classList.toggle('drag-mode', Boolean(isDragMode));
  popEl.classList.remove('hidden', 'anchored-fixed', 'open-up');
  popEl.style.top = '';
  popEl.style.left = '';
  popEl.style.width = '';
  trigEl.setAttribute('aria-expanded', 'true');

  const trigRect = trigEl.getBoundingClientRect();
  const selOpt = popEl.querySelector('.est-touch-opt.selected');

  if (isDragMode) {
    // Anchor popover via fixed positioning so the currently selected option sits directly under the user's finger
    popEl.classList.add('anchored-fixed');
    popEl.style.left = `${Math.round(trigRect.left)}px`;
    popEl.style.width = `${Math.round(trigRect.width)}px`;

    const popH = popEl.offsetHeight || 248;
    const margin = 12;
    if (selOpt) {
      // Center selected item within scrollable list first when list overflows
      const targetScroll = Math.max(0, selOpt.offsetTop - (popH - selOpt.offsetHeight) / 2);
      popEl.scrollTop = targetScroll;
      const optCenterInPop = (selOpt.offsetTop - popEl.scrollTop) + selOpt.offsetHeight / 2;
      const trigCenterY = trigRect.top + trigRect.height / 2;
      let desiredTop = trigCenterY - optCenterInPop;
      desiredTop = Math.max(margin, Math.min(window.innerHeight - popH - margin, desiredTop));
      popEl.style.top = `${Math.round(desiredTop)}px`;
    } else {
      const desiredTop = Math.max(margin, Math.min(window.innerHeight - popH - margin, trigRect.top));
      popEl.style.top = `${Math.round(desiredTop)}px`;
    }
  } else {
    // Short tap: open below trigger (or upward if near viewport bottom)
    const spaceBelow = window.innerHeight - trigRect.bottom - 16;
    const spaceAbove = trigRect.top - 16;
    const openUp = spaceBelow < 240 && spaceAbove > spaceBelow;
    popEl.classList.toggle('open-up', openUp);
    if (selOpt) {
      selOpt.scrollIntoView({ block: 'nearest' });
    }
  }
}

function applyDetailEstSelection(val) {
  const estEl = document.getElementById('detailEst');
  if (!estEl) return;
  estEl.value = val;
  syncDetailEstWheelFromInput();
  syncDetailWorkMinFieldUI();
  closeDetailEstPopover();
}

function syncDetailEstWheelFromInput() {
  const estEl = document.getElementById('detailEst');
  const trigTextEl = document.getElementById('detailEstTriggerText');
  if (!estEl) return;
  const val = estEl.value.trim();
  if (trigTextEl) {
    trigTextEl.textContent = formatEstOptionLabel(val);
  }
}

function wireDetailEstTouchPicker() {
  const trigEl = document.getElementById('detailEstTrigger');
  const popEl = document.getElementById('detailEstPopover');
  if (!trigEl || !popEl) return;

  let pressTimer = null;
  let isLongPressDragging = false;
  let suppressNextClick = false;
  let startX = 0;
  let startY = 0;
  let currentHoverVal = null;

  const clearPressTimer = () => {
    if (pressTimer) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
  };

  const highlightAtPoint = (clientX, clientY) => {
    const el = document.elementFromPoint(clientX, clientY);
    const opt = el ? el.closest('.est-touch-opt') : null;
    if (!opt || !popEl.contains(opt)) return;
    const nextVal = opt.dataset.estVal ?? '';
    if (nextVal !== currentHoverVal) {
      currentHoverVal = nextVal;
      popEl.querySelectorAll('.est-touch-opt').forEach((node) => {
        node.classList.toggle('hover-active', node === opt);
      });
      if (pomoSettings?.vibrateEnabled !== false && navigator.vibrate) {
        try { navigator.vibrate(8); } catch (_) {}
      }
    }
  };

  // Prevent browser native context menu on long press
  trigEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  trigEl.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    startX = t.clientX;
    startY = t.clientY;
    isLongPressDragging = false;
    currentHoverVal = null;
    clearPressTimer();
    pressTimer = setTimeout(() => {
      pressTimer = null;
      isLongPressDragging = true;
      suppressNextClick = true;
      openDetailEstPopover(true);
      if (pomoSettings?.vibrateEnabled !== false && navigator.vibrate) {
        try { navigator.vibrate(15); } catch (_) {}
      }
      highlightAtPoint(startX, startY);
    }, 240);
  }, { passive: true });

  trigEl.addEventListener('touchmove', (e) => {
    if (!e.touches.length) return;
    const t = e.touches[0];
    if (!isLongPressDragging) {
      if (Math.hypot(t.clientX - startX, t.clientY - startY) > 12) {
        clearPressTimer();
      }
      return;
    }
    e.preventDefault();
    // Auto-scroll popover if finger approaches top/bottom edge of popover
    const rect = popEl.getBoundingClientRect();
    if (t.clientY < rect.top + 28) {
      popEl.scrollTop -= 10;
    } else if (t.clientY > rect.bottom - 28) {
      popEl.scrollTop += 10;
    }
    highlightAtPoint(t.clientX, t.clientY);
  }, { passive: false });

  const finishTouch = () => {
    clearPressTimer();
    if (isLongPressDragging) {
      isLongPressDragging = false;
      if (currentHoverVal !== null) {
        applyDetailEstSelection(currentHoverVal);
      } else {
        closeDetailEstPopover();
      }
      currentHoverVal = null;
      setTimeout(() => { suppressNextClick = false; }, 320);
    }
  };

  trigEl.addEventListener('touchend', finishTouch);
  trigEl.addEventListener('touchcancel', () => {
    clearPressTimer();
    if (isLongPressDragging) {
      isLongPressDragging = false;
      currentHoverVal = null;
      closeDetailEstPopover();
    }
  });

  // Short tap / click toggle
  trigEl.addEventListener('click', (e) => {
    e.stopPropagation();
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    if (popEl.classList.contains('hidden')) {
      openDetailEstPopover(false);
    } else {
      closeDetailEstPopover();
    }
  });

  // Click an option in tap-open mode
  popEl.addEventListener('click', (e) => {
    const opt = e.target.closest('.est-touch-opt');
    if (!opt) return;
    e.stopPropagation();
    applyDetailEstSelection(opt.dataset.estVal ?? '');
  });

  // Close when clicking outside
  document.addEventListener('click', (e) => {
    if (popEl.classList.contains('hidden')) return;
    if (!popEl.contains(e.target) && !trigEl.contains(e.target)) {
      closeDetailEstPopover();
    }
  });
}

function syncDetailWorkMinFieldUI() {
  const estEl = document.getElementById('detailEst');
  const labelEl = document.getElementById('detailWorkMinLabel');
  const inputEl = document.getElementById('detailWorkMin');
  if (!estEl || !labelEl || !inputEl) return;
  const isZero = estEl.value.trim() !== '' && Number(estEl.value) === 0;
  const isMobile = window.innerWidth <= 900;
  if (isZero) {
    labelEl.textContent = isMobile ? '預計耗時（分）' : '預計耗時（分鐘，選填）';
    inputEl.placeholder = '';
    inputEl.max = '1440';
  } else {
    labelEl.textContent = isMobile ? '單顆時長（分）' : '單顆專注時長（分鐘，留空跟隨預設）';
    inputEl.placeholder = `預設 (${pomoSettings ? pomoSettings.workMinutes : 25}分)`;
    inputEl.max = '180';
  }
}

async function loadDetailSessions(taskId) {
  const listEl = document.getElementById('detailSessions');
  const summaryEl = document.getElementById('detailSessionsSummary');
  if (!listEl) return;
  if (summaryEl) summaryEl.classList.add('hidden');
  listEl.innerHTML = `<div class="session-item">載入紀錄中...</div>`;
  try {
    const dayStartH = Number(pomoSettings?.dayStartHour) || 0;
    const res = await db.listSessionsForTask(taskId, dayStartH);
    const sessions = res.sessions || [];
    const focusMins = res.focusMinutes || 0;
    const breakMins = res.breakMinutes || 0;
    const manualMins = res.manualMinutes || 0;
    const activeDaysCount = res.activeDaysCount || 0;

    if (selectedTaskId === taskId && drawerMode === 'edit') {
      renderDetailActiveDays(activeDaysCount);
    }

    if (summaryEl) {
      if (focusMins > 0 || breakMins > 0 || manualMins > 0) {
        const parts = [];
        if (focusMins > 0 || breakMins > 0) {
          parts.push(`專注 ${formatDurationShortZh(focusMins)}`);
          parts.push(`休息 ${formatDurationShortZh(breakMins)}`);
        }
        if (manualMins > 0) parts.push(`補記 ${formatDurationShortZh(manualMins)}`);
        parts.push(`合計 ${formatDurationShortZh(focusMins + breakMins + manualMins)}`);
        summaryEl.textContent = parts.join(' ｜ ');
        summaryEl.classList.remove('hidden');
      } else {
        summaryEl.classList.add('hidden');
      }
    }

    if (!sessions.length) {
      listEl.innerHTML = `<div class="session-item">尚無專注或耗時紀錄</div>`;
    } else {
      listEl.innerHTML = sessions.map((s) => {
        const mins = Math.max(1, Math.round((s.durationSeconds || 0) / 60));
        if (s.phase === 'manual') {
          const manualDate = (s.startedAt || s.endedAt || '').slice(0, 10);
          return `
            <div class="session-item-row">
              <div class="session-item-top">
                <span>🕒 補記 ${escapeHtml(manualDate)}</span>
                <span>
                  ${mins} 分鐘
                  <button type="button" class="session-del-btn" data-del-manual-id="${s.id}" title="刪除此筆補記耗時">✕</button>
                </span>
              </div>
            </div>
          `;
        }
        const iconLabel = s.phase === 'work_partial' ? `${UI_ICONS.stop} 結算` : UI_ICONS.tomato;
        return `
          <div class="session-item-row">
            <div class="session-item-top">
              <span>${iconLabel} ${escapeHtml(s.endedAt.slice(0, 16))}</span>
              <span>${mins} 分鐘</span>
            </div>
            <div class="session-item-bottom">
              ${renderQualityToggleHtml(s.id, s.focusQuality, true)}
            </div>
          </div>
        `;
      }).join('');

      wireQualityToggles(listEl);
      listEl.querySelectorAll('.session-del-btn[data-del-manual-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const sid = Number(btn.dataset.delManualId);
          try {
            await db.deleteManualSession(sid);
            await loadDetailSessions(taskId);
            await refreshTasks();
            showToast('已刪除補記耗時');
          } catch (err) {
            showToast(String(err.message || err));
          }
        });
      });
    }
  } catch (_) {
    listEl.innerHTML = `<div class="session-item">無法讀取紀錄</div>`;
  }
}

let drawerSaveAsDraft = false;

function applyDrawerModeUI(mode, task, opts = {}) {
  drawerMode = mode;
  drawerSaveAsDraft = Boolean(mode === 'copy' && opts.saveAs);
  const isCreate = mode === 'create';
  const isCopy = mode === 'copy';
  const isDraft = isCreate || isCopy;
  const titleText = opts.title || (isCreate ? '新增任務' : (isCopy ? '複製任務' : '任務詳情'));
  const saveText = opts.saveLabel || (isCreate ? '新增任務' : (isCopy ? '儲存' : '儲存變更'));
  document.getElementById('drawerTitle').textContent = titleText;
  document.getElementById('btnSaveDetail').textContent = saveText;
  document.getElementById('detailCompletedField').classList.toggle('hidden', isDraft);
  document.getElementById('detailCompletedPomosWrap').classList.toggle('hidden', isDraft);
  document.getElementById('detailSessionsField').classList.toggle('hidden', isDraft);
  document.getElementById('btnDeleteTask').classList.toggle('hidden', isDraft);
  document.getElementById('btnSaveAsNewTask').classList.toggle('hidden', isDraft);

  const startBtn = document.getElementById('btnDetailStartPomo');
  if (startBtn) {
    const hideStart = isDraft || !task || task.estimatedPomodoros === 0;
    startBtn.style.display = hideStart ? 'none' : '';
  }
}

function showDrawerOverlay() {
  const drawer = document.getElementById('detailDrawer');
  const backdrop = document.getElementById('drawerBackdrop');
  drawer.style.transform = '';
  drawer.classList.remove('sheet-dragging');
  backdrop.style.opacity = '';
  drawer.classList.remove('hidden');
  backdrop.classList.remove('hidden');
  document.body.classList.add('drawer-sheet-open');
}

function formatCreatedAtFull(ts) {
  if (!ts || typeof ts !== 'string') return '';
  const m = ts.trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (m) return `${m[1]} ${m[2]}`;
  const mMin = ts.trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
  if (mMin) return `${mMin[1]} ${mMin[2]}:00`;
  const mDay = ts.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return mDay ? `${mDay[1]} 00:00:00` : '';
}

function renderDetailCreatedMeta(task) {
  const el = document.getElementById('detailCreatedMeta');
  if (!el) return;
  if (!task || drawerMode !== 'edit') {
    el.textContent = '';
    el.classList.add('hidden');
    return;
  }
  const createdText = formatCreatedAtFull(task.createdAt);
  if (!createdText) {
    el.textContent = '';
    el.classList.add('hidden');
    return;
  }
  el.textContent = `(建立日期：${createdText})`;
  el.classList.remove('hidden');
}

function renderDetailActiveDays(activeDaysCount = 0) {
  const el = document.getElementById('detailActiveDays');
  if (!el) return;
  const days = Math.max(0, Number(activeDaysCount) || 0);
  if (drawerMode !== 'edit' || days <= 0) {
    el.textContent = '';
    el.classList.add('hidden');
    return;
  }
  el.textContent = `(實作：${days}天)`;
  el.classList.remove('hidden');
}

function syncQuickPostponeButtonUI() {
  const btn = document.getElementById('btnQuickPostponeTask');
  if (!btn) return;
  if (drawerMode !== 'edit' || !selectedTaskId || !detailOpenedAsOverdue) {
    btn.classList.add('hidden');
    return;
  }
  const tToday = todayStr();
  const isToday = detailSchedule && detailSchedule.type === 'day' && detailSchedule.date === tToday;
  const label = isToday ? '明天' : '今天';
  btn.innerHTML = `${UI_ICONS.moveToToday}<span>${label}</span>`;
  btn.dataset.target = isToday ? 'tomorrow' : 'today';
  btn.title = `切換排定時間為${label}（需按「儲存變更」生效）`;
  btn.classList.remove('hidden');
}

function formatCompletedAt(ts) {
  if (!ts || typeof ts !== 'string') return '';
  const m = ts.trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
  if (!m) return '';
  return `(${m[1]} ${m[2]})`;
}

function renderDetailCompletedAt(task) {
  const el = document.getElementById('detailCompletedAt');
  if (!el) return;
  const text = (task && task.isCompleted && task.completedAt) ? formatCompletedAt(task.completedAt) : '';
  el.textContent = text;
  el.classList.toggle('hidden', !text);
}

let pendingClearCompletedAction = null;

function openClearCompletedModal(onConfirm) {
  pendingClearCompletedAction = onConfirm;
  document.getElementById('confirmClearCompletedModal')?.classList.remove('hidden');
}

function closeClearCompletedModal() {
  pendingClearCompletedAction = null;
  document.getElementById('confirmClearCompletedModal')?.classList.add('hidden');
}

function syncDetailRepeatAvailability() {
  const sel = document.getElementById('detailRepeatRule');
  if (!sel) return;
  const isChild = Boolean(detailParentSyncId);
  if (isChild) {
    sel.value = 'none';
    sel.disabled = true;
    sel.title = '子任務不適用重複週期';
  } else {
    sel.disabled = false;
    sel.title = '';
  }
  syncRepeatIntervalVisibility();
}

function syncDetailParentCollapseUI() {
  const sec = document.getElementById('detailParentSection');
  const body = document.getElementById('detailParentBody');
  const btn = document.getElementById('btnToggleDetailParent');
  const summaryEl = document.getElementById('detailParentSummary');
  const jumpBtn = document.getElementById('btnJumpToParentTask');
  const hasChildren = detailCurrentChildren.length > 0;
  if (sec) {
    sec.classList.toggle('hidden', hasChildren);
    sec.classList.toggle('is-open', !hasChildren && detailParentExpanded);
  }
  if (body) body.classList.toggle('hidden', hasChildren || !detailParentExpanded);
  if (btn) btn.setAttribute('aria-expanded', (!hasChildren && detailParentExpanded) ? 'true' : 'false');

  const selectedParent = detailParentSyncId
    ? (detailParentCandidates.find((p) => p.syncId === detailParentSyncId) || getFamilyParentBySyncId(detailParentSyncId) || null)
    : null;
  if (summaryEl) {
    if (selectedParent) {
      summaryEl.innerHTML = `<span class="ld-cat-summary-text">${escapeHtml(selectedParent.title)}</span>`;
      summaryEl.classList.add('has-value');
    } else {
      summaryEl.textContent = '無（獨立任務）';
      summaryEl.classList.remove('has-value');
    }
  }
  if (jumpBtn) {
    jumpBtn.classList.toggle('hidden', !(selectedParent && selectedParent.id != null));
    jumpBtn.dataset.parentTaskId = selectedParent ? String(selectedParent.id) : '';
  }
}

function renderDetailParentList() {
  const listEl = document.getElementById('detailParentList');
  if (!listEl) return;
  const kw = (document.getElementById('detailParentSearch')?.value || '').trim().toLowerCase();
  const filtered = detailParentCandidates.filter((p) => {
    if (!kw) return true;
    return String(p.title || '').toLowerCase().includes(kw)
      || String(p.refCode || '').toLowerCase().includes(kw);
  });

  const rows = [];
  rows.push(`
    <button type="button" class="detail-parent-option ${!detailParentSyncId ? 'active' : ''}" data-parent-sync-id="">
      <span class="detail-parent-option-title">無（獨立任務）</span>
    </button>
  `);
  for (const p of filtered.slice(0, 60)) {
    const isSel = detailParentSyncId === p.syncId;
    const stype = p.scheduleType || (p.scheduledDate ? 'day' : 'none');
    const schedText = formatCompactScheduleDest(stype, p.scheduledDate);
    rows.push(`
      <button type="button" class="detail-parent-option ${isSel ? 'active' : ''} ${p.isCompleted ? 'is-completed' : ''}" data-parent-sync-id="${escapeHtml(p.syncId)}">
        <span class="detail-parent-option-title">${escapeHtml(p.title)}</span>
        <span class="detail-parent-option-meta">${p.isCompleted ? '已完成 · ' : ''}${escapeHtml(schedText)}</span>
      </button>
    `);
  }
  if (kw && filtered.length === 0) {
    rows.push(`<div class="detail-parent-empty">找不到符合「${escapeHtml(kw)}」的母任務</div>`);
  }
  listEl.innerHTML = rows.join('');

  listEl.querySelectorAll('.detail-parent-option').forEach((optBtn) => {
    optBtn.addEventListener('click', () => {
      const nextSyncId = optBtn.dataset.parentSyncId || null;
      detailParentSyncId = nextSyncId;
      detailParentExpanded = false;
      syncDetailParentCollapseUI();
      syncDetailRepeatAvailability();
      renderDetailSubtasksUI();
    });
  });
  syncDetailParentCollapseUI();
}

function renderDetailSubtaskRowHtml(c) {
  const stype = c.scheduleType || (c.scheduledDate ? 'day' : 'none');
  const schedText = formatCompactScheduleDest(stype, c.scheduledDate);
  const hasEst = c.estimatedPomodoros != null && c.estimatedPomodoros > 0;
  const pomoPart = (c.completedPomodoros > 0 || hasEst)
    ? `<span class="detail-subtask-pomo">${UI_ICONS.tomato}${c.completedPomodoros}${hasEst ? '/' + c.estimatedPomodoros : ''}</span>`
    : '';
  return `
    <div class="detail-subtask-row ${c.isCompleted ? 'completed' : ''}" data-subtask-id="${c.id}">
      <input type="checkbox" class="detail-subtask-cb" ${c.isCompleted ? 'checked' : ''} data-subtask-toggle-id="${c.id}">
      <button type="button" class="detail-subtask-title-btn" data-subtask-open-id="${c.id}" title="開啟子任務詳情">${escapeHtml(c.title)}</button>
      <span class="detail-subtask-sched">${escapeHtml(schedText)}</span>
      ${pomoPart}
      <button type="button" class="detail-subtask-unlink-btn" data-subtask-unlink-id="${c.id}" title="移出母任務（轉為獨立任務）" aria-label="移出母任務">${UI_ICONS.unlink}</button>
    </div>
  `;
}

function wireDetailSubtaskListEvents(containerEl, kidsRef) {
  if (!containerEl) return;
  containerEl.querySelectorAll('.detail-subtask-cb[data-subtask-toggle-id]').forEach((cb) => {
    cb.addEventListener('change', async () => {
      const cid = Number(cb.dataset.subtaskToggleId);
      const child = kidsRef.find((k) => k.id === cid);
      if (!cb.checked && child && child.isCompleted) {
        cb.checked = true;
        openClearCompletedModal(async () => {
          try {
            await db.toggleTaskCompleted(cid);
            await refreshTasks();
            if (selectedTaskId !== null) {
              const cur = findLoadedTask(selectedTaskId) || (await db.getTask(selectedTaskId));
              await loadDetailFamily(selectedTaskId, cur?.syncId || null);
            }
            showToast('已清除完成紀錄', { duration: 2000 });
          } catch (err) {
            showToast(String(err.message || err));
          }
        });
        return;
      }
      try {
        const toggled = await db.toggleTaskCompleted(cid);
        await refreshTasks();
        if (selectedTaskId !== null) {
          const cur = findLoadedTask(selectedTaskId) || (await db.getTask(selectedTaskId));
          await loadDetailFamily(selectedTaskId, cur?.syncId || null);
        }
        if (toggled && toggled._allSubtasksCompletedParentTitle) {
          showToast(`「${toggled._allSubtasksCompletedParentTitle}」子任務已全數完成`, { duration: 3500 });
        }
      } catch (err) {
        cb.checked = Boolean(child && child.isCompleted);
        showToast(String(err.message || err));
      }
    });
  });

  containerEl.querySelectorAll('.detail-subtask-title-btn[data-subtask-open-id]').forEach((openBtn) => {
    openBtn.addEventListener('click', async () => {
      const cid = Number(openBtn.dataset.subtaskOpenId);
      if (!cid) return;
      const ok = await requestCloseDetailDrawer();
      if (!ok) return;
      openDetailDrawer(cid);
    });
  });

  containerEl.querySelectorAll('.detail-subtask-unlink-btn[data-subtask-unlink-id]').forEach((unlinkBtn) => {
    unlinkBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (detailActionBusy) return;
      const cid = Number(unlinkBtn.dataset.subtaskUnlinkId);
      const child = kidsRef.find((k) => k.id === cid);
      if (!cid) return;
      detailActionBusy = true;
      try {
        await db.setTaskParent(cid, null);
        const cur = selectedTaskId !== null
          ? (findLoadedTask(selectedTaskId) || (await db.getTask(selectedTaskId)))
          : null;
        await Promise.all([
          selectedTaskId !== null ? loadDetailFamily(selectedTaskId, cur?.syncId || null) : Promise.resolve(),
          refreshTasks()
        ]);
        showToast(`已將「${child ? child.title : '子任務'}」轉為獨立任務`, { duration: 2200 });
      } catch (err) {
        showToast(String(err.message || err));
      } finally {
        detailActionBusy = false;
      }
    });
  });
}

function renderDetailLinkSubtaskList() {
  const box = document.getElementById('detailLinkSubtaskBox');
  const listEl = document.getElementById('detailLinkSubtaskList');
  const trigBtn = document.getElementById('btnToggleLinkSubtask');
  if (box) box.classList.toggle('hidden', !detailLinkSubtaskOpen);
  if (trigBtn) {
    trigBtn.textContent = detailLinkSubtaskOpen ? '收起關聯現有任務' : '+ 關聯現有任務';
  }
  if (!detailLinkSubtaskOpen || !listEl) return;

  const kw = (document.getElementById('detailLinkSubtaskSearch')?.value || '').trim().toLowerCase();
  const filtered = detailLinkSubtaskCandidates.filter((t) => {
    if (!kw) return true;
    return String(t.title || '').toLowerCase().includes(kw)
      || String(t.refCode || '').toLowerCase().includes(kw);
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="detail-parent-empty">${kw ? `找不到符合「${escapeHtml(kw)}」的獨立任務` : '目前沒有可關聯的獨立任務'}</div>`;
    return;
  }

  listEl.innerHTML = filtered.slice(0, 60).map((t) => {
    const stype = t.scheduleType || (t.scheduledDate ? 'day' : 'none');
    const schedText = formatCompactScheduleDest(stype, t.scheduledDate);
    return `
      <button type="button" class="detail-parent-option ${t.isCompleted ? 'is-completed' : ''}" data-link-subtask-id="${t.id}">
        <span class="detail-parent-option-title">${escapeHtml(t.title)}</span>
        <span class="detail-parent-option-meta">${t.isCompleted ? '已完成 · ' : ''}${escapeHtml(schedText)}</span>
      </button>
    `;
  }).join('');

  listEl.querySelectorAll('.detail-parent-option[data-link-subtask-id]').forEach((optBtn) => {
    optBtn.addEventListener('click', async () => {
      if (selectedTaskId === null || detailActionBusy) return;
      const candId = Number(optBtn.dataset.linkSubtaskId);
      const parentTask = findLoadedTask(selectedTaskId) || (await db.getTask(selectedTaskId));
      if (!candId || !parentTask || !parentTask.syncId) return;
      const cand = detailLinkSubtaskCandidates.find((x) => x.id === candId);
      detailActionBusy = true;
      try {
        await db.setTaskParent(candId, parentTask.syncId);
        await Promise.all([
          loadDetailFamily(selectedTaskId, parentTask.syncId),
          refreshTasks()
        ]);
        showToast(`已關聯「${cand ? cand.title : '任務'}」為子任務`, { duration: 2200 });
      } catch (err) {
        showToast(String(err.message || err));
      } finally {
        detailActionBusy = false;
      }
    });
  });
}

function renderDetailSubtasksUI() {
  const field = document.getElementById('detailSubtasksField');
  const body = document.getElementById('detailSubtasksBody');
  const toggleBtn = document.getElementById('btnToggleDetailSubtasks');
  const chevronEl = document.getElementById('detailSubtasksChevron');
  const countEl = document.getElementById('detailSubtasksCount');
  const sortBtn = document.getElementById('btnToggleSubtaskSort');
  const summaryBarEl = document.getElementById('detailSubtasksSummaryBar');
  const scrollWrap = document.getElementById('detailSubtasksScroll');
  const listEl = document.getElementById('detailSubtasksList');
  const doneWrap = document.getElementById('detailSubtasksDoneWrap');
  const doneToggleBtn = document.getElementById('btnToggleDetailSubtasksDone');
  const doneListEl = document.getElementById('detailSubtasksDoneList');
  if (!field || !listEl) return;

  const showSubtasks = drawerMode === 'edit' && selectedTaskId !== null && !detailParentSyncId;
  field.classList.toggle('hidden', !showSubtasks);
  if (!showSubtasks) return;

  field.classList.toggle('is-open', detailSubtasksExpanded);
  if (body) body.classList.toggle('hidden', !detailSubtasksExpanded);
  if (toggleBtn) toggleBtn.setAttribute('aria-expanded', detailSubtasksExpanded ? 'true' : 'false');
  if (chevronEl) {
    chevronEl.innerHTML = detailSubtasksExpanded ? UI_ICONS.chevronDown : UI_ICONS.chevronRight;
  }

  const rawKids = detailCurrentChildren || [];
  const sortedKids = db.sortDetailSubtasks(rawKids, detailSubtaskSortDir);
  const activeKids = sortedKids.filter((k) => !k.isCompleted);
  const doneKids = sortedKids.filter((k) => k.isCompleted);
  const sum = detailCurrentFamilySummary;

  if (countEl) {
    if (rawKids.length > 0 && sum) {
      countEl.textContent = `(${sum.completed}/${sum.total})`;
      countEl.classList.remove('hidden');
    } else {
      countEl.textContent = '';
      countEl.classList.add('hidden');
    }
  }

  if (summaryBarEl) {
    const metricParts = [];
    if (rawKids.length > 0 && sum) {
      if (sum.totalPomodoros > 0) metricParts.push(`<span class="detail-subtask-sum-pomo">${UI_ICONS.tomato} ${sum.totalPomodoros}</span>`);
      if (sum.totalWorkMinutes > 0) metricParts.push(escapeHtml(formatDurationShortZh(sum.totalWorkMinutes)));
      if (sum.activeDaysCount > 0) metricParts.push(escapeHtml(`實作 ${sum.activeDaysCount}天`));
      if (sum.dateSpan && sum.dateSpan.label) metricParts.push(escapeHtml(sum.dateSpan.label));
    }
    if (metricParts.length > 0) {
      summaryBarEl.innerHTML = `<span class="detail-subtask-sum-prefix">累計</span>${metricParts.join('<span class="detail-subtask-sum-sep">｜</span>')}`;
      summaryBarEl.classList.remove('hidden');
    } else {
      summaryBarEl.innerHTML = '';
      summaryBarEl.classList.add('hidden');
    }
  }

  if (sortBtn) {
    const showSort = detailSubtasksExpanded && rawKids.length > 1;
    sortBtn.classList.toggle('hidden', !showSort);
    if (showSort) {
      const isDesc = detailSubtaskSortDir === 'desc';
      sortBtn.innerHTML = `${isDesc ? UI_ICONS.sortDesc : UI_ICONS.sortAsc}<span>時間</span>`;
      sortBtn.title = isDesc
        ? '目前：未完成置頂・時間由新到舊（點擊改由舊到新）'
        : '目前：未完成置頂・時間由舊到新（點擊改由新到舊）';
    }
  }

  if (scrollWrap) {
    scrollWrap.classList.toggle('hidden', rawKids.length === 0);
  }

  if (activeKids.length > 0) {
    listEl.classList.remove('hidden');
    listEl.innerHTML = activeKids.map(renderDetailSubtaskRowHtml).join('');
    wireDetailSubtaskListEvents(listEl, activeKids);
  } else {
    listEl.innerHTML = '';
    listEl.classList.add('hidden');
  }

  if (doneWrap && doneToggleBtn && doneListEl) {
    if (doneKids.length > 0) {
      doneWrap.classList.remove('hidden');
      doneToggleBtn.setAttribute('aria-expanded', detailSubtasksDoneExpanded ? 'true' : 'false');
      doneToggleBtn.innerHTML = `${detailSubtasksDoneExpanded ? UI_ICONS.chevronDown : UI_ICONS.chevronRight}<span>已完成 (${doneKids.length})</span>`;
      doneListEl.classList.toggle('hidden', !detailSubtasksDoneExpanded);
      if (detailSubtasksDoneExpanded) {
        doneListEl.innerHTML = doneKids.map(renderDetailSubtaskRowHtml).join('');
        wireDetailSubtaskListEvents(doneListEl, doneKids);
      } else {
        doneListEl.innerHTML = '';
      }
    } else {
      doneWrap.classList.add('hidden');
      doneListEl.innerHTML = '';
    }
  }

  renderDetailLinkSubtaskList();
}

async function loadDetailFamily(taskIdOrNull, taskSyncId = null, opts = {}) {
  const candidates = await db.listTopLevelParentCandidates(taskSyncId || null);
  detailParentCandidates = candidates;
  if (taskIdOrNull != null) {
    const fam = await db.getTaskFamilyDetail(taskIdOrNull, pomoSettings?.dayStartHour ?? 0);
    detailCurrentChildren = fam.children || [];
    detailCurrentFamilySummary = fam.summary || null;
    if (opts.initCollapse) {
      detailSubtasksExpanded = detailCurrentChildren.length > 0;
      detailSubtasksDoneExpanded = false;
      detailLinkSubtaskOpen = false;
    }
    if (detailLinkSubtaskOpen && taskSyncId) {
      detailLinkSubtaskCandidates = await db.listLinkableSubtaskCandidates(taskSyncId);
    } else {
      detailLinkSubtaskCandidates = [];
    }
  } else {
    detailCurrentChildren = [];
    detailCurrentFamilySummary = null;
    detailSubtasksExpanded = false;
    detailSubtasksDoneExpanded = false;
    detailLinkSubtaskOpen = false;
    detailLinkSubtaskCandidates = [];
  }
  renderDetailParentList();
  syncDetailRepeatAvailability();
  renderDetailSubtasksUI();
}

function captureTaskDetailSnapshot() {
  const rule = document.getElementById('detailRepeatRule').value || 'none';
  return JSON.stringify({
    title: document.getElementById('detailTitle').value.trim(),
    completed: document.getElementById('detailCompleted').checked,
    scheduleType: detailSchedule.type,
    scheduledDate: detailSchedule.date || null,
    categoryId: detailCatId ?? null,
    parentSyncId: detailParentSyncId || null,
    refCode: document.getElementById('detailRefCode').value.trim(),
    repeatRule: rule,
    repeatInterval: rule === 'custom_days' ? String(document.getElementById('detailRepeatInterval').value || '') : '',
    est: document.getElementById('detailEst').value.trim(),
    workMin: document.getElementById('detailWorkMin').value.trim(),
    notes: document.getElementById('detailNotes').value
  });
}

async function requestCloseDetailDrawer() {
  const drawer = document.getElementById('detailDrawer');
  const backdrop = document.getElementById('drawerBackdrop');
  if (!drawer || drawer.classList.contains('hidden')) return true;
  if (detailCloseConfirmOpen) return false;
  if (detailInitialSnapshot !== null && captureTaskDetailSnapshot() !== detailInitialSnapshot) {
    detailCloseConfirmOpen = true;
    const ok = await openCatManageConfirm({
      message: '尚有未儲存的編輯內容，確定放棄並離開？',
      backLabel: '繼續編輯',
      okLabel: '放棄並離開',
      okClass: 'danger',
      theme: 'tasks'
    });
    detailCloseConfirmOpen = false;
    if (!ok) {
      drawer.style.transform = '';
      if (backdrop) backdrop.style.opacity = '';
      return false;
    }
  }
  closeDetailDrawer();
  return true;
}

async function openNewTaskDrawer() {
  selectedTaskId = null;
  detailOpenedAsOverdue = false;
  detailParentSyncId = null;
  detailParentExpanded = false;
  detailCurrentChildren = [];
  detailCurrentFamilySummary = null;
  applyDrawerModeUI('create', null);

  document.getElementById('detailTitle').value = '';
  document.getElementById('detailCompleted').checked = false;
  renderDetailCreatedMeta(null);
  renderDetailActiveDays(0);
  renderDetailCompletedAt(null);
  detailSchedule = { type: 'day', date: todayStr() };
  renderScheduleButton(document.getElementById('btnDetailSchedule'), detailSchedule);
  syncQuickPostponeButtonUI();
  const singlePosCat = [...selectedCategoryFilters].filter((id) => id > 0);
  detailCatId = singlePosCat.length === 1 ? singlePosCat[0] : null;
  detailCatExpanded = true;
  renderCategoryUI();
  const parentSearchEl = document.getElementById('detailParentSearch');
  if (parentSearchEl) parentSearchEl.value = '';
  document.getElementById('detailRefCode').value = '';
  document.getElementById('detailRepeatRule').value = 'none';
  document.getElementById('detailRepeatInterval').value = '2';
  syncDetailRepeatAvailability();
  document.getElementById('detailEst').value = defaultEstInputStr();
  syncDetailEstWheelFromInput();
  document.getElementById('detailWorkMin').value = '';
  syncDetailWorkMinFieldUI();
  document.getElementById('manualLogForm').classList.add('hidden');
  document.getElementById('detailNotes').value = '';
  setDetailNotesReadonly(false);
  renderDetailSubtasksUI();
  detailInitialSnapshot = captureTaskDetailSnapshot();

  showDrawerOverlay();
  renderTaskList();
  renderDetailHashTagSuggestions();
  await loadDetailFamily(null, null);
  setTimeout(() => document.getElementById('detailTitle')?.focus(), 60);
}

async function openCopyDraftDrawer(sourceTask, opts = {}) {
  if (!sourceTask) return;
  const keepAll = Boolean(opts.keepAll);
  selectedTaskId = null;
  detailOpenedAsOverdue = false;
  detailParentSyncId = sourceTask.parentSyncId || null;
  detailParentExpanded = false;
  detailCurrentChildren = [];
  detailCurrentFamilySummary = null;
  applyDrawerModeUI('copy', null);

  document.getElementById('detailTitle').value = sourceTask.title;
  document.getElementById('detailCompleted').checked = false;
  renderDetailCreatedMeta(null);
  renderDetailActiveDays(0);
  renderDetailCompletedAt(null);
  detailSchedule = keepAll
    ? {
        type: sourceTask.scheduleType || (sourceTask.scheduledDate ? 'day' : 'none'),
        date: sourceTask.scheduledDate || null
      }
    : { type: 'none', date: null };
  renderScheduleButton(document.getElementById('btnDetailSchedule'), detailSchedule);
  syncQuickPostponeButtonUI();
  detailCatId = sourceTask.categoryId || null;
  detailCatExpanded = false;
  renderCategoryUI();
  const parentSearchEl = document.getElementById('detailParentSearch');
  if (parentSearchEl) parentSearchEl.value = '';
  document.getElementById('detailRefCode').value = sourceTask.refCode || '';
  document.getElementById('detailRepeatRule').value = (keepAll && !detailParentSyncId) ? (sourceTask.repeatRule || 'none') : 'none';
  document.getElementById('detailRepeatInterval').value = keepAll
    ? String(Math.max(1, Number(sourceTask.repeatInterval) || 2))
    : '2';
  syncDetailRepeatAvailability();
  document.getElementById('detailEst').value = (sourceTask.estimatedPomodoros != null) ? String(sourceTask.estimatedPomodoros) : '';
  syncDetailEstWheelFromInput();
  document.getElementById('detailWorkMin').value = sourceTask.workMinutes ? String(sourceTask.workMinutes) : '';
  syncDetailWorkMinFieldUI();
  document.getElementById('manualLogForm').classList.add('hidden');
  document.getElementById('detailNotes').value = keepAll ? (sourceTask.notes || '') : '';
  setDetailNotesReadonly(false);
  renderDetailSubtasksUI();
  detailInitialSnapshot = captureTaskDetailSnapshot();

  showDrawerOverlay();
  renderTaskList();
  renderDetailHashTagSuggestions();
  await loadDetailFamily(null, null);
  document.getElementById('detailTitle').focus();
}

async function openDetailDrawer(taskId) {
  const task = findLoadedTask(taskId) || (await db.getTask(taskId));
  if (!task) return;
  selectedTaskId = taskId;
  detailParentSyncId = task.parentSyncId || null;
  detailParentExpanded = false;
  detailCurrentChildren = [];
  detailCurrentFamilySummary = null;
  detailSubtaskSchedule = { type: 'day', date: todayStr() };
  applyDrawerModeUI('edit', task);

  document.getElementById('detailTitle').value = task.title;
  document.getElementById('detailCompleted').checked = task.isCompleted;
  renderDetailCreatedMeta(task);
  renderDetailActiveDays(0);
  renderDetailCompletedAt(task);
  const stype = task.scheduleType || (task.scheduledDate ? 'day' : 'none');
  detailOpenedAsOverdue = Boolean(!task.isCompleted && stype === 'day' && task.scheduledDate && task.scheduledDate < todayStr());
  detailSchedule = { type: stype, date: task.scheduledDate || null };
  renderScheduleButton(document.getElementById('btnDetailSchedule'), detailSchedule);
  renderScheduleButton(document.getElementById('btnDetailSubtaskSchedule'), detailSubtaskSchedule);
  syncQuickPostponeButtonUI();
  detailCatId = task.categoryId || null;
  detailCatExpanded = false;
  renderCategoryUI();
  const parentSearchEl = document.getElementById('detailParentSearch');
  if (parentSearchEl) parentSearchEl.value = '';
  const subInput = document.getElementById('detailSubtaskTitleInput');
  if (subInput) subInput.value = '';
  document.getElementById('detailRefCode').value = task.refCode || '';
  document.getElementById('detailRepeatRule').value = detailParentSyncId ? 'none' : (task.repeatRule || 'none');
  document.getElementById('detailRepeatInterval').value = String(Math.max(1, Number(task.repeatInterval) || 2));
  syncDetailRepeatAvailability();
  document.getElementById('detailEst').value = (task.estimatedPomodoros != null) ? String(task.estimatedPomodoros) : '';
  syncDetailEstWheelFromInput();
  document.getElementById('detailWorkMin').value = task.workMinutes ? String(task.workMinutes) : '';
  syncDetailWorkMinFieldUI();
  document.getElementById('manualLogForm').classList.add('hidden');
  document.getElementById('manualLogMins').value = '';
  document.getElementById('detailCompletedPomos').textContent = String(task.completedPomodoros || 0);
  document.getElementById('detailNotes').value = task.notes || '';
  setDetailNotesReadonly(false);
  detailInitialSnapshot = captureTaskDetailSnapshot();

  showDrawerOverlay();
  renderTaskList();
  renderDetailHashTagSuggestions();
  await Promise.all([
    loadDetailSessions(taskId),
    loadDetailFamily(taskId, task.syncId || null, { initCollapse: true })
  ]);
}

function closeDetailDrawer() {
  if (detailNotesReadonlyTimer) {
    clearTimeout(detailNotesReadonlyTimer);
    detailNotesReadonlyTimer = null;
  }
  const drawer = document.getElementById('detailDrawer');
  const backdrop = document.getElementById('drawerBackdrop');
  blurActiveInside(drawer);
  selectedTaskId = null;
  detailOpenedAsOverdue = false;
  detailParentSyncId = null;
  detailParentExpanded = false;
  detailCurrentChildren = [];
  detailCurrentFamilySummary = null;
  detailSubtasksExpanded = false;
  detailSubtasksDoneExpanded = false;
  detailLinkSubtaskOpen = false;
  detailLinkSubtaskCandidates = [];
  drawerMode = 'edit';
  detailInitialSnapshot = null;
  drawer.style.transform = '';
  drawer.classList.remove('sheet-dragging');
  backdrop.style.opacity = '';
  drawer.classList.add('hidden');
  backdrop.classList.add('hidden');
  document.body.classList.remove('drawer-sheet-open');
  if (window.innerWidth <= 900) {
    resetMobileViewportScrollSoon();
    suppressBottomNavClicks(360);
  }
  renderTaskList();
}

// ---------- Settings Modal ----------
function detectDeviceCaps() {
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouch = navigator.maxTouchPoints || 0;
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (platform === 'MacIntel' && maxTouch > 1);
  const isAndroid = /Android/i.test(ua);
  const coarseOnly =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches &&
    !window.matchMedia('(any-pointer: fine)').matches;
  const isMobileOrTablet = isIOS || isAndroid || (/Mobile|Tablet|Touch/i.test(ua) && maxTouch > 0) || coarseOnly;
  return { isIOS, isAndroid, isMobileOrTablet };
}

function applyDeviceSettingsVisibility() {
  const { isIOS, isAndroid, isMobileOrTablet } = detectDeviceCaps();
  document.getElementById('mobileHelperSection')?.classList.toggle('hidden', !isMobileOrTablet);
  document.getElementById('soundSettingsSection')?.classList.toggle('hidden', isIOS);
  document.getElementById('iosShortcutBox')?.classList.toggle('hidden', isAndroid && !isIOS);
  document.getElementById('androidWebhookField')?.classList.toggle('hidden', isIOS && !isAndroid);
}

function syncLongBreakInputsDisabled() {
  const enabled = Boolean(document.getElementById('setLongBreakEnabled')?.checked);
  const minEl = document.getElementById('setLongBreakMin');
  const intEl = document.getElementById('setLongBreakInterval');
  if (minEl) minEl.disabled = !enabled;
  if (intEl) intEl.disabled = !enabled;
}

function syncSettingsModalFields() {
  applyDeviceSettingsVisibility();
  if (!pomoSettings) return;
  document.getElementById('setWorkMin').value = pomoSettings.workMinutes;
  document.getElementById('setShortBreakMin').value = pomoSettings.shortBreakMinutes;
  document.getElementById('setLongBreakMin').value = pomoSettings.longBreakMinutes;
  document.getElementById('setLongBreakEnabled').checked = pomoSettings.longBreakEnabled;
  document.getElementById('setLongBreakInterval').value = pomoSettings.longBreakInterval;
  const defEstEl = document.getElementById('setDefaultEst');
  if (defEstEl) {
    defEstEl.value = defaultEstInputStr();
  }
  syncLongBreakInputsDisabled();
  document.getElementById('setAutoCompleteTask').checked = pomoSettings.autoCompleteTaskOnTarget !== false;
  document.getElementById('setAutoStartBreak').checked = pomoSettings.autoStartBreak;
  document.getElementById('setAutoStartWork').checked = pomoSettings.autoStartWork;
  document.getElementById('setNotificationsEnabled').checked = pomoSettings.notificationsEnabled;

  const isCycle = pomoSettings.statsTimeMode === 'cycle';
  document.getElementById('setStatsModeCycle').checked = isCycle;
  document.getElementById('setStatsModeFocus').checked = !isCycle;
  document.getElementById('setDayStartHour').value = String(pomoSettings.dayStartHour || 0);

  // Ledger settings
  const showSumEl = document.getElementById('setShowLedgerSummaryBar');
  if (showSumEl) showSumEl.checked = pomoSettings.showLedgerSummaryBar !== false;
  const expOnlyEl = document.getElementById('setLedgerSummaryExpenseOnly');
  if (expOnlyEl) expOnlyEl.checked = Boolean(pomoSettings.ledgerSummaryExpenseOnly);
  const showAmtEl = document.getElementById('setLedgerReportShowAmount');
  if (showAmtEl) showAmtEl.checked = pomoSettings.ledgerReportShowAmount !== false;
  const defCur = (pomoSettings.defaultCurrency || 'NTD').toUpperCase();
  const defCurSel = document.getElementById('setDefaultCurrency');
  const defCurCustom = document.getElementById('setDefaultCurrencyCustom');
  if (defCurSel && defCurCustom) {
    const presetSet = new Set(db.LEDGER_PRESET_CURRENCIES || ['NTD', 'JPY', 'USD', 'CNY', 'EUR', 'HKD']);
    if (presetSet.has(defCur)) {
      defCurSel.value = defCur;
      defCurCustom.value = '';
      defCurCustom.classList.add('hidden');
    } else {
      defCurSel.value = '__custom__';
      defCurCustom.value = defCur;
      defCurCustom.classList.remove('hidden');
    }
  }

  // Mobile helpers
  document.getElementById('setWakeLockEnabled').checked = pomoSettings.wakeLockEnabled !== false;
  document.getElementById('setVibrateEnabled').checked = pomoSettings.vibrateEnabled !== false;
  document.getElementById('setIosShortcutEnabled').checked = Boolean(pomoSettings.iosShortcutEnabled);
  document.getElementById('setIosShortcutName').value = pomoSettings.iosShortcutName || 'PomodoroTimer';
  document.getElementById('setAndroidWebhookUrl').value = pomoSettings.androidWebhookUrl || '';

  // Sound
  const volPct = Math.round((pomoSettings.soundVolume ?? 0.7) * 100);
  document.getElementById('setSoundVolume').value = volPct;
  document.getElementById('setSoundVolumeVal').textContent = `${volPct}%`;
  document.getElementById('setSoundMuted').checked = Boolean(pomoSettings.soundMuted);

  document.getElementById('soundModeWorkStart').value = pomoSettings.workStartSoundMode || 'none';
  document.getElementById('soundModeWorkEnd').value = pomoSettings.workEndSoundMode || 'builtin';
  document.getElementById('soundModeBreakEnd').value = pomoSettings.breakEndSoundMode || 'builtin';

  document.getElementById('soundPathWorkStart').textContent = pomoSettings.workStartSoundName || '未選擇自訂音檔';
  document.getElementById('soundPathWorkEnd').textContent = pomoSettings.workEndSoundName || '未選擇自訂音檔';
  document.getElementById('soundPathBreakEnd').textContent = pomoSettings.breakEndSoundName || '未選擇自訂音檔';

  const permBtn = document.getElementById('btnRequestNotifyPerm');
  if (permBtn) {
    if (!('Notification' in window)) {
      permBtn.textContent = '不支援通知';
      permBtn.disabled = true;
    } else if (Notification.permission === 'granted') {
      permBtn.textContent = '✓ 已授權';
      permBtn.disabled = true;
    } else {
      permBtn.textContent = '授權通知';
      permBtn.disabled = false;
    }
  }
}

function collectSettingsFromModal() {
  const defEstRaw = document.getElementById('setDefaultEst')?.value.trim() ?? '';
  const defEstNum = defEstRaw === '' ? null : Math.max(0, Math.min(99, Math.round(Number(defEstRaw))));
  return {
    ...pomoSettings,
    workMinutes: Math.max(1, Number(document.getElementById('setWorkMin').value) || 25),
    shortBreakMinutes: Math.max(1, Number(document.getElementById('setShortBreakMin').value) || 5),
    longBreakMinutes: Math.max(1, Number(document.getElementById('setLongBreakMin').value) || 15),
    longBreakEnabled: document.getElementById('setLongBreakEnabled').checked,
    longBreakInterval: Math.max(2, Number(document.getElementById('setLongBreakInterval').value) || 4),
    defaultEstimatedPomodoros: (defEstNum !== null && !Number.isNaN(defEstNum)) ? defEstNum : null,
    autoStartBreak: document.getElementById('setAutoStartBreak').checked,
    autoStartWork: document.getElementById('setAutoStartWork').checked,
    autoCompleteTaskOnTarget: document.getElementById('setAutoCompleteTask').checked,
    notificationsEnabled: document.getElementById('setNotificationsEnabled').checked,
    statsTimeMode: document.getElementById('setStatsModeCycle').checked ? 'cycle' : 'focus',
    dayStartHour: Math.max(0, Math.min(6, Number(document.getElementById('setDayStartHour').value) || 0)),
    showLedgerSummaryBar: document.getElementById('setShowLedgerSummaryBar')
      ? document.getElementById('setShowLedgerSummaryBar').checked
      : (pomoSettings.showLedgerSummaryBar !== false),
    ledgerSummaryExpenseOnly: document.getElementById('setLedgerSummaryExpenseOnly')
      ? document.getElementById('setLedgerSummaryExpenseOnly').checked
      : Boolean(pomoSettings.ledgerSummaryExpenseOnly),
    ledgerReportShowAmount: document.getElementById('setLedgerReportShowAmount')
      ? document.getElementById('setLedgerReportShowAmount').checked
      : (pomoSettings.ledgerReportShowAmount !== false),
    defaultCurrency: (() => {
      const sel = document.getElementById('setDefaultCurrency');
      const custom = document.getElementById('setDefaultCurrencyCustom');
      if (!sel) return pomoSettings.defaultCurrency || 'NTD';
      const raw = sel.value === '__custom__' ? (custom?.value || '') : sel.value;
      return db.normalizeCurrencyCode(raw, 'NTD');
    })(),
    wakeLockEnabled: document.getElementById('setWakeLockEnabled').checked,
    vibrateEnabled: document.getElementById('setVibrateEnabled').checked,
    iosShortcutEnabled: document.getElementById('setIosShortcutEnabled').checked,
    iosShortcutName: document.getElementById('setIosShortcutName').value.trim() || 'PomodoroTimer',
    androidWebhookUrl: document.getElementById('setAndroidWebhookUrl').value.trim(),
    soundVolume: (Number(document.getElementById('setSoundVolume').value) || 0) / 100,
    soundMuted: document.getElementById('setSoundMuted').checked,
    workStartSoundMode: document.getElementById('soundModeWorkStart').value,
    workEndSoundMode: document.getElementById('soundModeWorkEnd').value,
    breakEndSoundMode: document.getElementById('soundModeBreakEnd').value
  };
}

// ---------- Category Manager Modal (Draft + Snapshot + Double Confirm) ----------
let taskCatInitialSnap = '';
let taskCatDraft = [];
let taskCatTempIdSeq = -1;
let taskCatSaving = false;
let catConfirmResolve = null;
let catConfirmBound = false;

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

function finishCatManageConfirm(result) {
  const modal = document.getElementById('confirmCatManageModal');
  if (modal) modal.classList.add('hidden');
  const res = catConfirmResolve;
  catConfirmResolve = null;
  if (typeof res === 'function') res(Boolean(result));
}

function openCatManageConfirm({ message, backLabel = '回管理頁', okLabel = '確認', okClass = 'primary', theme = 'tasks', hideBack = false } = {}) {
  const modal = document.getElementById('confirmCatManageModal');
  const msgEl = document.getElementById('confirmCatManageMessage');
  const backBtn = document.getElementById('btnConfirmCatManageBack');
  const okBtn = document.getElementById('btnConfirmCatManageOk');
  if (!modal || !msgEl || !backBtn || !okBtn) {
    return Promise.resolve(true);
  }
  modal.classList.toggle('is-ledger-theme', theme === 'ledger');
  if (!catConfirmBound) {
    catConfirmBound = true;
    backBtn.addEventListener('mousedown', (e) => e.preventDefault());
    backBtn.addEventListener('click', () => finishCatManageConfirm(false));
    okBtn.addEventListener('mousedown', (e) => e.preventDefault());
    okBtn.addEventListener('click', () => finishCatManageConfirm(true));
    modal.addEventListener('click', (e) => {
      if (e.target === modal) finishCatManageConfirm(false);
    });
  }
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
  msgEl.textContent = message || '';
  backBtn.textContent = backLabel;
  backBtn.classList.toggle('hidden', Boolean(hideBack));
  okBtn.textContent = okLabel;
  okBtn.className = `btn ${okClass}`;
  modal.classList.remove('hidden');
  return new Promise((resolve) => {
    catConfirmResolve = resolve;
  });
}

function openNoticeModal(message, okLabel = '我知道了') {
  return openCatManageConfirm({
    message,
    okLabel,
    okClass: 'primary',
    theme: 'tasks',
    hideBack: true
  });
}

function getTaskCatKey(c) {
  return Number(c.id) > 0 ? `id:${c.id}` : `tmp:${c.syncId}`;
}

function cloneCategoriesToDraft(list = categories) {
  return (list || []).map((c, idx) => ({
    id: Number(c.id) || 0,
    syncId: c.syncId || `cat_${c.id || idx}`,
    name: String(c.name || ''),
    color: normalizeHexColor(c.color, '#6e9e83'),
    isHidden: Boolean(c.isHidden),
    parentSyncId: c.parentSyncId ? String(c.parentSyncId) : null,
    sortOrder: Number.isFinite(Number(c.sortOrder)) ? Number(c.sortOrder) : ((idx + 1) * 10)
  }));
}

function getSortedDraftHierarchy(list = taskCatDraft) {
  const sorted = (list || [])
    .map((c, idx) => ({ c, idx }))
    .sort((a, b) => ((Number(a.c.sortOrder) || 0) - (Number(b.c.sortOrder) || 0)) || (a.idx - b.idx))
    .map((x) => x.c);
  return getOrderedCategoriesHierarchy(sorted);
}

function serializeTaskCatDraft(list = taskCatDraft) {
  const ordered = getSortedDraftHierarchy(list);
  const keyBySyncId = new Map(ordered.map(({ cat }) => [cat.syncId, getTaskCatKey(cat)]));
  let rootRank = 0;
  const childRankByParent = new Map();
  const normalized = ordered.map(({ cat, isChild }) => {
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
      k: getTaskCatKey(cat),
      n: String(cat.name || '').trim(),
      c: normalizeHexColor(cat.color, '#6e9e83'),
      h: Boolean(cat.isHidden),
      p: pSync ? (keyBySyncId.get(pSync) || pSync) : '',
      r: rank
    };
  });
  return JSON.stringify(normalized);
}

function isTaskCatDirty() {
  return serializeTaskCatDraft(taskCatDraft) !== taskCatInitialSnap;
}

function updateTaskCatSaveBtn() {
  const saveBtn = document.getElementById('btnSaveCategories');
  if (saveBtn) {
    saveBtn.disabled = taskCatSaving || !isTaskCatDirty();
  }
}

function moveDraftCategoryUp(catKey) {
  const ordered = getSortedDraftHierarchy(taskCatDraft);
  const targetWrap = ordered.find(({ cat }) => getTaskCatKey(cat) === catKey);
  if (!targetWrap) return false;
  const target = targetWrap.cat;
  const targetParent = targetWrap.isChild ? (target.parentSyncId || '') : '';
  const siblings = ordered
    .filter((x) => (x.isChild ? (x.cat.parentSyncId || '') : '') === targetParent)
    .map((x) => x.cat);
  const idx = siblings.findIndex((c) => getTaskCatKey(c) === catKey);
  if (idx <= 0) return false;
  [siblings[idx - 1], siblings[idx]] = [siblings[idx], siblings[idx - 1]];
  siblings.forEach((c, i) => { c.sortOrder = (i + 1) * 10; });
  return true;
}

function renderCatHideIconSvg(isHidden) {
  if (isHidden) {
    return '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
  }
  return '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
}

function renderCategoryManageList() {
  const listEl = document.getElementById('categoryManageList');
  const ordered = getSortedDraftHierarchy(taskCatDraft);
  const topRoots = ordered.filter((x) => !x.isChild).map((x) => x.cat);

  // Sync "Add new category" parent selector
  const newParentEl = document.getElementById('newCatParent');
  if (newParentEl) {
    const prevVal = newParentEl.value;
    newParentEl.innerHTML = `<option value="">設為大類</option>` + topRoots
      .map((r) => `<option value="${escapeHtml(r.syncId)}">歸屬：${escapeHtml(r.name || '未命名')}</option>`)
      .join('');
    if (prevVal && topRoots.some((r) => r.syncId === prevVal)) {
      newParentEl.value = prevVal;
    }
  }

  if (!ordered.length) {
    listEl.innerHTML = `<div style="color:#646e82;font-size:12px;">尚無自訂分類</div>`;
    updateTaskCatSaveBtn();
    return;
  }

  let rootSeen = 0;
  const childSeenByParent = new Map();

  listEl.innerHTML = ordered.map(({ cat: c, isChild, hasChildren }) => {
    const catKey = getTaskCatKey(c);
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
        .filter((r) => getTaskCatKey(r) !== catKey)
        .map((r) => `<option value="${escapeHtml(r.syncId)}" ${origParent === r.syncId ? 'selected' : ''}>${escapeHtml(r.name || '未命名')}</option>`)
        .join('');
      parentSelectHtml = `<select class="edit-cat-parent cat-parent-select" title="選擇上層大類">${opts}</select>`;
    }

    const hidden = Boolean(c.isHidden);
    const itemColor = normalizeHexColor(c.color, '#6e9e83');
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
    const item = taskCatDraft.find((c) => getTaskCatKey(c) === catKey);
    if (!item) return;

    const upBtn = row.querySelector('.cat-move-up-btn');
    if (upBtn && !upBtn.disabled) {
      upBtn.addEventListener('click', () => {
        if (moveDraftCategoryUp(catKey)) {
          renderCategoryManageList();
        }
      });
    }

    const nameInput = row.querySelector('.edit-cat-name');
    nameInput?.addEventListener('input', () => {
      item.name = nameInput.value;
      updateTaskCatSaveBtn();
    });
    nameInput?.addEventListener('blur', resetMobileViewportScrollSoon);

    const colorBtn = row.querySelector('.edit-cat-color');
    colorBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      openColorPickerPopover({
        anchorEl: colorBtn,
        value: item.color || '#6e9e83',
        theme: 'tasks',
        onSelect: (hex) => {
          item.color = hex;
          colorBtn.dataset.color = hex;
          colorBtn.style.background = hex;
          updateTaskCatSaveBtn();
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
      updateTaskCatSaveBtn();
    });

    const parentSel = row.querySelector('.edit-cat-parent');
    if (parentSel && !parentSel.disabled) {
      parentSel.addEventListener('change', () => {
        const nextParent = parentSel.value || null;
        item.parentSyncId = nextParent;
        const sameGroup = taskCatDraft.filter((c) => c !== item && (c.parentSyncId || null) === nextParent);
        const maxOrder = sameGroup.reduce((m, c) => Math.max(m, Number(c.sortOrder) || 0), 0);
        item.sortOrder = maxOrder + 10;
        resetMobileViewportScrollSoon();
        renderCategoryManageList();
      });
      parentSel.addEventListener('blur', resetMobileViewportScrollSoon);
    }

    row.querySelector('.del-cat-btn')?.addEventListener('click', () => {
      taskCatDraft = taskCatDraft.filter((c) => getTaskCatKey(c) !== catKey);
      let maxRootOrder = taskCatDraft
        .filter((c) => !c.parentSyncId)
        .reduce((m, c) => Math.max(m, Number(c.sortOrder) || 0), 0);
      taskCatDraft.forEach((c) => {
        if (c.parentSyncId && c.parentSyncId === item.syncId) {
          c.parentSyncId = null;
          maxRootOrder += 10;
          c.sortOrder = maxRootOrder;
        }
      });
      renderCategoryManageList();
    });
  });

  updateTaskCatSaveBtn();
}

function setTaskNewColorBtn(hex) {
  const btn = document.getElementById('newCatColor');
  const clean = normalizeHexColor(hex, '#6e9e83');
  if (btn) {
    btn.dataset.color = clean;
    btn.style.background = clean;
  }
}

function openCategoryModal() {
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  taskCatSaving = false;
  taskCatDraft = cloneCategoriesToDraft(categories);
  taskCatInitialSnap = serializeTaskCatDraft(taskCatDraft);
  const newNameEl = document.getElementById('newCatName');
  if (newNameEl) newNameEl.value = '';
  const newParentEl = document.getElementById('newCatParent');
  if (newParentEl) newParentEl.value = '';
  setTaskNewColorBtn('#6e9e83');
  renderCategoryManageList();
  updateTaskCatSaveBtn();
  document.getElementById('detailDrawer')?.classList.add('modal-obscured');
  const modalEl = document.getElementById('categoryModal');
  modalEl.classList.remove('hidden');
  const bodyEl = modalEl.querySelector('.modal-body');
  if (bodyEl) bodyEl.scrollTop = 0;
}

async function requestCloseCategoryModal() {
  if (taskCatSaving) return;
  const modalEl = document.getElementById('categoryModal');
  if (!modalEl || modalEl.classList.contains('hidden')) return;
  if (isTaskCatDirty()) {
    const confirmed = await openCatManageConfirm({
      message: '確認取消此次設定變更？',
      okLabel: '確認取消',
      okClass: 'danger'
    });
    if (!confirmed) return;
  }
  taskCatDraft = cloneCategoriesToDraft(categories);
  taskCatInitialSnap = serializeTaskCatDraft(taskCatDraft);
  const newNameEl = document.getElementById('newCatName');
  if (newNameEl) newNameEl.value = '';
  closeColorPickerPopover();
  if (document.activeElement && modalEl.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  modalEl.classList.add('hidden');
  document.getElementById('detailDrawer')?.classList.remove('modal-obscured');
  resetMobileViewportScrollSoon();
}

// ---------- Data Fetching ----------
async function refreshCategories() {
  categories = await db.listCategories();
  renderCategoryUI();
}

let refreshTasksSeq = 0;

async function refreshTasks() {
  const seq = ++refreshTasksSeq;
  try {
    const res = await db.queryTasks(
      {
        range: currentRange,
        anchorDate,
        dateFrom: filterDateFrom,
        dateTo: filterDateTo,
        categoryIds: Array.from(selectedCategoryFilters),
        tags: Array.from(selectedTagFilters),
        status: statusFilter,
        search: searchKeyword,
        searchMode
      },
      pomoSettings ? pomoSettings.workMinutes : 25,
      pomoSettings ? pomoSettings.dayStartHour : 0
    );
    if (seq !== refreshTasksSeq) return;
    queryResult = res;
    renderTaskList();
    if (selectedTaskId !== null) {
      const stillThere = findLoadedTask(selectedTaskId);
      if (stillThere) {
        document.getElementById('detailCompletedPomos').textContent = String(stillThere.completedPomodoros || 0);
        const drawerOpen = !document.getElementById('detailDrawer').classList.contains('hidden');
        if (drawerOpen && drawerMode === 'edit') {
          renderDetailCompletedAt(stillThere);
          loadDetailSessions(selectedTaskId);
        }
      }
    }
    refreshStatsViews();
  } catch (err) {
    console.error(err);
  }
}

function syncRangeTabsUI() {
  const hasCustomRange = Boolean(filterDateFrom || filterDateTo);
  document.querySelectorAll('#rangeTabs .range-tab').forEach((btn) => {
    btn.classList.toggle('active', !hasCustomRange && btn.dataset.range === currentRange);
  });
}

function syncQuickAddDateDefault() {
  const d = parseYmdSafe(anchorDate);
  if (currentRange === 'daily') {
    newTaskSchedule = { type: 'day', date: anchorDate };
  } else if (currentRange === 'weekly') {
    newTaskSchedule = { type: 'week', date: mondayOfYmd(anchorDate) };
  } else if (currentRange === 'monthly') {
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    newTaskSchedule = { type: 'month', date: ym };
  } else if (currentRange === 'yearly') {
    newTaskSchedule = { type: 'year', date: String(d.getFullYear()) };
  } else {
    newTaskSchedule = { type: 'none', date: null };
  }
  renderScheduleButton(document.getElementById('btnNewTaskSchedule'), newTaskSchedule);
}

let mobileTaskTagSuggestMode = 'frequent';
let mobileTaskSearchBlurTimer = null;

async function renderMobileFilterTagChips() {
  const sec = document.getElementById('mobileFilterTagSection');
  const container = document.getElementById('mobileFilterTagChips');
  if (!sec || !container) return;
  try {
    const snap = await ensureStatsSnapshot(false);
    const mInput = document.getElementById('mobileSearchInput');
    const isFocused = document.activeElement === mInput;
    const allTags = statsCharts.collectAllHashTags(snap.tasks, snap.categories);
    const frequentTags = statsCharts.collectRecentFrequentHashTags(snap.tasks, {
      limit: 12,
      days: 30,
      todayYmd: todayStr(),
      dayStartHour: pomoSettings ? pomoSettings.dayStartHour : 0,
      categories: snap.categories
    });
    const selectedTags = [...selectedTagFilters].map((k) => selectedTagFilterDisplay.get(k) || k);
    const resolved = statsCharts.resolveTagSuggestionList({
      text: mInput?.value || searchKeyword,
      cursorPos: mInput?.selectionStart,
      isFocused,
      allTags,
      frequentTags,
      selectedTags,
      limit: 12
    });
    mobileTaskTagSuggestMode = resolved.mode;
    const combined = resolved.tags;

    if (!combined.length) {
      sec.classList.add('hidden');
      container.innerHTML = '';
      return;
    }
    sec.classList.remove('hidden');
    container.innerHTML = combined.map((tg) => {
      const k = tg.toLowerCase();
      const active = selectedTagFilters.has(k);
      return `<button type="button" class="chip mobile-tag-chip${active ? ' active' : ''}" data-filter-tag="${escapeHtml(tg)}">#${escapeHtml(tg)}</button>`;
    }).join('');
    container.querySelectorAll('[data-filter-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        clearTimeout(mobileTaskSearchBlurTimer);
        const display = btn.dataset.filterTag;
        const k = display.toLowerCase();
        const curInput = document.getElementById('mobileSearchInput');
        const curPrefix = mobileTaskTagSuggestMode === 'prefix'
          ? statsCharts.extractActiveHashPrefix(curInput?.value || searchKeyword, curInput?.selectionStart)
          : null;
        if (curPrefix && k.startsWith(curPrefix.prefix.toLowerCase())) {
          const val = curInput?.value || searchKeyword;
          const cleaned = `${val.slice(0, curPrefix.start)}${val.slice(curPrefix.end)}`.replace(/\s{2,}/g, ' ').trim();
          searchKeyword = cleaned;
          if (selectedTagFilters.has(k)) {
            selectedTagFilters.delete(k);
          } else {
            selectedTagFilters.add(k);
            selectedTagFilterDisplay.set(k, display);
          }
          syncMobileFilterControls();
        } else if (selectedTagFilters.has(k)) {
          selectedTagFilters.delete(k);
        } else {
          selectedTagFilters.add(k);
          selectedTagFilterDisplay.set(k, display);
        }
        renderMobileFilterTagChips();
        renderMobileActiveFilters();
        refreshTasks();
      });
    });
  } catch {
    sec.classList.add('hidden');
  }
}

async function renderDesktopSearchTagPop() {
  const input = document.getElementById('searchInput');
  const pop = document.getElementById('desktopSearchTagPop');
  if (!input || !pop) return;
  const activePrefix = statsCharts.extractActiveHashPrefix(input.value, input.selectionStart);
  if (!activePrefix) {
    pop.classList.add('hidden');
    pop.innerHTML = '';
    return;
  }
  try {
    const snap = await ensureStatsSnapshot(false);
    const pLower = activePrefix.prefix.toLowerCase();
    const matches = statsCharts.collectAllHashTags(snap.tasks, snap.categories)
      .filter((tg) => tg.toLowerCase().startsWith(pLower))
      .slice(0, 12);
    if (!matches.length) {
      pop.classList.add('hidden');
      pop.innerHTML = '';
      return;
    }
    pop.innerHTML = matches.map((tg) =>
      `<button type="button" class="desktop-tag-suggest-chip" data-dt-tag="${escapeHtml(tg)}">#${escapeHtml(tg)}</button>`
    ).join('');
    pop.classList.remove('hidden');
  } catch {
    pop.classList.add('hidden');
  }
}

function renderMobileActiveFilters() {
  const hasDateRange = Boolean(filterDateFrom || filterDateTo);
  const anyFilter = hasDateRange || selectedCategoryFilters.size > 0 || selectedTagFilters.size > 0 || searchKeyword.trim() !== '' || statusFilter !== 'all';

  const dot = document.getElementById('mobileFilterTabDot');
  if (dot) dot.classList.toggle('hidden', !anyFilter);
  document.getElementById('btnMobileFilterTab')?.classList.toggle('has-filters', anyFilter);

  const resetBtn = document.getElementById('btnResetMobileFilters');
  if (resetBtn) resetBtn.classList.toggle('hidden', !anyFilter);

  const stripEl = document.getElementById('mobileActiveFilters');
  const chipsWrap = document.getElementById('mobileActiveFilterChips');
  if (!stripEl || !chipsWrap) return;

  if (!anyFilter) {
    stripEl.classList.add('hidden');
    chipsWrap.innerHTML = '';
    return;
  }

  const pills = [];
  if (hasDateRange) {
    pills.push(`
      <button type="button" class="active-filter-chip" data-remove-filter="dateRange">
        <span class="active-filter-chip-text">📅 ${escapeHtml(formatFilterDateRangeText(filterDateFrom, filterDateTo, true))}</span>
        <span class="active-filter-chip-x" aria-hidden="true">×</span>
      </button>
    `);
  }
  for (const cid of selectedCategoryFilters) {
    if (cid === -1) {
      pills.push(`
        <button type="button" class="active-filter-chip" data-remove-filter="category" data-remove-val="-1">
          <span class="active-filter-chip-text">未分類</span>
          <span class="active-filter-chip-x" aria-hidden="true">×</span>
        </button>
      `);
    } else {
      const cat = getCategoryById(cid);
      if (cat) {
        pills.push(`
          <button type="button" class="active-filter-chip" data-remove-filter="category" data-remove-val="${cid}">
            <span class="color-dot" style="background:${escapeHtml(cat.color)}"></span>
            <span class="active-filter-chip-text">${escapeHtml(cat.name)}</span>
            <span class="active-filter-chip-x" aria-hidden="true">×</span>
          </button>
        `);
      }
    }
  }

  for (const tk of selectedTagFilters) {
    const disp = selectedTagFilterDisplay.get(tk) || tk;
    pills.push(`
      <button type="button" class="active-filter-chip" data-remove-filter="tag" data-remove-val="${escapeHtml(tk)}">
        <span class="active-filter-chip-text">#${escapeHtml(disp)}</span>
        <span class="active-filter-chip-x" aria-hidden="true">×</span>
      </button>
    `);
  }

  if (statusFilter !== 'all') {
    const statusLabel = statusFilter === 'active' ? '進行中' : '已完成';
    pills.push(`
      <button type="button" class="active-filter-chip" data-remove-filter="status">
        <span class="active-filter-chip-text">${statusLabel}</span>
        <span class="active-filter-chip-x" aria-hidden="true">×</span>
      </button>
    `);
  }

  const kw = searchKeyword.trim();
  if (kw) {
    pills.push(`
      <button type="button" class="active-filter-chip" data-remove-filter="search">
        <span class="active-filter-chip-text">「${escapeHtml(kw)}」</span>
        <span class="active-filter-chip-x" aria-hidden="true">×</span>
      </button>
    `);
  }

  chipsWrap.innerHTML = pills.join('');
  stripEl.classList.remove('hidden');

  chipsWrap.querySelectorAll('.active-filter-chip[data-remove-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.removeFilter;
      if (type === 'dateRange') {
        clearTaskFilterDateRange();
        return;
      } else if (type === 'category') {
        selectedCategoryFilters.delete(Number(btn.dataset.removeVal));
        renderCategoryUI();
      } else if (type === 'tag') {
        selectedTagFilters.delete(btn.dataset.removeVal);
        renderMobileFilterTagChips();
      } else if (type === 'status') {
        statusFilter = 'all';
        syncMobileFilterControls();
      } else if (type === 'search') {
        searchKeyword = '';
        syncMobileFilterControls();
      }
      renderMobileActiveFilters();
      refreshTasks();
    });
  });
}

function setMobileStatusSectionOpen(open) {
  const sec = document.getElementById('mobileStatusSection');
  const body = document.getElementById('mobileStatusBody');
  const btn = document.getElementById('btnToggleMobileStatus');
  if (sec) sec.classList.toggle('is-open', Boolean(open));
  if (body) body.classList.toggle('hidden', !open);
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function syncMobileFilterControls() {
  const desktopSearch = document.getElementById('searchInput');
  const mobileSearch = document.getElementById('mobileSearchInput');
  const clearSearchBtn = document.getElementById('btnClearMobileSearch');
  if (desktopSearch && desktopSearch.value !== searchKeyword) desktopSearch.value = searchKeyword;
  if (mobileSearch && mobileSearch.value !== searchKeyword) mobileSearch.value = searchKeyword;
  if (clearSearchBtn) clearSearchBtn.classList.toggle('hidden', !searchKeyword);

  const desktopStatus = document.getElementById('statusFilter');
  if (desktopStatus && desktopStatus.value !== statusFilter) desktopStatus.value = statusFilter;
  document.querySelectorAll('#mobileStatusPills .filter-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.status === statusFilter);
  });
  const statusSummaryEl = document.getElementById('mobileStatusSummary');
  if (statusSummaryEl) {
    statusSummaryEl.textContent = statusFilter === 'active'
      ? '進行中'
      : (statusFilter === 'completed' ? '已完成' : '全部');
    statusSummaryEl.classList.toggle('has-value', statusFilter !== 'all');
  }
  document.querySelectorAll('#desktopSearchModePills [data-search-mode], #mobileSearchModePills [data-search-mode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.searchMode === searchMode);
  });
}

function resetAllFilters() {
  selectedCategoryFilters.clear();
  selectedTagFilters.clear();
  statusFilter = 'all';
  searchKeyword = '';
  searchMode = 'or';
  filterDateFrom = null;
  filterDateTo = null;
  syncMobileFilterControls();
  syncTaskDateRangeUI();
  syncRangeTabsUI();
  renderCategoryUI();
  refreshTasks();
}

function openMobileFilterDrawer() {
  const drawer = document.getElementById('mobileFilterDrawer');
  const backdrop = document.getElementById('mobileFilterBackdrop');
  const filterTabBtn = document.getElementById('btnMobileFilterTab');
  if (!drawer) return;
  setMobileStatusSectionOpen(false);
  setMobileDateRangeSectionOpen(false);
  syncMobileFilterControls();
  syncTaskDateRangeUI();
  renderCategoryUI();
  drawer.style.transform = '';
  drawer.classList.remove('sheet-dragging');
  if (backdrop) backdrop.style.opacity = '';
  drawer.classList.remove('hidden');
  backdrop?.classList.remove('hidden');
  if (filterTabBtn) {
    filterTabBtn.classList.add('filter-active');
    filterTabBtn.setAttribute('aria-expanded', 'true');
  }
}

function closeMobileFilterDrawer() {
  const drawer = document.getElementById('mobileFilterDrawer');
  const backdrop = document.getElementById('mobileFilterBackdrop');
  const filterTabBtn = document.getElementById('btnMobileFilterTab');
  if (drawer) {
    drawer.style.transform = '';
    drawer.classList.remove('sheet-dragging');
    drawer.classList.add('hidden');
  }
  if (backdrop) {
    backdrop.style.opacity = '';
    backdrop.classList.add('hidden');
  }
  if (filterTabBtn) {
    filterTabBtn.classList.remove('filter-active');
    filterTabBtn.setAttribute('aria-expanded', 'false');
  }
}

function isMobileFilterDrawerOpen() {
  const drawer = document.getElementById('mobileFilterDrawer');
  return Boolean(drawer && !drawer.classList.contains('hidden'));
}

// ---------- Event Wiring ----------
function wireEvents() {
  // Auto-update copyright year range in signature footer (starts from 2027, half-width hyphen)
  const sigYearText = formatCopyrightYear();
  document.querySelectorAll('.sig-year').forEach((el) => {
    el.textContent = sigYearText;
  });

  // Online / Offline indicator
  const syncOfflineBadge = () => {
    const badge = document.getElementById('offlineBadge');
    if (badge) badge.classList.toggle('hidden', navigator.onLine !== false);
  };
  window.addEventListener('online', syncOfflineBadge);
  window.addEventListener('offline', syncOfflineBadge);
  syncOfflineBadge();

  // Phase tabs
  document.querySelectorAll('#phaseTabs .phase-btn').forEach((btn) => {
    btn.addEventListener('click', () => timer.switchPhase(btn.dataset.phase));
  });

  // Pomodoro controls
  document.getElementById('btnPomoToggle').addEventListener('click', () => timer.toggle());

  // Mobile 3-tab bottom navigation (Tasks / Ledger / Timer) & desktop Ledger toggle
  const appShellEl = document.getElementById('appShell');
  const filterTabBtn = document.getElementById('btnMobileFilterTab');
  const btnToggleLedger = document.getElementById('btnToggleLedger');
  const ledgerBtnLabel = document.getElementById('ledgerBtnLabel');
  const ledgerViewMount = document.getElementById('ledgerViewMount');
  const taskNavBar = document.getElementById('navBar');
  const taskMainBody = document.querySelector('#appShell > main.main-body');

  const setFiltersOpen = (open) => {
    if (open) openMobileFilterDrawer();
    else closeMobileFilterDrawer();
  };

  const applyWorkspaceView = async (view) => {
    const isLedger = view === 'ledger';
    if (appShellEl) appShellEl.dataset.workspaceView = isLedger ? 'ledger' : 'tasks';
    if (btnToggleLedger) btnToggleLedger.classList.toggle('active', isLedger);
    if (ledgerBtnLabel) ledgerBtnLabel.textContent = isLedger ? '任務' : '記帳';
    if (taskNavBar) taskNavBar.classList.toggle('workspace-hidden', isLedger);
    if (taskMainBody) taskMainBody.classList.toggle('workspace-hidden', isLedger);
    if (ledgerViewMount) ledgerViewMount.classList.toggle('hidden', !isLedger);
    if (isLedger) {
      setFiltersOpen(false);
      await ledgerUI.activate(ledgerViewMount);
    } else {
      ledgerUI.deactivate();
    }
  };

  const setMobileTab = async (tab) => {
    if (!appShellEl) return;
    const prevTab = appShellEl.dataset.mobileTab;
    appShellEl.dataset.mobileTab = tab;
    document.querySelectorAll('#mobileBottomNav .mobile-tab-btn[data-mobile-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mobileTab === tab);
    });
    if (tab === 'ledger') {
      await applyWorkspaceView('ledger');
    } else if (tab === 'tasks') {
      await applyWorkspaceView('tasks');
      if (prevTab === 'tasks' && isMobileFilterDrawerOpen()) {
        setFiltersOpen(false);
      }
    } else if (tab === 'timer') {
      setFiltersOpen(false);
      if (mobileOverviewDomain === 'ledger') {
        ledgerStatsUI.renderMobileLedgerOverview(document.getElementById('mobileStatsOverviewCard'));
      }
    }
  };

  btnToggleLedger?.addEventListener('click', () => {
    const nextView = ledgerUI.isActive() ? 'tasks' : 'ledger';
    setMobileTab(nextView);
  });

  document.querySelectorAll('#mobileBottomNav .mobile-tab-btn[data-mobile-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (Date.now() < mobileBottomNavSuppressUntil) return;
      setMobileTab(btn.dataset.mobileTab);
    });
  });

  filterTabBtn?.addEventListener('click', () => {
    setFiltersOpen(!isMobileFilterDrawerOpen());
  });

  document.getElementById('setDefaultCurrency')?.addEventListener('change', (e) => {
    const custom = document.getElementById('setDefaultCurrencyCustom');
    if (!custom) return;
    if (e.target.value === '__custom__') {
      custom.classList.remove('hidden');
      custom.focus();
    } else {
      custom.classList.add('hidden');
    }
  });

  document.getElementById('btnCloseFilterDrawer')?.addEventListener('click', closeMobileFilterDrawer);
  document.getElementById('mobileFilterBackdrop')?.addEventListener('click', closeMobileFilterDrawer);
  document.getElementById('btnApplyMobileFilters')?.addEventListener('click', closeMobileFilterDrawer);
  document.getElementById('btnResetMobileFilters')?.addEventListener('click', resetAllFilters);
  document.getElementById('btnMobileClearFilters')?.addEventListener('click', resetAllFilters);
  document.getElementById('btnToggleDetailCat')?.addEventListener('click', () => {
    detailCatExpanded = !detailCatExpanded;
    syncDetailCatCollapseUI();
  });
  document.getElementById('btnDetailManageCats')?.addEventListener('click', openCategoryModal);
  document.getElementById('btnManageCatsDrawer')?.addEventListener('click', () => {
    closeMobileFilterDrawer();
    openCategoryModal();
  });

  const mobileSearchEl = document.getElementById('mobileSearchInput');
  mobileSearchEl?.addEventListener('input', (e) => {
    clearTimeout(mobileTaskSearchBlurTimer);
    searchKeyword = e.target.value;
    syncMobileFilterControls();
    renderMobileFilterTagChips();
    renderMobileActiveFilters();
    refreshTasks();
  });
  mobileSearchEl?.addEventListener('focus', () => {
    clearTimeout(mobileTaskSearchBlurTimer);
    renderMobileFilterTagChips();
  });
  mobileSearchEl?.addEventListener('blur', () => {
    clearTimeout(mobileTaskSearchBlurTimer);
    mobileTaskSearchBlurTimer = setTimeout(() => renderMobileFilterTagChips(), 120);
  });
  document.getElementById('mobileFilterTagChips')?.addEventListener('mousedown', (e) => {
    if (e.target.closest('[data-filter-tag]')) e.preventDefault();
  });

  document.getElementById('btnClearMobileSearch')?.addEventListener('click', () => {
    searchKeyword = '';
    syncMobileFilterControls();
    renderMobileFilterTagChips();
    renderMobileActiveFilters();
    refreshTasks();
    document.getElementById('mobileSearchInput')?.focus();
  });

  document.getElementById('btnToggleMobileStatus')?.addEventListener('click', () => {
    const body = document.getElementById('mobileStatusBody');
    const isHidden = body ? body.classList.contains('hidden') : true;
    setMobileStatusSectionOpen(isHidden);
  });

  document.getElementById('btnToggleMobileDateRange')?.addEventListener('click', () => {
    const body = document.getElementById('mobileDateRangeBody');
    const isHidden = body ? body.classList.contains('hidden') : true;
    setMobileDateRangeSectionOpen(isHidden);
  });

  const desktopDrBtn = document.getElementById('btnDesktopTaskDateRange');
  const desktopDrPop = document.getElementById('desktopTaskDateRangePop');
  const closeDesktopTaskDrPop = () => {
    desktopDrPop?.classList.add('hidden');
    desktopDrBtn?.setAttribute('aria-expanded', 'false');
    desktopTaskDatePicker?.resetPicking();
  };
  const applyTaskDatePickerChange = (next) => {
    currentRange = next.range;
    anchorDate = next.anchorDate || todayStr();
    filterDateFrom = next.dateFrom || null;
    filterDateTo = next.dateTo || null;
    syncTaskDateRangeUI();
    syncRangeTabsUI();
    renderMobileActiveFilters();
    refreshTasks();
  };
  const getTaskDatePickerState = () => ({
    range: currentRange,
    anchorDate,
    dateFrom: filterDateFrom,
    dateTo: filterDateTo
  });

  desktopTaskDatePicker = createDateRangePicker({
    containerEl: desktopDrPop,
    theme: 'task',
    mode: 'popover',
    getTodayStr: () => todayStr(),
    getState: getTaskDatePickerState,
    onChange: applyTaskDatePickerChange,
    onRequestClose: closeDesktopTaskDrPop
  });

  mobileTaskDatePicker = createDateRangePicker({
    containerEl: document.getElementById('mobileDateRangeBody'),
    theme: 'task',
    mode: 'inline',
    getTodayStr: () => todayStr(),
    getState: getTaskDatePickerState,
    onChange: applyTaskDatePickerChange
  });

  desktopDrBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target.closest('#btnClearDesktopTaskDateRange')) return;
    const isHidden = desktopDrPop?.classList.contains('hidden');
    if (isHidden) {
      desktopTaskDatePicker?.syncFromState({ resetView: true });
      desktopDrPop.classList.remove('hidden');
      desktopDrBtn.setAttribute('aria-expanded', 'true');
    } else {
      closeDesktopTaskDrPop();
    }
  });
  desktopDrPop?.addEventListener('click', (e) => e.stopPropagation());
  document.getElementById('btnClearDesktopTaskDateRange')?.addEventListener('click', (e) => {
    e.stopPropagation();
    clearTaskFilterDateRange();
  });

  document.querySelectorAll('#mobileStatusPills .filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      statusFilter = btn.dataset.status || 'all';
      syncMobileFilterControls();
      renderMobileActiveFilters();
      refreshTasks();
    });
  });

  // Mobile Filter Bottom Sheet pull-down-to-dismiss gesture
  (() => {
    const drawer = document.getElementById('mobileFilterDrawer');
    const backdrop = document.getElementById('mobileFilterBackdrop');
    const body = document.getElementById('filterDrawerBody');
    const header = document.getElementById('filterDrawerHeader');
    const handle = document.getElementById('filterDrawerHandleBar');
    if (!drawer) return;

    let startY = 0;
    let startX = 0;
    let startTime = 0;
    let dragging = false;
    let canDrag = false;
    let deltaY = 0;

    drawer.addEventListener('touchstart', (e) => {
      if (window.innerWidth > 900 || e.touches.length !== 1) return;
      const target = e.target;
      const fromHandleOrHeader = Boolean(
        (handle && handle.contains(target)) ||
        (header && header.contains(target) && !target.closest('button'))
      );
      const fromBodyTop = Boolean(body && body.contains(target) && body.scrollTop <= 0 && !target.closest('input'));
      if (!fromHandleOrHeader && !fromBodyTop) {
        canDrag = false;
        return;
      }
      canDrag = true;
      dragging = false;
      deltaY = 0;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      startTime = Date.now();
    }, { passive: true });

    drawer.addEventListener('touchmove', (e) => {
      if (!canDrag || e.touches.length !== 1) return;
      const curY = e.touches[0].clientY;
      const curX = e.touches[0].clientX;
      const dy = curY - startY;
      const dx = curX - startX;

      if (!dragging) {
        if (dy > 8 && Math.abs(dy) > Math.abs(dx) * 1.15) {
          dragging = true;
          drawer.classList.add('sheet-dragging');
        } else if (dy < -6 || Math.abs(dx) > 12) {
          canDrag = false;
          return;
        } else {
          return;
        }
      }

      if (dragging) {
        deltaY = Math.max(0, dy);
        drawer.style.transform = `translate3d(0, ${deltaY}px, 0)`;
        if (backdrop) {
          const ratio = Math.max(0, 1 - deltaY / Math.max(240, drawer.offsetHeight * 0.7));
          backdrop.style.opacity = String(ratio);
        }
        if (e.cancelable) e.preventDefault();
      }
    }, { passive: false });

    const finishDrag = () => {
      if (!dragging) {
        canDrag = false;
        return;
      }
      const elapsed = Math.max(1, Date.now() - startTime);
      const velocity = deltaY / elapsed;
      drawer.classList.remove('sheet-dragging');
      if (deltaY > 85 || velocity > 0.55) {
        closeMobileFilterDrawer();
      } else {
        drawer.style.transform = '';
        if (backdrop) backdrop.style.opacity = '';
      }
      dragging = false;
      canDrag = false;
      deltaY = 0;
    };

    drawer.addEventListener('touchend', finishDrag, { passive: true });
    drawer.addEventListener('touchcancel', finishDrag, { passive: true });
  })();

  document.getElementById('btnMiniPomoExpand')?.addEventListener('click', () => setMobileTab('timer'));
  document.getElementById('btnMiniPomoToggle')?.addEventListener('click', () => timer.toggle());
  document.getElementById('btnManageCatsFixed')?.addEventListener('click', openCategoryModal);

  const syncMobileFilterDot = () => {
    renderMobileActiveFilters();
  };

  // Mobile FAB directly opens full Task Detail Drawer in 'create' mode
  document.getElementById('btnMobileQuickAddFab')?.addEventListener('click', openNewTaskDrawer);
  const handlePomoSettle = async () => {
    try {
      const mins = await timer.finishEarly();
      if (selectedTaskId !== null) await loadDetailSessions(selectedTaskId);
      showToast(`已結算並記錄專注 ${mins} 分鐘 ⏹`);
    } catch (err) {
      showToast(String(err.message || err));
    }
  };
  document.getElementById('btnPomoSettle').addEventListener('click', handlePomoSettle);
  document.getElementById('btnMobilePomoSettle')?.addEventListener('click', handlePomoSettle);
  document.getElementById('btnPomoReset').addEventListener('click', () => timer.reset());
  document.getElementById('btnPomoSkip').addEventListener('click', () => timer.skip());
  document.getElementById('btnMiniPomoAux')?.addEventListener('click', async () => {
    const mode = document.getElementById('btnMiniPomoAux')?.dataset.auxMode || 'reset';
    if (mode === 'skip') {
      await timer.skip();
    } else if (mode === 'settle') {
      try {
        const mins = await timer.finishEarly();
        if (selectedTaskId !== null) await loadDetailSessions(selectedTaskId);
        showToast(`已結算並記錄專注 ${mins} 分鐘 ⏹`);
      } catch (err) {
        showToast(String(err.message || err));
      }
    } else {
      await timer.reset();
    }
  });

  // Range tabs
  document.querySelectorAll('#rangeTabs .range-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      filterDateFrom = null;
      filterDateTo = null;
      currentRange = btn.dataset.range;
      syncTaskDateRangeUI();
      syncRangeTabsUI();
      syncQuickAddDateDefault();
      refreshTasks();
    });
  });

  // Date nav
  document.getElementById('btnDatePrev').addEventListener('click', () => shiftAnchor(-1));
  document.getElementById('btnDateNext').addEventListener('click', () => shiftAnchor(1));
  document.getElementById('btnDateToday').addEventListener('click', () => {
    filterDateFrom = null;
    filterDateTo = null;
    currentRange = 'daily';
    anchorDate = todayStr();
    syncTaskDateRangeUI();
    syncRangeTabsUI();
    syncQuickAddDateDefault();
    refreshTasks();
  });
  document.getElementById('datePickerWrap')?.addEventListener('click', (e) => {
    e.stopPropagation();
    let currentSched;
    if (currentRange === 'daily') currentSched = { type: 'day', date: anchorDate };
    else if (currentRange === 'weekly') currentSched = { type: 'week', date: mondayOfYmd(anchorDate) };
    else if (currentRange === 'monthly') currentSched = { type: 'month', date: anchorDate.slice(0, 7) };
    else if (currentRange === 'yearly') currentSched = { type: 'year', date: anchorDate.slice(0, 4) };
    else currentSched = { type: 'none', date: null };

    openSchedulePopover(
      e.currentTarget,
      currentSched,
      (picked) => {
        filterDateFrom = null;
        filterDateTo = null;
        if (picked.type === 'day') {
          currentRange = 'daily';
          anchorDate = picked.date;
        } else if (picked.type === 'week') {
          currentRange = 'weekly';
          anchorDate = picked.date;
        } else if (picked.type === 'month') {
          currentRange = 'monthly';
          anchorDate = `${picked.date}-01`;
        } else if (picked.type === 'year') {
          currentRange = 'yearly';
          anchorDate = `${picked.date}-01-01`;
        } else {
          currentRange = 'all';
        }
        syncTaskDateRangeUI();
        syncRangeTabsUI();
        syncQuickAddDateDefault();
        refreshTasks();
      },
      { noneLabel: '全部', footerNoneLabel: '顯示全部' }
    );
  });

  // Click outside closes dropdowns & popover
  document.addEventListener('click', (e) => {
    closeAllCustomDropdowns();
    closeSchedulePopover();
    const dtPop = document.getElementById('desktopTaskDateRangePop');
    const dtBtn = document.getElementById('btnDesktopTaskDateRange');
    if (
      dtPop && !dtPop.classList.contains('hidden') &&
      !e.target.closest('#desktopTaskDateRangeWrap, #schedulePopover, #popoverBackdrop')
    ) {
      dtPop.classList.add('hidden');
      dtBtn?.setAttribute('aria-expanded', 'false');
    }
  });
  const schedulePopoverEl = document.getElementById('schedulePopover');
  schedulePopoverEl.addEventListener('click', (e) => {
    if (Date.now() < spSuppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  schedulePopoverEl.addEventListener('click', (e) => e.stopPropagation());
  {
    let spSx = 0;
    let spSy = 0;
    let spSt = 0;
    let spSwipeValid = false;
    schedulePopoverEl.addEventListener('touchstart', (e) => {
      if (!e.touches || e.touches.length !== 1) {
        spSwipeValid = false;
        return;
      }
      const t = e.touches[0];
      spSx = t.clientX;
      spSy = t.clientY;
      spSt = Date.now();
      spSwipeValid = true;
    }, { passive: true });
    schedulePopoverEl.addEventListener('touchend', (e) => {
      if (!spSwipeValid || !e.changedTouches || !e.changedTouches.length) return;
      spSwipeValid = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - spSx;
      const dy = t.clientY - spSy;
      const dt = Date.now() - spSt;
      if (dt < 600 && Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        spSuppressClickUntil = Date.now() + 280;
        shiftSchedulePopoverView(dx < 0 ? 1 : -1);
      }
    }, { passive: true });
    schedulePopoverEl.addEventListener('touchcancel', () => {
      spSwipeValid = false;
    }, { passive: true });
  }
  document.getElementById('popoverBackdrop').addEventListener('click', closeSchedulePopover);
  document.getElementById('drawerBackdrop').addEventListener('click', requestCloseDetailDrawer);

  document.getElementById('btnNewTaskSchedule').addEventListener('click', (e) => {
    e.stopPropagation();
    openSchedulePopover(e.currentTarget, newTaskSchedule, (picked) => {
      newTaskSchedule = picked;
      renderScheduleButton(document.getElementById('btnNewTaskSchedule'), newTaskSchedule);
    });
  });
  document.getElementById('btnDetailSchedule').addEventListener('click', (e) => {
    e.stopPropagation();
    openSchedulePopover(e.currentTarget, detailSchedule, (picked) => {
      detailSchedule = picked;
      renderScheduleButton(document.getElementById('btnDetailSchedule'), detailSchedule);
      syncQuickPostponeButtonUI();
    });
  });

  document.getElementById('btnQuickPostponeTask')?.addEventListener('click', () => {
    if (drawerMode !== 'edit' || !selectedTaskId || !detailOpenedAsOverdue) return;
    const btn = document.getElementById('btnQuickPostponeTask');
    const isTomorrow = btn?.dataset.target === 'tomorrow';
    const targetDate = isTomorrow ? tomorrowStr() : todayStr();
    detailSchedule = { type: 'day', date: targetDate };
    renderScheduleButton(document.getElementById('btnDetailSchedule'), detailSchedule);
    syncQuickPostponeButtonUI();
  });

  // Search & Status filter
  const desktopSearchEl = document.getElementById('searchInput');
  const desktopTagPop = document.getElementById('desktopSearchTagPop');
  desktopSearchEl.addEventListener('input', (e) => {
    searchKeyword = e.target.value;
    syncMobileFilterControls();
    syncMobileFilterDot();
    renderDesktopSearchTagPop();
    refreshTasks();
  });
  desktopSearchEl.addEventListener('focus', () => renderDesktopSearchTagPop());
  desktopSearchEl.addEventListener('blur', () => {
    setTimeout(() => desktopTagPop?.classList.add('hidden'), 120);
  });
  desktopSearchEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') desktopTagPop?.classList.add('hidden');
  });
  desktopTagPop?.addEventListener('mousedown', (e) => {
    const chip = e.target.closest('[data-dt-tag]');
    if (!chip) return;
    e.preventDefault();
    const tag = chip.dataset.dtTag;
    const val = desktopSearchEl.value || '';
    const activePrefix = statsCharts.extractActiveHashPrefix(val, desktopSearchEl.selectionStart);
    let caret = null;
    if (activePrefix) {
      const before = val.slice(0, activePrefix.start);
      const after = val.slice(activePrefix.end);
      const sep = after && !/^\s/.test(after) ? ' ' : (after ? '' : ' ');
      searchKeyword = `${before}#${tag}${sep}${after}`;
      caret = (before + `#${tag}` + sep).length;
    } else {
      searchKeyword = val.trim() ? `${val.trim()} #${tag} ` : `#${tag} `;
      caret = searchKeyword.length;
    }
    desktopSearchEl.value = searchKeyword;
    if (caret !== null && typeof desktopSearchEl.setSelectionRange === 'function') {
      desktopSearchEl.setSelectionRange(caret, caret);
    }
    desktopTagPop.classList.add('hidden');
    syncMobileFilterControls();
    syncMobileFilterDot();
    refreshTasks();
  });
  document.getElementById('statusFilter').addEventListener('change', (e) => {
    statusFilter = e.target.value;
    syncMobileFilterControls();
    syncMobileFilterDot();
    refreshTasks();
  });

  // Quick Add
  document.getElementById('quickAddForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const titleEl = document.getElementById('newTaskTitle');
    const title = titleEl.value.trim();
    if (!title) return;

    const estRaw = document.getElementById('newTaskEst').value.trim();
    const estVal = estRaw !== '' ? Number(estRaw) : null;

    try {
      const created = await db.createTask({
        title,
        notes: '',
        categoryId: newTaskCatId,
        scheduleType: newTaskSchedule.type,
        scheduledDate: newTaskSchedule.date,
        estimatedPomodoros: (estVal !== null && !Number.isNaN(estVal) && estVal >= 0) ? estVal : null
      });
      titleEl.value = '';
      document.getElementById('newTaskEst').value = defaultEstInputStr();
      newTaskSchedule = { type: 'day', date: todayStr() };
      renderScheduleButton(document.getElementById('btnNewTaskSchedule'), newTaskSchedule);
      await refreshTasks();

      const createdCatKey = created.categoryId === null || created.categoryId === undefined ? -1 : created.categoryId;
      const catMismatch = selectedCategoryFilters.size > 0 && !selectedCategoryFilters.has(createdCatKey);
      const hiddenCat = created.categoryId ? Boolean(getCategoryById(created.categoryId)?.isHidden) : false;
      const statusMismatch = statusFilter === 'completed';
      const searchMismatch = searchKeyword.trim() !== ''
        && !created.title.toLowerCase().includes(searchKeyword.trim().toLowerCase());

      let rangeMismatch = false;
      if (currentRange === 'daily') {
        rangeMismatch = created.scheduleType !== 'day' || created.scheduledDate !== anchorDate;
      } else if (currentRange === 'weekly' && queryResult) {
        const inWeekDay = created.scheduleType === 'day'
          && created.scheduledDate >= queryResult.rangeStart
          && created.scheduledDate <= queryResult.rangeEnd;
        const inWeekTask = created.scheduleType === 'week' && created.scheduledDate === queryResult.rangeStart;
        rangeMismatch = !inWeekDay && !inWeekTask;
      } else if (currentRange === 'monthly' && queryResult) {
        const ym = anchorDate.slice(0, 7);
        const inMonthDay = created.scheduleType === 'day'
          && created.scheduledDate >= queryResult.rangeStart
          && created.scheduledDate <= queryResult.rangeEnd;
        const inMonthTask = created.scheduleType === 'month' && created.scheduledDate === ym;
        let inMonthWeek = false;
        if (created.scheduleType === 'week' && created.scheduledDate) {
          const mon = parseYmdSafe(created.scheduledDate);
          const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
          inMonthWeek = created.scheduledDate <= queryResult.rangeEnd && db.formatYmd(sun) >= queryResult.rangeStart;
        }
        rangeMismatch = !inMonthDay && !inMonthTask && !inMonthWeek;
      } else if (currentRange === 'yearly') {
        const y = anchorDate.slice(0, 4);
        rangeMismatch = !created.scheduledDate || !created.scheduledDate.startsWith(y);
      }

      if (catMismatch || hiddenCat || statusMismatch || searchMismatch || rangeMismatch) {
        const schedText = formatScheduleLabel(created.scheduleType, created.scheduledDate);
        showToast(`已新增「${created.title}」（${schedText}，與目前篩選條件不同）`);
      }
    } catch (err) {
      showToast(String(err.message || err));
    }
  });

  // Detail Drawer actions
  ['detailTitle', 'detailRefCode', 'detailEst', 'detailWorkMin', 'detailRepeatInterval', 'detailNotes'].forEach((fid) => {
    document.getElementById(fid)?.addEventListener('blur', resetMobileViewportScrollSoon);
  });
  document.getElementById('btnCloseDrawer').addEventListener('click', requestCloseDetailDrawer);
  document.getElementById('detailRepeatRule').addEventListener('change', syncRepeatIntervalVisibility);
  document.getElementById('detailEst').addEventListener('input', () => {
    syncDetailEstWheelFromInput();
    syncDetailWorkMinFieldUI();
  });
  const detailWorkMinEl = document.getElementById('detailWorkMin');
  detailWorkMinEl?.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (['e', 'E', '+', '-', '.', ','].includes(e.key)) {
      e.preventDefault();
    }
  });
  detailWorkMinEl?.addEventListener('input', (e) => {
    const cleaned = String(e.target.value || '').replace(/[^\d]/g, '');
    if (e.target.value !== cleaned) e.target.value = cleaned;
  });
  wireDetailEstTouchPicker();
  document.getElementById('setLongBreakEnabled')?.addEventListener('change', syncLongBreakInputsDisabled);
  const getDefaultManualLogDate = () => todayStr();
  const setManualLogDate = (ymd) => {
    const clean = (ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd)) ? ymd : todayStr();
    const inputEl = document.getElementById('manualLogDate');
    if (inputEl) inputEl.value = clean;
    renderScheduleButton(document.getElementById('btnManualLogDate'), { type: 'day', date: clean });
  };

  document.getElementById('btnManualLogDate')?.addEventListener('click', (e) => {
    e.stopPropagation();
    blurActiveInside(document.getElementById('detailDrawer'));
    const curYmd = (document.getElementById('manualLogDate')?.value || '').trim() || todayStr();
    openSchedulePopover(
      e.currentTarget,
      { type: 'day', date: curYmd },
      (picked) => {
        setManualLogDate(picked && picked.type === 'day' && picked.date ? picked.date : todayStr());
      },
      { dayOnly: true, footerNoneLabel: '設為今天' }
    );
  });
  document.getElementById('manualLogMins')?.addEventListener('blur', resetMobileViewportScrollSoon);

  document.getElementById('btnToggleManualLog').addEventListener('click', () => {
    const form = document.getElementById('manualLogForm');
    form.classList.toggle('hidden');
    if (!form.classList.contains('hidden')) {
      const task = findLoadedTask(selectedTaskId);
      setManualLogDate(getDefaultManualLogDate(task));
      document.getElementById('manualLogMins').focus();
    }
  });

  const submitManualLog = async () => {
    if (selectedTaskId === null) return;
    const mins = Math.round(Number(document.getElementById('manualLogMins').value));
    if (!mins || Number.isNaN(mins) || mins < 1 || mins > 1440) {
      showToast('請輸入 1～1440 分鐘');
      return;
    }
    const logDate = (document.getElementById('manualLogDate')?.value || '').trim();
    blurActiveInside(document.getElementById('detailDrawer'));
    try {
      await db.addManualSession(selectedTaskId, mins, logDate || null);
      document.getElementById('manualLogMins').value = '';
      document.getElementById('manualLogForm').classList.add('hidden');
      resetMobileViewportScrollSoon();
      await loadDetailSessions(selectedTaskId);
      await refreshTasks();
      showToast(`已補記耗時 ${mins} 分鐘 🕒`);
    } catch (err) {
      showToast(String(err.message || err));
    }
  };
  document.getElementById('btnSubmitManualLog').addEventListener('click', submitManualLog);
  document.getElementById('manualLogMins').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitManualLog();
    }
  });

  const collectDetailFormInput = () => {
    const title = document.getElementById('detailTitle').value.trim();
    const estRaw = document.getElementById('detailEst').value.trim();
    const estVal = estRaw !== '' ? Number(estRaw) : null;
    const workMinRaw = document.getElementById('detailWorkMin').value.trim();
    const workMinNum = workMinRaw !== '' ? Number(workMinRaw) : null;
    const maxWm = estVal === 0 ? 1440 : 180;
    const workMinutes = (workMinNum !== null && !Number.isNaN(workMinNum) && workMinNum >= 1)
      ? Math.min(maxWm, Math.round(workMinNum))
      : null;
    const repeatRule = document.getElementById('detailRepeatRule').value || 'none';
    const repeatInterval = Math.max(1, Math.min(365, Number(document.getElementById('detailRepeatInterval').value) || 1));
    const refCodeRaw = document.getElementById('detailRefCode').value.trim();
    return {
      title,
      notes: document.getElementById('detailNotes').value,
      categoryId: detailCatId,
      parentSyncId: detailParentSyncId || null,
      scheduleType: detailSchedule.type,
      scheduledDate: detailSchedule.date,
      estimatedPomodoros: (estVal !== null && !Number.isNaN(estVal) && estVal >= 0) ? estVal : null,
      repeatRule: detailParentSyncId ? 'none' : repeatRule,
      repeatInterval: detailParentSyncId ? 1 : repeatInterval,
      workMinutes,
      refCode: refCodeRaw || null
    };
  };

  document.getElementById('btnToggleDetailParent')?.addEventListener('click', () => {
    detailParentExpanded = !detailParentExpanded;
    syncDetailParentCollapseUI();
    if (detailParentExpanded) {
      renderDetailParentList();
    }
  });
  document.getElementById('detailParentSearch')?.addEventListener('input', () => {
    renderDetailParentList();
  });
  document.getElementById('btnJumpToParentTask')?.addEventListener('click', async () => {
    const pid = Number(document.getElementById('btnJumpToParentTask')?.dataset.parentTaskId);
    if (!pid) return;
    const ok = await requestCloseDetailDrawer();
    if (!ok) return;
    openDetailDrawer(pid);
  });
  document.getElementById('btnToggleDetailSubtasks')?.addEventListener('click', () => {
    detailSubtasksExpanded = !detailSubtasksExpanded;
    if (!detailSubtasksExpanded) {
      detailLinkSubtaskOpen = false;
    }
    renderDetailSubtasksUI();
  });
  document.getElementById('btnToggleSubtaskSort')?.addEventListener('click', (e) => {
    e.stopPropagation();
    detailSubtaskSortDir = detailSubtaskSortDir === 'desc' ? 'asc' : 'desc';
    try {
      localStorage.setItem(SUBTASK_SORT_DIR_KEY, detailSubtaskSortDir);
    } catch (_) {}
    renderDetailSubtasksUI();
  });
  document.getElementById('btnToggleDetailSubtasksDone')?.addEventListener('click', () => {
    detailSubtasksDoneExpanded = !detailSubtasksDoneExpanded;
    renderDetailSubtasksUI();
  });
  document.getElementById('btnToggleLinkSubtask')?.addEventListener('click', async () => {
    detailLinkSubtaskOpen = !detailLinkSubtaskOpen;
    if (detailLinkSubtaskOpen && selectedTaskId !== null) {
      const searchEl = document.getElementById('detailLinkSubtaskSearch');
      if (searchEl) searchEl.value = '';
      const parentTask = findLoadedTask(selectedTaskId) || (await db.getTask(selectedTaskId));
      if (parentTask && parentTask.syncId) {
        detailLinkSubtaskCandidates = await db.listLinkableSubtaskCandidates(parentTask.syncId);
      } else {
        detailLinkSubtaskCandidates = [];
      }
    }
    renderDetailLinkSubtaskList();
    if (detailLinkSubtaskOpen) {
      document.getElementById('detailLinkSubtaskSearch')?.focus();
    }
  });
  document.getElementById('detailLinkSubtaskSearch')?.addEventListener('input', () => {
    renderDetailLinkSubtaskList();
  });

  document.getElementById('btnDetailSubtaskSchedule')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openSchedulePopover(e.currentTarget, detailSubtaskSchedule, (picked) => {
      detailSubtaskSchedule = { type: picked.type, date: picked.date };
      renderScheduleButton(document.getElementById('btnDetailSubtaskSchedule'), detailSubtaskSchedule);
    });
  });

  const submitAddSubtask = async () => {
    if (selectedTaskId === null || drawerMode !== 'edit' || detailActionBusy) return;
    const parentTask = findLoadedTask(selectedTaskId) || (await db.getTask(selectedTaskId));
    if (!parentTask || !parentTask.syncId || parentTask.parentSyncId) return;
    const inputEl = document.getElementById('detailSubtaskTitleInput');
    const subTitle = (inputEl?.value || '').trim();
    if (!subTitle) {
      showToast('請輸入子任務名稱');
      inputEl?.focus();
      return;
    }
    const inheritedRef = (document.getElementById('detailRefCode')?.value || '').trim() || null;
    const defEstRaw = defaultEstInputStr();
    const defEst = defEstRaw !== '' ? Number(defEstRaw) : null;
    detailActionBusy = true;
    try {
      const created = await db.createTask({
        title: subTitle,
        notes: '',
        categoryId: detailCatId ?? parentTask.categoryId ?? null,
        parentSyncId: parentTask.syncId,
        scheduleType: detailSubtaskSchedule.type,
        scheduledDate: detailSubtaskSchedule.date,
        estimatedPomodoros: (defEst !== null && !Number.isNaN(defEst) && defEst >= 0) ? defEst : null,
        repeatRule: 'none',
        repeatInterval: 1,
        workMinutes: null,
        refCode: inheritedRef
      });
      if (inputEl) inputEl.value = '';
      await Promise.all([
        loadDetailFamily(selectedTaskId, parentTask.syncId),
        refreshTasks()
      ]);
      showToast(`已新增子任務「${created.title}」`, { duration: 2200 });
    } catch (err) {
      showToast(String(err.message || err));
    } finally {
      detailActionBusy = false;
    }
  };
  document.getElementById('btnAddSubtask')?.addEventListener('click', submitAddSubtask);
  document.getElementById('detailSubtaskTitleInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitAddSubtask();
    }
  });

  document.getElementById('btnSaveAsNewTask').addEventListener('click', () => {
    if (detailActionBusy) return;
    selectedTaskId = null;
    detailCurrentChildren = [];
    detailCurrentFamilySummary = null;
    applyDrawerModeUI('copy', null, { title: '另存新任務', saveLabel: '新增任務', saveAs: true });
    document.getElementById('detailCompleted').checked = false;
    renderDetailCompletedAt(null);
    document.getElementById('manualLogForm').classList.add('hidden');
    renderDetailSubtasksUI();
    syncDetailParentCollapseUI();
    detailInitialSnapshot = captureTaskDetailSnapshot();
    showToast('已切換為另存草稿，可修改後儲存');
  });

  document.getElementById('btnSaveDetail').addEventListener('click', async () => {
    if (detailActionBusy) return;
    const formInput = collectDetailFormInput();
    if (!formInput.title) {
      showToast('任務名稱不可空白');
      return;
    }
    blurActiveInside(document.getElementById('detailDrawer'));
    if (drawerMode === 'copy' || drawerMode === 'create') {
      const isCreate = drawerMode === 'create';
      const isSaveAs = drawerSaveAsDraft;
      detailActionBusy = true;
      try {
        const created = await db.createTask(formInput);
        closeDetailDrawer();
        await refreshTasks();
        const prefix = isCreate ? '已新增任務' : (isSaveAs ? '已另存新任務' : '已建立複製任務');
        showToast(`${prefix}「${created.title}」（${formatScheduleLabel(created.scheduleType, created.scheduledDate)}）`);
      } catch (err) {
        showToast(String(err.message || err));
      } finally {
        detailActionBusy = false;
      }
      return;
    }

    if (selectedTaskId === null) return;
    const origTask = findLoadedTask(selectedTaskId) || (await db.getTask(selectedTaskId));
    const prevSnapshot = origTask ? {
      id: origTask.id,
      title: origTask.title,
      notes: origTask.notes || '',
      categoryId: origTask.categoryId || null,
      parentSyncId: origTask.parentSyncId || null,
      scheduleType: origTask.scheduleType || (origTask.scheduledDate ? 'day' : 'none'),
      scheduledDate: origTask.scheduledDate || null,
      estimatedPomodoros: origTask.estimatedPomodoros ?? null,
      isCompleted: Boolean(origTask.isCompleted),
      repeatRule: origTask.repeatRule || 'none',
      repeatInterval: Math.max(1, Number(origTask.repeatInterval) || 1),
      workMinutes: origTask.workMinutes || null,
      refCode: origTask.refCode || null
    } : null;

    detailActionBusy = true;
    try {
      const updated = await db.updateTask({
        id: selectedTaskId,
        ...formInput,
        isCompleted: document.getElementById('detailCompleted').checked
      });
      await timer.syncActiveTaskAfterEdit(updated);
      closeDetailDrawer();
      await refreshTasks();

      if (updated && updated._allSubtasksCompletedParentTitle) {
        showToast(`「${updated._allSubtasksCompletedParentTitle}」子任務已全數完成`, { duration: 3500 });
      } else {
        const spawnedMsg = (updated && updated._spawnedTask)
          ? `，並自動建立下次任務（${formatScheduleLabel(updated._spawnedTask.scheduleType, updated._spawnedTask.scheduledDate)}）`
          : '';
        if (prevSnapshot) {
          showToast(`已儲存任務變更${spawnedMsg}`, {
            duration: 5000,
            actions: [
              {
                label: '復原另存',
                onClick: async () => {
                  const restored = await db.updateTask(prevSnapshot);
                  await timer.syncActiveTaskAfterEdit(restored);
                  await refreshTasks();
                  openCopyDraftDrawer(formInput, { keepAll: true });
                  showToast('已復原原任務，請確認複製內容後按儲存', { duration: 3000 });
                }
              }
            ]
          });
        } else {
          showToast(`已儲存任務變更${spawnedMsg}`, { duration: spawnedMsg ? 3500 : 5000 });
        }
      }
    } catch (err) {
      const msg = String(err.message || err);
      if (msg === '尚有未完成的子任務') {
        await openNoticeModal(msg);
      } else {
        showToast(msg);
      }
    } finally {
      detailActionBusy = false;
    }
  });

  // Detail notes read-only mode toggle (with auto-linkified http(s) URLs)
  document.getElementById('btnToggleDetailNotesReadonly')?.addEventListener('click', () => {
    const notesEl = document.getElementById('detailNotes');
    if (!detailNotesReadonly && (!notesEl || !notesEl.value.trim())) {
      showToast('備註目前為空', { duration: 2000 });
      return;
    }
    const next = !detailNotesReadonly;
    setDetailNotesReadonly(next, { deferHideIfFocused: true });
    if (!next) {
      notesEl?.focus();
    }
  });

  document.getElementById('btnCopyDetailNotes')?.addEventListener('click', async () => {
    const notesEl = document.getElementById('detailNotes');
    const text = notesEl ? notesEl.value : '';
    if (!text) {
      showToast('備註目前為空', { duration: 2000 });
      return;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const tmp = document.createElement('textarea');
        tmp.value = text;
        tmp.style.position = 'fixed';
        tmp.style.opacity = '0';
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        tmp.remove();
      }
      showToast('已複製備註', { duration: 2000 });
    } catch (err) {
      showToast('複製失敗：' + String(err.message || err), { duration: 2000 });
    }
  });

  const clearNotesModal = document.getElementById('confirmClearNotesModal');
  document.getElementById('btnClearDetailNotes')?.addEventListener('click', () => {
    const notesEl = document.getElementById('detailNotes');
    const text = notesEl ? notesEl.value : '';
    if (!text) {
      showToast('備註目前為空', { duration: 2000 });
      return;
    }
    clearNotesModal?.classList.remove('hidden');
  });

  document.getElementById('btnCancelClearNotes')?.addEventListener('click', () => {
    clearNotesModal?.classList.add('hidden');
  });

  document.getElementById('btnConfirmClearNotes')?.addEventListener('click', () => {
    const notesEl = document.getElementById('detailNotes');
    if (notesEl) notesEl.value = '';
    clearNotesModal?.classList.add('hidden');
    showToast('已清空備註', { duration: 2000 });
  });

  const clearCompletedModal = document.getElementById('confirmClearCompletedModal');
  document.getElementById('btnCancelClearCompleted')?.addEventListener('click', () => {
    closeClearCompletedModal();
  });
  clearCompletedModal?.addEventListener('click', (e) => {
    if (e.target === clearCompletedModal) closeClearCompletedModal();
  });
  document.getElementById('btnConfirmClearCompleted')?.addEventListener('click', async () => {
    const action = pendingClearCompletedAction;
    closeClearCompletedModal();
    if (typeof action === 'function') await action();
  });

  document.getElementById('detailCompleted')?.addEventListener('change', async (e) => {
    const cb = e.target;
    if (drawerMode !== 'edit' || selectedTaskId === null) return;
    if (cb.checked && detailCurrentChildren.some((c) => !c.isCompleted)) {
      cb.checked = false;
      await openNoticeModal('尚有未完成的子任務');
      return;
    }
    const task = findLoadedTask(selectedTaskId);
    if (!cb.checked && task && task.isCompleted) {
      cb.checked = true;
      const targetId = selectedTaskId;
      openClearCompletedModal(async () => {
        try {
          await db.toggleTaskCompleted(targetId);
          await refreshTasks();
          if (selectedTaskId === targetId && drawerMode === 'edit') {
            document.getElementById('detailCompleted').checked = false;
            renderDetailCompletedAt(null);
            detailInitialSnapshot = captureTaskDetailSnapshot();
          }
          showToast('已清除完成紀錄', { duration: 2000 });
        } catch (err) {
          showToast(String(err.message || err));
        }
      });
    }
  });

  document.getElementById('btnDetailStartPomo').addEventListener('click', async () => {
    if (selectedTaskId === null) return;
    try {
      await timer.selectTask(selectedTaskId, true);
      if (window.innerWidth <= 900) closeDetailDrawer();
      else renderTaskList();
      showToast('已綁定任務並開始專注 🍅');
    } catch (err) {
      showToast(String(err.message || err));
    }
  });

  const delBtn = document.getElementById('btnDeleteTask');
  delBtn.addEventListener('click', async () => {
    if (selectedTaskId === null || detailActionBusy) return;
    const delId = selectedTaskId;
    const task = findLoadedTask(delId) || (await db.getTask(delId));
    const subCount = detailCurrentChildren.length;
    blurActiveInside(document.getElementById('detailDrawer'));
    const confirmMsg = subCount > 0
      ? `確定要刪除母任務「${task ? task.title : ''}」嗎？旗下的 ${subCount} 筆子任務將自動轉為獨立任務（保留歷史紀錄）。`
      : (task
        ? `確定要刪除任務「${task.title}」嗎？刪除後將無法復原。`
        : '確定要刪除此任務嗎？刪除後將無法復原。');
    const ok = await openCatManageConfirm({
      message: confirmMsg,
      backLabel: '取消',
      okLabel: '確認刪除',
      okClass: 'danger',
      theme: 'tasks'
    });
    if (!ok || selectedTaskId !== delId || detailActionBusy) return;
    detailActionBusy = true;
    try {
      const delRes = await db.deleteTask(delId);
      await timer.handleTaskDeleted(delId);
      closeDetailDrawer();
      await refreshTasks();
      if (delRes && delRes.promotedChildrenCount > 0) {
        showToast(`已刪除母任務，${delRes.promotedChildrenCount} 筆子任務已轉為獨立任務`);
      } else {
        showToast('已刪除任務');
      }
    } catch (err) {
      showToast(String(err.message || err));
    } finally {
      detailActionBusy = false;
    }
  });

  // Modals open/close
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.closeModal).classList.add('hidden');
      stopSound();
    });
  });

  document.getElementById('btnOpenSettings').addEventListener('click', async () => {
    pomoSettings = await db.getSettings();
    syncSettingsModalFields();
    document.getElementById('settingsModal').classList.remove('hidden');
    const bodyEl = document.querySelector('#settingsModal .modal-body');
    if (bodyEl) bodyEl.scrollTop = 0;
  });

  document.getElementById('btnOpenExport').addEventListener('click', () => {
    document.getElementById('exportModal').classList.remove('hidden');
  });

  document.getElementById('btnRequestNotifyPerm').addEventListener('click', async () => {
    const perm = await requestNotificationPermission();
    syncSettingsModalFields();
    if (perm === 'granted') showToast('已授權瀏覽器通知 ✓');
    else if (perm === 'denied') showToast('通知權限已被封鎖，請至瀏覽器網站設定開啟');
  });

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('setWorkMin').value = btn.dataset.w;
      document.getElementById('setShortBreakMin').value = btn.dataset.s;
      document.getElementById('setLongBreakMin').value = btn.dataset.l;
    });
  });

  document.getElementById('setSoundVolume').addEventListener('input', (e) => {
    document.getElementById('setSoundVolumeVal').textContent = `${e.target.value}%`;
  });

  // Local custom audio file upload (stored in IndexedDB settings store)
  const soundFileInput = document.getElementById('soundFileInput');
  document.querySelectorAll('.pick-sound-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      pendingSoundSlot = btn.dataset.slot;
      soundFileInput.value = '';
      soundFileInput.click();
    });
  });

  soundFileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file || !pendingSoundSlot) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast('音檔大小上限為 10 MB');
      return;
    }
    const slot = pendingSoundSlot;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await db.saveCustomAudio(slot, file.name, reader.result);
        if (slot === 'workStart') {
          pomoSettings.workStartSoundMode = 'custom';
          pomoSettings.workStartSoundName = file.name;
          document.getElementById('soundModeWorkStart').value = 'custom';
          document.getElementById('soundPathWorkStart').textContent = file.name;
        } else if (slot === 'workEnd') {
          pomoSettings.workEndSoundMode = 'custom';
          pomoSettings.workEndSoundName = file.name;
          document.getElementById('soundModeWorkEnd').value = 'custom';
          document.getElementById('soundPathWorkEnd').textContent = file.name;
        } else if (slot === 'breakEnd') {
          pomoSettings.breakEndSoundMode = 'custom';
          pomoSettings.breakEndSoundName = file.name;
          document.getElementById('soundModeBreakEnd').value = 'custom';
          document.getElementById('soundPathBreakEnd').textContent = file.name;
        }
        pomoSettings = await db.updateSettings(pomoSettings);
        timer.applySettings(pomoSettings);
        showToast('已儲存本機音檔：' + file.name);
      } catch (err) {
        showToast('音檔儲存失敗：' + String(err.message || err));
      }
    };
    reader.readAsDataURL(file);
  });

  document.querySelectorAll('.preview-sound-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      unlockAudio();
      const slot = btn.dataset.slot;
      const draft = collectSettingsFromModal();
      const res = await playSoundSlot(draft, slot);
      if (!res.played) {
        if (res.reason === 'muted') showToast('目前已開啟靜音，請先取消靜音再試聽');
        else if (res.reason === 'none') showToast('此項目目前設為「無」提示音');
      }
    });
  });

  document.getElementById('btnSaveSettings').addEventListener('click', async () => {
    const draft = collectSettingsFromModal();
    pomoSettings = await db.updateSettings(draft);
    timer.applySettings(pomoSettings);
    const quickEstEl = document.getElementById('newTaskEst');
    if (quickEstEl) quickEstEl.value = defaultEstInputStr();
    document.getElementById('settingsModal').classList.add('hidden');
    stopSound();
    await refreshTasks();
    await ledgerUI.refresh();
    lastLogicalToday = todayStr();
    scheduleNextDayRollover();
    statsUI.invalidateStatsSnapshot();
    ledgerStatsUI.invalidateSnapshot();
    syncLedgerAmtEyeButton();
    if (ledgerStatsUI.isOpen()) await ledgerStatsUI.refreshIfOpen();
    if (mobileOverviewDomain === 'ledger') await ledgerStatsUI.renderMobileLedgerOverview(document.getElementById('mobileStatsOverviewCard'));
    if (!ledgerStatsUI.isOpen() && mobileOverviewDomain !== 'ledger') await statsUI.refreshStatsViews();
    renderPomodoro();
    showToast('已儲存設定');
  });

  // Danger Zone: Clear All Local Offline Data (2-step confirmation)
  const openClearLocalBtn = document.getElementById('btnOpenClearLocalModal');
  const clearLocalCheckEl = document.getElementById('confirmClearLocalCheck');
  const confirmClearLocalBtn = document.getElementById('btnConfirmClearLocal');
  if (openClearLocalBtn && clearLocalCheckEl && confirmClearLocalBtn) {
    openClearLocalBtn.addEventListener('click', () => {
      clearLocalCheckEl.checked = false;
      confirmClearLocalBtn.disabled = true;
      document.getElementById('clearLocalDataModal')?.classList.remove('hidden');
    });
    clearLocalCheckEl.addEventListener('change', () => {
      confirmClearLocalBtn.disabled = !clearLocalCheckEl.checked;
    });
    confirmClearLocalBtn.addEventListener('click', async () => {
      if (!clearLocalCheckEl.checked) return;
      confirmClearLocalBtn.disabled = true;
      confirmClearLocalBtn.textContent = '清空中…';
      try {
        stopSound();
        if (timer && typeof timer.reset === 'function') {
          await timer.reset();
        }
        if (syncClient && typeof syncClient.logout === 'function') {
          await syncClient.logout();
        }
        await db.clearAllLocalData();
        window.location.reload();
      } catch (err) {
        confirmClearLocalBtn.textContent = '確認清空本機資料';
        confirmClearLocalBtn.disabled = !clearLocalCheckEl.checked;
        showToast('清空失敗：' + String(err.message || err));
      }
    });
  }

  // Category manager (draft + snapshot + double confirm)
  const handleAddDraftTaskCategory = () => {
    const nameEl = document.getElementById('newCatName');
    const color = normalizeHexColor(document.getElementById('newCatColor')?.dataset.color, '#6e9e83');
    const parentSelectEl = document.getElementById('newCatParent');
    const parentSyncId = parentSelectEl?.value || null;
    const name = nameEl.value.trim();
    if (!name) {
      showToast('請輸入分類名稱');
      nameEl.focus();
      return;
    }
    if (taskCatDraft.some((c) => c.name.trim() === name)) {
      showToast('已存在相同名稱的分類');
      nameEl.focus();
      return;
    }
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    resetMobileViewportScrollSoon();

    const seqNum = Math.abs(taskCatTempIdSeq);
    const tmpSyncId = `tmp_cat_${Date.now()}_${seqNum}`;
    const newId = taskCatTempIdSeq--;
    const sameGroup = taskCatDraft.filter((c) => (c.parentSyncId || null) === (parentSyncId || null));
    const maxOrder = sameGroup.reduce((m, c) => Math.max(m, Number(c.sortOrder) || 0), 0);
    taskCatDraft.push({
      id: newId,
      syncId: tmpSyncId,
      name,
      color,
      isHidden: false,
      parentSyncId: parentSyncId || null,
      sortOrder: maxOrder + 10
    });
    nameEl.value = '';
    renderCategoryManageList();
    const addedKey = `tmp:${tmpSyncId}`;
    const addedRow = Array.from(document.querySelectorAll('#categoryManageList .cat-manage-row'))
      .find((r) => r.dataset.catKey === addedKey);
    if (addedRow) addedRow.scrollIntoView({ block: 'nearest' });
    showToast('已加入清單（請點「存檔」生效）');
  };

  const addCatBtn = document.getElementById('btnAddCategory');
  addCatBtn.addEventListener('mousedown', (e) => e.preventDefault());
  addCatBtn.addEventListener('click', handleAddDraftTaskCategory);

  const newCatNameEl = document.getElementById('newCatName');
  newCatNameEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddDraftTaskCategory();
    }
  });
  newCatNameEl?.addEventListener('blur', resetMobileViewportScrollSoon);
  document.getElementById('newCatParent')?.addEventListener('change', resetMobileViewportScrollSoon);
  document.getElementById('newCatParent')?.addEventListener('blur', resetMobileViewportScrollSoon);
  document.getElementById('newCatColor')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = e.currentTarget;
    openColorPickerPopover({
      anchorEl: btn,
      value: btn.dataset.color || '#6e9e83',
      theme: 'tasks',
      onSelect: (hex) => {
        setTaskNewColorBtn(hex);
      }
    });
  });

  const closeCatBtn = document.getElementById('btnCloseCategoryModal');
  closeCatBtn?.addEventListener('mousedown', (e) => e.preventDefault());
  closeCatBtn?.addEventListener('click', requestCloseCategoryModal);

  const cancelCatBtn = document.getElementById('btnCancelCategories');
  cancelCatBtn?.addEventListener('mousedown', (e) => e.preventDefault());
  cancelCatBtn?.addEventListener('click', requestCloseCategoryModal);

  document.getElementById('categoryModal')?.addEventListener('click', (e) => {
    if (e.target === document.getElementById('categoryModal')) {
      requestCloseCategoryModal();
    }
  });

  const saveCatBtn = document.getElementById('btnSaveCategories');
  saveCatBtn?.addEventListener('mousedown', (e) => e.preventDefault());
  saveCatBtn?.addEventListener('click', async () => {
    if (taskCatSaving || !isTaskCatDirty()) return;

    const seenNames = new Set();
    for (const c of taskCatDraft) {
      const cleanName = String(c.name || '').trim();
      if (!cleanName) {
        showToast('分類名稱不可空白');
        return;
      }
      if (seenNames.has(cleanName)) {
        showToast(`已存在相同名稱的分類「${cleanName}」`);
        return;
      }
      seenNames.add(cleanName);
    }

    const confirmed = await openCatManageConfirm({
      message: '確認儲存此次設定變更？',
      okLabel: '確認儲存',
      okClass: 'primary'
    });
    if (!confirmed) return;

    taskCatSaving = true;
    updateTaskCatSaveBtn();
    try {
      const result = await db.saveCategoriesBatch(taskCatDraft);
      for (const id of result.deletedIds || []) selectedCategoryFilters.delete(id);
      for (const id of result.hiddenIds || []) selectedCategoryFilters.delete(id);
      await refreshCategories();
      await refreshTasks();
      taskCatDraft = cloneCategoriesToDraft(categories);
      taskCatInitialSnap = serializeTaskCatDraft(taskCatDraft);
      renderCategoryManageList();
      showToast('已儲存分類設定變更 ✓');
    } catch (err) {
      showToast(String(err.message || err));
    } finally {
      taskCatSaving = false;
      updateTaskCatSaveBtn();
    }
  });

  // Export CSV / JSON
  const dateSuffix = () => db.formatYmd(new Date()).replace(/-/g, '');

  document.getElementById('btnExportCsv').addEventListener('click', async () => {
    try {
      const csv = await db.buildCsvExport();
      const fname = `pomodoro-tasks-web_${dateSuffix()}.csv`;
      downloadBlob(csv, fname, 'text/csv;charset=utf-8');
      document.getElementById('exportModal').classList.add('hidden');
      showToast('已匯出任務 CSV：' + fname);
    } catch (err) {
      showToast(String(err.message || err));
    }
  });

  document.getElementById('btnExportLedgerCsv')?.addEventListener('click', async () => {
    try {
      const csv = await db.buildLedgerCsvExport();
      const fname = `pomodoro-ledger-web_${dateSuffix()}.csv`;
      downloadBlob(csv, fname, 'text/csv;charset=utf-8');
      document.getElementById('exportModal').classList.add('hidden');
      showToast('已匯出記帳本 CSV：' + fname);
    } catch (err) {
      showToast(String(err.message || err));
    }
  });

  document.getElementById('btnExportJson').addEventListener('click', async () => {
    try {
      const bundle = await db.buildExportBundle();
      const json = JSON.stringify(bundle, null, 2);
      const fname = `pomodoro-backup-web_${dateSuffix()}.json`;
      downloadBlob(json, fname, 'application/json;charset=utf-8');
      document.getElementById('exportModal').classList.add('hidden');
      showToast('已匯出 JSON 備份：' + fname);
    } catch (err) {
      showToast(String(err.message || err));
    }
  });

  // Import JSON (Merge / Overwrite)
  const importFileInput = document.getElementById('importJsonFileInput');

  document.getElementById('btnImportJsonMerge').addEventListener('click', () => {
    pendingImportMode = 'merge';
    importFileInput.value = '';
    importFileInput.click();
  });

  let overwriteConfirmPending = false;
  const overwriteBtn = document.getElementById('btnImportJsonOverwrite');
  overwriteBtn.addEventListener('click', () => {
    if (!overwriteConfirmPending) {
      overwriteConfirmPending = true;
      overwriteBtn.innerHTML = '⚠️ <strong>再點一次確認覆蓋還原</strong>（將清空現有資料）';
      setTimeout(() => {
        overwriteConfirmPending = false;
        overwriteBtn.innerHTML = '♻ <strong>覆蓋還原</strong> — 清空現有資料後完整還原備份';
      }, 4000);
      return;
    }
    overwriteConfirmPending = false;
    overwriteBtn.innerHTML = '♻ <strong>覆蓋還原</strong> — 清空現有資料後完整還原備份';
    pendingImportMode = 'overwrite';
    importFileInput.value = '';
    importFileInput.click();
  });

  importFileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const bundle = JSON.parse(text);
      const res = await db.importBundle(bundle, pendingImportMode);
      if (pendingImportMode === 'overwrite') {
        await timer.handleOverwriteImport();
        closeDetailDrawer();
      }
      await refreshCategories();
      await refreshTasks();
      await ledgerUI.refresh();
      ledgerStatsUI.invalidateSnapshot();
      if (ledgerStatsUI.isOpen()) await ledgerStatsUI.refreshIfOpen();
      else if (mobileOverviewDomain === 'ledger') await ledgerStatsUI.renderMobileLedgerOverview(document.getElementById('mobileStatsOverviewCard'));
      document.getElementById('exportModal').classList.add('hidden');
      const modeLabel = pendingImportMode === 'overwrite' ? '覆蓋還原' : '合併匯入';
      const ledgerPart = (res.ledgerEntriesAdded || res.ledgerCategoriesAdded)
        ? `、${res.ledgerEntriesAdded || 0} 筆帳本明細`
        : '';
      showToast(`${modeLabel}完成：新增 ${res.categoriesAdded} 分類、${res.tasksAdded} 任務、${res.sessionsAdded} 筆紀錄${ledgerPart}`, { duration: 4500 });
    } catch (err) {
      showToast('匯入失敗：' + String(err.message || err));
    }
  });

  // Cloud Sync modal & actions
  const renderSyncUI = (state) => {
    const dot = document.getElementById('syncStatusDot');
    const miniDot = document.getElementById('miniSyncStatusDot');
    const label = document.getElementById('syncBtnLabel');
    const dotClass = 'sync-dot ' + (
      !state.loggedIn
        ? ''
        : state.status === 'syncing'
          ? 'syncing'
          : state.status === 'error'
            ? 'error'
            : 'online'
    );
    if (dot) dot.className = dotClass;
    if (miniDot) miniDot.className = dotClass;
    if (label) {
      label.textContent = !state.loggedIn
        ? '同步'
        : state.status === 'syncing'
          ? '同步中…'
          : '已同步';
    }

    const authSec = document.getElementById('syncAuthSection');
    const loggedSec = document.getElementById('syncLoggedInSection');
    if (authSec && loggedSec) {
      authSec.classList.toggle('hidden', state.loggedIn);
      loggedSec.classList.toggle('hidden', !state.loggedIn);
    }

    if (state.loggedIn && state.user) {
      document.getElementById('syncUserEmail').textContent = state.user.email || '';
      document.getElementById('syncUserRole').textContent = state.user.role === 'admin' ? '管理員' : '成員';
      const adminBox = document.getElementById('syncAdminResetDetails');
      if (adminBox) {
        adminBox.classList.toggle('hidden', state.user.role !== 'admin');
      }
      const adminWlBox = document.getElementById('syncAdminLedgerWhitelistDetails');
      if (adminWlBox) {
        adminWlBox.classList.toggle('hidden', state.user.role !== 'admin');
      }
      const scopeEl = document.getElementById('syncLedgerScopeLine');
      if (scopeEl) {
        scopeEl.textContent = state.ledgerSyncAllowed
          ? '同步範圍：任務、專注紀錄、記帳本'
          : '同步範圍：任務與專注紀錄（記帳本僅存於本機）';
      }
      const lastEl = document.getElementById('syncLastTime');
      if (lastEl) {
        lastEl.textContent = state.lastSyncAt
          ? new Date(state.lastSyncAt).toLocaleString('zh-TW', { hour12: false })
          : '尚未同步';
      }
      const errBox = document.getElementById('syncRuntimeError');
      if (errBox) {
        if (state.lastError) {
          errBox.textContent = state.lastError;
          errBox.classList.remove('hidden');
        } else {
          errBox.classList.add('hidden');
        }
      }
      const syncBtn = document.getElementById('btnSyncNow');
      if (syncBtn) {
        syncBtn.disabled = state.status === 'syncing';
        const svgIcon = '<svg class="sync-flat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>';
        syncBtn.innerHTML = `${svgIcon} ${state.status === 'syncing' ? '同步中…' : '立即同步'}`;
      }
    }
  };

  window.__renderSyncUI = renderSyncUI;

  const setSyncAuthMode = (mode) => {
    syncAuthMode = mode === 'register' ? 'register' : 'login';
    document.querySelectorAll('#syncAuthTabs .phase-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.authMode === syncAuthMode);
    });
    document.getElementById('syncInviteField').classList.toggle('hidden', syncAuthMode !== 'register');
    document.getElementById('syncPassword').autocomplete = syncAuthMode === 'register' ? 'new-password' : 'current-password';
    document.getElementById('btnSyncAuthSubmit').textContent = syncAuthMode === 'register' ? '建立帳號並開始同步' : '登入並開始同步';
    document.getElementById('syncAuthError').classList.add('hidden');
  };

  document.querySelectorAll('#syncAuthTabs .phase-btn').forEach((btn) => {
    btn.addEventListener('click', () => setSyncAuthMode(btn.dataset.authMode));
  });

  document.getElementById('btnOpenSync').addEventListener('click', () => {
    if (syncClient) renderSyncUI(syncClient.getState());
    renderSafetySnapshotsList();
    document.getElementById('syncAuthError').classList.add('hidden');
    document.getElementById('syncModal').classList.remove('hidden');
  });

  document.getElementById('syncAuthForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('syncAuthError');
    const submitBtn = document.getElementById('btnSyncAuthSubmit');
    errBox.classList.add('hidden');

    const email = document.getElementById('syncEmail').value.trim();
    const password = document.getElementById('syncPassword').value;
    const inviteCode = document.getElementById('syncInviteCode').value.trim();

    submitBtn.disabled = true;
    try {
      if (syncAuthMode === 'register') {
        await syncClient.register({ email, password, inviteCode });
        showToast('註冊成功並已完成首次雲端同步 ☁');
      } else {
        await syncClient.login({ email, password });
        showToast('登入成功並已完成雲端同步 ☁');
      }
      document.getElementById('syncPassword').value = '';
      document.getElementById('syncInviteCode').value = '';
      renderSyncUI(syncClient.getState());
    } catch (err) {
      errBox.textContent = String(err.message || err);
      errBox.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
    }
  });

  async function renderSafetySnapshotsList() {
    const listEl = document.getElementById('syncSnapshotsList');
    if (!listEl) return;
    const snaps = await db.listSafetySnapshots();
    if (!snaps.length) {
      listEl.innerHTML = '<div class="snapshot-empty">尚無同步前自動快照（首次或每日同步前會自動建立，最多保留最近 3 份）</div>';
      return;
    }

    const reasonLabel = (r) => (r === 'first-sync' ? '首次同步前' : '每日同步前');
    listEl.innerHTML = snaps.map((s, idx) => {
      const taskCount = Array.isArray(s?.bundle?.tasks) ? s.bundle.tasks.length : 0;
      const sessCount = Array.isArray(s?.bundle?.sessions) ? s.bundle.sessions.length : 0;
      return `
        <div class="snapshot-row" data-snap-idx="${idx}">
          <div class="snapshot-meta">
            <div class="snapshot-title">
              <strong>${escapeHtml(s.createdAt || s.date || '')}</strong>
              <span class="snapshot-badge">${escapeHtml(reasonLabel(s.reason))}</span>
            </div>
            <div class="snapshot-sub">任務 ${taskCount} 筆 · 專注紀錄 ${sessCount} 筆</div>
          </div>
          <div class="snapshot-actions">
            <button type="button" class="btn sm snap-download-btn" data-snap-idx="${idx}" title="下載此份 JSON 快照">下載</button>
            <button type="button" class="btn sm danger snap-restore-btn" data-snap-idx="${idx}" title="以此快照覆蓋還原本機並同步回雲端">還原</button>
          </div>
        </div>
      `;
    }).join('');
  }

  document.getElementById('syncSnapshotsDetails')?.addEventListener('toggle', (e) => {
    if (e.target.open) renderSafetySnapshotsList();
  });

  document.getElementById('syncSnapshotsList')?.addEventListener('click', async (e) => {
    const dlBtn = e.target.closest('.snap-download-btn');
    const restoreBtn = e.target.closest('.snap-restore-btn');
    if (!dlBtn && !restoreBtn) return;

    const idx = Number((dlBtn || restoreBtn).dataset.snapIdx);
    const snaps = await db.listSafetySnapshots();
    const snap = snaps[idx];
    if (!snap || !snap.bundle) {
      showToast('找不到指定的安全快照');
      return;
    }

    if (dlBtn) {
      const fname = `pomodoro-safety-snapshot_${String(snap.date || '').replace(/-/g, '') || 'backup'}.json`;
      downloadBlob(JSON.stringify(snap.bundle, null, 2), fname, 'application/json;charset=utf-8');
      showToast(`已下載安全快照（${snap.createdAt || snap.date}）`);
      return;
    }

    if (restoreBtn) {
      const ok = window.confirm(
        `確定要還原至「${snap.createdAt || snap.date}」的安全快照嗎？\n\n此操作會以該份快照覆蓋目前本機資料，並更新時間戳以同步回雲端（避免被誤刪紀錄覆蓋）。`
      );
      if (!ok) return;
      try {
        await db.importBundle(snap.bundle, 'overwrite', { refreshTimestamps: true });
        await refreshCategories();
        await refreshTasks();
        if (syncClient && syncClient.getState().loggedIn) {
          await syncClient.syncNow(true);
        }
        showToast(`已還原安全快照（${snap.createdAt || snap.date}）並同步完成`);
      } catch (err) {
        showToast(`還原失敗：${String(err.message || err)}`);
      }
    }
  });

  document.getElementById('btnSyncNow').addEventListener('click', async () => {
    if (syncClient) {
      await syncClient.syncNow(true);
      renderSafetySnapshotsList();
    }
  });

  document.getElementById('btnDownloadSafetySnapshot').addEventListener('click', async () => {
    const details = document.getElementById('syncSnapshotsDetails');
    await renderSafetySnapshotsList();
    if (details) {
      details.open = true;
      details.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });

  document.getElementById('btnSyncLogout').addEventListener('click', async () => {
    if (syncClient) {
      await syncClient.logout();
      renderSyncUI(syncClient.getState());
      showToast('已登出雲端同步（本機資料完整保留）');
    }
  });

  document.getElementById('syncChangePwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('syncChangePwError');
    const submitBtn = document.getElementById('btnSyncChangePwSubmit');
    errBox.classList.add('hidden');

    const currentPassword = document.getElementById('syncCurrentPw').value;
    const newPassword = document.getElementById('syncNewPw').value;
    const confirmPassword = document.getElementById('syncConfirmPw').value;

    if (newPassword !== confirmPassword) {
      errBox.textContent = '兩次輸入的新密碼不一致';
      errBox.classList.remove('hidden');
      return;
    }

    submitBtn.disabled = true;
    try {
      await syncClient.changePassword({ currentPassword, newPassword });
      document.getElementById('syncCurrentPw').value = '';
      document.getElementById('syncNewPw').value = '';
      document.getElementById('syncConfirmPw').value = '';
      document.getElementById('syncChangePwDetails').open = false;
      showToast('密碼已更新 ✓');
    } catch (err) {
      errBox.textContent = String(err.message || err);
      errBox.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('syncAdminResetForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('syncAdminResetError');
    const submitBtn = document.getElementById('btnSyncAdminResetSubmit');
    errBox.classList.add('hidden');

    const email = document.getElementById('syncAdminTargetEmail').value.trim();
    const temporaryPassword = document.getElementById('syncAdminTempPw').value;

    submitBtn.disabled = true;
    try {
      const res = await syncClient.adminResetPassword({ email, temporaryPassword });
      document.getElementById('syncAdminTargetEmail').value = '';
      document.getElementById('syncAdminTempPw').value = '';
      document.getElementById('syncAdminResetDetails').open = false;
      showToast(`已重設 ${res.email} 的臨時密碼 ✓`, { duration: 4000 });
    } catch (err) {
      errBox.textContent = String(err.message || err);
      errBox.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Admin: Ledger sync whitelist management
  async function loadAdminLedgerWhitelist() {
    const listEl = document.getElementById('syncAdminWhitelistList');
    const errBox = document.getElementById('syncAdminWhitelistError');
    if (!listEl || !syncClient?.isLoggedIn() || syncClient.getState().user?.role !== 'admin') return;
    if (errBox) errBox.classList.add('hidden');
    listEl.innerHTML = '<div class="snapshot-empty">載入中…</div>';
    try {
      const data = await syncClient.getLedgerWhitelist();
      const users = Array.isArray(data?.users) ? data.users : [];
      if (!users.length) {
        listEl.innerHTML = '<div class="snapshot-empty">尚無白名單帳號</div>';
        return;
      }
      listEl.innerHTML = users.map((u) => `
        <div class="sync-whitelist-row">
          <div class="sync-whitelist-info">
            <span class="sync-whitelist-email">${escapeHtml(u.email)}</span>
            <span class="cat-badge">${u.role === 'admin' ? '管理員' : '白名單'}</span>
          </div>
          ${u.role === 'admin'
            ? '<span class="muted" style="font-size:11.5px;">永久啟用</span>'
            : `<button type="button" class="btn sm danger" data-wl-remove="${escapeHtml(u.email)}">移除</button>`}
        </div>
      `).join('');
      listEl.querySelectorAll('[data-wl-remove]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const email = btn.dataset.wlRemove;
          btn.disabled = true;
          try {
            await syncClient.setLedgerWhitelist({ email, enabled: false });
            showToast(`已移除 ${email} 的記帳同步權限`);
            await loadAdminLedgerWhitelist();
          } catch (err) {
            if (errBox) {
              errBox.textContent = String(err.message || err);
              errBox.classList.remove('hidden');
            }
          } finally {
            btn.disabled = false;
          }
        });
      });
    } catch (err) {
      listEl.innerHTML = '';
      if (errBox) {
        errBox.textContent = String(err.message || err);
        errBox.classList.remove('hidden');
      }
    }
  }

  document.getElementById('syncAdminLedgerWhitelistDetails')?.addEventListener('toggle', (e) => {
    if (e.currentTarget.open) {
      loadAdminLedgerWhitelist();
    }
  });

  document.getElementById('syncAdminWhitelistForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('syncAdminWhitelistError');
    const submitBtn = document.getElementById('btnSyncAdminWhitelistAdd');
    const emailInput = document.getElementById('syncAdminWhitelistEmail');
    if (errBox) errBox.classList.add('hidden');
    const email = emailInput.value.trim();
    if (!email) return;
    submitBtn.disabled = true;
    try {
      await syncClient.setLedgerWhitelist({ email, enabled: true });
      emailInput.value = '';
      showToast(`已將 ${email} 加入記帳同步白名單 ✓`);
      await loadAdminLedgerWhitelist();
    } catch (err) {
      if (errBox) {
        errBox.textContent = String(err.message || err);
        errBox.classList.remove('hidden');
      }
    } finally {
      submitBtn.disabled = false;
    }
  });
  const taskScrollEl = document.getElementById('taskListContainer');
  if (taskScrollEl) {
    let swipeStartX = 0;
    let swipeStartY = 0;
    let swipeStartTime = 0;
    let swipeValid = false;

    taskScrollEl.addEventListener('touchstart', (e) => {
      swipeValid = false;
      if (isTaskDragging || currentRange === 'all' || filterDateFrom || filterDateTo || !e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      // Avoid iOS Safari edge back/forward swipe zone
      if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
      if (e.target.closest('input, button, select, textarea, .category-chips')) return;
      swipeStartX = t.clientX;
      swipeStartY = t.clientY;
      swipeStartTime = Date.now();
      swipeValid = true;
    }, { passive: true });

    taskScrollEl.addEventListener('touchend', (e) => {
      if (!swipeValid || isTaskDragging) {
        swipeValid = false;
        return;
      }
      swipeValid = false;
      const t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - swipeStartX;
      const dy = t.clientY - swipeStartY;
      const dt = Date.now() - swipeStartTime;
      if (dt < 600 && Math.abs(dx) >= 55 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        if (dx < 0) shiftAnchor(1);
        else shiftAnchor(-1);
      }
    }, { passive: true });

    taskScrollEl.addEventListener('touchcancel', () => {
      swipeValid = false;
    }, { passive: true });
  }

  // Mobile Detail Drawer: pull down to dismiss
  const detailDrawerEl = document.getElementById('detailDrawer');
  const drawerBackdropEl = document.getElementById('drawerBackdrop');
  // Mobile Pull-Down-to-Dismiss for Task Detail Bottom Sheet
  // Attach listeners ONLY to the handle bar & header so .drawer-body / readonly notes have zero non-passive touch interference on iOS.
  if (detailDrawerEl && drawerBackdropEl) {
    const dragZones = [
      document.getElementById('drawerHandleBar'),
      document.getElementById('drawerHeader')
    ].filter(Boolean);
    let sheetStartY = 0;
    let sheetStartX = 0;
    let sheetStartTime = 0;
    let sheetLastY = 0;
    let sheetCandidate = false;
    let sheetDragging = false;

    const onSheetTouchStart = (e) => {
      sheetCandidate = false;
      sheetDragging = false;
      if (window.innerWidth > 900 || detailDrawerEl.classList.contains('hidden')) return;
      if (!e.touches || e.touches.length !== 1) return;
      if (e.target.closest('button, input, textarea, select')) return;

      const t = e.touches[0];
      sheetStartY = t.clientY;
      sheetStartX = t.clientX;
      sheetLastY = t.clientY;
      sheetStartTime = Date.now();
      sheetCandidate = true;
    };

    const onSheetTouchMove = (e) => {
      if (!sheetCandidate || !e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dy = t.clientY - sheetStartY;
      const dx = t.clientX - sheetStartX;

      if (!sheetDragging) {
        if (dy < 0) {
          sheetCandidate = false;
          return;
        }
        if (Math.abs(dx) > 12 && Math.abs(dx) > dy) {
          sheetCandidate = false;
          return;
        }
        if (dy > 8) {
          sheetDragging = true;
          detailDrawerEl.classList.add('sheet-dragging');
        }
      }

      if (sheetDragging) {
        if (e.cancelable) e.preventDefault();
        sheetLastY = t.clientY;
        const offset = Math.max(0, dy);
        detailDrawerEl.style.transform = `translateY(${offset}px)`;
        const ratio = Math.max(0.15, 1 - offset / 420);
        drawerBackdropEl.style.opacity = String(ratio);
      }
    };

    const finishSheetDrag = () => {
      if (!sheetDragging) {
        sheetCandidate = false;
        return;
      }
      const dy = Math.max(0, sheetLastY - sheetStartY);
      const dt = Math.max(1, Date.now() - sheetStartTime);
      const velocity = dy / dt;
      sheetCandidate = false;
      sheetDragging = false;
      detailDrawerEl.classList.remove('sheet-dragging');

      if (dy > 90 || (dy > 40 && velocity > 0.55)) {
        const isDirty = detailInitialSnapshot !== null && captureTaskDetailSnapshot() !== detailInitialSnapshot;
        if (isDirty) {
          detailDrawerEl.style.transform = '';
          drawerBackdropEl.style.opacity = '';
          requestCloseDetailDrawer();
        } else {
          detailDrawerEl.style.transform = 'translateY(100%)';
          drawerBackdropEl.style.opacity = '0';
          setTimeout(() => {
            closeDetailDrawer();
          }, 190);
        }
      } else {
        detailDrawerEl.style.transform = '';
        drawerBackdropEl.style.opacity = '';
      }
    };

    dragZones.forEach((zone) => {
      zone.addEventListener('touchstart', onSheetTouchStart, { passive: true });
      zone.addEventListener('touchmove', onSheetTouchMove, { passive: false });
      zone.addEventListener('touchend', finishSheetDrag, { passive: true });
      zone.addEventListener('touchcancel', finishSheetDrag, { passive: true });
    });
  }

  // Phase 5.1: Stats Charts & `#Tag` Suggestions events
  wireStatsEvents();

  // Escape closes modals / popover / drawer
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeSchedulePopover();
      document.getElementById('desktopTaskDateRangePop')?.classList.add('hidden');
      document.getElementById('btnDesktopTaskDateRange')?.setAttribute('aria-expanded', 'false');
      closeAllCustomDropdowns();
      const confirmModal = document.getElementById('confirmCatManageModal');
      if (confirmModal && !confirmModal.classList.contains('hidden')) {
        return;
      }
      pendingClearCompletedAction = null;
      document.querySelectorAll('.modal-backdrop').forEach((m) => {
        if (m.id !== 'confirmCatManageModal') m.classList.add('hidden');
      });
      closeMobileFilterDrawer();
      requestCloseDetailDrawer();
    }
  });
}

// ---------- Phase 5.1–5.3 / v2.2.0: Statistics & Custom Analysis UI (extracted to stats-ui.js) ----------
const MOBILE_OVERVIEW_DOMAIN_KEY = 'ptw_mobile_overview_domain_v1';
let activeStatsDomain = 'tasks'; // 'tasks' | 'ledger'
let mobileTaskOverviewOverride = null; // null | { range, anchorDate }
let mobileLedgerOverviewOverride = null; // null | { range, anchorDate }
let mobileOverviewDomain = (() => {
  try {
    return localStorage.getItem(MOBILE_OVERVIEW_DOMAIN_KEY) === 'ledger' ? 'ledger' : 'tasks';
  } catch {
    return 'tasks';
  }
})();

function setMobileOverviewDomain(nextDom) {
  mobileOverviewDomain = nextDom === 'ledger' ? 'ledger' : 'tasks';
  try {
    localStorage.setItem(MOBILE_OVERVIEW_DOMAIN_KEY, mobileOverviewDomain);
  } catch {}
}

function openMobileOverviewRangePicker(anchorBtn, domain) {
  const isLedger = domain === 'ledger';
  const curCtx = isLedger
    ? (mobileLedgerOverviewOverride || ledgerUI.getFilterContext() || { range: 'monthly', anchorDate: todayStr() })
    : (mobileTaskOverviewOverride || { range: currentRange, anchorDate });
  const r = curCtx.range || (isLedger ? 'monthly' : 'daily');
  const a = curCtx.anchorDate || todayStr();

  let currentSched;
  if (r === 'daily') currentSched = { type: 'day', date: a };
  else if (r === 'weekly') currentSched = { type: 'week', date: mondayOfYmd(a) };
  else if (r === 'monthly') currentSched = { type: 'month', date: a.slice(0, 7) };
  else if (r === 'yearly') currentSched = { type: 'year', date: a.slice(0, 4) };
  else currentSched = { type: 'none', date: null };

  openSchedulePopover(
    anchorBtn,
    currentSched,
    async (picked) => {
      let nextOverride;
      if (picked.type === 'day') nextOverride = { range: 'daily', anchorDate: picked.date };
      else if (picked.type === 'week') nextOverride = { range: 'weekly', anchorDate: picked.date };
      else if (picked.type === 'month') nextOverride = { range: 'monthly', anchorDate: `${picked.date}-01` };
      else if (picked.type === 'year') nextOverride = { range: 'yearly', anchorDate: `${picked.date}-01-01` };
      else nextOverride = { range: 'all', anchorDate: a };

      if (isLedger) {
        mobileLedgerOverviewOverride = nextOverride;
        await ledgerStatsUI.renderMobileLedgerOverview(document.getElementById('mobileStatsOverviewCard'));
      } else {
        mobileTaskOverviewOverride = nextOverride;
        const snap = await ensureStatsSnapshot(false);
        statsUI.renderMobileStatsOverview(snap);
      }
    },
    {
      noneLabel: '全部',
      footerNoneLabel: '顯示全部',
      theme: isLedger ? 'ledger' : 'tasks'
    }
  );
}

function syncLedgerAmtEyeButton() {
  const btn = document.getElementById('btnStatsLedgerShowAmt');
  if (!btn) return;
  const isLedger = activeStatsDomain === 'ledger';
  btn.classList.toggle('hidden', !isLedger);
  const showAmt = pomoSettings?.ledgerReportShowAmount !== false;
  btn.classList.toggle('is-masked', !showAmt);
  btn.setAttribute('aria-pressed', showAmt ? 'false' : 'true');
  btn.setAttribute('aria-label', showAmt ? '隱藏報表金額' : '顯示報表金額');
  btn.title = showAmt ? '隱藏金額' : '顯示金額';
  btn.innerHTML = renderCatHideIconSvg(!showAmt);
}

async function toggleLedgerReportShowAmount() {
  const cur = pomoSettings?.ledgerReportShowAmount !== false;
  const nextVal = !cur;
  pomoSettings = await db.updateSettings({ ...pomoSettings, ledgerReportShowAmount: nextVal });
  const chkEl = document.getElementById('setLedgerReportShowAmount');
  if (chkEl) chkEl.checked = nextVal;
  syncLedgerAmtEyeButton();
  if (ledgerStatsUI.isOpen()) {
    await ledgerStatsUI.refreshIfOpen();
  }
  if (mobileOverviewDomain === 'ledger') {
    await ledgerStatsUI.renderMobileLedgerOverview(document.getElementById('mobileStatsOverviewCard'));
  }
}

function syncStatsDomainChrome(domain) {
  activeStatsDomain = domain === 'ledger' ? 'ledger' : 'tasks';
  const isLedger = activeStatsDomain === 'ledger';
  document.getElementById('taskStatsRoot')?.classList.toggle('hidden', isLedger);
  document.getElementById('ledgerStatsRoot')?.classList.toggle('hidden', !isLedger);
  document.getElementById('statsModalCard')?.classList.toggle('is-ledger-stats', isLedger);
  document.querySelectorAll('#statsDomainTabs [data-stats-domain]').forEach((btn) => {
    const act = btn.dataset.statsDomain === activeStatsDomain;
    btn.classList.toggle('active', act);
    btn.setAttribute('aria-selected', act ? 'true' : 'false');
  });
  syncLedgerAmtEyeButton();
}

async function openLedgerStatsModal(initialSection = 'overview', opts = {}) {
  try {
    syncStatsDomainChrome('ledger');
    await ledgerStatsUI.openModal(initialSection, opts);
  } catch (err) {
    console.error('[openLedgerStatsModal] failed:', err);
    showToast('開啟記帳報表時發生錯誤，請重新整理後再試');
  }
}

async function openTaskStatsModal(initialSection = 'overview', opts = {}) {
  try {
    ledgerStatsUI.closeModal();
    syncStatsDomainChrome('tasks');
    await statsUI.openStatsModal(initialSection, opts);
  } catch (err) {
    console.error('[openTaskStatsModal] failed:', err);
    showToast('開啟任務報表時發生錯誤，請重新整理後再試');
  }
}

const statsUI = createStatsUI({
  statsCharts,
  fetchStatsSnapshot: () => db.getStatsSnapshot(),
  getRange: () => currentRange,
  getAnchorDate: () => anchorDate,
  getDateRange: () => ({ dateFrom: filterDateFrom, dateTo: filterDateTo }),
  getTodayStr: () => todayStr(),
  getDayStartHour: () => (pomoSettings ? pomoSettings.dayStartHour : 0),
  getStatsTimeMode: () => (pomoSettings && pomoSettings.statsTimeMode === 'cycle' ? 'cycle' : 'focus'),
  escapeHtml,
  showToast,
  onOpenStatsButton: () => {
    if (ledgerUI.isActive()) openLedgerStatsModal('overview');
    else openTaskStatsModal('overview');
  },
  getMobileOverviewDomain: () => mobileOverviewDomain,
  setMobileOverviewDomain,
  getMobileTaskOverviewRange: () => mobileTaskOverviewOverride,
  onOpenMobileOverviewRangePicker: (btnEl, domain) => openMobileOverviewRangePicker(btnEl, domain),
  renderMobileLedgerOverview: (cardEl) => ledgerStatsUI.renderMobileLedgerOverview(cardEl),
  onOpenLedgerStats: (sec, opts) => openLedgerStatsModal(sec || 'overview', opts || {}),
  onOpenTaskStatsFromOverview: (sec) => openTaskStatsModal(sec || 'overview', mobileTaskOverviewOverride ? { overrideWindow: mobileTaskOverviewOverride } : {}),
  onToggleLedgerShowAmount: () => toggleLedgerReportShowAmount(),
  isStatsDomainTasks: () => activeStatsDomain === 'tasks',
  onStatsModalClosed: () => {
    ledgerStatsUI.closeModal();
    activeStatsDomain = 'tasks';
  },
  onSnapshotRefreshed: (snap) => {
    if (!snap) return;
    const daily = statsCharts.computeStatsData({
      categories: snap.categories,
      tasks: snap.tasks,
      sessions: snap.sessions,
      range: 'daily',
      anchorDate: todayStr(),
      dayStartHour: pomoSettings ? pomoSettings.dayStartHour : 0
    });
    const nextCount = Number(daily?.kpi?.totalPomodoros) || 0;
    if (nextCount !== todayCompletedPomodoros) {
      todayCompletedPomodoros = nextCount;
      renderPomodoro();
    }
  }
});

// ---------- Phase 6.1: Independent Ledger UI (extracted to ledger-ui.js) ----------
const ledgerUI = createLedgerUI({
  db,
  getSettings: () => pomoSettings,
  getTodayStr: () => todayStr(),
  escapeHtml,
  showToast,
  confirmAction: (opts) => openCatManageConfirm({ theme: 'ledger', ...opts }),
  onDrawerClosed: () => suppressBottomNavClicks(360),
  onOpenLedgerStats: (sec) => openLedgerStatsModal(sec || 'overview'),
  onLedgerDataChanged: () => {
    ledgerStatsUI.invalidateSnapshot();
    if (ledgerStatsUI.isOpen()) {
      ledgerStatsUI.refreshIfOpen();
    } else if (mobileOverviewDomain === 'ledger') {
      ledgerStatsUI.renderMobileLedgerOverview(document.getElementById('mobileStatsOverviewCard'));
    }
  }
});

// ---------- Phase 6.2: Independent Ledger Stats UI (extracted to ledger-stats-ui.js) ----------
const ledgerStatsUI = createLedgerStatsUI({
  ledgerCharts: ledgerStatsCharts,
  fetchLedgerSnapshot: () => db.getLedgerStatsSnapshot(),
  getLedgerContext: () => ledgerUI.getFilterContext(),
  getMobileLedgerOverviewRange: () => mobileLedgerOverviewOverride,
  getSettings: () => pomoSettings,
  getTodayStr: () => todayStr(),
  escapeHtml,
  showToast,
  confirmAction: (opts) => openCatManageConfirm({ theme: 'ledger', ...opts })
});

const ensureStatsSnapshot = (forceReload = false) => statsUI.ensureStatsSnapshot(forceReload);
const renderDetailHashTagSuggestions = () => statsUI.renderDetailHashTagSuggestions();
const refreshStatsViews = () => statsUI.refreshStatsViews();
const openStatsModal = (initialSection = 'overview') => openTaskStatsModal(initialSection);
const closeStatsModal = () => statsUI.closeStatsModal();

function wireStatsEvents() {
  statsUI.wireStatsEvents();

  // Domain switcher (任務 | 記帳) in Stats Modal header
  document.getElementById('statsDomainTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-stats-domain]');
    if (!btn) return;
    const nextDom = btn.dataset.statsDomain === 'ledger' ? 'ledger' : 'tasks';
    if (nextDom === activeStatsDomain) return;
    const currentSec = document.querySelector('#statsMainTabs .stats-main-tab.active')?.dataset.statsSection || 'overview';
    if (nextDom === 'ledger') openLedgerStatsModal(currentSec);
    else openTaskStatsModal(currentSec);
  });

  document.getElementById('btnStatsLedgerShowAmt')?.addEventListener('click', () => {
    toggleLedgerReportShowAmount();
  });

  // Main section tabs delegation when Ledger domain is active
  document.getElementById('statsMainTabs')?.addEventListener('click', (e) => {
    if (activeStatsDomain !== 'ledger') return;
    const btn = e.target.closest('[data-stats-section]');
    if (!btn) return;
    ledgerStatsUI.setActiveSection(btn.dataset.statsSection);
  });

  // Main search OR / AND toggle (desktop & mobile synced)
  const bindSearchModePills = (elId) => {
    document.getElementById(elId)?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-search-mode]');
      if (!btn) return;
      const next = btn.dataset.searchMode === 'and' ? 'and' : 'or';
      if (searchMode === next) return;
      searchMode = next;
      syncMobileFilterControls();
      refreshTasks();
    });
  };
  bindSearchModePills('desktopSearchModePills');
  bindSearchModePills('mobileSearchModePills');
}

// ---------- Service Worker & App Init ----------
function registerServiceWorker() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service Worker registration failed:', err);
    });
  }
}

async function init() {
  registerServiceWorker();
  await db.initStorage();
  pomoSettings = await db.getSettings();
  const initQuickEstEl = document.getElementById('newTaskEst');
  if (initQuickEstEl) initQuickEstEl.value = defaultEstInputStr();
  anchorDate = todayStr();
  newTaskSchedule = { type: 'day', date: anchorDate };

  // Fixed left "全部" chip, fixed right "+ 管理分類" chip, and horizontal wheel scroll for middle category bar
  const catAllBtn = document.getElementById('catChipAll');
  if (catAllBtn) {
    catAllBtn.addEventListener('click', () => {
      selectedCategoryFilters.clear();
      renderCategoryUI();
      refreshTasks();
    });
  }
  const manageCatsChipBtn = document.getElementById('btnManageCatsChip');
  if (manageCatsChipBtn) {
    manageCatsChipBtn.addEventListener('click', openCategoryModal);
  }
  const catChipsScrollEl = document.getElementById('categoryChips');
  const catScrollLeftBtn = document.getElementById('btnCatScrollLeft');
  const catScrollRightBtn = document.getElementById('btnCatScrollRight');
  if (catChipsScrollEl) {
    catChipsScrollEl.addEventListener('wheel', (e) => {
      if (catChipsScrollEl.scrollWidth <= catChipsScrollEl.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        catChipsScrollEl.scrollLeft += e.deltaY;
      }
    }, { passive: false });

    // Desktop mouse drag-to-scroll for horizontal category bar
    let catMouseDown = false;
    let catDragMoved = false;
    let catDragStartX = 0;
    let catDragStartScroll = 0;
    let suppressNextCatClick = false;

    catChipsScrollEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (catChipsScrollEl.scrollWidth <= catChipsScrollEl.clientWidth) return;
      catMouseDown = true;
      catDragMoved = false;
      catDragStartX = e.clientX;
      catDragStartScroll = catChipsScrollEl.scrollLeft;
    });

    window.addEventListener('mousemove', (e) => {
      if (!catMouseDown) return;
      const dx = e.clientX - catDragStartX;
      if (!catDragMoved && Math.abs(dx) >= 4) {
        catDragMoved = true;
        catChipsScrollEl.classList.add('is-dragging');
      }
      if (catDragMoved) {
        e.preventDefault();
        catChipsScrollEl.scrollLeft = catDragStartScroll - dx;
      }
    });

    const endCatMouseDrag = () => {
      if (!catMouseDown) return;
      catMouseDown = false;
      if (catDragMoved) {
        suppressNextCatClick = true;
        catChipsScrollEl.classList.remove('is-dragging');
        setTimeout(() => {
          suppressNextCatClick = false;
        }, 0);
      }
      catDragMoved = false;
    };

    window.addEventListener('mouseup', endCatMouseDrag);
    catChipsScrollEl.addEventListener('click', (e) => {
      if (suppressNextCatClick) {
        e.preventDefault();
        e.stopPropagation();
        suppressNextCatClick = false;
      }
    }, true);

    catChipsScrollEl.addEventListener('scroll', updateCategoryScrollArrows, { passive: true });
    window.addEventListener('resize', updateCategoryScrollArrows);

    if (catScrollLeftBtn) {
      catScrollLeftBtn.addEventListener('click', () => {
        catChipsScrollEl.scrollBy({ left: -180, behavior: 'smooth' });
      });
    }
    if (catScrollRightBtn) {
      catScrollRightBtn.addEventListener('click', () => {
        catChipsScrollEl.scrollBy({ left: 180, behavior: 'smooth' });
      });
    }
  }

  timer = new TimerEngine({
    onSnapshot: (snap) => {
      const prevActiveId = pomoSnap ? pomoSnap.activeTaskId : null;
      const prevPhase = pomoSnap ? pomoSnap.phase : null;
      const prevStatus = pomoSnap ? pomoSnap.status : null;
      pomoSnap = snap;
      renderPomodoro();
      const nextActiveId = snap ? snap.activeTaskId : null;
      const nextPhase = snap ? snap.phase : null;
      const nextStatus = snap ? snap.status : null;
      if (prevActiveId !== nextActiveId || prevPhase !== nextPhase || prevStatus !== nextStatus) {
        renderTaskList();
      }
    },
    onTasksUpdated: async () => {
      await refreshCategories();
      await refreshTasks();
    },
    onToast: (msg, opts) => showToast(msg, opts)
  });

  syncClient = new SyncClient({
    onStatusChange: (state) => {
      if (typeof window.__renderSyncUI === 'function') {
        window.__renderSyncUI(state);
      }
    },
    onRemoteApplied: async () => {
      await refreshCategories();
      await refreshTasks();
      await ledgerUI.refresh();
      ledgerStatsUI.invalidateSnapshot();
      if (ledgerStatsUI.isOpen()) await ledgerStatsUI.refreshIfOpen();
      else if (mobileOverviewDomain === 'ledger') await ledgerStatsUI.renderMobileLedgerOverview(document.getElementById('mobileStatsOverviewCard'));
    },
    onToast: (msg, opts) => showToast(msg, opts)
  });

  wireEvents();
  syncLedgerAmtEyeButton();
  syncTaskDateRangeUI();
  syncQuickAddDateDefault();
  lastLogicalToday = todayStr();
  scheduleNextDayRollover();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkLogicalDayRollover('visibility');
    }
  });
  window.addEventListener('focus', () => checkLogicalDayRollover('focus'));
  window.addEventListener('pageshow', () => checkLogicalDayRollover('pageshow'));
  await timer.init(pomoSettings);
  await syncClient.init();
  await refreshCategories();
  await refreshTasks();
}

window.addEventListener('DOMContentLoaded', init);
