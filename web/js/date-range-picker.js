/**
 * PomodoroTaskWeb — Shared Date Range & Period Picker Component (v2.2.0 / v94)
 * Pure native ES Module (zero external deps, zero native <input type="date">).
 * Used uniformly across:
 *   1. Task Stats Modal popover
 *   2. Ledger Stats Modal popover
 *   3. Task List desktop popover & mobile Filter/Search drawer (inline)
 *   4. Ledger List desktop popover & mobile Filter/Search drawer (inline)
 */

const WD_ZH = ['日', '一', '二', '三', '四', '五', '六'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function parseYmdLocal(ymd) {
  if (!ymd || typeof ymd !== 'string') return null;
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatYmdLocal(d) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function addDaysLocal(d, days) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

function getMondayOfWeek(d) {
  const dow = d.getDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  return addDaysLocal(d, diff);
}

export function computeDatePresetRange(preset, todayStr) {
  if (preset === 'clear') return { from: null, to: null };
  const today = parseYmdLocal(todayStr) || new Date();
  const y = today.getFullYear();
  const mo = today.getMonth();
  if (preset === 'today') {
    const t = formatYmdLocal(today);
    return { from: t, to: t };
  }
  if (preset === 'last7') return { from: formatYmdLocal(addDaysLocal(today, -6)), to: formatYmdLocal(today) };
  if (preset === 'last30') return { from: formatYmdLocal(addDaysLocal(today, -29)), to: formatYmdLocal(today) };
  if (preset === 'last90') return { from: formatYmdLocal(addDaysLocal(today, -89)), to: formatYmdLocal(today) };
  if (preset === 'thisQuarter') {
    const qStartMo = Math.floor(mo / 3) * 3;
    return {
      from: formatYmdLocal(new Date(y, qStartMo, 1)),
      to: formatYmdLocal(new Date(y, qStartMo + 3, 0))
    };
  }
  if (preset === 'thisMonth') {
    return {
      from: formatYmdLocal(new Date(y, mo, 1)),
      to: formatYmdLocal(new Date(y, mo + 1, 0))
    };
  }
  if (preset === 'lastMonth') {
    return {
      from: formatYmdLocal(new Date(y, mo - 1, 1)),
      to: formatYmdLocal(new Date(y, mo, 0))
    };
  }
  return { from: null, to: null };
}

export function shiftPeriodAnchor(range, anchorDate, delta) {
  const d = parseYmdLocal(anchorDate) || new Date();
  if (range === 'daily') return formatYmdLocal(addDaysLocal(d, delta));
  if (range === 'weekly') return formatYmdLocal(addDaysLocal(d, delta * 7));
  if (range === 'monthly') {
    const targetMonth = d.getMonth() + delta;
    const first = new Date(d.getFullYear(), targetMonth, 1);
    const maxDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return formatYmdLocal(new Date(first.getFullYear(), first.getMonth(), Math.min(d.getDate(), maxDay)));
  }
  if (range === 'yearly') {
    return formatYmdLocal(new Date(d.getFullYear() + delta, d.getMonth(), Math.min(d.getDate(), 28)));
  }
  return formatYmdLocal(d);
}

export function getPeriodWindow({ range = 'monthly', anchorDate = null, dateFrom = null, dateTo = null, todayStr = null } = {}) {
  const today = todayStr || formatYmdLocal(new Date());
  const f = dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom) ? dateFrom : null;
  const t = dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo) ? dateTo : null;

  if (f || t) {
    let startDate = f;
    let endDate = t;
    if (startDate && endDate && startDate > endDate) {
      const tmp = startDate;
      startDate = endDate;
      endDate = tmp;
    }
    const shortMd = (ymd) => (ymd ? `${ymd.slice(5, 7)}/${ymd.slice(8, 10)}` : '');
    let shortLabel = '';
    if (startDate && endDate) {
      const sameYear = startDate.slice(0, 4) === endDate.slice(0, 4);
      const thisYear = today.slice(0, 4);
      shortLabel = sameYear && startDate.slice(0, 4) === thisYear
        ? `${shortMd(startDate)}~${shortMd(endDate)}`
        : `${startDate}~${endDate}`;
    } else if (startDate) {
      shortLabel = `${startDate} 起`;
    } else {
      shortLabel = `至 ${endDate}`;
    }
    return {
      range: 'custom',
      isCustomRange: true,
      anchorDate: endDate || startDate || anchorDate || today,
      startDate,
      endDate,
      label: shortLabel,
      shortLabel
    };
  }

  const anc = anchorDate && /^\d{4}-\d{2}-\d{2}$/.test(anchorDate) ? anchorDate : today;
  const d = parseYmdLocal(anc) || new Date();

  if (range === 'daily') {
    const isToday = anc === today;
    const label = `${anc} (${WD_ZH[d.getDay()]})${isToday ? ' 今天' : ''}`;
    return {
      range: 'daily',
      isCustomRange: false,
      anchorDate: anc,
      startDate: anc,
      endDate: anc,
      label,
      shortLabel: anc
    };
  }
  if (range === 'weekly') {
    const mon = getMondayOfWeek(d);
    const sun = addDaysLocal(mon, 6);
    const s = formatYmdLocal(mon);
    const e = formatYmdLocal(sun);
    const label = `${s.slice(5).replace('-', '/')} – ${e.slice(5).replace('-', '/')}`;
    return {
      range: 'weekly',
      isCustomRange: false,
      anchorDate: anc,
      startDate: s,
      endDate: e,
      label,
      shortLabel: label
    };
  }
  if (range === 'monthly') {
    const y = d.getFullYear();
    const m = d.getMonth();
    const s = formatYmdLocal(new Date(y, m, 1));
    const e = formatYmdLocal(new Date(y, m + 1, 0));
    const label = `${y} 年 ${m + 1} 月`;
    return {
      range: 'monthly',
      isCustomRange: false,
      anchorDate: anc,
      startDate: s,
      endDate: e,
      label,
      shortLabel: label
    };
  }
  if (range === 'yearly') {
    const y = d.getFullYear();
    const label = `${y} 年`;
    return {
      range: 'yearly',
      isCustomRange: false,
      anchorDate: anc,
      startDate: `${y}-01-01`,
      endDate: `${y}-12-31`,
      label,
      shortLabel: label
    };
  }
  return {
    range: 'all',
    isCustomRange: false,
    anchorDate: anc,
    startDate: null,
    endDate: null,
    label: '全部紀錄',
    shortLabel: '全部紀錄'
  };
}

function detectActivePreset(range, anchorDate, dateFrom, dateTo, todayStr) {
  if (!dateFrom && !dateTo) {
    if (range === 'daily' && anchorDate === todayStr) return 'today';
    return null;
  }
  for (const key of ['last7', 'last30', 'last90', 'thisQuarter']) {
    const p = computeDatePresetRange(key, todayStr);
    if (p.from === dateFrom && p.to === dateTo) return key;
  }
  return null;
}

/**
 * Shared Date Range & Period Picker UI controller.
 * Mounts inside `containerEl` (popover or inline filter block) with zero global ID collisions.
 */
export function createDateRangePicker({
  containerEl,
  theme = 'task', // 'task' | 'ledger'
  mode = 'popover', // 'popover' | 'inline'
  showInlineNav = false,
  getTodayStr,
  getState,
  onChange,
  onRequestClose = null
}) {
  if (!containerEl) {
    return {
      syncFromState() {},
      resetPicking() {}
    };
  }

  const isLedger = theme === 'ledger';
  const isInline = mode === 'inline';

  let calYear = null;
  let calMonth = null;
  let drPickingField = null; // null | 'from' | 'to'

  function ensureCalYm(fallbackYmd) {
    if (calYear && calMonth) return;
    const st = getState();
    const d = parseYmdLocal(fallbackYmd || st.dateFrom || st.anchorDate || getTodayStr()) || new Date();
    calYear = d.getFullYear();
    calMonth = d.getMonth() + 1;
  }

  function normalizePair(fromVal, toVal) {
    let f = fromVal && /^\d{4}-\d{2}-\d{2}$/.test(fromVal) ? fromVal : null;
    let t = toVal && /^\d{4}-\d{2}-\d{2}$/.test(toVal) ? toVal : null;
    if (f && t && f > t) {
      const tmp = f;
      f = t;
      t = tmp;
    }
    return { from: f, to: t };
  }

  function render() {
    const st = getState();
    const todayVal = getTodayStr();
    const range = st.range || 'monthly';
    const anchorDate = st.anchorDate || todayVal;
    const dateFrom = st.dateFrom || null;
    const dateTo = st.dateTo || null;
    const hasCustom = Boolean(dateFrom || dateTo);
    const isAll = !hasCustom && range === 'all';

    const win = getPeriodWindow({ range, anchorDate, dateFrom, dateTo, todayStr: todayVal });
    const curWin = !hasCustom && !isAll
      ? getPeriodWindow({ range, anchorDate: todayVal, todayStr: todayVal })
      : null;
    const isCurrentPeriod = Boolean(curWin && curWin.startDate === win.startDate && curWin.endDate === win.endDate);

    ensureCalYm(dateFrom || anchorDate || todayVal);
    const y = calYear;
    const m = calMonth;

    // 1. Optional inline top nav row ([◀] 2026 年 12 月 [現在] [▶])
    const inlineNavHtml = (isInline && showInlineNav) ? `
      <div class="drp-inline-nav">
        <button type="button" class="btn sm drp-nav-arrow${hasCustom || isAll ? ' hidden' : ''}" data-drp-shift="-1" title="上一區間" aria-label="上一區間">◀</button>
        <span class="drp-inline-label">${win.label}</span>
        <button type="button" class="btn sm stats-today-btn${isAll ? ' hidden' : ''}${isCurrentPeriod ? ' is-current' : ''}" data-drp-today="1">現在</button>
        <button type="button" class="btn sm drp-nav-arrow${hasCustom || isAll ? ' hidden' : ''}" data-drp-shift="1" title="下一區間" aria-label="下一區間">▶</button>
      </div>
    ` : '';

    // 2. Period scale segmented tabs ([日 | 週 | 月 | 年 | 全部])
    const rangeTabsHtml = `
      <div class="stats-pop-range-row">
        <div class="stats-range-tabs${isLedger ? ' lstats-range-tabs' : ''}">
          ${[
            ['daily', '日'],
            ['weekly', '週'],
            ['monthly', '月'],
            ['yearly', '年'],
            ['all', '全部']
          ].map(([rk, rl]) => `
            <button type="button" class="stats-seg-btn${!hasCustom && range === rk ? ' active' : ''}" data-drp-range="${rk}">${rl}</button>
          `).join('')}
        </div>
      </div>
    `;

    // 3. Inline calendar body (Month / Year / Day view depending on scale & picking state)
    let calBodyHtml = '';
    if (!drPickingField && !hasCustom && range === 'monthly') {
      const todayYm = todayVal.slice(0, 7);
      const selYm = anchorDate.slice(0, 7);
      const mCells = [];
      for (let mo = 1; mo <= 12; mo++) {
        const ym = `${y}-${pad2(mo)}`;
        const cls = ['stats-cal-period-btn'];
        if (ym === todayYm) cls.push('is-today');
        if (ym === selYm) cls.push('is-selected');
        mCells.push(`<button type="button" class="${cls.join(' ')}" data-drp-month="${ym}">${mo}月</button>`);
      }
      calBodyHtml = `
        <div class="stats-cal-head">
          <button type="button" class="stats-cal-nav-btn" data-drp-cal-nav="-12" title="上一年" aria-label="上一年">◀</button>
          <span class="stats-cal-title">${y} 年</span>
          <button type="button" class="stats-cal-nav-btn" data-drp-cal-nav="12" title="下一年" aria-label="下一年">▶</button>
        </div>
        <div class="stats-cal-period-grid">${mCells.join('')}</div>
      `;
    } else if (!drPickingField && !hasCustom && range === 'yearly') {
      const todayY = Number(todayVal.slice(0, 4));
      const selY = Number(anchorDate.slice(0, 4));
      const startY = Math.floor((y - 2020) / 12) * 12 + 2020;
      const endY = startY + 11;
      const yCells = [];
      for (let yr = startY; yr <= endY; yr++) {
        const cls = ['stats-cal-period-btn'];
        if (yr === todayY) cls.push('is-today');
        if (yr === selY) cls.push('is-selected');
        yCells.push(`<button type="button" class="${cls.join(' ')}" data-drp-year="${yr}">${yr}</button>`);
      }
      calBodyHtml = `
        <div class="stats-cal-head">
          <button type="button" class="stats-cal-nav-btn" data-drp-cal-nav="-144" title="前 12 年" aria-label="前 12 年">◀</button>
          <span class="stats-cal-title">${startY} – ${endY}</span>
          <button type="button" class="stats-cal-nav-btn" data-drp-cal-nav="144" title="後 12 年" aria-label="後 12 年">▶</button>
        </div>
        <div class="stats-cal-period-grid">${yCells.join('')}</div>
      `;
    } else {
      const firstDow = new Date(y, m - 1, 1).getDay();
      const daysInMonth = new Date(y, m, 0).getDate();
      const totalCells = Math.ceil((firstDow + daysInMonth) / 7) * 7;
      const cells = [];
      for (let i = 0; i < totalCells; i++) {
        const dt = new Date(y, m - 1, 1 - firstDow + i);
        const ymd = formatYmdLocal(dt);
        const isOut = dt.getMonth() + 1 !== m;
        const cls = ['stats-cal-day'];
        if (isOut) cls.push('is-out');
        if (ymd === todayVal) cls.push('is-today');
        if (hasCustom) {
          if (dateFrom && ymd === dateFrom) cls.push('is-range-start');
          if (dateTo && ymd === dateTo) cls.push('is-range-end');
          if (dateFrom && dateTo && ymd > dateFrom && ymd < dateTo) cls.push('is-in-range');
        } else if (range !== 'all') {
          if (ymd === anchorDate) cls.push('is-selected');
          else if ((range === 'weekly' || range === 'monthly') && win.startDate && win.endDate && ymd >= win.startDate && ymd <= win.endDate) {
            cls.push('is-in-range');
          }
        }
        cells.push(`<button type="button" class="${cls.join(' ')}" data-drp-day="${ymd}">${dt.getDate()}</button>`);
      }
      const hintHtml = drPickingField === 'from'
        ? '<div class="stats-cal-pick-hint">請點選起始日期</div>'
        : (drPickingField === 'to' ? '<div class="stats-cal-pick-hint">請點選結束日期</div>' : '');

      calBodyHtml = `
        <div class="stats-cal-head">
          <button type="button" class="stats-cal-nav-btn" data-drp-cal-nav="-12" title="上一年" aria-label="上一年">«</button>
          <button type="button" class="stats-cal-nav-btn" data-drp-cal-nav="-1" title="上一月" aria-label="上一月">◀</button>
          <span class="stats-cal-title">${y} 年 ${m} 月</span>
          <button type="button" class="stats-cal-nav-btn" data-drp-cal-nav="1" title="下一月" aria-label="下一月">▶</button>
          <button type="button" class="stats-cal-nav-btn" data-drp-cal-nav="12" title="下一年" aria-label="下一年">»</button>
        </div>
        ${hintHtml}
        <div class="stats-cal-weekdays"><span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span></div>
        <div class="stats-cal-grid">${cells.join('')}</div>
      `;
    }

    // 4. Custom start/end range boxes
    const boxesHtml = `
      <div class="filter-date-range-row stats-dr-box-row">
        <div class="filter-date-input-box${drPickingField === 'from' ? ' is-picking' : ''}">
          <button type="button" class="filter-date-pick-btn${dateFrom ? ' has-value' : ''}" data-drp-pick="from">${dateFrom || '起始日期'}</button>
          <button type="button" class="filter-date-clear-btn${dateFrom ? '' : ' hidden'}" data-drp-clear="from" aria-label="清除起始日期" title="清除">×</button>
        </div>
        <span class="filter-date-sep" aria-hidden="true">～</span>
        <div class="filter-date-input-box${drPickingField === 'to' ? ' is-picking' : ''}">
          <button type="button" class="filter-date-pick-btn${dateTo ? ' has-value' : ''}" data-drp-pick="to">${dateTo || '結束日期'}</button>
          <button type="button" class="filter-date-clear-btn${dateTo ? '' : ' hidden'}" data-drp-clear="to" aria-label="清除結束日期" title="清除">×</button>
        </div>
      </div>
    `;

    // 5. 5 compact single-row preset chips
    const activePreset = detectActivePreset(range, anchorDate, dateFrom, dateTo, todayVal);
    const presetsHtml = `
      <div class="filter-date-presets">
        ${[
          ['today', '今日'],
          ['last7', '近7天'],
          ['last30', '近30天'],
          ['last90', '近90天'],
          ['thisQuarter', '本季']
        ].map(([pk, pl]) => `
          <button type="button" class="chip filter-preset-chip${activePreset === pk ? ' active' : ''}" data-drp-preset="${pk}">${pl}</button>
        `).join('')}
      </div>
    `;

    containerEl.innerHTML = `
      <div class="drp-panel${isLedger ? ' is-ledger' : ''}${isInline ? ' is-inline' : ''}">
        ${inlineNavHtml}
        ${rangeTabsHtml}
        <div class="stats-inline-cal${isLedger ? ' is-ledger' : ''}">${calBodyHtml}</div>
        ${boxesHtml}
        ${presetsHtml}
      </div>
    `;
  }

  function emitChange(next, reason, shouldClose = false) {
    if (shouldClose) {
      drPickingField = null;
      if (typeof onRequestClose === 'function') onRequestClose();
    }
    if (typeof onChange === 'function') {
      onChange(next, { reason, shouldClose });
    }
    render();
  }

  containerEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const st = getState();
    const todayVal = getTodayStr();
    const curRange = st.range || 'monthly';
    const curAnchor = st.anchorDate || todayVal;
    const curFrom = st.dateFrom || null;
    const curTo = st.dateTo || null;

    // Inline shift ◀ / ▶
    const shiftBtn = e.target.closest('[data-drp-shift]');
    if (shiftBtn) {
      const delta = Number(shiftBtn.dataset.drpShift) || 0;
      const nextAnchor = shiftPeriodAnchor(curRange, curAnchor, delta);
      const d = parseYmdLocal(nextAnchor);
      if (d) { calYear = d.getFullYear(); calMonth = d.getMonth() + 1; }
      emitChange({ range: curRange, anchorDate: nextAnchor, dateFrom: null, dateTo: null }, 'nav', false);
      return;
    }

    // Inline "現在"
    if (e.target.closest('[data-drp-today]')) {
      drPickingField = null;
      const d = parseYmdLocal(todayVal);
      if (d) { calYear = d.getFullYear(); calMonth = d.getMonth() + 1; }
      emitChange({ range: curRange, anchorDate: todayVal, dateFrom: null, dateTo: null }, 'today', false);
      return;
    }

    // Range scale tab ([日 | 週 | 月 | 年 | 全部])
    const rangeBtn = e.target.closest('[data-drp-range]');
    if (rangeBtn) {
      const nextRange = rangeBtn.dataset.drpRange;
      drPickingField = null;
      const d = parseYmdLocal(curAnchor) || new Date();
      calYear = d.getFullYear();
      calMonth = d.getMonth() + 1;
      const closeAfter = !isInline && nextRange === 'all';
      emitChange({ range: nextRange, anchorDate: curAnchor, dateFrom: null, dateTo: null }, 'range', closeAfter);
      return;
    }

    // Calendar navigation (« ◀ ▶ »)
    const calNavBtn = e.target.closest('[data-drp-cal-nav]');
    if (calNavBtn) {
      ensureCalYm();
      const delta = Number(calNavBtn.dataset.drpCalNav) || 0;
      const dt = new Date(calYear, calMonth - 1 + delta, 1);
      calYear = dt.getFullYear();
      calMonth = dt.getMonth() + 1;
      render();
      return;
    }

    // Month picker cell
    const moBtn = e.target.closest('[data-drp-month]');
    if (moBtn) {
      const ym = moBtn.dataset.drpMonth;
      if (!ym) return;
      const nextAnchor = `${ym}-01`;
      const d = parseYmdLocal(nextAnchor);
      if (d) { calYear = d.getFullYear(); calMonth = d.getMonth() + 1; }
      emitChange({ range: 'monthly', anchorDate: nextAnchor, dateFrom: null, dateTo: null }, 'month', !isInline);
      return;
    }

    // Year picker cell
    const yrBtn = e.target.closest('[data-drp-year]');
    if (yrBtn) {
      const yr = yrBtn.dataset.drpYear;
      if (!yr) return;
      const nextAnchor = `${yr}-01-01`;
      calYear = Number(yr);
      calMonth = 1;
      emitChange({ range: 'yearly', anchorDate: nextAnchor, dateFrom: null, dateTo: null }, 'year', !isInline);
      return;
    }

    // Day picker cell
    const dayBtn = e.target.closest('[data-drp-day]');
    if (dayBtn) {
      const ymd = dayBtn.dataset.drpDay;
      if (!ymd) return;
      const d = parseYmdLocal(ymd);
      if (d) { calYear = d.getFullYear(); calMonth = d.getMonth() + 1; }
      if (drPickingField === 'from') {
        const pair = normalizePair(ymd, curTo);
        drPickingField = 'to';
        emitChange({ range: curRange, anchorDate: curAnchor, dateFrom: pair.from, dateTo: pair.to }, 'from', false);
      } else if (drPickingField === 'to') {
        const pair = normalizePair(curFrom, ymd);
        drPickingField = null;
        emitChange({ range: curRange, anchorDate: curAnchor, dateFrom: pair.from, dateTo: pair.to }, 'to', !isInline);
      } else {
        const effRange = curRange === 'all' ? 'daily' : curRange;
        emitChange({ range: effRange, anchorDate: ymd, dateFrom: null, dateTo: null }, 'day', !isInline);
      }
      return;
    }

    // Pick 'from' or 'to' field focus
    const pickBtn = e.target.closest('[data-drp-pick]');
    if (pickBtn) {
      const which = pickBtn.dataset.drpPick;
      drPickingField = drPickingField === which ? null : which;
      const targetVal = which === 'from' ? curFrom : curTo;
      if (drPickingField && targetVal) {
        const d = parseYmdLocal(targetVal);
        if (d) { calYear = d.getFullYear(); calMonth = d.getMonth() + 1; }
      }
      render();
      return;
    }

    // Clear single bound ('from' or 'to')
    const clrBtn = e.target.closest('[data-drp-clear]');
    if (clrBtn) {
      const which = clrBtn.dataset.drpClear;
      const pair = which === 'from' ? normalizePair(null, curTo) : normalizePair(curFrom, null);
      emitChange({ range: curRange, anchorDate: curAnchor, dateFrom: pair.from, dateTo: pair.to }, which === 'from' ? 'clearFrom' : 'clearTo', false);
      return;
    }

    // Quick preset chip
    const pBtn = e.target.closest('[data-drp-preset]');
    if (pBtn) {
      const preset = pBtn.dataset.drpPreset;
      drPickingField = null;
      if (preset === 'today') {
        const d = parseYmdLocal(todayVal);
        if (d) { calYear = d.getFullYear(); calMonth = d.getMonth() + 1; }
        emitChange({ range: 'daily', anchorDate: todayVal, dateFrom: null, dateTo: null }, 'preset', !isInline);
        return;
      }
      const { from, to } = computeDatePresetRange(preset, todayVal);
      const d = parseYmdLocal(from || todayVal);
      if (d) { calYear = d.getFullYear(); calMonth = d.getMonth() + 1; }
      emitChange({ range: curRange, anchorDate: curAnchor, dateFrom: from, dateTo: to }, 'preset', !isInline);
    }
  });

  render();

  return {
    syncFromState({ resetView = false } = {}) {
      if (resetView) {
        drPickingField = null;
        const st = getState();
        const d = parseYmdLocal(st.dateFrom || st.anchorDate || getTodayStr()) || new Date();
        calYear = d.getFullYear();
        calMonth = d.getMonth() + 1;
      }
      render();
    },
    resetPicking() {
      drPickingField = null;
      render();
    }
  };
}
