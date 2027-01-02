/**
 * PomodoroTaskWeb — Statistics & Custom Cross-Analysis UI Controller (v2.2.0)
 * Extracted from app.js for modular maintenance; shares identical createStatsUI(deps)
 * contract with PomodoroTaskClock desktop UI.
 */

import { createDateRangePicker } from './date-range-picker.js';

export function createStatsUI(deps) {
  const {
    statsCharts,
    fetchStatsSnapshot,
    getRange,
    getAnchorDate,
    getDateRange = null,
    getTodayStr,
    getDayStartHour,
    getStatsTimeMode = () => 'focus',
    escapeHtml = statsCharts.escapeHtml,
    showToast = () => {},
    onSnapshotRefreshed = null,
    onOpenStatsButton = null,
    getMobileOverviewDomain = null,
    setMobileOverviewDomain = null,
    getMobileTaskOverviewRange = null,
    onOpenMobileOverviewRangePicker = null,
    renderMobileLedgerOverview = null,
    onOpenLedgerStats = null,
    onOpenTaskStatsFromOverview = null,
    onToggleLedgerShowAmount = null,
    isStatsDomainTasks = null,
    onStatsModalClosed = null
  } = deps;

  // ---------- Phase 5.1 & 5.2: Pure Native SVG Statistics Charts & `#Tag` Suggestions ----------
  const statsState = {
    activeSection: 'overview', // overview | custom
    range: 'weekly', // daily | weekly | monthly | yearly | all
    anchorDate: null,
    dateFrom: null,
    dateTo: null,
    dateRangePopOpen: false,
    donutMetric: 'focus', // focus | completed | total
    trendMetric: 'focus', // focus | completed
    catViewMode: 'group', // group (top-level parent) | flat (all hierarchy items)
    includeUncat: true, // whether uncategorized tasks/sessions are included in stats
    drillParentSyncId: null, // when set in 'group' mode, drill down into this parent's children
    mobileTab: 'category', // category | tag | trend
    activeCatSlice: -1,
    activeTagSlice: -1,
    activeTrendIdx: -1,
    expandedTopParentKey: null,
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
    presetBlockExpanded: true,
    catBlockExpanded: true,
    tagBlockExpanded: true,
    expandedCatGroups: new Set(),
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
      statsState.snapshot = await fetchStatsSnapshot();
    }
    return statsState.snapshot;
  }

  let detailTagSuggestMode = 'frequent';
  let detailRefBlurTimer = null;

  async function renderDetailHashTagSuggestions() {
    const container = document.getElementById('detailHashTagSuggestions');
    const input = document.getElementById('detailRefCode');
    if (!container || !input) return;

    try {
      const snap = await ensureStatsSnapshot(false);
      const isFocused = document.activeElement === input;
      const selectedTags = statsCharts.extractHashTags(input.value);
      const allTags = statsCharts.collectAllHashTags(snap.tasks, snap.categories);
      const frequentTags = statsCharts.collectRecentFrequentHashTags(snap.tasks, {
        limit: 12,
        days: 30,
        todayYmd: getTodayStr(),
        dayStartHour: getDayStartHour(),
        categories: snap.categories
      });
      const resolved = statsCharts.resolveTagSuggestionList({
        text: input.value,
        cursorPos: input.selectionStart,
        isFocused,
        allTags,
        frequentTags,
        selectedTags,
        limit: 12
      });
      detailTagSuggestMode = resolved.mode;
      const displayTags = resolved.tags;

      if (!displayTags.length) {
        container.classList.add('hidden');
        container.innerHTML = '';
        return;
      }

      const currentTagsLower = new Set(selectedTags.map((t) => t.toLowerCase()));
      container.innerHTML = displayTags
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
      // Remove matching `#tag` token cleanly (always takes priority over prefix mode)
      const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^|[\\s,，、;；])#${escaped}(?=$|[\\s,，、;；#])`, 'gi');
      const cleaned = currentVal.replace(re, '$1').replace(/\s{2,}/g, ' ').trim();
      const next = cleaned ? (cleaned.length < 64 ? `${cleaned} ` : cleaned) : '';
      input.value = next;
      if (typeof input.setSelectionRange === 'function') {
        input.setSelectionRange(next.length, next.length);
      }
      renderDetailHashTagSuggestions();
      return;
    }

    const activePrefix = detailTagSuggestMode === 'prefix'
      ? statsCharts.extractActiveHashPrefix(currentVal, input.selectionStart)
      : null;
    if (activePrefix && lowerTarget.startsWith(activePrefix.prefix.toLowerCase())) {
      const replacement = `#${tag}`;
      const before = currentVal.slice(0, activePrefix.start);
      const after = currentVal.slice(activePrefix.end);
      const needSep = !after || !/^[\s,，、;；]/.test(after);
      const base = `${before}${replacement}${after}`;
      if (base.length > 64) {
        showToast('編號／標籤欄位最多 64 字元');
        return;
      }
      const sep = needSep && base.length + 1 <= 64 ? ' ' : '';
      const candidate = `${before}${replacement}${sep}${after}`;
      input.value = candidate;
      const caret = Math.min(candidate.length, (before + replacement + sep).length);
      if (typeof input.setSelectionRange === 'function') {
        input.setSelectionRange(caret, caret);
      }
      renderDetailHashTagSuggestions();
      return;
    }

    const trimmed = currentVal.trim();
    const base = trimmed ? `${trimmed} #${tag}` : `#${tag}`;
    if (base.length > 64) {
      showToast('編號／標籤欄位最多 64 字元');
      return;
    }
    const next = base.length + 1 <= 64 ? `${base} ` : base;
    input.value = next;
    if (typeof input.setSelectionRange === 'function') {
      input.setSelectionRange(next.length, next.length);
    }
    renderDetailHashTagSuggestions();
  }

  async function refreshStatsViews() {
    try {
      const snap = await ensureStatsSnapshot(true);
      if (typeof onSnapshotRefreshed === 'function') {
        onSnapshotRefreshed(snap);
      }
      renderMobileStatsOverview(snap);
      const modal = document.getElementById('statsModal');
      if (modal && !modal.classList.contains('hidden') && (!isStatsDomainTasks || isStatsDomainTasks())) {
        renderStatsModalContent();
      }
    } catch (err) {
      console.error('Stats refresh failed:', err);
    }
  }

  function renderMobileStatsOverview(snap) {
    const card = document.getElementById('mobileStatsOverviewCard');
    if (!card) return;

    const overviewDomain = getMobileOverviewDomain ? getMobileOverviewDomain() : 'tasks';
    if (overviewDomain === 'ledger' && typeof renderMobileLedgerOverview === 'function') {
      renderMobileLedgerOverview(card);
      return;
    }
    card.classList.remove('is-ledger-overview');
    if (!snap) return;

    const dayStartHour = getDayStartHour();
    const ovOverride = getMobileTaskOverviewRange ? getMobileTaskOverviewRange() : null;
    const effRange = ovOverride?.range || getRange();
    const effAnchor = ovOverride?.anchorDate || getAnchorDate() || getTodayStr();
    const data = statsCharts.computeStatsData({
      categories: snap.categories,
      tasks: snap.tasks,
      sessions: snap.sessions,
      range: effRange,
      anchorDate: effAnchor,
      dayStartHour,
      statsTimeMode: getStatsTimeMode()
    });

    const periodText = effRange === 'all' ? '全部紀錄' : data.window.shortLabel;
    const catFocus = data.categoryCharts.focus;
    const barHtml = statsCharts.renderMiniStackedBarHTML(catFocus.items, catFocus.total);

    const focusValText = statsCharts.formatMinutesShort(data.kpi.totalFocusMinutes);
    const pomoValText = `${data.kpi.totalPomodoros}顆`;
    const taskValText = `${data.kpi.completedTasks}/${data.kpi.totalTasks}`;
    const isWideNums = focusValText.length >= 7 || pomoValText.length >= 7 || taskValText.length >= 7;

    const headLeftHtml = getMobileOverviewDomain
      ? `
        <div class="mobile-overview-domain-tabs" role="tablist" aria-label="概覽類型">
          <button type="button" class="mobile-overview-domain-btn active" data-overview-domain="tasks" role="tab" aria-selected="true">任務</button>
          <button type="button" class="mobile-overview-domain-btn" data-overview-domain="ledger" role="tab" aria-selected="false">帳務</button>
        </div>
      `
      : `<span>概覽</span>`;

    const calIconSvg = `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><line x1="3" y1="9.5" x2="21" y2="9.5"/><line x1="8" y1="2.5" x2="8" y2="6.5"/><line x1="16" y1="2.5" x2="16" y2="6.5"/></svg>`;
    const headRightHtml = onOpenMobileOverviewRangePicker
      ? `<button type="button" class="mobile-stats-period-btn" id="btnMobileOverviewRange" title="切換概覽統計區間"><span>${escapeHtml(periodText)}</span>${calIconSvg}</button>`
      : `<span class="mobile-stats-period">${escapeHtml(periodText)}</span>`;

    card.innerHTML = `
      <div class="mobile-stats-head">
        ${headLeftHtml}
        ${headRightHtml}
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

  async function openStatsModal(initialSection = 'overview', opts = {}) {
    statsState.activeSection = initialSection === 'custom' ? 'custom' : 'overview';
    if (opts && opts.overrideWindow) {
      statsState.range = opts.overrideWindow.range || 'weekly';
      statsState.anchorDate = opts.overrideWindow.anchorDate || getTodayStr();
      statsState.dateFrom = null;
      statsState.dateTo = null;
    } else {
      statsState.range = getRange() || 'weekly';
      statsState.anchorDate = getAnchorDate() || getTodayStr();
      const dr = typeof getDateRange === 'function' ? (getDateRange() || {}) : {};
      statsState.dateFrom = dr.dateFrom || null;
      statsState.dateTo = dr.dateTo || null;
    }
    statsState.dateRangePopOpen = false;
    document.getElementById('taskStatsDateRangePop')?.classList.add('hidden');
    document.getElementById('btnTaskStatsDateRange')?.setAttribute('aria-expanded', 'false');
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
    document.getElementById('taskStatsRoot')?.classList.remove('hidden');
    document.getElementById('ledgerStatsRoot')?.classList.add('hidden');
    document.querySelectorAll('#statsDomainTabs [data-stats-domain]').forEach((b) => {
      const act = b.dataset.statsDomain === 'tasks';
      b.classList.toggle('active', act);
      b.setAttribute('aria-selected', act ? 'true' : 'false');
    });
    if (card) {
      card.style.transform = '';
      card.classList.remove('sheet-dragging', 'is-ledger-stats');
    }
    if (modal) {
      modal.style.opacity = '';
      modal.classList.remove('hidden');
    }
  }

  let taskStatsDatePicker = null;

  function closeStatsModal() {
    statsState.dateRangePopOpen = false;
    taskStatsDatePicker?.resetPicking();
    document.getElementById('taskStatsDateRangePop')?.classList.add('hidden');
    document.getElementById('btnTaskStatsDateRange')?.setAttribute('aria-expanded', 'false');
    const modal = document.getElementById('statsModal');
    const card = document.getElementById('statsModalCard');
    if (card) {
      card.style.transform = '';
      card.classList.remove('sheet-dragging', 'is-ledger-stats');
    }
    if (modal) {
      modal.style.opacity = '';
      modal.classList.add('hidden');
    }
    if (typeof onStatsModalClosed === 'function') {
      onStatsModalClosed();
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

    const hasCustom = Boolean(statsState.dateFrom || statsState.dateTo);
    const isAll = !hasCustom && statsState.range === 'all';

    // Sync shared range buttons
    document.querySelectorAll('#statsRangeTabs [data-stats-range]').forEach((btn) => {
      btn.classList.toggle('active', !hasCustom && btn.dataset.statsRange === statsState.range);
    });

    // Sync shared date nav (keep visible in custom & all modes so calendar icon stays reachable)
    const todayVal = getTodayStr();
    const win = statsCharts.getTaskStatsWindow({
      range: statsState.range,
      anchorDate: statsState.anchorDate || todayVal,
      dateFrom: statsState.dateFrom,
      dateTo: statsState.dateTo,
      todayStr: todayVal
    });
    const curWin = !hasCustom && !isAll
      ? statsCharts.getTaskStatsWindow({ range: statsState.range, anchorDate: todayVal, todayStr: todayVal })
      : null;
    const isCurrentPeriod = Boolean(curWin && curWin.startDate === win.startDate && curWin.endDate === win.endDate);
    const dateNav = document.getElementById('statsDateNav');
    const dateLabel = document.getElementById('statsDateLabel');
    if (dateNav && dateLabel) {
      dateNav.classList.remove('hidden');
      dateNav.classList.toggle('is-custom-range', hasCustom);
      dateNav.classList.toggle('is-all-mode', isAll);
      dateLabel.textContent = hasCustom ? win.shortLabel : (isAll ? '全部紀錄' : win.label);
    }
    document.getElementById('btnStatsPrev')?.classList.toggle('hidden', hasCustom || isAll);
    document.getElementById('btnStatsNext')?.classList.toggle('hidden', hasCustom || isAll);
    const todayBtn = document.getElementById('btnStatsToday');
    if (todayBtn) {
      todayBtn.classList.toggle('hidden', isAll);
      todayBtn.classList.toggle('is-current', isCurrentPeriod);
    }
    document.getElementById('btnTaskStatsDateRange')?.classList.toggle('has-value', hasCustom);
    taskStatsDatePicker?.syncFromState();

    if (isCustom) {
      renderCustomStatsSection();
      return;
    }

    const dayStartHour = getDayStartHour();
    const data = statsCharts.computeStatsData({
      categories: snap.categories,
      tasks: snap.tasks,
      sessions: snap.sessions,
      range: statsState.range,
      anchorDate: statsState.anchorDate || getTodayStr(),
      dateFrom: statsState.dateFrom,
      dateTo: statsState.dateTo,
      dayStartHour,
      includeUncat: statsState.includeUncat,
      statsTimeMode: getStatsTimeMode()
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

    // Sync donut metric pills (desktop toolbar + mobile in-card pills)
    document.querySelectorAll('#statsOverviewSection [data-donut-metric]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.donutMetric === statsState.donutMetric);
    });

    // Sync trend metric pills
    document.querySelectorAll('#statsTrendMetricPills [data-trend-metric]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.trendMetric === statsState.trendMetric);
    });

    // Render KPI Strip (Option A: Unified Metric Strip)
    const kpiGrid = document.getElementById('statsKpiGrid');
    if (kpiGrid) {
      const timeHintParts = [];
      if (data.kpi.manualMinutes > 0) timeHintParts.push(`補記 ${statsCharts.formatMinutesShort(data.kpi.manualMinutes)}`);
      if (data.kpi.breakMinutes > 0) timeHintParts.push(`休息 ${statsCharts.formatMinutesShort(data.kpi.breakMinutes)}`);
      const manualHint = timeHintParts.length > 0
        ? `含${timeHintParts.join('・')}`
        : (data.kpi.statsTimeMode === 'cycle' ? '專注＋休息累計' : '專注計時累計');
      kpiGrid.innerHTML = `
        <div class="stats-kpi-box">
          <span class="stats-kpi-label"><i class="kpi-dot" style="background:#6e9e83"></i>總投入時間</span>
          <span class="stats-kpi-val is-accent">${escapeHtml(statsCharts.formatMinutesShort(data.kpi.totalFocusMinutes))}</span>
          <span class="stats-kpi-sub" title="${escapeHtml(manualHint)}">${escapeHtml(manualHint)}</span>
        </div>
        <div class="stats-kpi-box">
          <span class="stats-kpi-label"><i class="kpi-dot" style="background:#e05a47"></i>完成番茄數</span>
          <span class="stats-kpi-val">${data.kpi.totalPomodoros} <span class="kpi-unit">顆</span></span>
          <span class="stats-kpi-sub">完整專注階段</span>
        </div>
        <div class="stats-kpi-box">
          <span class="stats-kpi-label"><i class="kpi-dot" style="background:#6685b2"></i>任務完成率</span>
          <span class="stats-kpi-val is-accent">${data.kpi.completionRate}%</span>
          <span class="stats-kpi-sub">已完成 ${data.kpi.completedTasks} / 全部 ${data.kpi.totalTasks}</span>
        </div>
      `;
    }

    renderStatsDonuts();
    renderStatsTrend();
    renderStatsTopParents();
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
      const hasDedupDiff = Boolean(
        data.tagCharts.hasMultiTag && tagData.dedupTotal != null && tagData.dedupTotal !== tagData.total
      );
      const centerSubLabel = hasDedupDiff
        ? (metric === 'focus' ? '實際投入' : metric === 'completed' ? '實際完成' : '實際筆數')
        : '';
      const footnote = hasDedupDiff
        ? `※ 部分任務含複數 #標籤，各標籤分別計入（累計加總 ${statsCharts.formatMetricValue(tagData.total, metric)}），中心為去重後實際合計`
        : (data.tagCharts.hasMultiTag ? '註：單一任務含多個 #標籤 時，各標籤皆各別計入完整數值' : '');
      tagMount.innerHTML = statsCharts.renderDonutChartHTML({
        chartKey: 'tag',
        items: tagData.items,
        total: tagData.total,
        centerTotal: tagData.dedupTotal != null ? tagData.dedupTotal : tagData.total,
        centerSubLabel,
        metric,
        activeIndex: statsState.activeTagSlice,
        emptyText: '此區間尚無 #標籤 資料',
        emptyHint: '在任務詳情「編號 / 標籤」欄位輸入 #開頭標籤（如 #緊急 #專案A）即可自動統計',
        footnote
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

  function renderStatsTopParents() {
    const data = statsState.computed;
    const card = document.getElementById('statsTopParentsCard');
    const mount = document.getElementById('statsTopParentsMount');
    if (!card || !mount) return;
    const items = (data && Array.isArray(data.topParentProjects)) ? data.topParentProjects : [];
    if (!items.length) {
      card.classList.add('hidden');
      mount.innerHTML = '';
      return;
    }
    if (statsState.expandedTopParentKey && !items.some((it) => (it.key || String(it.taskId)) === statsState.expandedTopParentKey)) {
      statsState.expandedTopParentKey = null;
    }
    card.classList.remove('hidden');
    mount.innerHTML = statsCharts.renderTopParentProjectsHTML({
      items,
      expandedKey: statsState.expandedTopParentKey
    });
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

    const dayStartHour = getDayStartHour();
    const data = statsCharts.computeCustomStatsData({
      categories: snap.categories,
      tasks: snap.tasks,
      sessions: snap.sessions,
      range: statsState.range,
      anchorDate: statsState.anchorDate || getTodayStr(),
      dateFrom: statsState.dateFrom,
      dateTo: statsState.dateTo,
      dayStartHour,
      selectedCategoryKeys: customStatsState.categoryKeys,
      selectedTags: customStatsState.tags,
      tagMode: customStatsState.tagMode,
      tagGroups: customStatsState.tagGroups,
      statsTimeMode: getStatsTimeMode()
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
    const block = document.getElementById('customPresetFilterBlock');
    const countEl = document.getElementById('customPresetCount');
    const toggleBtn = document.getElementById('btnToggleCustomPresetBlock');
    if (!container) return;
    const presets = customStatsState.presets || [];
    const hasPresets = presets.length > 0;
    const isExpanded = customStatsState.presetBlockExpanded;
    if (countEl) {
      countEl.textContent = hasPresets ? `(${presets.length})` : '';
    }
    if (block) {
      block.classList.toggle('sub-collapsed', !isExpanded);
      block.classList.toggle('is-empty', !hasPresets);
    }
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
    }
    container.classList.toggle('hidden', !hasPresets || !isExpanded);
    if (!hasPresets) {
      container.innerHTML = '';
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
        const checkedChildren = group.children.filter((ch) => selectedSet.has(ch.key));
        const checkedCount = checkedChildren.length;
        const allChecked = childKeys.length > 0 && checkedCount === childKeys.length;
        const someChecked = checkedCount > 0 && !allChecked;
        const isExpanded = customStatsState.expandedCatGroups.has(group.key);

        let summaryText = '無';
        let summaryCls = 'is-none';
        let summaryTitle = '尚未勾選細項';
        if (allChecked) {
          summaryText = '全選';
          summaryCls = 'is-all';
          summaryTitle = '已全選此大類所有細項';
        } else if (checkedCount > 0) {
          const names = checkedChildren.map((ch) => ch.name);
          summaryText = names.length <= 2
            ? names.join('、')
            : `${names.slice(0, 2).join('、')}…(+${names.length - 2})`;
          summaryCls = 'is-partial';
          summaryTitle = names.join('、');
        }

        return `
          <div class="custom-cat-group${isExpanded ? ' is-expanded' : ' is-collapsed'}" data-parent-group="${escapeHtml(group.key)}">
            <div class="custom-cat-parent-header">
              <label class="custom-cat-parent-check${allChecked ? ' checked' : ''}" title="全選／取消此大類">
                <input type="checkbox" data-custom-cat-parent="${escapeHtml(group.key)}" data-group-keys="${escapeHtml(JSON.stringify(allGroupKeys))}" ${allChecked ? 'checked' : ''} data-indeterminate="${someChecked ? '1' : '0'}">
                <span class="color-dot" style="background:${escapeHtml(group.color)}"></span>
              </label>
              <button type="button" class="custom-cat-parent-toggle" data-toggle-cat-group="${escapeHtml(group.key)}" aria-expanded="${isExpanded ? 'true' : 'false'}">
                <span class="custom-cat-parent-name">${escapeHtml(group.name)}</span>
                ${!isExpanded ? `<span class="custom-cat-group-summary ${summaryCls}" title="${escapeHtml(summaryTitle)}">${escapeHtml(summaryText)}</span>` : ''}
                <span class="custom-cat-group-chevron" aria-hidden="true">${isExpanded ? '▾' : '▸'}</span>
              </button>
            </div>
            ${isExpanded ? `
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
            ` : ''}
          </div>
        `;
      }).join('');

      catTreeMount.querySelectorAll('input[data-indeterminate="1"]').forEach((cb) => {
        cb.indeterminate = true;
      });
    }

    // Sync tag OR / AND / NOR / CMB pills
    document.querySelectorAll('#customTagModePills [data-tag-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tagMode === customStatsState.tagMode);
    });

    // Render CMB group builder if tagMode === 'cmb'
    const isCmb = customStatsState.tagMode === 'cmb';
    const isNorMode = customStatsState.tagMode === 'nor';
    const cmbWrap = document.getElementById('customCmbWrap');
    const cmbGroupsMount = document.getElementById('customCmbGroupsMount');
    if (cmbWrap) cmbWrap.classList.toggle('hidden', !isCmb);

    let activeCmbGroup = null;
    if (isCmb && cmbGroupsMount) {
      activeCmbGroup = ensureActiveCmbGroup();
      cmbGroupsMount.innerHTML = customStatsState.tagGroups.map((grp, idx) => {
        const isAct = grp.id === activeCmbGroup.id;
        const grpLogic = grp.logic === 'and' ? 'and' : (grp.logic === 'nor' ? 'nor' : 'or');
        const isGrpNor = grpLogic === 'nor';
        const canDelete = customStatsState.tagGroups.length > 1;
        const tagChips = grp.tags.length > 0
          ? grp.tags.map((tg) => `
              <button type="button" class="cmb-group-tag-chip${isGrpNor ? ' is-nor-exclude' : ''}" data-cmb-rm-group="${escapeHtml(grp.id)}" data-cmb-rm-tag="${escapeHtml(tg)}" title="從此組移除 #${escapeHtml(tg)}">
                <span>${isGrpNor ? '− ' : ''}#${escapeHtml(tg)}</span>
                <span aria-hidden="true">×</span>
              </button>
            `).join('')
          : `<span class="cmb-group-empty">尚未加入標籤</span>`;

        return `
          <div class="cmb-group-card${isAct ? ' active' : ''}${isGrpNor ? ' is-nor' : ''}" data-cmb-select-group="${escapeHtml(grp.id)}">
            <div class="cmb-group-head">
              <span class="cmb-group-badge">組${idx + 1}</span>
              <input type="text" class="cmb-group-name-input" data-cmb-name-group="${escapeHtml(grp.id)}" maxlength="24" value="${escapeHtml(grp.name || '')}" placeholder="組名">
              <div class="cmb-logic-pills">
                <button type="button" class="cmb-logic-btn${grpLogic === 'or' ? ' active' : ''}" data-cmb-logic-group="${escapeHtml(grp.id)}" data-cmb-logic="or">OR</button>
                <button type="button" class="cmb-logic-btn${grpLogic === 'and' ? ' active' : ''}" data-cmb-logic-group="${escapeHtml(grp.id)}" data-cmb-logic="and">AND</button>
                <button type="button" class="cmb-logic-btn is-nor-btn${grpLogic === 'nor' ? ' active' : ''}" data-cmb-logic-group="${escapeHtml(grp.id)}" data-cmb-logic="nor" title="排除含任一所選標籤的任務">NOR</button>
              </div>
              ${canDelete ? `<button type="button" class="cmb-group-del-btn" data-cmb-del-group="${escapeHtml(grp.id)}" aria-label="刪除群組" title="刪除群組">×</button>` : ''}
            </div>
            <div class="cmb-group-tags">${tagChips}</div>
          </div>
        `;
      }).join('');
    }

    const isNorTarget = isNorMode || (isCmb && activeCmbGroup?.logic === 'nor');
    const tagInputEl = document.getElementById('customTagInput');
    if (tagInputEl) {
      tagInputEl.placeholder = isNorTarget
        ? '輸入要排除的 #標籤 後按 Enter（無標籤任務保留）'
        : '輸入 #標籤 後按 Enter 加入（如 #專案A）';
    }

    // Render single-row horizontally scrollable `#tag` chips:
    const tagChipsMount = document.getElementById('customTagChipsMount');
    if (tagChipsMount) {
      const activeTargetTags = isCmb ? (activeCmbGroup?.tags || []) : customStatsState.tags;
      const selectedMap = new Map();
      for (const tg of activeTargetTags) {
        selectedMap.set(tg.toLowerCase(), tg);
      }
      const livePrefix = statsCharts.normalizeTagInput(tagInputEl?.value || '');
      if (livePrefix) {
        const pLower = livePrefix.toLowerCase();
        const matches = statsCharts.collectAllHashTags(snap?.tasks || [], snap?.categories || [])
          .filter((tg) => tg.toLowerCase().startsWith(pLower))
          .slice(0, 12);
        if (!matches.length) {
          tagChipsMount.innerHTML = `<span class="custom-tag-empty">找不到「#${escapeHtml(livePrefix)}」開頭的標籤</span>`;
        } else {
          tagChipsMount.innerHTML = matches.map((display) => {
            const inActive = selectedMap.has(display.toLowerCase());
            return `
              <button type="button" class="custom-tag-chip${inActive ? ' active' : ''}${inActive && isNorTarget ? ' is-nor-exclude' : ''}" data-custom-tag="${escapeHtml(display)}" title="${inActive ? '已加入，點擊移除' : (isNorTarget ? `排除 #${escapeHtml(display)}` : `加入 #${escapeHtml(display)}`)}">
                <span>${inActive && isNorTarget ? '− ' : ''}#${escapeHtml(display)}</span>
                ${inActive ? '<span class="custom-tag-x" aria-hidden="true">×</span>' : ''}
              </button>
            `;
          }).join('');
        }
        return;
      }

      const topRangeMap = new Map();
      for (const item of data.topRangeTags || []) {
        topRangeMap.set(item.key, item);
      }

      const chipItems = [];
      if (!isCmb) {
        // In OR/AND/NOR mode, pin selected tags first (removable)
        for (const [k, display] of selectedMap.entries()) {
          const inRange = topRangeMap.has(k);
          chipItems.push(`
            <button type="button" class="custom-tag-chip active${isNorMode ? ' is-nor-exclude' : ''}${inRange ? '' : ' zero-in-range'}" data-custom-tag="${escapeHtml(display)}" title="${inRange ? '點擊取消選取' : '此區間無紀錄，點擊取消選取'}">
              <span>${isNorMode ? '− ' : ''}#${escapeHtml(display)}</span>
              <span class="custom-tag-x" aria-hidden="true">×</span>
            </button>
          `);
        }
        for (const item of data.topRangeTags || []) {
          if (selectedMap.has(item.key)) continue;
          chipItems.push(`
            <button type="button" class="custom-tag-chip" data-custom-tag="${escapeHtml(item.display)}" title="${isNorMode ? `排除 #${escapeHtml(item.display)}` : `加入 #${escapeHtml(item.display)}`}">
              <span>#${escapeHtml(item.display)}</span>
            </button>
          `);
        }
      } else {
        // In CMB mode, show top 12 range tags; highlight ones already in active group
        for (const item of data.topRangeTags || []) {
          const inActiveGrp = selectedMap.has(item.key);
          chipItems.push(`
            <button type="button" class="custom-tag-chip${inActiveGrp ? ' active' : ''}${inActiveGrp && isNorTarget ? ' is-nor-exclude' : ''}" data-custom-tag="${escapeHtml(item.display)}" title="${inActiveGrp ? '從目前群組移除' : '加入目前群組'}">
              <span>${inActiveGrp && isNorTarget ? '− ' : ''}#${escapeHtml(item.display)}</span>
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

    // Sync metric pills (desktop toolbar + mobile in-card pills)
    document.querySelectorAll('#statsCustomSection [data-custom-donut-metric]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.customDonutMetric === customStatsState.donutMetric);
    });

    // Render deduplicated KPI strip (Option A: Unified Metric Strip)
    const kpiGrid = document.getElementById('customStatsKpiGrid');
    if (kpiGrid) {
      const timeHintParts = [];
      if (data.kpi.manualMinutes > 0) timeHintParts.push(`補記 ${statsCharts.formatMinutesShort(data.kpi.manualMinutes)}`);
      if (data.kpi.breakMinutes > 0) timeHintParts.push(`休息 ${statsCharts.formatMinutesShort(data.kpi.breakMinutes)}`);
      const manualHint = timeHintParts.length > 0
        ? `含${timeHintParts.join('・')}`
        : (data.kpi.statsTimeMode === 'cycle' ? '專注＋休息（已去重）' : '已去重合計');
      kpiGrid.innerHTML = `
        <div class="stats-kpi-box">
          <span class="stats-kpi-label"><i class="kpi-dot" style="background:#6e9e83"></i>總投入時間</span>
          <span class="stats-kpi-val is-accent">${escapeHtml(statsCharts.formatMinutesShort(data.kpi.totalFocusMinutes))}</span>
          <span class="stats-kpi-sub" title="${escapeHtml(manualHint)}">${escapeHtml(manualHint)}</span>
        </div>
        <div class="stats-kpi-box">
          <span class="stats-kpi-label"><i class="kpi-dot" style="background:#e05a47"></i>完成番茄數</span>
          <span class="stats-kpi-val">${data.kpi.totalPomodoros} <span class="kpi-unit">顆</span></span>
          <span class="stats-kpi-sub">完整專注階段</span>
        </div>
        <div class="stats-kpi-box">
          <span class="stats-kpi-label"><i class="kpi-dot" style="background:#6685b2"></i>任務完成率</span>
          <span class="stats-kpi-val is-accent">${data.kpi.completionRate}%</span>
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
      } else if (data.tagCharts.isNorExclude) {
        tagSubEl.textContent = '排除後 #標籤';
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
      const hasDedupDiff = Boolean(
        data.tagCharts.hasMultiTag && tagData.dedupTotal != null && tagData.dedupTotal !== tagData.total
      );
      const centerSubLabel = hasDedupDiff
        ? (metric === 'focus' ? '實際投入' : metric === 'completed' ? '實際完成' : '實際筆數')
        : '';
      const footnote = hasDedupDiff
        ? `※ 部分任務${data.tagCharts.isCmbGroups ? '同時符合多組組合，各組合' : '含複數 #標籤，各標籤'}分別計入（累計加總 ${statsCharts.formatMetricValue(tagData.total, metric)}），中心為去重後實際合計`
        : (data.tagCharts.hasMultiTag ? '註：多標籤任務各別計入；上方 KPI 與合計趨勢已去重' : '');
      tagMount.innerHTML = statsCharts.renderDonutChartHTML({
        chartKey: 'custom-tag',
        items: tagData.items,
        total: tagData.total,
        centerTotal: tagData.dedupTotal != null ? tagData.dedupTotal : tagData.total,
        centerSubLabel,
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
      if (typeof onOpenStatsButton === 'function') {
        onOpenStatsButton();
      } else {
        openStatsModal();
      }
    });

    // Mobile timer-tab overview card domain switcher + "詳細圖表" & "自訂分析" buttons (delegated)
    document.getElementById('mobileStatsOverviewCard')?.addEventListener('click', async (e) => {
      const eyeBtn = e.target.closest('#btnMobileOverviewShowAmt');
      if (eyeBtn && onToggleLedgerShowAmount) {
        e.stopPropagation();
        await onToggleLedgerShowAmount();
        return;
      }
      const rangeBtn = e.target.closest('#btnMobileOverviewRange');
      if (rangeBtn && onOpenMobileOverviewRangePicker) {
        e.stopPropagation();
        const curDom = getMobileOverviewDomain ? getMobileOverviewDomain() : 'tasks';
        onOpenMobileOverviewRangePicker(rangeBtn, curDom);
        return;
      }
      const domBtn = e.target.closest('[data-overview-domain]');
      if (domBtn && setMobileOverviewDomain) {
        const nextDom = domBtn.dataset.overviewDomain === 'ledger' ? 'ledger' : 'tasks';
        setMobileOverviewDomain(nextDom);
        if (nextDom === 'ledger' && typeof renderMobileLedgerOverview === 'function') {
          await renderMobileLedgerOverview(document.getElementById('mobileStatsOverviewCard'));
        } else {
          const snap = await ensureStatsSnapshot(false);
          renderMobileStatsOverview(snap);
        }
        return;
      }
      const isCustom = Boolean(e.target.closest('#btnMobileOpenCustomStats'));
      const isDetail = Boolean(e.target.closest('#btnMobileOpenStats'));
      if (!isCustom && !isDetail) return;
      const curDom = getMobileOverviewDomain ? getMobileOverviewDomain() : 'tasks';
      if (curDom === 'ledger' && typeof onOpenLedgerStats === 'function') {
        onOpenLedgerStats(isCustom ? 'custom' : 'overview', { fromMobileOverview: true });
      } else if (typeof onOpenTaskStatsFromOverview === 'function') {
        onOpenTaskStatsFromOverview(isCustom ? 'custom' : 'overview');
      } else {
        openStatsModal(isCustom ? 'custom' : 'overview');
      }
    });

    // Main section tabs (總覽 | 自訂分析)
    document.getElementById('statsMainTabs')?.addEventListener('click', (e) => {
      if (isStatsDomainTasks && !isStatsDomainTasks()) return;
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

    const resetTaskStatsHighlights = () => {
      statsState.activeCatSlice = -1;
      statsState.activeTagSlice = -1;
      statsState.activeTrendIdx = -1;
      customStatsState.activeCatSlice = -1;
      customStatsState.activeTagSlice = -1;
      customStatsState.activeTrendIdx = -1;
    };

    const closeTaskDatePop = () => {
      statsState.dateRangePopOpen = false;
      taskStatsDatePicker?.resetPicking();
      document.getElementById('taskStatsDateRangePop')?.classList.add('hidden');
      document.getElementById('btnTaskStatsDateRange')?.setAttribute('aria-expanded', 'false');
    };

    taskStatsDatePicker = createDateRangePicker({
      containerEl: document.getElementById('taskStatsDateRangePop'),
      theme: 'task',
      mode: 'popover',
      getTodayStr,
      getState: () => ({
        range: statsState.range,
        anchorDate: statsState.anchorDate || getTodayStr(),
        dateFrom: statsState.dateFrom,
        dateTo: statsState.dateTo
      }),
      onChange: (next) => {
        statsState.range = next.range;
        statsState.anchorDate = next.anchorDate;
        statsState.dateFrom = next.dateFrom;
        statsState.dateTo = next.dateTo;
        resetTaskStatsHighlights();
        renderStatsModalContent();
      },
      onRequestClose: closeTaskDatePop
    });

    // Date navigation
    document.getElementById('btnStatsPrev')?.addEventListener('click', () => {
      statsState.anchorDate = statsCharts.shiftAnchorDate(statsState.range, statsState.anchorDate || getTodayStr(), -1);
      resetTaskStatsHighlights();
      renderStatsModalContent();
    });

    document.getElementById('btnStatsNext')?.addEventListener('click', () => {
      statsState.anchorDate = statsCharts.shiftAnchorDate(statsState.range, statsState.anchorDate || getTodayStr(), 1);
      resetTaskStatsHighlights();
      renderStatsModalContent();
    });

    document.getElementById('btnStatsToday')?.addEventListener('click', () => {
      statsState.dateFrom = null;
      statsState.dateTo = null;
      statsState.anchorDate = getTodayStr();
      closeTaskDatePop();
      resetTaskStatsHighlights();
      renderStatsModalContent();
    });

    // Shared date range popover toggle
    document.getElementById('btnTaskStatsDateRange')?.addEventListener('click', (e) => {
      e.stopPropagation();
      statsState.dateRangePopOpen = !statsState.dateRangePopOpen;
      if (statsState.dateRangePopOpen) {
        taskStatsDatePicker?.syncFromState({ resetView: true });
      }
      document.getElementById('taskStatsDateRangePop')?.classList.toggle('hidden', !statsState.dateRangePopOpen);
      document.getElementById('btnTaskStatsDateRange')?.setAttribute('aria-expanded', statsState.dateRangePopOpen ? 'true' : 'false');
    });
    document.addEventListener('click', (e) => {
      if (!statsState.dateRangePopOpen) return;
      if (e.target.closest('#taskStatsDrWrap')) return;
      closeTaskDatePop();
    });

    // Mobile 3-tab view switcher
    document.getElementById('statsMobileTabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-stats-tab]');
      if (!btn) return;
      statsState.mobileTab = btn.dataset.statsTab;
      renderStatsModalContent();
    });

    // Shared Donut Metric switcher (delegated for desktop toolbar + mobile in-card pills)
    document.getElementById('statsOverviewSection')?.addEventListener('click', (e) => {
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

    // Task detail `#tag` suggestion chips click & live sync on input/focus/blur
    document.getElementById('detailHashTagSuggestions')?.addEventListener('mousedown', (e) => {
      if (e.target.closest('[data-suggest-tag]')) e.preventDefault();
    });
    document.getElementById('detailHashTagSuggestions')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-suggest-tag]');
      if (!chip) return;
      clearTimeout(detailRefBlurTimer);
      toggleHashTagInRefInput(chip.dataset.suggestTag);
    });

    const detailRefEl = document.getElementById('detailRefCode');
    detailRefEl?.addEventListener('input', () => {
      clearTimeout(detailRefBlurTimer);
      renderDetailHashTagSuggestions();
    });
    detailRefEl?.addEventListener('focus', () => {
      clearTimeout(detailRefBlurTimer);
      renderDetailHashTagSuggestions();
    });
    detailRefEl?.addEventListener('blur', () => {
      clearTimeout(detailRefBlurTimer);
      detailRefBlurTimer = setTimeout(() => renderDetailHashTagSuggestions(), 120);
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

    document.getElementById('btnToggleCustomPresetBlock')?.addEventListener('click', () => {
      customStatsState.presetBlockExpanded = !customStatsState.presetBlockExpanded;
      renderCustomStatsPresets();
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

    // Category 2-level checkbox tree changes & group collapse toggle (delegated)
    const customCatTreeEl = document.getElementById('customCatTreeMount');
    customCatTreeEl?.addEventListener('click', (e) => {
      const toggleBtn = e.target.closest('[data-toggle-cat-group]');
      if (!toggleBtn) return;
      const gKey = toggleBtn.dataset.toggleCatGroup;
      if (!gKey) return;
      if (customStatsState.expandedCatGroups.has(gKey)) {
        customStatsState.expandedCatGroups.delete(gKey);
      } else {
        customStatsState.expandedCatGroups.add(gKey);
      }
      if (statsState.snapshot) {
        renderCustomStatsFilterPanel(statsState.snapshot, customStatsState.computed);
      }
    });
    customCatTreeEl?.addEventListener('change', (e) => {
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

    // `#Tag` OR / AND / NOR / CMB toggle
    document.getElementById('customTagModePills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tag-mode]');
      if (!btn) return;
      const rawMode = btn.dataset.tagMode;
      const nextMode = (rawMode === 'and' || rawMode === 'nor' || rawMode === 'cmb') ? rawMode : 'or';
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
        const rawLogic = logicBtn.dataset.cmbLogic;
        const nextLogic = (rawLogic === 'and' || rawLogic === 'nor') ? rawLogic : 'or';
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
    const customTagInputEl = document.getElementById('customTagInput');
    customTagInputEl?.addEventListener('input', () => {
      renderCustomStatsFilterPanel(statsState.snapshot, customStatsState.computed);
    });
    customTagInputEl?.addEventListener('keydown', (e) => {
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
      const inputEl = document.getElementById('customTagInput');
      if (inputEl && inputEl.value.trim()) {
        inputEl.value = '';
      }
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
      customStatsState.presetBlockExpanded = true;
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
        customStatsState.tagMode = (preset.tagMode === 'and' || preset.tagMode === 'nor' || preset.tagMode === 'cmb')
          ? preset.tagMode
          : 'or';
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
    document.getElementById('statsCustomSection')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-custom-donut-metric]');
      if (!btn) return;
      customStatsState.donutMetric = btn.dataset.customDonutMetric;
      customStatsState.activeCatSlice = -1;
      customStatsState.activeTagSlice = -1;
      document.querySelectorAll('#statsCustomSection [data-custom-donut-metric]').forEach((b) => {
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

    // Top Parent Projects Ranking row click -> toggle inline subtask breakdown
    document.getElementById('statsTopParentsMount')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-toggle-parent-key]');
      if (!btn) return;
      const key = btn.dataset.toggleParentKey;
      if (!key) return;
      statsState.expandedTopParentKey = statsState.expandedTopParentKey === key ? null : key;
      renderStatsTopParents();
    });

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

  function invalidateStatsSnapshot() {
    statsState.snapshot = null;
  }

  return {
    ensureStatsSnapshot,
    invalidateStatsSnapshot,
    refreshStatsViews,
    renderMobileStatsOverview,
    openStatsModal,
    closeStatsModal,
    renderDetailHashTagSuggestions,
    wireStatsEvents
  };
}
