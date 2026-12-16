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
  note: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><polyline points="14 3 14 8 19 8"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="13" y2="17"/></svg>'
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
let selectedTaskId = null;
let drawerMode = 'edit'; // 'edit' | 'copy'
let newTaskCatId = null;
let detailCatId = null;
let newTaskSchedule = { type: 'day', date: anchorDate };
let detailSchedule = { type: 'none', date: null };
let activePopoverCallback = null;
let popoverState = {
  mode: 'day',
  viewYear: new Date().getFullYear(),
  viewMonth: new Date().getMonth(),
  selectedType: 'day',
  selectedDate: anchorDate
};
let overdueExpanded = true;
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

function setDetailNotesReadonly(isReadonly) {
  detailNotesReadonly = Boolean(isReadonly);
  const notesEl = document.getElementById('detailNotes');
  const readonlyEl = document.getElementById('detailNotesReadonly');
  const toggleBtn = document.getElementById('btnToggleDetailNotesReadonly');
  const clearBtn = document.getElementById('btnClearDetailNotes');

  if (detailNotesReadonly) {
    if (readonlyEl && notesEl) {
      readonlyEl.innerHTML = linkifyNotesHtml(notesEl.value);
      readonlyEl.classList.remove('hidden');
    }
    notesEl?.classList.add('hidden');
    if (toggleBtn) {
      toggleBtn.textContent = '[回編輯]';
      toggleBtn.classList.add('is-readonly');
      toggleBtn.title = '切回編輯模式';
    }
    if (clearBtn) clearBtn.disabled = true;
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
  if (pop) pop.classList.add('hidden');
  if (backdrop) backdrop.classList.add('hidden');
  activePopoverCallback = null;
}

function openSchedulePopover(anchorBtn, currentSched, onApply) {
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
    mode: currentSched.type === 'none' ? 'day' : currentSched.type,
    viewYear: d.getFullYear(),
    viewMonth: d.getMonth(),
    selectedType: currentSched.type,
    selectedDate: currentSched.date
  };

  renderSchedulePopover();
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

function renderSchedulePopover() {
  const pop = document.getElementById('schedulePopover');
  if (!pop) return;

  const { mode, viewYear, viewMonth, selectedType, selectedDate } = popoverState;
  const today = todayStr();
  const thisMonday = mondayOfYmd(today);

  let html = `
    <div class="sp-modes">
      <button type="button" class="sp-mode-btn ${mode === 'day' ? 'active' : ''}" data-sp-mode="day">日</button>
      <button type="button" class="sp-mode-btn ${mode === 'week' ? 'active' : ''}" data-sp-mode="week">週</button>
      <button type="button" class="sp-mode-btn ${mode === 'month' ? 'active' : ''}" data-sp-mode="month">月</button>
      <button type="button" class="sp-mode-btn ${mode === 'year' ? 'active' : ''}" data-sp-mode="year">年</button>
      <button type="button" class="sp-mode-btn ${selectedType === 'none' ? 'active' : ''}" data-sp-mode="none">未排期</button>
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
        <button type="button" class="btn sm" id="spSetNone">設為未排期</button>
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
        <button type="button" class="btn sm" id="spSetNone">設為未排期</button>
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
        <button type="button" class="btn sm" id="spSetNone">設為未排期</button>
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
      if (mode === 'day' || mode === 'week') {
        popoverState.viewMonth -= 1;
        if (popoverState.viewMonth < 0) {
          popoverState.viewMonth = 11;
          popoverState.viewYear -= 1;
        }
      } else if (mode === 'month') {
        popoverState.viewYear -= 1;
      } else if (mode === 'year') {
        popoverState.viewYear -= 12;
      }
      renderSchedulePopover();
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (mode === 'day' || mode === 'week') {
        popoverState.viewMonth += 1;
        if (popoverState.viewMonth > 11) {
          popoverState.viewMonth = 0;
          popoverState.viewYear += 1;
        }
      } else if (mode === 'month') {
        popoverState.viewYear += 1;
      } else if (mode === 'year') {
        popoverState.viewYear += 12;
      }
      renderSchedulePopover();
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

  const settleBtn = document.getElementById('btnPomoSettle');
  if (settleBtn) {
    const elapsed = Math.max(0, (pomoSnap.totalSeconds || 0) - (pomoSnap.remainingSeconds || 0));
    const canSettle = pomoSnap.phase === 'work' && pomoSnap.status !== 'idle' && elapsed >= 60;
    settleBtn.classList.toggle('hidden', !canSettle);
  }

  const total = Math.max(1, pomoSnap.totalSeconds || 1);
  const doneRatio = Math.max(0, Math.min(1, 1 - (pomoSnap.remainingSeconds / total)));
  fillEl.style.width = `${(doneRatio * 100).toFixed(1)}%`;
  fillEl.style.backgroundColor = pomoSnap.status === 'paused'
    ? '#c79332'
    : (isBreak ? '#2f9e73' : '#e05a47');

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
  if (pomoSettings && pomoSettings.longBreakEnabled) {
    cycleInfo.textContent = `本輪進度：${pomoSnap.completedCyclesInRound} / ${interval} 顆番茄`;
  } else {
    cycleInfo.textContent = `已完成輪次：${pomoSnap.completedCyclesInRound} 顆番茄`;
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
  renderCustomCategoryDropdown(
    document.getElementById('detailCatDropdown'),
    detailCatId,
    false,
    (val) => {
      detailCatId = val;
      renderCategoryUI();
    }
  );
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
function shiftAnchor(delta) {
  const d = parseYmdSafe(anchorDate);
  if (currentRange === 'daily') d.setDate(d.getDate() + delta);
  else if (currentRange === 'weekly') d.setDate(d.getDate() + delta * 7);
  else if (currentRange === 'monthly') d.setMonth(d.getMonth() + delta);
  else if (currentRange === 'yearly') d.setFullYear(d.getFullYear() + delta);
  anchorDate = db.formatYmd(d);
  syncQuickAddDateDefault();
  refreshTasks();
}

function renderDateNav() {
  const navEl = document.getElementById('dateNav');
  const labelEl = document.getElementById('dateRangeLabel');
  const jumpEl = document.getElementById('dateJumpPicker');

  if (currentRange === 'all') {
    navEl.classList.add('hidden');
    return;
  }
  navEl.classList.remove('hidden');
  jumpEl.value = anchorDate;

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

function renderTaskRowHtml(t, showDate) {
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
  const stype = t.scheduleType || (t.scheduledDate ? 'day' : 'none');
  const canDrag = !t.isCompleted && stype === 'day' && Boolean(t.scheduledDate);
  const schedLabel = formatScheduleLabel(stype, t.scheduledDate);
  const repeatLabel = formatRepeatLabel(t.repeatRule, t.repeatInterval);

  return `
    <div class="task-item ${t.isCompleted ? 'completed' : ''} ${isSelected ? 'selected' : ''} ${isActivePomo ? 'active-pomo' : ''}"
         data-task-id="${t.id}"
         data-sched-date="${escapeHtml(stype === 'day' ? (t.scheduledDate || '') : '')}"
         data-draggable="${canDrag ? 'true' : 'false'}">
      <input type="checkbox" class="task-cb" ${t.isCompleted ? 'checked' : ''} data-toggle-id="${t.id}">
      <div class="task-main">
        <div class="task-title">${escapeHtml(t.title)}</div>
        <div class="task-meta">
          ${showDate ? `<span class="task-meta-item">${UI_ICONS.calendar} ${escapeHtml(schedLabel)}</span>` : ''}
          ${cat ? `<span class="cat-badge"><span class="color-dot" style="background:${escapeHtml(cat.color)}"></span>${escapeHtml(cat.name)}</span>` : ''}
          ${t.refCode ? `<span class="ref-code-badge" title="編號 / 單號">${escapeHtml(t.refCode.startsWith('#') ? t.refCode : ('#' + t.refCode))}</span>` : ''}
          ${t.workMinutes ? (isZeroEst
            ? `<span class="other-min-badge" title="非專注預計耗時">${UI_ICONS.clock} ${formatDurationZh(t.workMinutes)}</span>`
            : `<span class="work-min-badge" title="自訂單顆專注時長">${UI_ICONS.stopwatch} ${t.workMinutes}分</span>`) : ''}
          ${repeatLabel ? `<span class="repeat-badge">${UI_ICONS.repeat} ${escapeHtml(repeatLabel)}</span>` : ''}
          ${t.notes ? `<span class="task-meta-item">${UI_ICONS.note} 有備註</span>` : ''}
        </div>
      </div>
      ${pomoText ? `<span class="pomo-count">${pomoText}</span>` : ''}
      <button type="button" class="copy-task-btn" data-copy-id="${t.id}" title="複製任務（預覽後按儲存才建立）">📋</button>
      ${!isZeroEst ? `<button type="button" class="play-task-btn" data-play-id="${t.id}" ${isPlayDisabled ? 'disabled' : ''} title="${playBtnTitle}">${playBtnIcon}</button>` : ''}
    </div>
  `;
}

function renderTaskList() {
  if (!queryResult) return;
  renderDateNav();

  const statsEl = document.getElementById('rangeStatsPill');
  const rc = queryResult.rangeCounts ? queryResult.rangeCounts[currentRange] : null;
  const taskPart = rc ? `任務 ${rc.completed}/${rc.total} ｜ ` : '';
  const estTotal = rc ? (rc.estimatedPomodoros || 0) : 0;
  const pomoPart = estTotal > 0
    ? `${UI_ICONS.tomato} ${queryResult.totalPomodorosInRange}/${estTotal}`
    : `${UI_ICONS.tomato} ${queryResult.totalPomodorosInRange}`;
  const actualFocusMin = queryResult.totalFocusMinutesInRange || 0;
  const actualBreakMin = queryResult.totalBreakMinutesInRange || 0;
  const estFocusMin = rc ? (rc.estimatedFocusMinutes || 0) : 0;
  const estOtherMin = rc ? (rc.estimatedOtherMinutes || 0) : 0;

  const isCycleMode = Boolean(pomoSettings && pomoSettings.statsTimeMode === 'cycle');
  const actualDisplayMin = isCycleMode ? (actualFocusMin + actualBreakMin) : actualFocusMin;
  let estBreakMin = 0;
  if (isCycleMode && estTotal > 0) {
    const shortBreak = (pomoSettings && Number(pomoSettings.shortBreakMinutes)) || 5;
    const longBreakEnabled = pomoSettings ? pomoSettings.longBreakEnabled !== false : true;
    const longBreak = (pomoSettings && Number(pomoSettings.longBreakMinutes)) || 15;
    const longInterval = Math.max(2, (pomoSettings && Number(pomoSettings.longBreakInterval)) || 4);
    const longBreakCount = longBreakEnabled ? Math.floor(estTotal / longInterval) : 0;
    estBreakMin = estTotal * shortBreak + longBreakCount * Math.max(0, longBreak - shortBreak);
  }
  const estDisplayMin = isCycleMode ? (estFocusMin + estBreakMin) : estFocusMin;

  const timePart = estDisplayMin > 0
    ? `(${formatDurationShortZh(actualDisplayMin)}/${formatDurationShortZh(estDisplayMin)})`
    : `(${formatDurationShortZh(actualDisplayMin)})`;

  const statSegments = [];
  if (rc) statSegments.push(`<span class="stats-seg">任務 ${rc.completed}/${rc.total}</span>`);
  statSegments.push(`<span class="stats-seg">${pomoPart} ${timePart}</span>`);
  if (estOtherMin > 0) statSegments.push(`<span class="stats-seg">${UI_ICONS.clock} ${formatDurationShortZh(estOtherMin)}</span>`);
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
          <span class="reminder-icon">📌</span>
          <span class="reminder-label">待安排提醒：</span>
          ${parts.join('<span class="reminder-sep">｜</span>')}
        </div>
      `;
    }
  }

  if (currentRange === 'yearly' && queryResult.monthSummaries.length === 12) {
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
  const visibleCount = tasks.length + (queryResult.overdueTasks || []).length;
  const applyFilterBtn = document.getElementById('btnApplyMobileFilters');
  if (applyFilterBtn) {
    applyFilterBtn.textContent = `查看結果（${visibleCount} 筆）`;
  }
  if (tasks.length === 0 && (queryResult.overdueTasks || []).length === 0) {
    html += `<div class="empty-state">目前這個區間沒有符合條件的任務。<br>可在上方直接新增任務，或切換其他日期／分類查看。</div>`;
  } else if (currentRange === 'weekly') {
    const weekUnassignedActive = tasks.filter((t) => t.scheduleType === 'week' && !t.isCompleted);
    const weekUnassignedDone = tasks.filter((t) => t.scheduleType === 'week' && t.isCompleted);
    const dayTasks = tasks.filter((t) => t.scheduleType === 'day');
    if (weekUnassignedActive.length > 0) {
      html += `<div class="group-header"><span>📌 本週待安排（尚未指定日期）</span><span>${weekUnassignedActive.length} 項</span></div>`;
      for (const t of weekUnassignedActive) html += renderTaskRowHtml(t, false);
    }
    const groups = new Map();
    for (const t of dayTasks) {
      const key = t.scheduledDate || '未排定日期';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    for (const [dateKey, list] of groups.entries()) {
      const label = dateKey === '未排定日期' ? dateKey : `${dateKey} (${weekdayZh(dateKey)})`;
      html += `<div class="group-header"><span>${label}</span><span>${list.length} 項</span></div>`;
      for (const t of list) html += renderTaskRowHtml(t, false);
    }
    if (weekUnassignedDone.length > 0) {
      html += `<div class="group-header"><span>已完成（未指定日期）</span><span>${weekUnassignedDone.length} 項</span></div>`;
      for (const t of weekUnassignedDone) html += renderTaskRowHtml(t, false);
    }
  } else if (currentRange === 'monthly') {
    const monthUnassignedActive = tasks.filter((t) => (t.scheduleType === 'month' || t.scheduleType === 'week') && !t.isCompleted);
    const monthUnassignedDone = tasks.filter((t) => (t.scheduleType === 'month' || t.scheduleType === 'week') && t.isCompleted);
    const dayTasks = tasks.filter((t) => t.scheduleType === 'day');
    if (monthUnassignedActive.length > 0) {
      html += `<div class="group-header"><span>📌 本月待安排（尚未指定日期）</span><span>${monthUnassignedActive.length} 項</span></div>`;
      for (const t of monthUnassignedActive) html += renderTaskRowHtml(t, t.scheduleType === 'week');
    }
    const groups = new Map();
    for (const t of dayTasks) {
      const key = t.scheduledDate || '未排定日期';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    for (const [dateKey, list] of groups.entries()) {
      const label = dateKey === '未排定日期' ? dateKey : `${dateKey} (${weekdayZh(dateKey)})`;
      html += `<div class="group-header"><span>${label}</span><span>${list.length} 項</span></div>`;
      for (const t of list) html += renderTaskRowHtml(t, false);
    }
    if (monthUnassignedDone.length > 0) {
      html += `<div class="group-header"><span>已完成（未指定日期）</span><span>${monthUnassignedDone.length} 項</span></div>`;
      for (const t of monthUnassignedDone) html += renderTaskRowHtml(t, t.scheduleType === 'week');
    }
  } else if (currentRange === 'yearly') {
    const yearUnassignedActive = tasks.filter((t) => t.scheduleType === 'year' && !t.isCompleted);
    const yearUnassignedDone = tasks.filter((t) => t.scheduleType === 'year' && t.isCompleted);
    const otherYearTasks = tasks.filter((t) => t.scheduleType !== 'year');
    if (yearUnassignedActive.length > 0) {
      html += `<div class="group-header"><span>📌 本年待安排</span><span>${yearUnassignedActive.length} 項</span></div>`;
      for (const t of yearUnassignedActive) html += renderTaskRowHtml(t, false);
    }
    if (otherYearTasks.length > 0) {
      html += `<div class="group-header"><span>年度已排期任務</span><span>${otherYearTasks.length} 項</span></div>`;
      for (const t of otherYearTasks) html += renderTaskRowHtml(t, true);
    }
    if (yearUnassignedDone.length > 0) {
      html += `<div class="group-header"><span>已完成（未指定日期）</span><span>${yearUnassignedDone.length} 項</span></div>`;
      for (const t of yearUnassignedDone) html += renderTaskRowHtml(t, false);
    }
  } else {
    for (const t of tasks) {
      html += renderTaskRowHtml(t, currentRange !== 'daily');
    }
  }

  const overdue = queryResult.overdueTasks || [];
  if (overdue.length > 0) {
    html += `
      <div class="group-header overdue" id="overdueToggleHeader" style="cursor:pointer;">
        <span>${overdueExpanded ? '▾' : '▸'} 逾期未完成 (${overdue.length})</span>
        <span>點擊展開/收合</span>
      </div>
    `;
    if (overdueExpanded) {
      for (const t of overdue) html += renderTaskRowHtml(t, true);
    }
  }

  container.innerHTML = html;

  container.querySelectorAll('.reminder-jump-btn[data-jump-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentRange = btn.dataset.jumpRange;
      syncRangeTabsUI();
      syncQuickAddDateDefault();
      refreshTasks();
    });
  });

  container.querySelectorAll('.month-card[data-jump-month]').forEach((card) => {
    card.addEventListener('click', () => {
      anchorDate = card.dataset.jumpMonth;
      currentRange = 'monthly';
      syncRangeTabsUI();
      refreshTasks();
    });
  });

  const overdueHeader = document.getElementById('overdueToggleHeader');
  if (overdueHeader) {
    overdueHeader.addEventListener('click', () => {
      overdueExpanded = !overdueExpanded;
      renderTaskList();
    });
  }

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
        await db.toggleTaskCompleted(id);
        await refreshTasks();
        if (selectedTaskId === id && drawerMode === 'edit') {
          const updated = findLoadedTask(id);
          if (updated) {
            document.getElementById('detailCompleted').checked = updated.isCompleted;
            renderDetailCompletedAt(updated);
          }
        }
      } catch (err) {
        showToast(String(err.message || err));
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
    row.addEventListener('click', () => {
      const suppressUntil = Number(row.dataset.suppressClickUntil || 0);
      if (Date.now() < suppressUntil) return;
      const id = Number(row.dataset.taskId);
      const drawerOpen = !document.getElementById('detailDrawer').classList.contains('hidden');
      if (drawerOpen && drawerMode === 'edit' && selectedTaskId === id) {
        closeDetailDrawer();
      } else {
        openDetailDrawer(id);
      }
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
        if (!srcId || !srcDate) return;

        isTaskDragging = true;
        row.classList.add('dragging');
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
          container.querySelectorAll('.task-item').forEach((el) => {
            el.classList.remove('drag-over-top', 'drag-over-bottom');
          });
        };

        const updateDropTarget = (clientY) => {
          clearIndicators();
          currentTargetRow = null;
          const sameDayRows = [...container.querySelectorAll('.task-item[data-draggable="true"]')]
            .filter((el) => (el.dataset.schedDate || null) === srcDate);

          for (const candidate of sameDayRows) {
            const rect = candidate.getBoundingClientRect();
            if (clientY >= rect.top - 6 && clientY <= rect.bottom + 6) {
              const candId = Number(candidate.dataset.taskId);
              if (candId === srcId) break;
              currentTargetRow = candidate;
              currentInsertBefore = (clientY - rect.top) < rect.height / 2;
              candidate.classList.add(currentInsertBefore ? 'drag-over-top' : 'drag-over-bottom');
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
          row.classList.remove('dragging');
          clearIndicators();
          document.body.classList.remove('is-dragging-task');
          row.dataset.suppressClickUntil = String(Date.now() + 380);

          if (!currentTargetRow) return;
          const targetId = Number(currentTargetRow.dataset.taskId);
          if (!targetId || targetId === srcId) return;

          const sameDayIds = [...container.querySelectorAll('.task-item[data-draggable="true"]')]
            .filter((el) => (el.dataset.schedDate || null) === srcDate)
            .map((el) => Number(el.dataset.taskId));

          const fromIdx = sameDayIds.indexOf(srcId);
          if (fromIdx === -1) return;
          sameDayIds.splice(fromIdx, 1);

          let toIdx = sameDayIds.indexOf(targetId);
          if (toIdx === -1) return;
          if (!currentInsertBefore) toIdx += 1;
          sameDayIds.splice(toIdx, 0, srcId);

          try {
            await db.reorderTasks(sameDayIds);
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
  return (queryResult.tasks || []).find((t) => t.id === id)
    || (queryResult.overdueTasks || []).find((t) => t.id === id)
    || null;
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
    inputEl.placeholder = isMobile ? '例如 60' : '未設定（例如 60）';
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
    const res = await db.listSessionsForTask(taskId);
    const sessions = res.sessions || [];
    const focusMins = res.focusMinutes || 0;
    const breakMins = res.breakMinutes || 0;
    const manualMins = res.manualMinutes || 0;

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

function applyDrawerModeUI(mode, task) {
  drawerMode = mode;
  const isCreate = mode === 'create';
  const isCopy = mode === 'copy';
  const isDraft = isCreate || isCopy;
  document.getElementById('drawerTitle').textContent = isCreate ? '新增任務' : (isCopy ? '複製任務' : '任務詳情');
  document.getElementById('btnSaveDetail').textContent = isCreate ? '新增任務' : (isCopy ? '儲存' : '儲存變更');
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

function openNewTaskDrawer() {
  selectedTaskId = null;
  applyDrawerModeUI('create', null);

  document.getElementById('detailTitle').value = '';
  document.getElementById('detailCompleted').checked = false;
  renderDetailCompletedAt(null);
  detailSchedule = { type: newTaskSchedule.type, date: newTaskSchedule.date };
  renderScheduleButton(document.getElementById('btnDetailSchedule'), detailSchedule);
  const singlePosCat = [...selectedCategoryFilters].filter((id) => id > 0);
  detailCatId = singlePosCat.length === 1 ? singlePosCat[0] : null;
  renderCategoryUI();
  document.getElementById('detailRefCode').value = '';
  document.getElementById('detailRepeatRule').value = 'none';
  document.getElementById('detailRepeatInterval').value = '2';
  syncRepeatIntervalVisibility();
  document.getElementById('detailEst').value = defaultEstInputStr();
  syncDetailEstWheelFromInput();
  document.getElementById('detailWorkMin').value = '';
  syncDetailWorkMinFieldUI();
  document.getElementById('manualLogForm').classList.add('hidden');
  document.getElementById('detailNotes').value = '';
  setDetailNotesReadonly(false);

  showDrawerOverlay();
  renderTaskList();
  renderDetailHashTagSuggestions();
  setTimeout(() => document.getElementById('detailTitle')?.focus(), 60);
}

function openCopyDraftDrawer(sourceTask, opts = {}) {
  if (!sourceTask) return;
  const keepAll = Boolean(opts.keepAll);
  selectedTaskId = null;
  applyDrawerModeUI('copy', null);

  document.getElementById('detailTitle').value = sourceTask.title;
  document.getElementById('detailCompleted').checked = false;
  renderDetailCompletedAt(null);
  detailSchedule = keepAll
    ? {
        type: sourceTask.scheduleType || (sourceTask.scheduledDate ? 'day' : 'none'),
        date: sourceTask.scheduledDate || null
      }
    : { type: 'none', date: null };
  renderScheduleButton(document.getElementById('btnDetailSchedule'), detailSchedule);
  detailCatId = sourceTask.categoryId || null;
  renderCategoryUI();
  document.getElementById('detailRefCode').value = sourceTask.refCode || '';
  document.getElementById('detailRepeatRule').value = keepAll ? (sourceTask.repeatRule || 'none') : 'none';
  document.getElementById('detailRepeatInterval').value = keepAll
    ? String(Math.max(1, Number(sourceTask.repeatInterval) || 2))
    : '2';
  syncRepeatIntervalVisibility();
  document.getElementById('detailEst').value = (sourceTask.estimatedPomodoros != null) ? String(sourceTask.estimatedPomodoros) : '';
  syncDetailEstWheelFromInput();
  document.getElementById('detailWorkMin').value = sourceTask.workMinutes ? String(sourceTask.workMinutes) : '';
  syncDetailWorkMinFieldUI();
  document.getElementById('manualLogForm').classList.add('hidden');
  document.getElementById('detailNotes').value = keepAll ? (sourceTask.notes || '') : '';
  setDetailNotesReadonly(false);

  showDrawerOverlay();
  renderTaskList();
  renderDetailHashTagSuggestions();
  document.getElementById('detailTitle').focus();
}

async function openDetailDrawer(taskId) {
  const task = findLoadedTask(taskId);
  if (!task) return;
  selectedTaskId = taskId;
  applyDrawerModeUI('edit', task);

  document.getElementById('detailTitle').value = task.title;
  document.getElementById('detailCompleted').checked = task.isCompleted;
  renderDetailCompletedAt(task);
  const stype = task.scheduleType || (task.scheduledDate ? 'day' : 'none');
  detailSchedule = { type: stype, date: task.scheduledDate || null };
  renderScheduleButton(document.getElementById('btnDetailSchedule'), detailSchedule);
  detailCatId = task.categoryId || null;
  renderCategoryUI();
  document.getElementById('detailRefCode').value = task.refCode || '';
  document.getElementById('detailRepeatRule').value = task.repeatRule || 'none';
  document.getElementById('detailRepeatInterval').value = String(Math.max(1, Number(task.repeatInterval) || 2));
  syncRepeatIntervalVisibility();
  document.getElementById('detailEst').value = (task.estimatedPomodoros != null) ? String(task.estimatedPomodoros) : '';
  syncDetailEstWheelFromInput();
  document.getElementById('detailWorkMin').value = task.workMinutes ? String(task.workMinutes) : '';
  syncDetailWorkMinFieldUI();
  document.getElementById('manualLogForm').classList.add('hidden');
  document.getElementById('manualLogMins').value = '';
  document.getElementById('detailCompletedPomos').textContent = String(task.completedPomodoros || 0);
  document.getElementById('detailNotes').value = task.notes || '';
  setDetailNotesReadonly(false);

  showDrawerOverlay();
  renderTaskList();
  renderDetailHashTagSuggestions();
  await loadDetailSessions(taskId);
}

function closeDetailDrawer() {
  selectedTaskId = null;
  drawerMode = 'edit';
  const drawer = document.getElementById('detailDrawer');
  const backdrop = document.getElementById('drawerBackdrop');
  drawer.style.transform = '';
  drawer.classList.remove('sheet-dragging');
  backdrop.style.opacity = '';
  drawer.classList.add('hidden');
  backdrop.classList.add('hidden');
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

// ---------- Category Manager Modal ----------
function renderCategoryManageList() {
  const listEl = document.getElementById('categoryManageList');
  const ordered = getOrderedCategoriesHierarchy(categories);
  const topRoots = ordered.filter((x) => !x.isChild).map((x) => x.cat);

  // Sync "Add new category" parent selector
  const newParentEl = document.getElementById('newCatParent');
  if (newParentEl) {
    const prevVal = newParentEl.value;
    newParentEl.innerHTML = `<option value="">設為大類</option>` + topRoots
      .map((r) => `<option value="${escapeHtml(r.syncId)}">歸屬：${escapeHtml(r.name)}</option>`)
      .join('');
    if (prevVal && topRoots.some((r) => r.syncId === prevVal)) {
      newParentEl.value = prevVal;
    }
  }

  if (!ordered.length) {
    listEl.innerHTML = `<div style="color:#646e82;font-size:12px;">尚無自訂分類</div>`;
    return;
  }

  let rootSeen = 0;
  const childSeenByParent = new Map();

  listEl.innerHTML = ordered.map(({ cat: c, isChild, hasChildren }) => {
    const origParent = c.parentSyncId || '';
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
        .filter((r) => r.id !== c.id)
        .map((r) => `<option value="${escapeHtml(r.syncId)}" ${origParent === r.syncId ? 'selected' : ''}>↳ ${escapeHtml(r.name)}</option>`)
        .join('');
      parentSelectHtml = `<select class="edit-cat-parent cat-parent-select" title="選擇上層大類">${opts}</select>`;
    }

    return `
      <div class="cat-manage-row${isChild ? ' is-child-row' : ''}" data-cat-id="${c.id}" data-orig-name="${escapeHtml(c.name)}" data-orig-color="${escapeHtml(c.color)}" data-orig-hidden="${c.isHidden ? '1' : '0'}" data-orig-parent="${escapeHtml(origParent)}">
        <button type="button" class="cat-move-up-btn" ${isFirstInGroup ? 'disabled' : ''} title="${isFirstInGroup ? '已為最前項' : '往上移動'}" aria-label="往上移動">↑</button>
        <label class="cat-hide-label" title="勾選後此分類的任務將隱藏不顯示於任務列表中">
          <input type="checkbox" class="edit-cat-hidden" ${c.isHidden ? 'checked' : ''}>隱藏
        </label>
        <input type="color" class="edit-cat-color" value="${escapeHtml(c.color)}">
        <input type="text" class="edit-cat-name" value="${escapeHtml(c.name)}">
        ${parentSelectHtml}
        <button type="button" class="del-cat-btn" title="刪除分類" aria-label="刪除分類">
          <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
        </button>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.cat-manage-row').forEach((row) => {
    const id = Number(row.dataset.catId);
    const upBtn = row.querySelector('.cat-move-up-btn');
    if (upBtn && !upBtn.disabled) {
      upBtn.addEventListener('click', async () => {
        try {
          const moved = await db.moveCategoryUp(id);
          if (moved) {
            await refreshCategories();
            renderCategoryManageList();
          }
        } catch (err) {
          showToast(String(err.message || err));
        }
      });
    }
    const parentSel = row.querySelector('.edit-cat-parent');
    if (parentSel && !parentSel.disabled) {
      parentSel.addEventListener('change', async () => {
        const name = row.querySelector('.edit-cat-name').value.trim();
        const color = row.querySelector('.edit-cat-color').value;
        const isHidden = row.querySelector('.edit-cat-hidden').checked;
        const nextParent = parentSel.value || null;
        if (!name) {
          showToast('分類名稱不可空白');
          renderCategoryManageList();
          return;
        }
        try {
          await db.updateCategory(id, name, color, isHidden, nextParent);
          await refreshCategories();
          await refreshTasks();
          renderCategoryManageList();
        } catch (err) {
          showToast(String(err.message || err));
          renderCategoryManageList();
        }
      });
    }

    row.querySelector('.del-cat-btn').addEventListener('click', async () => {
      try {
        await db.deleteCategory(id);
        selectedCategoryFilters.delete(id);
        await refreshCategories();
        await refreshTasks();
        renderCategoryManageList();
        showToast('已刪除分類（子分類已升格、原屬任務已歸回未分類）');
      } catch (err) {
        showToast(String(err.message || err));
      }
    });
  });
}

function openCategoryModal() {
  renderCategoryManageList();
  document.getElementById('categoryModal').classList.remove('hidden');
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
  document.querySelectorAll('#rangeTabs .range-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.range === currentRange);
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

async function renderMobileFilterTagChips() {
  const sec = document.getElementById('mobileFilterTagSection');
  const container = document.getElementById('mobileFilterTagChips');
  if (!sec || !container) return;
  try {
    const snap = await ensureStatsSnapshot(false);
    const recentTags = statsCharts.collectRecentHashTags(snap.tasks, 12, snap.categories);
    const combined = [];
    const seen = new Set();
    for (const k of selectedTagFilters) {
      seen.add(k);
      combined.push(selectedTagFilterDisplay.get(k) || k);
    }
    for (const tg of recentTags) {
      const k = tg.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        combined.push(tg);
      }
    }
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
        const display = btn.dataset.filterTag;
        const k = display.toLowerCase();
        if (selectedTagFilters.has(k)) {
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

function renderMobileActiveFilters() {
  const anyFilter = selectedCategoryFilters.size > 0 || selectedTagFilters.size > 0 || searchKeyword.trim() !== '' || statusFilter !== 'all';

  const dot = document.getElementById('mobileFilterTabDot');
  if (dot) dot.classList.toggle('hidden', !anyFilter);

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
      if (type === 'category') {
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
  syncMobileFilterControls();
  renderCategoryUI();
  refreshTasks();
}

function openMobileFilterDrawer() {
  const drawer = document.getElementById('mobileFilterDrawer');
  const backdrop = document.getElementById('mobileFilterBackdrop');
  const filterTabBtn = document.getElementById('btnMobileFilterTab');
  if (!drawer) return;
  syncMobileFilterControls();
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

  // Mobile 3-tab bottom navigation (Tasks / Filter bottom sheet / Timer) & running mini-bar
  const appShellEl = document.getElementById('appShell');
  const filterTabBtn = document.getElementById('btnMobileFilterTab');

  const setFiltersOpen = (open) => {
    if (open) openMobileFilterDrawer();
    else closeMobileFilterDrawer();
  };

  const setMobileTab = (tab) => {
    if (!appShellEl) return;
    const prevTab = appShellEl.dataset.mobileTab;
    appShellEl.dataset.mobileTab = tab;
    document.querySelectorAll('#mobileBottomNav .mobile-tab-btn[data-mobile-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mobileTab === tab);
    });
    if (tab === 'timer') {
      setFiltersOpen(false);
    } else if (tab === 'tasks' && prevTab === 'tasks' && isMobileFilterDrawerOpen()) {
      setFiltersOpen(false);
    }
  };

  document.querySelectorAll('#mobileBottomNav .mobile-tab-btn[data-mobile-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setMobileTab(btn.dataset.mobileTab));
  });

  filterTabBtn?.addEventListener('click', () => {
    const onTimer = appShellEl?.dataset.mobileTab === 'timer';
    if (onTimer) {
      setMobileTab('tasks');
      setFiltersOpen(true);
    } else {
      setFiltersOpen(!isMobileFilterDrawerOpen());
    }
  });

  document.getElementById('btnCloseFilterDrawer')?.addEventListener('click', closeMobileFilterDrawer);
  document.getElementById('mobileFilterBackdrop')?.addEventListener('click', closeMobileFilterDrawer);
  document.getElementById('btnApplyMobileFilters')?.addEventListener('click', closeMobileFilterDrawer);
  document.getElementById('btnResetMobileFilters')?.addEventListener('click', resetAllFilters);
  document.getElementById('btnMobileClearFilters')?.addEventListener('click', resetAllFilters);
  document.getElementById('btnManageCatsDrawer')?.addEventListener('click', () => {
    closeMobileFilterDrawer();
    openCategoryModal();
  });

  document.getElementById('mobileSearchInput')?.addEventListener('input', (e) => {
    searchKeyword = e.target.value;
    syncMobileFilterControls();
    renderMobileActiveFilters();
    refreshTasks();
  });

  document.getElementById('btnClearMobileSearch')?.addEventListener('click', () => {
    searchKeyword = '';
    syncMobileFilterControls();
    renderMobileActiveFilters();
    refreshTasks();
    document.getElementById('mobileSearchInput')?.focus();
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
  document.getElementById('btnPomoSettle').addEventListener('click', async () => {
    try {
      const mins = await timer.finishEarly();
      if (selectedTaskId !== null) await loadDetailSessions(selectedTaskId);
      showToast(`已結算並記錄專注 ${mins} 分鐘 ⏹`);
    } catch (err) {
      showToast(String(err.message || err));
    }
  });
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
      currentRange = btn.dataset.range;
      syncRangeTabsUI();
      syncQuickAddDateDefault();
      refreshTasks();
    });
  });

  // Date nav
  document.getElementById('btnDatePrev').addEventListener('click', () => shiftAnchor(-1));
  document.getElementById('btnDateNext').addEventListener('click', () => shiftAnchor(1));
  document.getElementById('btnDateToday').addEventListener('click', () => {
    currentRange = 'daily';
    anchorDate = todayStr();
    syncRangeTabsUI();
    syncQuickAddDateDefault();
    refreshTasks();
  });
  document.getElementById('btnDateJump').addEventListener('click', () => {
    const picker = document.getElementById('dateJumpPicker');
    if (typeof picker.showPicker === 'function') picker.showPicker();
    else {
      picker.focus();
      picker.click();
    }
  });
  document.getElementById('dateJumpPicker').addEventListener('change', (e) => {
    if (e.target.value) {
      anchorDate = e.target.value;
      syncQuickAddDateDefault();
      refreshTasks();
    }
  });

  // Click outside closes dropdowns & popover
  document.addEventListener('click', () => {
    closeAllCustomDropdowns();
    closeSchedulePopover();
  });
  document.getElementById('schedulePopover').addEventListener('click', (e) => e.stopPropagation());
  document.getElementById('popoverBackdrop').addEventListener('click', closeSchedulePopover);
  document.getElementById('drawerBackdrop').addEventListener('click', closeDetailDrawer);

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
    });
  });

  // Search & Status filter
  document.getElementById('searchInput').addEventListener('input', (e) => {
    searchKeyword = e.target.value;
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
  document.getElementById('btnCloseDrawer').addEventListener('click', closeDetailDrawer);
  document.getElementById('detailRepeatRule').addEventListener('change', syncRepeatIntervalVisibility);
  document.getElementById('detailEst').addEventListener('input', () => {
    syncDetailEstWheelFromInput();
    syncDetailWorkMinFieldUI();
  });
  wireDetailEstTouchPicker();
  document.getElementById('setLongBreakEnabled')?.addEventListener('change', syncLongBreakInputsDisabled);
  const getDefaultManualLogDate = (task) => {
    if (task && (task.scheduleType === 'daily' || !task.scheduleType) && /^\d{4}-\d{2}-\d{2}$/.test(task.scheduledDate || '')) {
      return task.scheduledDate;
    }
    if (task && task.isCompleted && task.completedAt) {
      const logical = statsCharts.logicalDateOfTimestamp(task.completedAt, pomoSettings ? pomoSettings.dayStartHour : 0);
      if (logical) return logical;
    }
    return todayStr();
  };

  document.getElementById('btnToggleManualLog').addEventListener('click', () => {
    const form = document.getElementById('manualLogForm');
    form.classList.toggle('hidden');
    if (!form.classList.contains('hidden')) {
      const task = tasks.find((t) => t.id === selectedTaskId) || null;
      const dateInput = document.getElementById('manualLogDate');
      if (dateInput) dateInput.value = getDefaultManualLogDate(task);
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
    try {
      await db.addManualSession(selectedTaskId, mins, logDate || null);
      document.getElementById('manualLogMins').value = '';
      document.getElementById('manualLogForm').classList.add('hidden');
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
      scheduleType: detailSchedule.type,
      scheduledDate: detailSchedule.date,
      estimatedPomodoros: (estVal !== null && !Number.isNaN(estVal) && estVal >= 0) ? estVal : null,
      repeatRule,
      repeatInterval,
      workMinutes,
      refCode: refCodeRaw || null
    };
  };

  document.getElementById('btnSaveAsNewTask').addEventListener('click', async () => {
    const formInput = collectDetailFormInput();
    if (!formInput.title) {
      showToast('任務名稱不可空白');
      return;
    }
    try {
      const created = await db.createTask(formInput);
      closeDetailDrawer();
      await refreshTasks();
      showToast(`已另存新任務「${created.title}」（${formatScheduleLabel(created.scheduleType, created.scheduledDate)}）`);
    } catch (err) {
      showToast(String(err.message || err));
    }
  });

  document.getElementById('btnSaveDetail').addEventListener('click', async () => {
    const formInput = collectDetailFormInput();
    if (!formInput.title) {
      showToast('任務名稱不可空白');
      return;
    }
    if (drawerMode === 'copy' || drawerMode === 'create') {
      const isCreate = drawerMode === 'create';
      try {
        const created = await db.createTask(formInput);
        closeDetailDrawer();
        await refreshTasks();
        const prefix = isCreate ? '已新增任務' : '已建立複製任務';
        showToast(`${prefix}「${created.title}」（${formatScheduleLabel(created.scheduleType, created.scheduledDate)}）`);
      } catch (err) {
        showToast(String(err.message || err));
      }
      return;
    }

    if (selectedTaskId === null) return;
    const origTask = findLoadedTask(selectedTaskId);
    const prevSnapshot = origTask ? {
      id: origTask.id,
      title: origTask.title,
      notes: origTask.notes || '',
      categoryId: origTask.categoryId || null,
      scheduleType: origTask.scheduleType || (origTask.scheduledDate ? 'day' : 'none'),
      scheduledDate: origTask.scheduledDate || null,
      estimatedPomodoros: origTask.estimatedPomodoros ?? null,
      isCompleted: Boolean(origTask.isCompleted),
      repeatRule: origTask.repeatRule || 'none',
      repeatInterval: Math.max(1, Number(origTask.repeatInterval) || 1),
      workMinutes: origTask.workMinutes || null,
      refCode: origTask.refCode || null
    } : null;

    try {
      const updated = await db.updateTask({
        id: selectedTaskId,
        ...formInput,
        isCompleted: document.getElementById('detailCompleted').checked
      });
      await timer.syncActiveTaskAfterEdit(updated);
      closeDetailDrawer();
      await refreshTasks();

      if (prevSnapshot) {
        showToast('已儲存任務變更', {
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
        showToast('已儲存任務變更', { duration: 5000 });
      }
    } catch (err) {
      showToast(String(err.message || err));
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
    setDetailNotesReadonly(next);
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

  document.getElementById('detailCompleted')?.addEventListener('change', (e) => {
    const cb = e.target;
    if (drawerMode !== 'edit' || selectedTaskId === null) return;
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

  let deleteConfirmPending = false;
  const delBtn = document.getElementById('btnDeleteTask');
  delBtn.addEventListener('click', async () => {
    if (selectedTaskId === null) return;
    if (!deleteConfirmPending) {
      deleteConfirmPending = true;
      delBtn.textContent = '確定刪除？';
      setTimeout(() => {
        deleteConfirmPending = false;
        delBtn.textContent = '🗑 刪除';
      }, 3000);
      return;
    }
    deleteConfirmPending = false;
    delBtn.textContent = '🗑 刪除';
    const delId = selectedTaskId;
    try {
      await db.deleteTask(delId);
      await timer.handleTaskDeleted(delId);
      closeDetailDrawer();
      await refreshTasks();
      showToast('已刪除任務');
    } catch (err) {
      showToast(String(err.message || err));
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

  // Category manager
  document.getElementById('btnAddCategory').addEventListener('click', async () => {
    const nameEl = document.getElementById('newCatName');
    const color = document.getElementById('newCatColor').value;
    const parentSyncId = document.getElementById('newCatParent')?.value || null;
    const name = nameEl.value.trim();
    if (!name) return;
    try {
      await db.createCategory(name, color, parentSyncId);
      nameEl.value = '';
      await refreshCategories();
      renderCategoryManageList();
      showToast('已新增分類');
    } catch (err) {
      showToast(String(err.message || err));
    }
  });

  document.getElementById('btnFinishCategories').addEventListener('click', async () => {
    const rows = document.querySelectorAll('#categoryManageList .cat-manage-row');
    let updatedCount = 0;
    for (const row of rows) {
      const id = Number(row.dataset.catId);
      const origName = row.dataset.origName || '';
      const origColor = (row.dataset.origColor || '').toLowerCase();
      const origHidden = row.dataset.origHidden === '1';
      const origParent = row.dataset.origParent || '';
      const name = row.querySelector('.edit-cat-name').value.trim();
      const color = row.querySelector('.edit-cat-color').value.toLowerCase();
      const isHidden = row.querySelector('.edit-cat-hidden').checked;
      const parentSelect = row.querySelector('.edit-cat-parent');
      const parentSyncId = parentSelect && !parentSelect.disabled ? (parentSelect.value || '') : origParent;
      if (!name) {
        showToast('分類名稱不可空白');
        return;
      }
      if (name !== origName || color !== origColor || isHidden !== origHidden || parentSyncId !== origParent) {
        try {
          await db.updateCategory(id, name, color, isHidden, parentSyncId || null);
          updatedCount += 1;
          if (isHidden) selectedCategoryFilters.delete(id);
        } catch (err) {
          showToast(String(err.message || err));
          return;
        }
      }
    }
    await refreshCategories();
    await refreshTasks();
    document.getElementById('categoryModal').classList.add('hidden');
    if (updatedCount > 0) showToast(`已自動儲存 ${updatedCount} 項分類變更`);
  });

  // Export CSV / JSON
  const dateSuffix = () => db.formatYmd(new Date()).replace(/-/g, '');

  document.getElementById('btnExportCsv').addEventListener('click', async () => {
    try {
      const csv = await db.buildCsvExport();
      const fname = `pomodoro-tasks-web_${dateSuffix()}.csv`;
      downloadBlob(csv, fname, 'text/csv;charset=utf-8');
      document.getElementById('exportModal').classList.add('hidden');
      showToast('已匯出 CSV：' + fname);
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
      document.getElementById('exportModal').classList.add('hidden');
      const modeLabel = pendingImportMode === 'overwrite' ? '覆蓋還原' : '合併匯入';
      showToast(`${modeLabel}完成：新增 ${res.categoriesAdded} 分類、${res.tasksAdded} 任務、${res.sessionsAdded} 筆紀錄`, { duration: 4500 });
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

  // Task list horizontal swipe to navigate prev/next day (or week/month/year)
  const taskScrollEl = document.getElementById('taskListContainer');
  if (taskScrollEl) {
    let swipeStartX = 0;
    let swipeStartY = 0;
    let swipeStartTime = 0;
    let swipeValid = false;

    taskScrollEl.addEventListener('touchstart', (e) => {
      swipeValid = false;
      if (isTaskDragging || !e.touches || e.touches.length !== 1) return;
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
  if (detailDrawerEl && drawerBackdropEl) {
    const drawerBodyEl = detailDrawerEl.querySelector('.drawer-body');
    let sheetStartY = 0;
    let sheetStartX = 0;
    let sheetStartTime = 0;
    let sheetLastY = 0;
    let sheetCandidate = false;
    let sheetDragging = false;
    let sheetFromHeader = false;

    detailDrawerEl.addEventListener('touchstart', (e) => {
      sheetCandidate = false;
      sheetDragging = false;
      if (window.innerWidth > 900 || detailDrawerEl.classList.contains('hidden')) return;
      if (!e.touches || e.touches.length !== 1) return;
      if (e.target.closest('button, input, textarea, select')) return;

      const t = e.touches[0];
      sheetFromHeader = Boolean(e.target.closest('#drawerHandleBar, #drawerHeader'));
      const atTop = !drawerBodyEl || drawerBodyEl.scrollTop <= 0;
      if (!sheetFromHeader && !atTop) return;

      sheetStartY = t.clientY;
      sheetStartX = t.clientX;
      sheetLastY = t.clientY;
      sheetStartTime = Date.now();
      sheetCandidate = true;
    }, { passive: true });

    detailDrawerEl.addEventListener('touchmove', (e) => {
      if (!sheetCandidate || !e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dy = t.clientY - sheetStartY;
      const dx = t.clientX - sheetStartX;

      if (!sheetDragging) {
        if (dy < 0 || (!sheetFromHeader && drawerBodyEl && drawerBodyEl.scrollTop > 0)) {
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
    }, { passive: false });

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
        detailDrawerEl.style.transform = 'translateY(100%)';
        drawerBackdropEl.style.opacity = '0';
        setTimeout(() => {
          closeDetailDrawer();
        }, 190);
      } else {
        detailDrawerEl.style.transform = '';
        drawerBackdropEl.style.opacity = '';
      }
    };

    detailDrawerEl.addEventListener('touchend', finishSheetDrag, { passive: true });
    detailDrawerEl.addEventListener('touchcancel', finishSheetDrag, { passive: true });
  }

  // Phase 5.1: Stats Charts & `#Tag` Suggestions events
  wireStatsEvents();

  // Escape closes modals / popover / drawer
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeSchedulePopover();
      closeAllCustomDropdowns();
      pendingClearCompletedAction = null;
      document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden'));
      closeMobileFilterDrawer();
      closeDetailDrawer();
    }
  });
}

// ---------- Phase 5.1 & 5.2: Pure Native SVG Statistics Charts & `#Tag` Suggestions ----------
const statsState = {
  activeSection: 'overview', // overview | custom
  range: 'weekly', // daily | weekly | monthly | yearly | all
  anchorDate: null,
  donutMetric: 'focus', // focus | completed | total
  trendMetric: 'focus', // focus | completed
  catViewMode: 'group', // group (top-level parent) | flat (all hierarchy items)
  includeUncat: true, // whether uncategorized tasks/sessions are included in stats
  drillParentSyncId: null, // when set in 'group' mode, drill down into this parent's children
  mobileTab: 'category', // category | tag | trend
  activeCatSlice: -1,
  activeTagSlice: -1,
  activeTrendIdx: -1,
  snapshot: null,
  computed: null
};

const savedCustomFilter = statsCharts.loadCustomStatsFilterState();
const customStatsState = {
  categoryKeys: savedCustomFilter.categoryKeys,
  tags: savedCustomFilter.tags,
  tagMode: savedCustomFilter.tagMode, // 'or' | 'and' | 'cmb'
  tagGroups: savedCustomFilter.tagGroups || [],
  activeCmbGroupId: (savedCustomFilter.tagGroups && savedCustomFilter.tagGroups[0]?.id) || null,
  presets: statsCharts.loadCustomStatsPresets(),
  activePresetId: null,
  filterExpanded: true,
  catBlockExpanded: true,
  tagBlockExpanded: true,
  donutMetric: 'focus', // focus | completed | total
  mobileDonutTab: 'category', // category | tag
  trendView: 'total', // total | multi
  trendDim: 'category', // category | tag (for multi-line)
  trendMetric: 'focus', // focus | completed
  activeCatSlice: -1,
  activeTagSlice: -1,
  activeTrendIdx: -1,
  computed: null
};

async function ensureStatsSnapshot(forceReload = false) {
  if (!statsState.snapshot || forceReload) {
    statsState.snapshot = await db.getStatsSnapshot();
  }
  return statsState.snapshot;
}

async function renderDetailHashTagSuggestions() {
  const container = document.getElementById('detailHashTagSuggestions');
  const input = document.getElementById('detailRefCode');
  if (!container || !input) return;

  try {
    const snap = await ensureStatsSnapshot(false);
    const recentTags = statsCharts.collectRecentHashTags(snap.tasks, 8, snap.categories);
    if (!recentTags.length) {
      container.classList.add('hidden');
      container.innerHTML = '';
      return;
    }

    const currentTagsLower = new Set(
      statsCharts.extractHashTags(input.value).map((t) => t.toLowerCase())
    );
    container.innerHTML = recentTags
      .map((tag) => {
        const isActive = currentTagsLower.has(tag.toLowerCase());
        return `<button type="button" class="ref-tag-chip${isActive ? ' active' : ''}" data-suggest-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`;
      })
      .join('');
    container.classList.remove('hidden');
  } catch (_) {
    container.classList.add('hidden');
  }
}

function toggleHashTagInRefInput(tag) {
  const input = document.getElementById('detailRefCode');
  if (!input || !tag) return;
  const currentVal = input.value || '';
  const existing = statsCharts.extractHashTags(currentVal);
  const lowerTarget = tag.toLowerCase();
  const hasTag = existing.some((t) => t.toLowerCase() === lowerTarget);

  if (hasTag) {
    // Remove matching `#tag` token cleanly
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[\\s,，、;；])#${escaped}(?=$|[\\s,，、;；#])`, 'gi');
    const next = currentVal.replace(re, '$1').replace(/\s{2,}/g, ' ').trim();
    input.value = next;
  } else {
    const trimmed = currentVal.trim();
    const candidate = trimmed ? `${trimmed} #${tag}` : `#${tag}`;
    if (candidate.length <= 64) {
      input.value = candidate;
    } else {
      showToast('編號／標籤欄位最多 64 字元');
      return;
    }
  }
  renderDetailHashTagSuggestions();
}

async function refreshStatsViews() {
  try {
    const snap = await ensureStatsSnapshot(true);
    renderMobileStatsOverview(snap);
    const modal = document.getElementById('statsModal');
    if (modal && !modal.classList.contains('hidden')) {
      renderStatsModalContent();
    }
  } catch (err) {
    console.error('Stats refresh failed:', err);
  }
}

function renderMobileStatsOverview(snap) {
  const card = document.getElementById('mobileStatsOverviewCard');
  if (!card || !snap) return;

  const dayStartHour = pomoSettings ? pomoSettings.dayStartHour : 0;
  const data = statsCharts.computeStatsData({
    categories: snap.categories,
    tasks: snap.tasks,
    sessions: snap.sessions,
    range: currentRange,
    anchorDate: anchorDate || todayStr(),
    dayStartHour
  });

  const rangeTitles = {
    daily: '當日概覽',
    weekly: '本週概覽',
    monthly: '本月概覽',
    yearly: '年度概覽',
    all: '全部概覽'
  };
  const title = rangeTitles[currentRange] || '統計概覽';
  const catFocus = data.categoryCharts.focus;
  const barHtml = statsCharts.renderMiniStackedBarHTML(catFocus.items, catFocus.total);

  const focusValText = statsCharts.formatMinutesShort(data.kpi.totalFocusMinutes);
  const pomoValText = `${data.kpi.totalPomodoros}顆`;
  const taskValText = `${data.kpi.completedTasks}/${data.kpi.totalTasks}`;
  const isWideNums = focusValText.length >= 7 || pomoValText.length >= 7 || taskValText.length >= 7;

  card.innerHTML = `
    <div class="mobile-stats-head">
      <span>${escapeHtml(title)}</span>
      <span class="mobile-stats-period">${escapeHtml(data.window.shortLabel)}</span>
    </div>
    <div class="mobile-stats-nums${isWideNums ? ' wide-nums' : ''}">
      <div class="mobile-stats-num-item">
        <span class="mobile-stats-num-val">${escapeHtml(focusValText)}</span>
        <span class="mobile-stats-num-lbl">投入時間</span>
      </div>
      <div class="mobile-stats-num-item">
        <span class="mobile-stats-num-val">${escapeHtml(pomoValText)}</span>
        <span class="mobile-stats-num-lbl">完成番茄</span>
      </div>
      <div class="mobile-stats-num-item">
        <span class="mobile-stats-num-val">${escapeHtml(taskValText)}</span>
        <span class="mobile-stats-num-lbl">任務完成</span>
      </div>
    </div>
    ${barHtml}
    <div class="mobile-stats-actions">
      <button type="button" class="btn mobile-stats-detail-btn" id="btnMobileOpenStats">
        <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
        <span>詳細圖表</span>
      </button>
      <button type="button" class="btn mobile-stats-detail-btn mobile-stats-custom-btn" id="btnMobileOpenCustomStats">
        <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
        <span>自訂分析</span>
      </button>
    </div>
  `;
}

async function openStatsModal(initialSection = 'overview') {
  statsState.activeSection = initialSection === 'custom' ? 'custom' : 'overview';
  statsState.range = currentRange || 'weekly';
  statsState.anchorDate = anchorDate || todayStr();
  statsState.drillParentSyncId = null;
  statsState.activeCatSlice = -1;
  statsState.activeTagSlice = -1;
  statsState.activeTrendIdx = -1;
  customStatsState.activeCatSlice = -1;
  customStatsState.activeTagSlice = -1;
  customStatsState.activeTrendIdx = -1;
  // On mobile, auto-collapse filter panel if user already has filters selected so charts are immediately visible
  const isMobile = window.matchMedia('(max-width: 900px)').matches;
  const hasSavedFilters = customStatsState.categoryKeys.length > 0 || getEffectiveCustomTagCount() > 0;
  customStatsState.filterExpanded = !(isMobile && hasSavedFilters);

  await ensureStatsSnapshot(true);
  renderStatsModalContent();

  const modal = document.getElementById('statsModal');
  const card = document.getElementById('statsModalCard');
  if (card) {
    card.style.transform = '';
    card.classList.remove('sheet-dragging');
  }
  if (modal) {
    modal.style.opacity = '';
    modal.classList.remove('hidden');
  }
}

function closeStatsModal() {
  const modal = document.getElementById('statsModal');
  const card = document.getElementById('statsModalCard');
  if (card) {
    card.style.transform = '';
    card.classList.remove('sheet-dragging');
  }
  if (modal) {
    modal.style.opacity = '';
    modal.classList.add('hidden');
  }
}

function renderStatsModalContent() {
  const snap = statsState.snapshot;
  if (!snap) return;

  // Sync main section tabs (總覽 | 自訂分析)
  const isCustom = statsState.activeSection === 'custom';
  document.querySelectorAll('#statsMainTabs [data-stats-section]').forEach((btn) => {
    const active = btn.dataset.statsSection === statsState.activeSection;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.getElementById('statsOverviewSection')?.classList.toggle('hidden', isCustom);
  document.getElementById('statsCustomSection')?.classList.toggle('hidden', !isCustom);

  // Sync shared range buttons
  document.querySelectorAll('#statsRangeTabs [data-stats-range]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.statsRange === statsState.range);
  });

  // Sync shared date nav
  const win = statsCharts.getRangeWindow(statsState.range, statsState.anchorDate || todayStr());
  const dateNav = document.getElementById('statsDateNav');
  const dateLabel = document.getElementById('statsDateLabel');
  if (dateNav && dateLabel) {
    dateNav.classList.toggle('hidden', statsState.range === 'all');
    dateLabel.textContent = win.label;
  }

  if (isCustom) {
    renderCustomStatsSection();
    return;
  }

  const dayStartHour = pomoSettings ? pomoSettings.dayStartHour : 0;
  const data = statsCharts.computeStatsData({
    categories: snap.categories,
    tasks: snap.tasks,
    sessions: snap.sessions,
    range: statsState.range,
    anchorDate: statsState.anchorDate || todayStr(),
    dayStartHour,
    includeUncat: statsState.includeUncat
  });
  statsState.computed = data;

  const uncatCb = document.getElementById('statsIncludeUncat');
  if (uncatCb) uncatCb.checked = statsState.includeUncat;

  // Sync mobile active tab attribute
  const bodyEl = document.getElementById('statsModalBody');
  if (bodyEl) {
    bodyEl.dataset.activeTab = statsState.mobileTab;
  }

  // Sync mobile 3-tab buttons
  document.querySelectorAll('#statsMobileTabs [data-stats-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.statsTab === statsState.mobileTab);
  });

  // Sync donut metric pills
  document.querySelectorAll('#statsDonutMetricPills [data-donut-metric]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.donutMetric === statsState.donutMetric);
  });

  // Sync trend metric pills
  document.querySelectorAll('#statsTrendMetricPills [data-trend-metric]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.trendMetric === statsState.trendMetric);
  });

  // Render KPI Strip
  const kpiGrid = document.getElementById('statsKpiGrid');
  if (kpiGrid) {
    const manualHint = data.kpi.manualMinutes > 0
      ? `含補記 ${statsCharts.formatMinutesShort(data.kpi.manualMinutes)}`
      : '專注計時累計';
    kpiGrid.innerHTML = `
      <div class="stats-kpi-box">
        <span class="stats-kpi-label">總投入時間</span>
        <span class="stats-kpi-val">${escapeHtml(statsCharts.formatMinutesShort(data.kpi.totalFocusMinutes))}</span>
        <span class="stats-kpi-sub">${escapeHtml(manualHint)}</span>
      </div>
      <div class="stats-kpi-box">
        <span class="stats-kpi-label">完成番茄數</span>
        <span class="stats-kpi-val">${data.kpi.totalPomodoros} <span style="font-size:13px;font-weight:500;">顆</span></span>
        <span class="stats-kpi-sub">完整專注階段</span>
      </div>
      <div class="stats-kpi-box">
        <span class="stats-kpi-label">任務完成率</span>
        <span class="stats-kpi-val">${data.kpi.completionRate}%</span>
        <span class="stats-kpi-sub">已完成 ${data.kpi.completedTasks} / 全部 ${data.kpi.totalTasks}</span>
      </div>
    `;
  }

  renderStatsDonuts();
  renderStatsTrend();
}

function renderStatsDonuts() {
  const data = statsState.computed;
  if (!data) return;

  const metric = statsState.donutMetric;

  // Toggle "大分類 | 全部細項" switcher only when user has 2-level categories
  const modePillsEl = document.getElementById('statsCatViewModePills');
  if (modePillsEl) {
    modePillsEl.classList.toggle('hidden', !data.hasHierarchy);
    modePillsEl.querySelectorAll('[data-cat-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.catMode === statsState.catViewMode);
    });
  }

  // Validate drill-down target
  if (
    !data.hasHierarchy ||
    statsState.catViewMode !== 'group' ||
    (statsState.drillParentSyncId && !data.categoryDrillCharts[statsState.drillParentSyncId])
  ) {
    statsState.drillParentSyncId = null;
  }

  const drillBarEl = document.getElementById('statsCatDrillBar');
  let catData = { items: [], total: 0 };
  let catEmptyText = metric === 'focus' ? '此區間尚無時間紀錄' : '此區間尚無任務紀錄';

  if (statsState.drillParentSyncId) {
    const drillInfo = data.categoryDrillCharts[statsState.drillParentSyncId];
    catData = drillInfo[metric] || { items: [], total: 0 };
    catEmptyText = `「${drillInfo.parentName}」於此區間尚無紀錄`;
    if (drillBarEl) {
      drillBarEl.innerHTML = `
        <button type="button" class="stats-drill-back" id="btnStatsDrillBack">← 全部大類</button>
        <span class="stats-drill-sep">/</span>
        <span class="stats-drill-current">
          <span class="color-dot" style="background:${escapeHtml(drillInfo.parentColor)}"></span>
          ${escapeHtml(drillInfo.parentName)} 細項
        </span>
      `;
      drillBarEl.classList.remove('hidden');
    }
  } else {
    if (drillBarEl) {
      drillBarEl.classList.add('hidden');
      drillBarEl.innerHTML = '';
    }
    const source = (data.hasHierarchy && statsState.catViewMode === 'flat')
      ? data.categoryFlatCharts
      : data.categoryCharts;
    catData = source[metric] || { items: [], total: 0 };
  }

  const tagData = data.tagCharts[metric] || { items: [], total: 0 };

  const catMount = document.getElementById('statsCatChartMount');
  if (catMount) {
    catMount.innerHTML = statsCharts.renderDonutChartHTML({
      chartKey: 'category',
      items: catData.items,
      total: catData.total,
      metric,
      activeIndex: statsState.activeCatSlice,
      emptyText: catEmptyText,
      showDrillSlot: Boolean(data.hasHierarchy && statsState.catViewMode === 'group' && !statsState.drillParentSyncId)
    });
  }

  const tagMount = document.getElementById('statsTagChartMount');
  if (tagMount) {
    tagMount.innerHTML = statsCharts.renderDonutChartHTML({
      chartKey: 'tag',
      items: tagData.items,
      total: tagData.total,
      metric,
      activeIndex: statsState.activeTagSlice,
      emptyText: '此區間尚無 #標籤 資料',
      emptyHint: '在任務詳情「編號 / 標籤」欄位輸入 #開頭標籤（如 #緊急 #專案A）即可自動統計',
      footnote: data.tagCharts.hasMultiTag ? '註：單一任務含多個 #標籤 時，各標籤皆各別計入完整數值' : ''
    });
  }
}

function renderStatsTrend() {
  const data = statsState.computed;
  if (!data) return;

  const subEl = document.getElementById('statsTrendSubtitle');
  if (subEl) {
    subEl.textContent = data.trend.subtitle || '';
  }

  const mount = document.getElementById('statsTrendChartMount');
  if (mount) {
    mount.innerHTML = statsCharts.renderTrendLineHTML({
      points: data.trend.points,
      metric: statsState.trendMetric,
      activeIndex: statsState.activeTrendIdx
    });
  }
}

// ---------- v2.2.0: Custom Cross-Category & `#Tag` Analysis UI ----------
function ensureActiveCmbGroup() {
  if (!Array.isArray(customStatsState.tagGroups)) customStatsState.tagGroups = [];
  if (customStatsState.tagGroups.length === 0) {
    const id = `grp_${Date.now()}`;
    customStatsState.tagGroups = [{ id, name: '', logic: 'or', tags: [] }];
    customStatsState.activeCmbGroupId = id;
    return customStatsState.tagGroups[0];
  }
  let grp = customStatsState.tagGroups.find((g) => g.id === customStatsState.activeCmbGroupId);
  if (!grp) {
    grp = customStatsState.tagGroups[0];
    customStatsState.activeCmbGroupId = grp.id;
  }
  return grp;
}

function getEffectiveCustomTagCount() {
  if (customStatsState.tagMode === 'cmb') {
    const distinct = new Set();
    for (const g of customStatsState.tagGroups || []) {
      for (const tg of g.tags || []) distinct.add(tg.toLowerCase());
    }
    return distinct.size;
  }
  return customStatsState.tags.length;
}

function persistCustomFilterState() {
  statsCharts.saveCustomStatsFilterState({
    categoryKeys: customStatsState.categoryKeys,
    tags: customStatsState.tags,
    tagMode: customStatsState.tagMode,
    tagGroups: customStatsState.tagGroups
  });
}

function renderCustomStatsSection() {
  const snap = statsState.snapshot;
  if (!snap) return;

  const dayStartHour = pomoSettings ? pomoSettings.dayStartHour : 0;
  const data = statsCharts.computeCustomStatsData({
    categories: snap.categories,
    tasks: snap.tasks,
    sessions: snap.sessions,
    range: statsState.range,
    anchorDate: statsState.anchorDate || todayStr(),
    dayStartHour,
    selectedCategoryKeys: customStatsState.categoryKeys,
    selectedTags: customStatsState.tags,
    tagMode: customStatsState.tagMode,
    tagGroups: customStatsState.tagGroups
  });
  customStatsState.computed = data;

  // Smart default for multi-line trend dimension:
  const hasTagSelection = getEffectiveCustomTagCount() > 0;
  if (customStatsState.categoryKeys.length === 0 && hasTagSelection && (customStatsState.tagMode === 'or' || customStatsState.tagMode === 'cmb')) {
    if (data.trend.byTag.series.length > 0 && data.trend.byCategory.series.length <= 1) {
      customStatsState.trendDim = 'tag';
    }
  }

  renderCustomStatsPresets();
  renderCustomStatsFilterPanel(snap, data);
  renderCustomStatsResults(data);
}

function renderCustomStatsPresets() {
  const container = document.getElementById('customPresetChips');
  if (!container) return;
  const presets = customStatsState.presets || [];
  if (!presets.length) {
    container.innerHTML = `<span class="custom-preset-empty">尚無已儲存條件</span>`;
    return;
  }
  container.innerHTML = presets.map((p) => {
    const isActive = customStatsState.activePresetId === p.id;
    return `
      <span class="custom-preset-chip${isActive ? ' active' : ''}" data-preset-id="${escapeHtml(p.id)}">
        <button type="button" class="custom-preset-apply" data-apply-preset="${escapeHtml(p.id)}" title="套用「${escapeHtml(p.name)}」">${escapeHtml(p.name)}</button>
        <button type="button" class="custom-preset-del" data-del-preset="${escapeHtml(p.id)}" aria-label="刪除條件 ${escapeHtml(p.name)}" title="刪除條件">×</button>
      </span>
    `;
  }).join('');
}

function renderCustomStatsFilterPanel(snap, data) {
  const card = document.getElementById('customFilterCard');
  const body = document.getElementById('customFilterBody');
  const toggleBtn = document.getElementById('btnToggleCustomFilter');
  const summaryEl = document.getElementById('customFilterSummary');
  const clearBtn = document.getElementById('btnClearCustomFilter');

  if (card) card.classList.toggle('collapsed', !customStatsState.filterExpanded);
  if (body) body.classList.toggle('hidden', !customStatsState.filterExpanded);
  if (toggleBtn) toggleBtn.setAttribute('aria-expanded', customStatsState.filterExpanded ? 'true' : 'false');

  // Sub-block collapse states
  const catBlock = document.getElementById('customCatFilterBlock');
  const catTreeMount = document.getElementById('customCatTreeMount');
  const catSubBtn = document.getElementById('btnToggleCustomCatBlock');
  if (catBlock) catBlock.classList.toggle('sub-collapsed', !customStatsState.catBlockExpanded);
  if (catTreeMount) catTreeMount.classList.toggle('hidden', !customStatsState.catBlockExpanded);
  if (catSubBtn) catSubBtn.setAttribute('aria-expanded', customStatsState.catBlockExpanded ? 'true' : 'false');

  const tagBlock = document.getElementById('customTagFilterBlock');
  const tagBody = document.getElementById('customTagBlockBody');
  const tagSubBtn = document.getElementById('btnToggleCustomTagBlock');
  if (tagBlock) tagBlock.classList.toggle('sub-collapsed', !customStatsState.tagBlockExpanded);
  if (tagBody) tagBody.classList.toggle('hidden', !customStatsState.tagBlockExpanded);
  if (tagSubBtn) tagSubBtn.setAttribute('aria-expanded', customStatsState.tagBlockExpanded ? 'true' : 'false');

  const catCount = customStatsState.categoryKeys.length;
  const tagCount = getEffectiveCustomTagCount();
  const modeLabel = customStatsState.tagMode.toUpperCase();
  if (summaryEl) {
    const parts = [];
    if (catCount > 0) parts.push(`${catCount}個分類`);
    if (tagCount > 0) parts.push(`${tagCount}個標籤(${modeLabel})`);
    summaryEl.textContent = parts.length ? parts.join(', ') : '未選';
  }
  if (clearBtn) {
    const hasGroups = customStatsState.tagMode === 'cmb' && (customStatsState.tagGroups || []).some((g) => g.tags.length > 0);
    clearBtn.classList.toggle('hidden', catCount === 0 && tagCount === 0 && !hasGroups);
  }

  // Render 2-level category checkbox tree
  if (catTreeMount) {
    const tree = statsCharts.buildCustomCategoryTree(snap.categories, snap.tasks, customStatsState.categoryKeys);
    const selectedSet = new Set(customStatsState.categoryKeys);

    catTreeMount.innerHTML = tree.map((group) => {
      if (!group.hasChildren) {
        const checked = selectedSet.has(group.key);
        return `
          <label class="custom-cat-leaf-chip${checked ? ' checked' : ''}">
            <input type="checkbox" data-custom-cat-key="${escapeHtml(group.key)}" ${checked ? 'checked' : ''}>
            <span class="color-dot" style="background:${escapeHtml(group.color)}"></span>
            <span class="custom-cat-name">${escapeHtml(group.name)}</span>
          </label>
        `;
      }
      const childKeys = group.children.map((ch) => ch.key);
      const allGroupKeys = Array.from(new Set([...childKeys, group.key]));
      const checkedCount = childKeys.filter((k) => selectedSet.has(k)).length;
      const allChecked = childKeys.length > 0 && checkedCount === childKeys.length;
      const someChecked = checkedCount > 0 && !allChecked;

      return `
        <div class="custom-cat-group" data-parent-group="${escapeHtml(group.key)}">
          <label class="custom-cat-parent-row${allChecked ? ' checked' : ''}">
            <input type="checkbox" data-custom-cat-parent="${escapeHtml(group.key)}" data-group-keys="${escapeHtml(JSON.stringify(allGroupKeys))}" ${allChecked ? 'checked' : ''} data-indeterminate="${someChecked ? '1' : '0'}">
            <span class="color-dot" style="background:${escapeHtml(group.color)}"></span>
            <span class="custom-cat-parent-name">${escapeHtml(group.name)}</span>
          </label>
          <div class="custom-cat-children">
            ${group.children.map((ch) => {
              const chChecked = selectedSet.has(ch.key);
              return `
                <label class="custom-cat-child-chip${chChecked ? ' checked' : ''}">
                  <input type="checkbox" data-custom-cat-key="${escapeHtml(ch.key)}" ${chChecked ? 'checked' : ''}>
                  <span class="color-dot" style="background:${escapeHtml(ch.color)}"></span>
                  <span class="custom-cat-name">${escapeHtml(ch.name)}</span>
                </label>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }).join('');

    catTreeMount.querySelectorAll('input[data-indeterminate="1"]').forEach((cb) => {
      cb.indeterminate = true;
    });
  }

  // Sync tag OR / AND / CMB pills
  document.querySelectorAll('#customTagModePills [data-tag-mode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tagMode === customStatsState.tagMode);
  });

  // Render CMB group builder if tagMode === 'cmb'
  const isCmb = customStatsState.tagMode === 'cmb';
  const cmbWrap = document.getElementById('customCmbWrap');
  const cmbGroupsMount = document.getElementById('customCmbGroupsMount');
  if (cmbWrap) cmbWrap.classList.toggle('hidden', !isCmb);

  let activeCmbGroup = null;
  if (isCmb && cmbGroupsMount) {
    activeCmbGroup = ensureActiveCmbGroup();
    cmbGroupsMount.innerHTML = customStatsState.tagGroups.map((grp, idx) => {
      const isAct = grp.id === activeCmbGroup.id;
      const canDelete = customStatsState.tagGroups.length > 1;
      const tagChips = grp.tags.length > 0
        ? grp.tags.map((tg) => `
            <button type="button" class="cmb-group-tag-chip" data-cmb-rm-group="${escapeHtml(grp.id)}" data-cmb-rm-tag="${escapeHtml(tg)}" title="從此組移除 #${escapeHtml(tg)}">
              <span>#${escapeHtml(tg)}</span>
              <span aria-hidden="true">×</span>
            </button>
          `).join('')
        : `<span class="cmb-group-empty">尚未加入標籤</span>`;

      return `
        <div class="cmb-group-card${isAct ? ' active' : ''}" data-cmb-select-group="${escapeHtml(grp.id)}">
          <div class="cmb-group-head">
            <span class="cmb-group-badge">組${idx + 1}</span>
            <input type="text" class="cmb-group-name-input" data-cmb-name-group="${escapeHtml(grp.id)}" maxlength="24" value="${escapeHtml(grp.name || '')}" placeholder="組名(選填)">
            <div class="cmb-logic-pills">
              <button type="button" class="cmb-logic-btn${grp.logic !== 'and' ? ' active' : ''}" data-cmb-logic-group="${escapeHtml(grp.id)}" data-cmb-logic="or">OR</button>
              <button type="button" class="cmb-logic-btn${grp.logic === 'and' ? ' active' : ''}" data-cmb-logic-group="${escapeHtml(grp.id)}" data-cmb-logic="and">AND</button>
            </div>
            ${canDelete ? `<button type="button" class="cmb-group-del-btn" data-cmb-del-group="${escapeHtml(grp.id)}" aria-label="刪除群組" title="刪除群組">×</button>` : ''}
          </div>
          <div class="cmb-group-tags">${tagChips}</div>
        </div>
      `;
    }).join('');
  }

  // Render single-row horizontally scrollable `#tag` chips:
  const tagChipsMount = document.getElementById('customTagChipsMount');
  if (tagChipsMount) {
    const activeTargetTags = isCmb ? (activeCmbGroup?.tags || []) : customStatsState.tags;
    const selectedMap = new Map();
    for (const tg of activeTargetTags) {
      selectedMap.set(tg.toLowerCase(), tg);
    }
    const topRangeMap = new Map();
    for (const item of data.topRangeTags || []) {
      topRangeMap.set(item.key, item);
    }

    const chipItems = [];
    if (!isCmb) {
      // In OR/AND mode, pin selected tags first (removable)
      for (const [k, display] of selectedMap.entries()) {
        const inRange = topRangeMap.has(k);
        chipItems.push(`
          <button type="button" class="custom-tag-chip active${inRange ? '' : ' zero-in-range'}" data-custom-tag="${escapeHtml(display)}" title="${inRange ? '點擊取消選取' : '此區間無紀錄，點擊取消選取'}">
            <span>#${escapeHtml(display)}</span>
            <span class="custom-tag-x" aria-hidden="true">×</span>
          </button>
        `);
      }
      for (const item of data.topRangeTags || []) {
        if (selectedMap.has(item.key)) continue;
        chipItems.push(`
          <button type="button" class="custom-tag-chip" data-custom-tag="${escapeHtml(item.display)}" title="加入 #${escapeHtml(item.display)}">
            <span>#${escapeHtml(item.display)}</span>
          </button>
        `);
      }
    } else {
      // In CMB mode, show top 10 range tags; highlight ones already in active group
      for (const item of data.topRangeTags || []) {
        const inActiveGrp = selectedMap.has(item.key);
        chipItems.push(`
          <button type="button" class="custom-tag-chip${inActiveGrp ? ' active' : ''}" data-custom-tag="${escapeHtml(item.display)}" title="${inActiveGrp ? '從目前群組移除' : '加入目前群組'}">
            <span>#${escapeHtml(item.display)}</span>
            ${inActiveGrp ? '<span class="custom-tag-x" aria-hidden="true">×</span>' : ''}
          </button>
        `);
      }
    }

    if (!chipItems.length) {
      tagChipsMount.innerHTML = `<span class="custom-tag-empty">此區間尚無 #標籤，可於上方自行輸入加入</span>`;
    } else {
      tagChipsMount.innerHTML = chipItems.join('');
    }
  }
}

function renderCustomStatsResults(data) {
  const emptyGuide = document.getElementById('customStatsEmptyGuide');
  const resultsWrap = document.getElementById('customStatsResultsWrap');
  if (!data || !data.hasAnyFilter) {
    emptyGuide?.classList.remove('hidden');
    resultsWrap?.classList.add('hidden');
    return;
  }
  emptyGuide?.classList.add('hidden');
  resultsWrap?.classList.remove('hidden');

  const sectionEl = document.getElementById('statsCustomSection');
  if (sectionEl) {
    sectionEl.dataset.customDonutTab = customStatsState.mobileDonutTab;
  }

  // Sync mobile donut dimension tabs
  document.querySelectorAll('#customMobileDonutTabs [data-custom-donut-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.customDonutTab === customStatsState.mobileDonutTab);
  });

  // Sync metric pills
  document.querySelectorAll('#customDonutMetricPills [data-custom-donut-metric]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.customDonutMetric === customStatsState.donutMetric);
  });

  // Render deduplicated KPI strip
  const kpiGrid = document.getElementById('customStatsKpiGrid');
  if (kpiGrid) {
    const manualHint = data.kpi.manualMinutes > 0
      ? `含補記 ${statsCharts.formatMinutesShort(data.kpi.manualMinutes)}`
      : '已去重合計';
    kpiGrid.innerHTML = `
      <div class="stats-kpi-box">
        <span class="stats-kpi-label">總投入時間</span>
        <span class="stats-kpi-val">${escapeHtml(statsCharts.formatMinutesShort(data.kpi.totalFocusMinutes))}</span>
        <span class="stats-kpi-sub">${escapeHtml(manualHint)}</span>
      </div>
      <div class="stats-kpi-box">
        <span class="stats-kpi-label">完成番茄數</span>
        <span class="stats-kpi-val">${data.kpi.totalPomodoros} <span style="font-size:13px;font-weight:500;">顆</span></span>
        <span class="stats-kpi-sub">完整專注階段</span>
      </div>
      <div class="stats-kpi-box">
        <span class="stats-kpi-label">任務完成率</span>
        <span class="stats-kpi-val">${data.kpi.completionRate}%</span>
        <span class="stats-kpi-sub">已完成 ${data.kpi.completedTasks} / 全部 ${data.kpi.totalTasks}</span>
      </div>
    `;
  }

  renderCustomStatsDonuts();
  renderCustomStatsTrend();
}

function renderCustomStatsDonuts() {
  const data = customStatsState.computed;
  if (!data || !data.hasAnyFilter) return;

  const metric = customStatsState.donutMetric;
  const catData = data.categoryCharts[metric] || { items: [], total: 0 };
  const tagData = data.tagCharts[metric] || { items: [], total: 0 };

  const catSubEl = document.getElementById('customCatChartSub');
  if (catSubEl) {
    catSubEl.textContent = customStatsState.categoryKeys.length > 0 ? '已選細項對比' : '篩選結果分佈';
  }

  const tagSubEl = document.getElementById('customTagChartSub');
  if (tagSubEl) {
    if (data.tagCharts.isCmbGroups) {
      tagSubEl.textContent = '標籤組合對比';
    } else if (data.tagCharts.isAndCooccurrence) {
      tagSubEl.textContent = '共現 #標籤';
    } else if (customStatsState.tags.length > 0) {
      tagSubEl.textContent = '已選標籤對比';
    } else {
      tagSubEl.textContent = 'Top 6＋其他';
    }
  }

  const catMount = document.getElementById('customCatChartMount');
  if (catMount) {
    catMount.innerHTML = statsCharts.renderDonutChartHTML({
      chartKey: 'custom-cat',
      items: catData.items,
      total: catData.total,
      metric,
      activeIndex: customStatsState.activeCatSlice,
      emptyText: metric === 'focus' ? '此條件於區間內尚無時間紀錄' : '此條件於區間內尚無任務紀錄'
    });
  }

  const tagMount = document.getElementById('customTagChartMount');
  if (tagMount) {
    const emptyText = data.tagCharts.isAndCooccurrence
      ? '符合 AND 交集的任務無其他共現 #標籤'
      : '此條件於區間內尚無 #標籤 資料';
    const emptyHint = data.tagCharts.isAndCooccurrence
      ? 'AND 模式下已鎖定條件皆同時存在，請參考左側分類佔比或下方趨勢圖'
      : '';
    const footnote = data.tagCharts.hasMultiTag
      ? '註：多標籤任務各別計入；上方 KPI 與合計趨勢已去重'
      : '';
    tagMount.innerHTML = statsCharts.renderDonutChartHTML({
      chartKey: 'custom-tag',
      items: tagData.items,
      total: tagData.total,
      metric,
      activeIndex: customStatsState.activeTagSlice,
      emptyText,
      emptyHint,
      footnote
    });
  }
}

function renderCustomStatsTrend() {
  const data = customStatsState.computed;
  if (!data || !data.hasAnyFilter) return;

  // Sync trend control pills
  document.querySelectorAll('#customTrendViewPills [data-custom-trend-view]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.customTrendView === customStatsState.trendView);
  });
  const dimPills = document.getElementById('customTrendDimPills');
  if (dimPills) {
    dimPills.classList.toggle('hidden', customStatsState.trendView !== 'multi');
    dimPills.querySelectorAll('[data-custom-trend-dim]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.customTrendDim === customStatsState.trendDim);
    });
  }
  document.querySelectorAll('#customTrendMetricPills [data-custom-trend-metric]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.customTrendMetric === customStatsState.trendMetric);
  });

  const subEl = document.getElementById('customTrendSubtitle');
  const mount = document.getElementById('customTrendChartMount');
  if (!mount) return;

  if (customStatsState.trendView === 'total') {
    if (subEl) subEl.textContent = `${data.trend.total.subtitle || ''}（已去重合計）`;
    mount.innerHTML = statsCharts.renderTrendLineHTML({
      points: data.trend.total.points,
      metric: customStatsState.trendMetric,
      activeIndex: customStatsState.activeTrendIdx
    });
  } else {
    const dimPack = customStatsState.trendDim === 'tag' ? data.trend.byTag : data.trend.byCategory;
    const moreHint = dimPack.totalCount > 6 ? `（共 ${dimPack.totalCount} 項，顯示前 6 名）` : '';
    if (subEl) {
      subEl.textContent = `${data.trend.total.subtitle || ''}・${customStatsState.trendDim === 'tag' ? '依 #標籤' : '依分類細項'}${moreHint}`;
    }
    mount.innerHTML = statsCharts.renderMultiTrendLineHTML({
      buckets: data.trend.total.points,
      series: dimPack.series,
      metric: customStatsState.trendMetric,
      activeIndex: customStatsState.activeTrendIdx,
      emptyText: customStatsState.trendDim === 'tag' && data.tagCharts.isAndCooccurrence
        ? 'AND 交集下無其他共現 #標籤可做多線對比，可切至「依分類」或「合計」'
        : '此篩選條件下尚無多線趨勢紀錄'
    });
  }
}

function wireStatsEvents() {
  // Desktop top-right Stats button
  document.getElementById('btnOpenStats')?.addEventListener('click', () => {
    openStatsModal();
  });

  // Mobile timer-tab overview card "詳細圖表" & "自訂分析" buttons (delegated)
  document.getElementById('mobileStatsOverviewCard')?.addEventListener('click', (e) => {
    if (e.target.closest('#btnMobileOpenCustomStats')) {
      openStatsModal('custom');
    } else if (e.target.closest('#btnMobileOpenStats')) {
      openStatsModal('overview');
    }
  });

  // Main section tabs (總覽 | 自訂分析)
  document.getElementById('statsMainTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-stats-section]');
    if (!btn) return;
    const nextSec = btn.dataset.statsSection;
    if (statsState.activeSection === nextSec) return;
    statsState.activeSection = nextSec;
    customStatsState.activeCatSlice = -1;
    customStatsState.activeTagSlice = -1;
    customStatsState.activeTrendIdx = -1;
    renderStatsModalContent();
  });

  // Close Stats modal
  document.getElementById('btnCloseStats')?.addEventListener('click', closeStatsModal);
  document.getElementById('statsModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'statsModal') closeStatsModal();
  });

  // Range tabs
  document.getElementById('statsRangeTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-stats-range]');
    if (!btn) return;
    statsState.range = btn.dataset.statsRange;
    statsState.activeCatSlice = -1;
    statsState.activeTagSlice = -1;
    statsState.activeTrendIdx = -1;
    customStatsState.activeCatSlice = -1;
    customStatsState.activeTagSlice = -1;
    customStatsState.activeTrendIdx = -1;
    renderStatsModalContent();
  });

  // Date navigation
  document.getElementById('btnStatsPrev')?.addEventListener('click', () => {
    statsState.anchorDate = statsCharts.shiftAnchorDate(statsState.range, statsState.anchorDate || todayStr(), -1);
    statsState.activeCatSlice = -1;
    statsState.activeTagSlice = -1;
    statsState.activeTrendIdx = -1;
    customStatsState.activeCatSlice = -1;
    customStatsState.activeTagSlice = -1;
    customStatsState.activeTrendIdx = -1;
    renderStatsModalContent();
  });

  document.getElementById('btnStatsNext')?.addEventListener('click', () => {
    statsState.anchorDate = statsCharts.shiftAnchorDate(statsState.range, statsState.anchorDate || todayStr(), 1);
    statsState.activeCatSlice = -1;
    statsState.activeTagSlice = -1;
    statsState.activeTrendIdx = -1;
    customStatsState.activeCatSlice = -1;
    customStatsState.activeTagSlice = -1;
    customStatsState.activeTrendIdx = -1;
    renderStatsModalContent();
  });

  document.getElementById('btnStatsToday')?.addEventListener('click', () => {
    statsState.anchorDate = todayStr();
    statsState.activeCatSlice = -1;
    statsState.activeTagSlice = -1;
    statsState.activeTrendIdx = -1;
    customStatsState.activeCatSlice = -1;
    customStatsState.activeTagSlice = -1;
    customStatsState.activeTrendIdx = -1;
    renderStatsModalContent();
  });

  // Mobile 3-tab view switcher
  document.getElementById('statsMobileTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-stats-tab]');
    if (!btn) return;
    statsState.mobileTab = btn.dataset.statsTab;
    renderStatsModalContent();
  });

  // Shared Donut Metric switcher (focus / completed / total)
  document.getElementById('statsDonutMetricPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-donut-metric]');
    if (!btn) return;
    statsState.donutMetric = btn.dataset.donutMetric;
    statsState.activeCatSlice = -1;
    statsState.activeTagSlice = -1;
    renderStatsModalContent();
  });

  // Trend Metric switcher (focus / completed)
  document.getElementById('statsTrendMetricPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-trend-metric]');
    if (!btn) return;
    statsState.trendMetric = btn.dataset.trendMetric;
    statsState.activeTrendIdx = -1;
    renderStatsModalContent();
  });

  // Category view mode switcher ("大分類 | 全部細項")
  document.getElementById('statsCatViewModePills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat-mode]');
    if (!btn) return;
    statsState.catViewMode = btn.dataset.catMode;
    statsState.drillParentSyncId = null;
    statsState.activeCatSlice = -1;
    renderStatsDonuts();
  });

  // Include/exclude uncategorized toggle
  document.getElementById('statsIncludeUncat')?.addEventListener('change', (e) => {
    statsState.includeUncat = Boolean(e.target.checked);
    statsState.activeCatSlice = -1;
    statsState.activeTagSlice = -1;
    statsState.activeTrendIdx = -1;
    renderStatsModalContent();
  });

  // Drill-down breadcrumb back button
  document.getElementById('statsCatDrillBar')?.addEventListener('click', (e) => {
    if (e.target.closest('#btnStatsDrillBack')) {
      statsState.drillParentSyncId = null;
      statsState.activeCatSlice = -1;
      renderStatsDonuts();
    }
  });

  // Donut slice, drill trigger & legend click / hover highlight (delegated)
  const donutsGrid = document.getElementById('statsDonutsGrid');
  if (donutsGrid) {
    donutsGrid.addEventListener('click', (e) => {
      const drillBtn = e.target.closest('[data-drill-parent]');
      if (drillBtn) {
        e.stopPropagation();
        statsState.catViewMode = 'group';
        statsState.drillParentSyncId = drillBtn.dataset.drillParent;
        statsState.activeCatSlice = -1;
        renderStatsDonuts();
        return;
      }
      const target = e.target.closest('[data-slice-idx]');
      if (!target) return;
      const chart = target.dataset.chart;
      const idx = Number(target.dataset.sliceIdx);
      if (chart === 'category') {
        statsState.activeCatSlice = statsState.activeCatSlice === idx ? -1 : idx;
      } else if (chart === 'tag') {
        statsState.activeTagSlice = statsState.activeTagSlice === idx ? -1 : idx;
      }
      renderStatsDonuts();
    });

    donutsGrid.addEventListener('mouseover', (e) => {
      if (window.matchMedia('(max-width: 900px)').matches) return;
      const target = e.target.closest('[data-slice-idx]');
      if (!target) return;
      const chart = target.dataset.chart;
      const idx = Number(target.dataset.sliceIdx);
      if (chart === 'category' && statsState.activeCatSlice !== idx) {
        statsState.activeCatSlice = idx;
        renderStatsDonuts();
      } else if (chart === 'tag' && statsState.activeTagSlice !== idx) {
        statsState.activeTagSlice = idx;
        renderStatsDonuts();
      }
    });

    donutsGrid.addEventListener('mouseleave', () => {
      if (window.matchMedia('(max-width: 900px)').matches) return;
      if (statsState.activeCatSlice !== -1 || statsState.activeTagSlice !== -1) {
        statsState.activeCatSlice = -1;
        statsState.activeTagSlice = -1;
        renderStatsDonuts();
      }
    });
  }

  // Trend chart hover / click tooltip (delegated)
  const trendMount = document.getElementById('statsTrendChartMount');
  if (trendMount) {
    const selectTrendPoint = (e) => {
      const hit = e.target.closest('[data-trend-idx]');
      if (!hit) return;
      const idx = Number(hit.dataset.trendIdx);
      if (statsState.activeTrendIdx !== idx) {
        statsState.activeTrendIdx = idx;
        renderStatsTrend();
      }
    };
    trendMount.addEventListener('click', selectTrendPoint);
    trendMount.addEventListener('mouseover', (e) => {
      if (window.matchMedia('(max-width: 900px)').matches) return;
      selectTrendPoint(e);
    });
    trendMount.addEventListener('mouseleave', () => {
      if (window.matchMedia('(max-width: 900px)').matches) return;
      if (statsState.activeTrendIdx !== -1) {
        statsState.activeTrendIdx = -1;
        renderStatsTrend();
      }
    });
  }

  // Task detail `#tag` suggestion chips click & live sync on input
  document.getElementById('detailHashTagSuggestions')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-suggest-tag]');
    if (!chip) return;
    toggleHashTagInRefInput(chip.dataset.suggestTag);
  });

  document.getElementById('detailRefCode')?.addEventListener('input', () => {
    renderDetailHashTagSuggestions();
  });

  // ---------- v2.2.0: Custom Analysis Events ----------
  const onCustomFilterChanged = () => {
    customStatsState.activePresetId = null;
    customStatsState.activeCatSlice = -1;
    customStatsState.activeTagSlice = -1;
    customStatsState.activeTrendIdx = -1;
    persistCustomFilterState();
    renderCustomStatsSection();
  };

  // Toggle collapsible filter panel & sub-blocks
  document.getElementById('btnToggleCustomFilter')?.addEventListener('click', () => {
    customStatsState.filterExpanded = !customStatsState.filterExpanded;
    const card = document.getElementById('customFilterCard');
    const body = document.getElementById('customFilterBody');
    const btn = document.getElementById('btnToggleCustomFilter');
    if (card) card.classList.toggle('collapsed', !customStatsState.filterExpanded);
    if (body) body.classList.toggle('hidden', !customStatsState.filterExpanded);
    if (btn) btn.setAttribute('aria-expanded', customStatsState.filterExpanded ? 'true' : 'false');
  });

  document.getElementById('btnToggleCustomCatBlock')?.addEventListener('click', () => {
    customStatsState.catBlockExpanded = !customStatsState.catBlockExpanded;
    const block = document.getElementById('customCatFilterBlock');
    const mount = document.getElementById('customCatTreeMount');
    const btn = document.getElementById('btnToggleCustomCatBlock');
    if (block) block.classList.toggle('sub-collapsed', !customStatsState.catBlockExpanded);
    if (mount) mount.classList.toggle('hidden', !customStatsState.catBlockExpanded);
    if (btn) btn.setAttribute('aria-expanded', customStatsState.catBlockExpanded ? 'true' : 'false');
  });

  document.getElementById('btnToggleCustomTagBlock')?.addEventListener('click', () => {
    customStatsState.tagBlockExpanded = !customStatsState.tagBlockExpanded;
    const block = document.getElementById('customTagFilterBlock');
    const body = document.getElementById('customTagBlockBody');
    const btn = document.getElementById('btnToggleCustomTagBlock');
    if (block) block.classList.toggle('sub-collapsed', !customStatsState.tagBlockExpanded);
    if (body) body.classList.toggle('hidden', !customStatsState.tagBlockExpanded);
    if (btn) btn.setAttribute('aria-expanded', customStatsState.tagBlockExpanded ? 'true' : 'false');
  });

  // Clear all custom filters
  document.getElementById('btnClearCustomFilter')?.addEventListener('click', () => {
    customStatsState.categoryKeys = [];
    customStatsState.tags = [];
    if (customStatsState.tagMode === 'cmb') {
      const id = `grp_${Date.now()}`;
      customStatsState.tagGroups = [{ id, name: '', logic: 'or', tags: [] }];
      customStatsState.activeCmbGroupId = id;
    } else {
      customStatsState.tagGroups = [];
      customStatsState.activeCmbGroupId = null;
    }
    onCustomFilterChanged();
  });

  // Category Select All / Clear
  document.getElementById('btnCustomCatSelectAll')?.addEventListener('click', () => {
    const snap = statsState.snapshot;
    if (!snap) return;
    const tree = statsCharts.buildCustomCategoryTree(snap.categories, snap.tasks, customStatsState.categoryKeys);
    const allKeys = [];
    for (const g of tree) {
      if (g.hasChildren) {
        allKeys.push(g.key);
        for (const ch of g.children) allKeys.push(ch.key);
      } else {
        allKeys.push(g.key);
      }
    }
    customStatsState.categoryKeys = Array.from(new Set(allKeys));
    onCustomFilterChanged();
  });

  document.getElementById('btnCustomCatClear')?.addEventListener('click', () => {
    customStatsState.categoryKeys = [];
    onCustomFilterChanged();
  });

  // Category 2-level checkbox tree changes (delegated)
  document.getElementById('customCatTreeMount')?.addEventListener('change', (e) => {
    const cb = e.target;
    if (!cb || cb.type !== 'checkbox') return;
    const set = new Set(customStatsState.categoryKeys);

    if (cb.dataset.customCatParent) {
      let groupKeys = [];
      try {
        groupKeys = JSON.parse(cb.dataset.groupKeys || '[]');
      } catch {
        groupKeys = [cb.dataset.customCatParent];
      }
      if (cb.checked) {
        for (const k of groupKeys) set.add(k);
      } else {
        for (const k of groupKeys) set.delete(k);
      }
    } else if (cb.dataset.customCatKey) {
      const k = cb.dataset.customCatKey;
      if (cb.checked) set.add(k);
      else set.delete(k);
    }

    customStatsState.categoryKeys = Array.from(set);
    onCustomFilterChanged();
  });

  // `#Tag` OR / AND / CMB toggle
  document.getElementById('customTagModePills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tag-mode]');
    if (!btn) return;
    const nextMode = btn.dataset.tagMode === 'and' ? 'and' : (btn.dataset.tagMode === 'cmb' ? 'cmb' : 'or');
    if (customStatsState.tagMode === nextMode) return;
    customStatsState.tagMode = nextMode;
    if (nextMode === 'cmb') {
      if (!customStatsState.tagGroups || customStatsState.tagGroups.length === 0) {
        const id = `grp_${Date.now()}`;
        customStatsState.tagGroups = [{ id, name: '', logic: 'or', tags: [...customStatsState.tags] }];
        customStatsState.activeCmbGroupId = id;
      } else {
        ensureActiveCmbGroup();
      }
    }
    onCustomFilterChanged();
  });

  // CMB Group Builder interactions (add group, select active group, rename, logic toggle, delete group, remove tag)
  document.getElementById('btnAddCmbGroup')?.addEventListener('click', () => {
    const id = `grp_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    customStatsState.tagGroups = [...(customStatsState.tagGroups || []), { id, name: '', logic: 'or', tags: [] }];
    customStatsState.activeCmbGroupId = id;
    onCustomFilterChanged();
  });

  const cmbGroupsMount = document.getElementById('customCmbGroupsMount');
  cmbGroupsMount?.addEventListener('click', (e) => {
    const rmTagBtn = e.target.closest('[data-cmb-rm-tag]');
    if (rmTagBtn) {
      e.stopPropagation();
      const gid = rmTagBtn.dataset.cmbRmGroup;
      const lower = rmTagBtn.dataset.cmbRmTag.toLowerCase();
      customStatsState.tagGroups = customStatsState.tagGroups.map((g) =>
        g.id === gid ? { ...g, tags: g.tags.filter((t) => t.toLowerCase() !== lower) } : g
      );
      onCustomFilterChanged();
      return;
    }
    const delGrpBtn = e.target.closest('[data-cmb-del-group]');
    if (delGrpBtn) {
      e.stopPropagation();
      const gid = delGrpBtn.dataset.cmbDelGroup;
      customStatsState.tagGroups = customStatsState.tagGroups.filter((g) => g.id !== gid);
      if (customStatsState.activeCmbGroupId === gid) {
        customStatsState.activeCmbGroupId = customStatsState.tagGroups[0]?.id || null;
      }
      onCustomFilterChanged();
      return;
    }
    const logicBtn = e.target.closest('[data-cmb-logic-group]');
    if (logicBtn) {
      e.stopPropagation();
      const gid = logicBtn.dataset.cmbLogicGroup;
      const nextLogic = logicBtn.dataset.cmbLogic === 'and' ? 'and' : 'or';
      customStatsState.tagGroups = customStatsState.tagGroups.map((g) =>
        g.id === gid ? { ...g, logic: nextLogic } : g
      );
      onCustomFilterChanged();
      return;
    }
    const card = e.target.closest('[data-cmb-select-group]');
    if (card) {
      const gid = card.dataset.cmbSelectGroup;
      if (customStatsState.activeCmbGroupId !== gid) {
        customStatsState.activeCmbGroupId = gid;
        renderCustomStatsFilterPanel(statsState.snapshot, customStatsState.computed);
      }
    }
  });

  cmbGroupsMount?.addEventListener('change', (e) => {
    const input = e.target.closest('[data-cmb-name-group]');
    if (!input) return;
    const gid = input.dataset.cmbNameGroup;
    const val = (input.value || '').trim().slice(0, 24);
    customStatsState.tagGroups = customStatsState.tagGroups.map((g) =>
      g.id === gid ? { ...g, name: val } : g
    );
    onCustomFilterChanged();
  });

  // Self-input `#Tag` add helper (targets active CMB group in CMB mode)
  const addCustomTagFromInput = () => {
    const input = document.getElementById('customTagInput');
    if (!input) return;
    const clean = statsCharts.normalizeTagInput(input.value);
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (customStatsState.tagMode === 'cmb') {
      const grp = ensureActiveCmbGroup();
      const exists = grp.tags.some((t) => t.toLowerCase() === lower);
      input.value = '';
      if (!exists) {
        customStatsState.tagGroups = customStatsState.tagGroups.map((g) =>
          g.id === grp.id ? { ...g, tags: [...g.tags, clean] } : g
        );
        onCustomFilterChanged();
      }
      return;
    }
    const exists = customStatsState.tags.some((t) => t.toLowerCase() === lower);
    if (!exists) {
      customStatsState.tags = [...customStatsState.tags, clean];
      input.value = '';
      onCustomFilterChanged();
    } else {
      input.value = '';
    }
  };

  document.getElementById('btnAddCustomTag')?.addEventListener('click', addCustomTagFromInput);
  document.getElementById('customTagInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addCustomTagFromInput();
    }
  });

  // Single-row `#Tag` chips toggle (delegated) + mouse wheel horizontal scroll
  const customTagChipsMount = document.getElementById('customTagChipsMount');
  customTagChipsMount?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-custom-tag]');
    if (!chip) return;
    const tag = chip.dataset.customTag;
    const lower = tag.toLowerCase();
    if (customStatsState.tagMode === 'cmb') {
      const grp = ensureActiveCmbGroup();
      const exists = grp.tags.some((t) => t.toLowerCase() === lower);
      customStatsState.tagGroups = customStatsState.tagGroups.map((g) =>
        g.id === grp.id
          ? {
              ...g,
              tags: exists ? g.tags.filter((t) => t.toLowerCase() !== lower) : [...g.tags, tag]
            }
          : g
      );
      onCustomFilterChanged();
      return;
    }
    const idx = customStatsState.tags.findIndex((t) => t.toLowerCase() === lower);
    if (idx >= 0) {
      customStatsState.tags = customStatsState.tags.filter((_, i) => i !== idx);
    } else {
      customStatsState.tags = [...customStatsState.tags, tag];
    }
    onCustomFilterChanged();
  });
  customTagChipsMount?.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      customTagChipsMount.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, { passive: false });

  // Presets: open save row, confirm save, cancel, apply, delete
  const presetSaveRow = document.getElementById('customPresetSaveRow');
  const presetNameInput = document.getElementById('customPresetNameInput');

  document.getElementById('btnToggleSavePreset')?.addEventListener('click', () => {
    if (customStatsState.categoryKeys.length === 0 && getEffectiveCustomTagCount() === 0) {
      showToast('請先選擇分類或 #標籤，再儲存常用條件');
      return;
    }
    if (!presetSaveRow) return;
    const isHidden = presetSaveRow.classList.contains('hidden');
    presetSaveRow.classList.toggle('hidden', !isHidden);
    if (isHidden && presetNameInput) {
      presetNameInput.value = '';
      presetNameInput.focus();
    }
  });

  const confirmSavePreset = () => {
    const name = (presetNameInput?.value || '').trim().slice(0, 30);
    if (!name) {
      showToast('請輸入條件名稱');
      presetNameInput?.focus();
      return;
    }
    const newPreset = {
      id: `preset_${Date.now()}`,
      name,
      categoryKeys: [...customStatsState.categoryKeys],
      tags: [...customStatsState.tags],
      tagMode: customStatsState.tagMode,
      tagGroups: statsCharts.normalizeTagGroups(customStatsState.tagGroups),
      createdAt: new Date().toISOString()
    };
    customStatsState.presets = [newPreset, ...customStatsState.presets].slice(0, 20);
    customStatsState.activePresetId = newPreset.id;
    statsCharts.saveCustomStatsPresets(customStatsState.presets);
    presetSaveRow?.classList.add('hidden');
    renderCustomStatsPresets();
    showToast(`已儲存常用條件「${name}」`);
  };

  document.getElementById('btnConfirmSavePreset')?.addEventListener('click', confirmSavePreset);
  document.getElementById('btnCancelSavePreset')?.addEventListener('click', () => {
    presetSaveRow?.classList.add('hidden');
  });
  presetNameInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      confirmSavePreset();
    } else if (e.key === 'Escape') {
      presetSaveRow?.classList.add('hidden');
    }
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

  // Confirm delete preset modal
  let pendingDeletePresetId = null;
  const confirmDelPresetModal = document.getElementById('confirmDeletePresetModal');
  const confirmDelPresetMsg = document.getElementById('confirmDeletePresetMessage');
  const closeConfirmDelPresetModal = () => {
    pendingDeletePresetId = null;
    confirmDelPresetModal?.classList.add('hidden');
  };
  document.getElementById('btnCancelDeletePreset')?.addEventListener('click', closeConfirmDelPresetModal);
  confirmDelPresetModal?.addEventListener('click', (e) => {
    if (e.target === confirmDelPresetModal) closeConfirmDelPresetModal();
  });
  document.getElementById('btnConfirmDeletePreset')?.addEventListener('click', () => {
    if (!pendingDeletePresetId) {
      closeConfirmDelPresetModal();
      return;
    }
    const target = customStatsState.presets.find((p) => p.id === pendingDeletePresetId);
    const id = pendingDeletePresetId;
    customStatsState.presets = customStatsState.presets.filter((p) => p.id !== id);
    if (customStatsState.activePresetId === id) customStatsState.activePresetId = null;
    statsCharts.saveCustomStatsPresets(customStatsState.presets);
    renderCustomStatsPresets();
    closeConfirmDelPresetModal();
    if (target) showToast(`已刪除常用條件「${target.name}」`);
  });

  const presetChipsEl = document.getElementById('customPresetChips');
  presetChipsEl?.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-del-preset]');
    if (delBtn) {
      const id = delBtn.dataset.delPreset;
      const target = customStatsState.presets.find((p) => p.id === id);
      if (!target) return;
      pendingDeletePresetId = id;
      if (confirmDelPresetMsg) {
        confirmDelPresetMsg.textContent = `是否刪除常用條件「${target.name}」？`;
      }
      confirmDelPresetModal?.classList.remove('hidden');
      return;
    }
    const applyBtn = e.target.closest('[data-apply-preset]');
    if (applyBtn) {
      const id = applyBtn.dataset.applyPreset;
      const preset = customStatsState.presets.find((p) => p.id === id);
      if (!preset) return;
      customStatsState.categoryKeys = [...preset.categoryKeys];
      customStatsState.tags = [...preset.tags];
      customStatsState.tagMode = preset.tagMode === 'and' ? 'and' : (preset.tagMode === 'cmb' ? 'cmb' : 'or');
      customStatsState.tagGroups = statsCharts.normalizeTagGroups(preset.tagGroups || []);
      customStatsState.activeCmbGroupId = customStatsState.tagGroups[0]?.id || null;
      customStatsState.activePresetId = preset.id;
      customStatsState.activeCatSlice = -1;
      customStatsState.activeTagSlice = -1;
      customStatsState.activeTrendIdx = -1;
      if (window.matchMedia('(max-width: 900px)').matches) {
        customStatsState.filterExpanded = false;
      }
      persistCustomFilterState();
      renderCustomStatsSection();
    }
  });
  presetChipsEl?.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      presetChipsEl.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, { passive: false });

  // Custom Donut metric switcher & mobile donut dimension switcher
  document.getElementById('customDonutMetricPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-custom-donut-metric]');
    if (!btn) return;
    customStatsState.donutMetric = btn.dataset.customDonutMetric;
    customStatsState.activeCatSlice = -1;
    customStatsState.activeTagSlice = -1;
    document.querySelectorAll('#customDonutMetricPills [data-custom-donut-metric]').forEach((b) => {
      b.classList.toggle('active', b.dataset.customDonutMetric === customStatsState.donutMetric);
    });
    renderCustomStatsDonuts();
  });

  document.getElementById('customMobileDonutTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-custom-donut-tab]');
    if (!btn) return;
    customStatsState.mobileDonutTab = btn.dataset.customDonutTab;
    const sec = document.getElementById('statsCustomSection');
    if (sec) sec.dataset.customDonutTab = customStatsState.mobileDonutTab;
    document.querySelectorAll('#customMobileDonutTabs [data-custom-donut-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.customDonutTab === customStatsState.mobileDonutTab);
    });
  });

  // Custom Donut slice hover / click highlight
  const customDonutsGrid = document.getElementById('customDonutsGrid');
  if (customDonutsGrid) {
    customDonutsGrid.addEventListener('click', (e) => {
      const target = e.target.closest('[data-slice-idx]');
      if (!target) return;
      const chart = target.dataset.chart;
      const idx = Number(target.dataset.sliceIdx);
      if (chart === 'custom-cat') {
        customStatsState.activeCatSlice = customStatsState.activeCatSlice === idx ? -1 : idx;
      } else if (chart === 'custom-tag') {
        customStatsState.activeTagSlice = customStatsState.activeTagSlice === idx ? -1 : idx;
      }
      renderCustomStatsDonuts();
    });
    customDonutsGrid.addEventListener('mouseover', (e) => {
      if (window.matchMedia('(max-width: 900px)').matches) return;
      const target = e.target.closest('[data-slice-idx]');
      if (!target) return;
      const chart = target.dataset.chart;
      const idx = Number(target.dataset.sliceIdx);
      if (chart === 'custom-cat' && customStatsState.activeCatSlice !== idx) {
        customStatsState.activeCatSlice = idx;
        renderCustomStatsDonuts();
      } else if (chart === 'custom-tag' && customStatsState.activeTagSlice !== idx) {
        customStatsState.activeTagSlice = idx;
        renderCustomStatsDonuts();
      }
    });
    customDonutsGrid.addEventListener('mouseleave', () => {
      if (window.matchMedia('(max-width: 900px)').matches) return;
      if (customStatsState.activeCatSlice !== -1 || customStatsState.activeTagSlice !== -1) {
        customStatsState.activeCatSlice = -1;
        customStatsState.activeTagSlice = -1;
        renderCustomStatsDonuts();
      }
    });
  }

  // Custom Trend view (total / multi), dimension (category / tag), metric (focus / completed)
  document.getElementById('customTrendViewPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-custom-trend-view]');
    if (!btn) return;
    customStatsState.trendView = btn.dataset.customTrendView;
    customStatsState.activeTrendIdx = -1;
    renderCustomStatsTrend();
  });

  document.getElementById('customTrendDimPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-custom-trend-dim]');
    if (!btn) return;
    customStatsState.trendDim = btn.dataset.customTrendDim;
    customStatsState.activeTrendIdx = -1;
    renderCustomStatsTrend();
  });

  document.getElementById('customTrendMetricPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-custom-trend-metric]');
    if (!btn) return;
    customStatsState.trendMetric = btn.dataset.customTrendMetric;
    customStatsState.activeTrendIdx = -1;
    renderCustomStatsTrend();
  });

  // Custom Trend chart hover / click tooltip (supports both total & multi-line hit attrs)
  const customTrendMount = document.getElementById('customTrendChartMount');
  if (customTrendMount) {
    const selectCustomTrendPoint = (e) => {
      const hit = e.target.closest('[data-custom-trend-idx], [data-trend-idx]');
      if (!hit) return;
      const raw = hit.dataset.customTrendIdx !== undefined ? hit.dataset.customTrendIdx : hit.dataset.trendIdx;
      const idx = Number(raw);
      if (customStatsState.activeTrendIdx !== idx) {
        customStatsState.activeTrendIdx = idx;
        renderCustomStatsTrend();
      }
    };
    customTrendMount.addEventListener('click', selectCustomTrendPoint);
    customTrendMount.addEventListener('mouseover', (e) => {
      if (window.matchMedia('(max-width: 900px)').matches) return;
      selectCustomTrendPoint(e);
    });
    customTrendMount.addEventListener('mouseleave', () => {
      if (window.matchMedia('(max-width: 900px)').matches) return;
      if (customStatsState.activeTrendIdx !== -1) {
        customStatsState.activeTrendIdx = -1;
        renderCustomStatsTrend();
      }
    });
  }

  // Mobile Bottom Sheet swipe-down to close for Stats Modal
  const statsCardEl = document.getElementById('statsModalCard');
  const statsBodyEl = document.getElementById('statsModalBody');
  const statsBackdropEl = document.getElementById('statsModal');
  if (statsCardEl && statsBackdropEl) {
    let sStartY = 0;
    let sStartX = 0;
    let sLastY = 0;
    let sStartTime = 0;
    let sCand = false;
    let sDrag = false;
    let sFromHead = false;

    statsCardEl.addEventListener('touchstart', (e) => {
      if (!window.matchMedia('(max-width: 900px)').matches) return;
      if (statsBackdropEl.classList.contains('hidden') || e.touches.length !== 1) return;
      const fromHeader = Boolean(e.target.closest('.stats-sheet-handle, .stats-modal-header'));
      const atTop = !statsBodyEl || statsBodyEl.scrollTop <= 0;
      if (!fromHeader && !atTop) return;
      sStartY = sLastY = e.touches[0].clientY;
      sStartX = e.touches[0].clientX;
      sStartTime = Date.now();
      sFromHead = fromHeader;
      sCand = true;
      sDrag = false;
    }, { passive: true });

    statsCardEl.addEventListener('touchmove', (e) => {
      if (!sCand || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dy = t.clientY - sStartY;
      const dx = t.clientX - sStartX;
      if (!sDrag) {
        if (dy < 0 || (!sFromHead && statsBodyEl && statsBodyEl.scrollTop > 0)) {
          sCand = false;
          return;
        }
        if (Math.abs(dx) > 12 && Math.abs(dx) > dy) {
          sCand = false;
          return;
        }
        if (dy > 8) {
          sDrag = true;
          statsCardEl.classList.add('sheet-dragging');
        }
      }
      if (sDrag) {
        if (e.cancelable) e.preventDefault();
        sLastY = t.clientY;
        const offset = Math.max(0, dy);
        statsCardEl.style.transform = `translateY(${offset}px)`;
      }
    }, { passive: false });

    const finishStatsDrag = () => {
      if (!sDrag) {
        sCand = false;
        return;
      }
      const dy = Math.max(0, sLastY - sStartY);
      const dt = Math.max(1, Date.now() - sStartTime);
      const vel = dy / dt;
      sCand = false;
      sDrag = false;
      statsCardEl.classList.remove('sheet-dragging');
      if (dy > 90 || (dy > 40 && vel > 0.55)) {
        statsCardEl.style.transform = 'translateY(100%)';
        setTimeout(() => closeStatsModal(), 180);
      } else {
        statsCardEl.style.transform = '';
      }
    };

    statsCardEl.addEventListener('touchend', finishStatsDrag, { passive: true });
    statsCardEl.addEventListener('touchcancel', finishStatsDrag, { passive: true });
  }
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
    },
    onToast: (msg, opts) => showToast(msg, opts)
  });

  wireEvents();
  syncQuickAddDateDefault();
  await timer.init(pomoSettings);
  await syncClient.init();
  await refreshCategories();
  await refreshTasks();
}

window.addEventListener('DOMContentLoaded', init);
