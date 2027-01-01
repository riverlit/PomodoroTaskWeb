/**
 * PomodoroTaskWeb — Phase 6.2 Ledger Statistics & Custom Analysis UI Controller
 * Lazily mounted inside #ledgerStatsRoot; completely decoupled from task stats UI.
 */

import * as fxRates from './fx-rates.js';
import { createDateRangePicker } from './date-range-picker.js';

export function createLedgerStatsUI(deps) {
  const {
    ledgerCharts,
    fetchLedgerSnapshot,
    getLedgerContext = () => ({ range: 'monthly', anchorDate: null, dateFrom: null, dateTo: null, currency: 'all' }),
    getMobileLedgerOverviewRange = null,
    getSettings = () => null,
    getTodayStr,
    escapeHtml = ledgerCharts.escapeHtml,
    showToast = () => {},
    confirmAction = async ({ message }) => window.confirm(message || '確認操作？')
  } = deps;

  const state = {
    mounted: false,
    isOpen: false,
    activeSection: 'overview', // overview | custom
    range: 'monthly', // daily | weekly | monthly | yearly | all
    anchorDate: null,
    dateFrom: null,
    dateTo: null,
    dateRangePopOpen: false,
    currency: null, // null = follow defaultCurrency
    statusScope: 'actual', // actual | all | planned
    includeUncat: true,
    donutType: 'expense', // expense | income
    catViewMode: 'group', // group | flat
    drillParentSyncId: null,
    trendMode: 'compare', // compare | expense | income | net
    mobileTab: 'category', // category | tag | trend
    activeCatSlice: -1,
    activeTagSlice: -1,
    activeTrendIdx: -1,
    ovScopeExpanded: false,
    detailSort: {
      ovCat: 'amount',
      ovTag: 'amount',
      cuCat: 'amount',
      cuTag: 'amount'
    },
    snapshot: null,
    computed: null,
    fxSnapshot: null,
    fxTargetDate: null,
    fxFetchingKey: null,
    editingFxCurrency: null
  };

  const savedCustom = ledgerCharts.loadLedgerCustomFilterState();
  const customState = {
    typeFilter: savedCustom.typeFilter || 'expense', // all | expense | income
    categoryKeys: savedCustom.categoryKeys || [],
    tags: savedCustom.tags || [],
    tagMode: savedCustom.tagMode || 'or', // or | and | cmb
    tagGroups: savedCustom.tagGroups || [],
    activeCmbGroupId: (savedCustom.tagGroups && savedCustom.tagGroups[0]?.id) || null,
    presets: ledgerCharts.loadLedgerCustomPresets(),
    activePresetId: null,
    filterExpanded: true,
    presetBlockExpanded: true,
    scopeBlockExpanded: false,
    catBlockExpanded: true,
    tagBlockExpanded: true,
    expandedCatGroups: new Set(),
    mobileDonutTab: 'category', // category | tag
    trendView: 'total', // total | multi
    trendDim: 'category', // category | tag
    trendMode: 'compare', // compare | expense | income | net
    activeCatSlice: -1,
    activeTagSlice: -1,
    activeTrendIdx: -1,
    computed: null
  };

  const $ = (id) => document.getElementById(id);

  function getDefaultCurrency() {
    const s = getSettings ? getSettings() : null;
    return String(s?.defaultCurrency || 'NTD').toUpperCase();
  }

  function isExpenseOnly() {
    const s = getSettings ? getSettings() : null;
    return Boolean(s?.ledgerSummaryExpenseOnly);
  }

  function isShowAmount() {
    const s = getSettings ? getSettings() : null;
    return s?.ledgerReportShowAmount !== false;
  }

  const MASKED_AMT = '••••';

  function kpiValSizeClass(text) {
    const len = String(text || '').length;
    if (len >= 12) return ' is-xcompact';
    if (len >= 10) return ' is-compact';
    return '';
  }

  function isMobileViewport() {
    return window.matchMedia('(max-width: 900px)').matches;
  }

  async function ensureSnapshot(force = false) {
    if (!state.snapshot || force) {
      state.snapshot = await fetchLedgerSnapshot();
    }
    return state.snapshot;
  }

  function invalidateSnapshot() {
    state.snapshot = null;
  }

  function computeDatePresetRange(preset) {
    if (preset === 'clear') return { from: null, to: null };
    const today = getTodayStr();
    const d = ledgerCharts.parseYmdLocal(today) || new Date();
    const y = d.getFullYear();
    const mo = d.getMonth();
    const fmt = ledgerCharts.formatYmdLocal;
    if (preset === 'last7') return { from: fmt(new Date(y, mo, d.getDate() - 6)), to: fmt(d) };
    if (preset === 'last30') return { from: fmt(new Date(y, mo, d.getDate() - 29)), to: fmt(d) };
    if (preset === 'last90') return { from: fmt(new Date(y, mo, d.getDate() - 89)), to: fmt(d) };
    if (preset === 'thisQuarter') {
      const qStartMo = Math.floor(mo / 3) * 3;
      return { from: fmt(new Date(y, qStartMo, 1)), to: fmt(new Date(y, qStartMo + 3, 0)) };
    }
    if (preset === 'thisMonth') return { from: fmt(new Date(y, mo, 1)), to: fmt(new Date(y, mo + 1, 0)) };
    if (preset === 'lastMonth') return { from: fmt(new Date(y, mo - 1, 1)), to: fmt(new Date(y, mo, 0)) };
    return { from: null, to: null };
  }

  function getEffectiveCustomTagCount() {
    if (customState.tagMode === 'cmb') {
      return (customState.tagGroups || []).filter((g) => g.tags && g.tags.length > 0).length;
    }
    return (customState.tags || []).length;
  }

  function persistCustomFilterState() {
    ledgerCharts.saveLedgerCustomFilterState({
      typeFilter: customState.typeFilter,
      categoryKeys: customState.categoryKeys,
      tags: customState.tags,
      tagMode: customState.tagMode,
      tagGroups: customState.tagGroups
    });
  }

  function ensureActiveCmbGroup() {
    if (!customState.tagGroups || customState.tagGroups.length === 0) {
      const id = `lgrp_${Date.now()}`;
      customState.tagGroups = [{ id, name: '', logic: 'or', tags: [] }];
      customState.activeCmbGroupId = id;
      return customState.tagGroups[0];
    }
    let grp = customState.tagGroups.find((g) => g.id === customState.activeCmbGroupId);
    if (!grp) {
      grp = customState.tagGroups[0];
      customState.activeCmbGroupId = grp.id;
    }
    return grp;
  }

  function ensureMounted() {
    if (state.mounted) return;
    const root = $('ledgerStatsRoot');
    if (!root) return;

    root.innerHTML = `
      <div class="stats-toolbar stats-toolbar-compact lstats-toolbar" id="lstatsToolbar">
        <div class="stats-date-nav" id="lstatsDateNav">
          <button type="button" class="btn sm" id="btnLstatsPrev" title="上一區間">◀</button>
          <div class="stats-dr-anchor" id="lstatsDrWrap">
            <button type="button" class="btn sm stats-date-trigger is-ledger" id="btnLstatsDateRange" aria-haspopup="dialog" aria-expanded="false" aria-label="切換統計區間與日期" title="點擊切換日／週／月／年／全部或自訂起訖">
              <span class="stats-date-label" id="lstatsDateLabel">--</span>
              <svg class="ui-icon stats-dr-cal-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="4.5" width="14" height="12.5" rx="2"></rect>
                <line x1="3" y1="8.5" x2="17" y2="8.5"></line>
                <line x1="7" y1="2.5" x2="7" y2="5.5"></line>
                <line x1="13" y1="2.5" x2="13" y2="5.5"></line>
              </svg>
            </button>
            <div class="desktop-date-range-pop is-ledger-theme stats-dr-pop lstats-dr-pop hidden" id="lstatsDateRangePop" role="dialog" aria-label="記帳報表區間與日期"></div>
          </div>
          <button type="button" class="btn sm stats-today-btn" id="btnLstatsToday">現在</button>
          <button type="button" class="btn sm" id="btnLstatsNext" title="下一區間">▶</button>
        </div>
      </div>

      <!-- Ledger Overview Section -->
      <div class="stats-overview-section lstats-overview-section" id="lstatsOverviewSection">
        <div class="lstats-ov-scope-card" id="lstatsOvScopeBar">
          <button type="button" class="lstats-ov-scope-toggle" id="btnToggleLstatsOvScope" aria-expanded="false">
            <svg class="ui-icon lstats-ov-scope-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
            <span class="lstats-ov-scope-label">篩選</span>
            <span class="lstats-ov-scope-summary" id="lstatsOvScopeSummary">已實</span>
          </button>
          <div class="lstats-scope-slot hidden" id="lstatsOvScopeSlot">
            <div class="lstats-scope-content" id="lstatsScopeContent">
              <div class="lstats-sub-toolbar" id="lstatsSubToolbar">
                <div class="stats-metric-pills lstats-status-pills" id="lstatsStatusPills" role="group" aria-label="收支狀態範圍">
                  <button type="button" class="stats-pill-btn active" data-ls-status="actual">已實</button>
                  <button type="button" class="stats-pill-btn" data-ls-status="all">含預約</button>
                  <button type="button" class="stats-pill-btn" data-ls-status="planned">僅預約</button>
                </div>
                <div class="lstats-currency-wrap" id="lstatsCurrencyWrap"></div>
              </div>
              <div class="lstats-fx-bar hidden" id="lstatsFxBar"></div>
            </div>
          </div>
        </div>
        <div class="stats-kpi-grid lstats-kpi-grid" id="lstatsKpiGrid"></div>
        <div class="lstats-planned-hint hidden" id="lstatsPlannedHint"></div>

        <div class="stats-mobile-tabs lstats-mobile-tabs" id="lstatsMobileTabs">
          <button type="button" class="stats-mobile-tab active" data-ls-mtab="category">分類</button>
          <button type="button" class="stats-mobile-tab" data-ls-mtab="tag">#標籤</button>
          <button type="button" class="stats-mobile-tab" data-ls-mtab="trend">趨勢</button>
        </div>

        <div class="stats-donut-toolbar" id="lstatsDonutToolbar">
          <div class="stats-metric-pills" id="lstatsDonutTypePills">
            <button type="button" class="stats-pill-btn active" data-ls-donut-type="expense">支出</button>
            <button type="button" class="stats-pill-btn" data-ls-donut-type="income">收入</button>
          </div>
        </div>

        <div class="stats-donuts-grid" id="lstatsDonutsGrid">
          <section class="stats-card" id="lstatsCatCard" data-ls-mpanel="category">
            <div class="stats-card-head stats-card-head-metric">
              <h4 class="desktop-card-title" id="lstatsCatCardTitle">支出分類</h4>
              <div class="stats-metric-pills mobile-card-metric-pills lstats-mobile-type-pills">
                <button type="button" class="stats-pill-btn active" data-ls-donut-type="expense">支出</button>
                <button type="button" class="stats-pill-btn" data-ls-donut-type="income">收入</button>
              </div>
              <div class="stats-card-head-right">
                <label class="stats-uncat-toggle" title="是否將未分類紀錄計入統計">
                  <input type="checkbox" id="lstatsIncludeUncat" checked>
                  <span>未分類</span>
                </label>
                <div class="stats-metric-pills stats-cat-mode-pills hidden" id="lstatsCatViewModePills">
                  <button type="button" class="stats-pill-btn active" data-ls-cat-mode="group">大分類</button>
                  <button type="button" class="stats-pill-btn" data-ls-cat-mode="flat"><span class="lbl-full">全部細項</span><span class="lbl-short">細項</span></button>
                </div>
              </div>
            </div>
            <div class="stats-drill-bar hidden" id="lstatsCatDrillBar"></div>
            <div id="lstatsCatChartMount"></div>
            <div id="lstatsCatDetailMount"></div>
          </section>

          <section class="stats-card" id="lstatsTagCard" data-ls-mpanel="tag">
            <div class="stats-card-head stats-card-head-metric">
              <h4 class="desktop-card-title">#標籤 <span class="stats-card-sub">Top 6＋其他</span></h4>
              <div class="stats-metric-pills mobile-card-metric-pills lstats-mobile-type-pills">
                <button type="button" class="stats-pill-btn active" data-ls-donut-type="expense">支出</button>
                <button type="button" class="stats-pill-btn" data-ls-donut-type="income">收入</button>
              </div>
              <span class="stats-card-sub mobile-card-sub">Top 6＋其他</span>
            </div>
            <div id="lstatsTagChartMount"></div>
            <div id="lstatsTagDetailMount"></div>
          </section>
        </div>

        <section class="stats-card stats-trend-card" id="lstatsTrendCard" data-ls-mpanel="trend">
          <div class="stats-card-head stats-trend-head">
            <div>
              <h4>收支趨勢</h4>
              <span class="stats-card-sub" id="lstatsTrendSubtitle"></span>
            </div>
            <div class="stats-metric-pills lstats-trend-mode-pills" id="lstatsTrendModePills">
              <button type="button" class="stats-pill-btn active" data-ls-trend-mode="compare">收支對比</button>
              <button type="button" class="stats-pill-btn" data-ls-trend-mode="expense">純支出</button>
              <button type="button" class="stats-pill-btn" data-ls-trend-mode="income">純收入</button>
              <button type="button" class="stats-pill-btn" data-ls-trend-mode="net">淨結餘</button>
            </div>
          </div>
          <div id="lstatsTrendChartMount"></div>
        </section>
      </div>

      <!-- Ledger Custom Analysis Section -->
      <div class="stats-custom-section lstats-custom-section hidden" id="lstatsCustomSection">
        <section class="stats-card custom-filter-card" id="lstatsCustomFilterCard">
          <div class="custom-filter-head">
            <button type="button" class="custom-filter-toggle" id="btnToggleLstatsFilter" aria-expanded="true">
              <svg class="ui-icon custom-filter-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
              <span class="custom-filter-title">篩選</span>
              <span class="custom-filter-summary" id="lstatsFilterSummary">未選</span>
            </button>
            <button type="button" class="custom-clear-btn hidden" id="btnClearLstatsFilters">清除條件</button>
          </div>

          <div class="custom-filter-body" id="lstatsCustomFilterBody">
            <!-- Saved Presets Sub-block (collapsible) -->
            <div class="custom-filter-block custom-preset-block" id="lstatsCustomPresetBlock">
              <div class="custom-block-head">
                <button type="button" class="custom-sub-toggle" id="btnToggleLstatsPresetBlock" aria-expanded="true">
                  <svg class="ui-icon custom-sub-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
                  <span class="custom-block-label">常用條件 <span class="custom-preset-count" id="lstatsPresetCount"></span></span>
                </button>
                <button type="button" class="btn sm custom-save-preset-btn" id="btnLstatsSavePreset" title="將目前的分類與 #標籤 條件存為常用條件">＋ 存條件</button>
              </div>
              <div class="custom-preset-save-row hidden" id="lstatsPresetSaveRow">
                <input type="text" id="lstatsPresetNameInput" maxlength="30" placeholder="輸入條件名稱，例如：固定訂閱、外食咖啡">
                <button type="button" class="btn sm primary" id="btnLstatsConfirmSavePreset">儲存</button>
                <button type="button" class="btn sm" id="btnLstatsCancelSavePreset">取消</button>
              </div>
              <div class="custom-preset-chips" id="lstatsCustomPresetChips"></div>
            </div>

            <!-- Scope (Status / Currency / FX) Sub-block (collapsible, shares #lstatsScopeContent) -->
            <div class="custom-filter-block custom-scope-block sub-collapsed" id="lstatsCustomScopeBlock">
              <div class="custom-block-head">
                <button type="button" class="custom-sub-toggle" id="btnToggleLstatsScopeBlock" aria-expanded="false">
                  <svg class="ui-icon custom-sub-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
                  <span class="custom-block-label">狀態與幣別</span>
                  <span class="lstats-custom-scope-summary" id="lstatsCustomScopeSummary">已實</span>
                </button>
              </div>
              <div class="lstats-scope-slot hidden" id="lstatsCustomScopeSlot"></div>
            </div>

            <div class="custom-filter-cols">
              <div class="custom-filter-block" id="lstatsCustomCatBlock">
                <div class="stats-metric-pills lstats-type-bar-full" id="lstatsCustomTypePills">
                  <button type="button" class="stats-pill-btn" data-lsc-type="all">全部</button>
                  <button type="button" class="stats-pill-btn active" data-lsc-type="expense">支出</button>
                  <button type="button" class="stats-pill-btn" data-lsc-type="income">收入</button>
                </div>
                <div class="custom-block-head">
                  <button type="button" class="custom-sub-toggle" id="btnToggleLstatsCatBlock" aria-expanded="true">
                    <svg class="ui-icon custom-sub-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
                    <span class="custom-block-label">分類</span>
                  </button>
                  <div class="custom-block-actions">
                    <button type="button" class="custom-mini-link" id="btnLstatsCatSelectAll">全選</button>
                    <button type="button" class="custom-mini-link" id="btnLstatsCatClear">清除</button>
                  </div>
                </div>
                <div class="custom-cat-tree" id="lstatsCustomCatTreeMount"></div>
              </div>

              <div class="custom-filter-block" id="lstatsCustomTagBlock">
                <div class="custom-block-head">
                  <button type="button" class="custom-sub-toggle" id="btnToggleLstatsTagBlock" aria-expanded="true">
                    <svg class="ui-icon custom-sub-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
                    <span class="custom-block-label">#標籤</span>
                  </button>
                  <div class="stats-metric-pills custom-tag-mode-pills" id="lstatsTagModePills">
                    <button type="button" class="stats-pill-btn active" data-lsc-tag-mode="or">OR</button>
                    <button type="button" class="stats-pill-btn" data-lsc-tag-mode="and">AND</button>
                    <button type="button" class="stats-pill-btn is-nor-pill" data-lsc-tag-mode="nor" title="排除含任一所選標籤的紀錄">NOR</button>
                    <button type="button" class="stats-pill-btn" data-lsc-tag-mode="cmb">組合</button>
                  </div>
                </div>
                <div class="custom-tag-block-body" id="lstatsCustomTagBlockBody">
                  <div class="custom-cmb-wrap hidden" id="lstatsCmbWrap">
                    <div class="custom-cmb-groups" id="lstatsCmbGroupsMount"></div>
                    <div class="custom-cmb-footer">
                      <button type="button" class="btn sm" id="btnLstatsAddCmbGroup">＋ 新增群組</button>
                      <span class="custom-cmb-hint">點選某組後，由下方輸入或點選常用標籤加入該組</span>
                    </div>
                  </div>
                  <div class="custom-tag-input-row">
                    <input type="text" id="lstatsTagInput" maxlength="32" placeholder="輸入 #標籤 後按 Enter 加入（如 #咖啡）" autocomplete="off">
                    <button type="button" class="btn sm" id="btnLstatsAddTag" title="加入 #標籤">＋ 加入</button>
                  </div>
                  <div class="custom-tag-chips-row" id="lstatsTagChipsMount"></div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- Empty Guide when no filter selected (matches Task Custom Analysis) -->
        <div class="stats-card custom-empty-guide" id="lstatsCustomEmptyGuide">
          <div class="stats-empty-title">選擇分類細項或 #標籤，開始交叉分析</div>
          <div class="stats-empty-hint">例如：跨大類勾選多個子分類對比金額、或輸入特定 #標籤 查看各分類花費與多線趨勢，並可儲存為常用組合一鍵切換。</div>
        </div>

        <!-- Custom Analysis Results -->
        <div class="custom-results-wrap hidden" id="lstatsCustomResultsWrap">
          <div class="stats-kpi-grid lstats-kpi-grid" id="lstatsCustomKpiGrid"></div>

          <div class="stats-mobile-tabs custom-mobile-donut-tabs" id="lstatsCustomMobileDonutTabs">
            <button type="button" class="stats-mobile-tab active" data-lsc-donut-tab="category">分類佔比</button>
            <button type="button" class="stats-mobile-tab" data-lsc-donut-tab="tag">#標籤佔比</button>
          </div>

          <div class="stats-donuts-grid" id="lstatsCustomDonutsGrid">
            <section class="stats-card" id="lstatsCustomCatCard" data-lsc-panel="category">
              <div class="stats-card-head">
                <h4>分類／細項佔比 <span class="stats-card-sub" id="lstatsCustomCatSub"></span></h4>
              </div>
              <div id="lstatsCustomCatChartMount"></div>
              <div id="lstatsCustomCatDetailMount"></div>
            </section>

            <section class="stats-card" id="lstatsCustomTagCard" data-lsc-panel="tag">
              <div class="stats-card-head">
                <h4>#標籤佔比 <span class="stats-card-sub" id="lstatsCustomTagSub"></span></h4>
              </div>
              <div id="lstatsCustomTagChartMount"></div>
              <div id="lstatsCustomTagDetailMount"></div>
            </section>
          </div>

          <section class="stats-card stats-trend-card" id="lstatsCustomTrendCard">
            <div class="stats-card-head stats-trend-head custom-trend-head">
              <div>
                <h4>趨勢對比</h4>
                <span class="stats-card-sub" id="lstatsCustomTrendSubtitle"></span>
              </div>
              <div class="custom-trend-controls">
                <div class="stats-metric-pills" id="lstatsCustomTrendViewPills">
                  <button type="button" class="stats-pill-btn active" data-lsc-trend-view="total">合計</button>
                  <button type="button" class="stats-pill-btn" data-lsc-trend-view="multi">多線</button>
                </div>
                <div class="stats-metric-pills hidden" id="lstatsCustomTrendDimPills">
                  <button type="button" class="stats-pill-btn active" data-lsc-trend-dim="category">依分類</button>
                  <button type="button" class="stats-pill-btn" data-lsc-trend-dim="tag">依#標籤</button>
                </div>
                <div class="stats-metric-pills" id="lstatsCustomTrendModePills">
                  <button type="button" class="stats-pill-btn active" data-lsc-trend-mode="compare">收支</button>
                  <button type="button" class="stats-pill-btn" data-lsc-trend-mode="expense">支出</button>
                  <button type="button" class="stats-pill-btn" data-lsc-trend-mode="income">收入</button>
                  <button type="button" class="stats-pill-btn" data-lsc-trend-mode="net">結餘</button>
                </div>
              </div>
            </div>
            <div id="lstatsCustomTrendChartMount"></div>
          </section>
        </div>
      </div>
    `;

    wireEvents();
    state.mounted = true;
  }

  function renderCurrencySwitcher(data) {
    const wrap = $('lstatsCurrencyWrap');
    if (!wrap || !data) return;
    const { availableCurrencies, canConvertAll, isConvertedMode, activeCurrency, displayCurrency } = data;
    const defCur = getDefaultCurrency();

    if (!canConvertAll) {
      wrap.innerHTML = `<span class="lstats-currency-badge">幣別：${escapeHtml(displayCurrency || defCur)}</span>`;
      return;
    }

    const ALL_KEY = ledgerCharts.ALL_CONVERTED_CURRENCY;
    wrap.innerHTML = `
      <div class="lstats-currency-bar">
        <button type="button" class="stats-pill-btn lstats-cur-all-btn${isConvertedMode ? ' active' : ''}" data-ls-currency="${escapeHtml(ALL_KEY)}" title="依匯率統一換算為 ${escapeHtml(defCur)}">全部(≈${escapeHtml(defCur)})</button>
        <div class="lstats-currency-scroll" id="lstatsCurrencyScroll">
          ${availableCurrencies.map((c) => `
            <button type="button" class="stats-pill-btn${!isConvertedMode && c === activeCurrency ? ' active' : ''}" data-ls-currency="${escapeHtml(c)}">${escapeHtml(c)}</button>
          `).join('')}
        </div>
      </div>
    `;
    const scrollEl = $('lstatsCurrencyScroll');
    scrollEl?.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && scrollEl.scrollWidth > scrollEl.clientWidth) {
        e.preventDefault();
        scrollEl.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }

  function maybeRefreshFxForWindow(win, forceRefresh = false) {
    const targetDate = fxRates.resolveTargetFxDate(win, getTodayStr());
    state.fxTargetDate = targetDate;
    const syncSnap = fxRates.getCachedFxSync(targetDate);
    state.fxSnapshot = syncSnap;

    const fetchKey = targetDate || '__latest__';
    if (forceRefresh || (syncSnap.needsFetch && state.fxFetchingKey !== fetchKey)) {
      state.fxFetchingKey = fetchKey;
      fxRates.fetchFxRates({ date: targetDate, forceRefresh }).then((fresh) => {
        if (state.fxFetchingKey === fetchKey) state.fxFetchingKey = null;
        const stillSame = (state.fxTargetDate || '__latest__') === fetchKey;
        if (stillSame && fresh) {
          state.fxSnapshot = fresh;
          if (state.isOpen && state.mounted) {
            renderAll();
          }
          if (forceRefresh) {
            if (fresh.offlineFallback || fresh.stale) {
              showToast('目前離線或無法連線匯率服務，沿用本機參考匯率');
            } else {
              showToast(`已更新${fresh.isHistorical && !fresh.fallbackToLatest ? '歷史' : '最新'}匯率（${fresh.date}）`);
            }
          }
        }
      });
    }
    return syncSnap;
  }

  function renderFxBar(data) {
    const bar = $('lstatsFxBar');
    if (!bar) return;
    if (!data || !data.isConvertedMode || (!data.usedFxPairs?.length && !data.unsupportedCurrencies?.length)) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      state.editingFxCurrency = null;
      return;
    }

    const fx = state.fxSnapshot || fxRates.getCachedFxSync(state.fxTargetDate);
    const targetCur = data.displayCurrency || getDefaultCurrency();
    const dateFmt = fx.date ? String(fx.date).replace(/-/g, '/') : '';
    let badgeText = '';
    if (fx.offlineFallback) {
      badgeText = '離線參考匯率';
    } else if (fx.isHistorical && !fx.fallbackToLatest) {
      badgeText = `歷史匯率 ${dateFmt}`;
    } else if (fx.fallbackToLatest && fx.requestedDate) {
      badgeText = `最新匯率 ${dateFmt}（該期無歷史檔）`;
    } else {
      badgeText = `最新匯率 ${dateFmt}`;
    }
    const hasManual = data.usedFxPairs.some((p) => p.isManual);
    const pairChips = data.usedFxPairs.map((p) => {
      const rateStr = fxRates.formatFxRate(p.rate);
      const isEditing = state.editingFxCurrency === p.currency;
      return `
        <button type="button" class="lstats-fx-chip${p.isManual ? ' is-manual' : ''}${isEditing ? ' active' : ''}" data-fx-edit-cur="${escapeHtml(p.currency)}" title="點擊手動微調 ${escapeHtml(p.currency)} → ${escapeHtml(targetCur)} 匯率">
          1 ${escapeHtml(p.currency)} ≈ ${escapeHtml(rateStr)} ${escapeHtml(targetCur)}${p.isManual ? ' · 自訂' : ''} ✎
        </button>
      `;
    }).join('');

    let editorHtml = '';
    if (state.editingFxCurrency) {
      const activePair = data.usedFxPairs.find((p) => p.currency === state.editingFxCurrency);
      if (activePair) {
        editorHtml = `
          <div class="lstats-fx-editor">
            <span class="lstats-fx-editor-label">1 ${escapeHtml(activePair.currency)} =</span>
            <input type="number" id="lstatsFxOverrideInput" class="lstats-fx-input" step="any" min="0.000001" value="${escapeHtml(String(Number(activePair.rate.toFixed(6))))}" aria-label="自訂匯率">
            <span class="lstats-fx-editor-label">${escapeHtml(targetCur)}</span>
            <button type="button" class="btn sm primary" id="btnLstatsFxApply">套用</button>
            ${activePair.isManual ? `<button type="button" class="btn sm" id="btnLstatsFxResetOne">恢復自動</button>` : ''}
            <button type="button" class="btn sm" id="btnLstatsFxCancel">取消</button>
          </div>
        `;
      }
    }

    const warnHtml = data.unsupportedCurrencies?.length
      ? `<div class="lstats-fx-warn">無法取得 ${escapeHtml(data.unsupportedCurrencies.join('、'))} 匯率，已略過不計入合計</div>`
      : '';

    bar.innerHTML = `
      <div class="lstats-fx-row">
        <span class="lstats-fx-meta">${escapeHtml(badgeText)}${hasManual ? ' · 含自訂' : ''}</span>
        <div class="lstats-fx-chips">${pairChips}</div>
        <button type="button" class="lstats-fx-refresh-btn" id="btnLstatsFxRefresh" title="重新抓取匯率" aria-label="重新抓取匯率">↻</button>
      </div>
      ${editorHtml}
      ${warnHtml}
    `;
    bar.classList.remove('hidden');
  }

  function buildScopeSummaryText(data) {
    const statusMap = { actual: '已實', all: '含預約', planned: '僅預約' };
    const parts = [statusMap[state.statusScope] || '已實'];
    if (data) {
      const defCur = getDefaultCurrency();
      if (data.isConvertedMode) {
        parts.push(`全部(≈${data.displayCurrency || defCur})`);
        const pairs = data.usedFxPairs || [];
        if (pairs.length > 0) {
          const hasManual = pairs.some((p) => p.isManual);
          if (hasManual) {
            parts.push('自訂匯率');
          } else if (state.fxSnapshot?.date) {
            parts.push(`匯率 ${state.fxSnapshot.date.slice(5).replace('-', '/')}`);
          } else {
            parts.push('匯率估算');
          }
        }
      } else {
        parts.push(data.displayCurrency || data.activeCurrency || defCur);
      }
    }
    return parts.join(' · ');
  }

  function syncScopeSlotAndSummary(data) {
    const isCustom = state.activeSection === 'custom';
    const contentEl = $('lstatsScopeContent');
    const ovSlot = $('lstatsOvScopeSlot');
    const cuSlot = $('lstatsCustomScopeSlot');
    if (contentEl) {
      const targetSlot = isCustom ? cuSlot : ovSlot;
      if (targetSlot && contentEl.parentElement !== targetSlot) {
        targetSlot.appendChild(contentEl);
      }
    }

    const summaryText = buildScopeSummaryText(data);
    const ovSummary = $('lstatsOvScopeSummary');
    if (ovSummary) ovSummary.textContent = summaryText;
    const cuSummary = $('lstatsCustomScopeSummary');
    if (cuSummary) cuSummary.textContent = summaryText;

    const ovBar = $('lstatsOvScopeBar');
    ovBar?.classList.toggle('is-expanded', state.ovScopeExpanded);
    ovSlot?.classList.toggle('hidden', !state.ovScopeExpanded);
    $('btnToggleLstatsOvScope')?.setAttribute('aria-expanded', state.ovScopeExpanded ? 'true' : 'false');

    const cuBlock = $('lstatsCustomScopeBlock');
    cuBlock?.classList.toggle('sub-collapsed', !customState.scopeBlockExpanded);
    cuSlot?.classList.toggle('hidden', !customState.scopeBlockExpanded);
    $('btnToggleLstatsScopeBlock')?.setAttribute('aria-expanded', customState.scopeBlockExpanded ? 'true' : 'false');
  }

  let ledgerStatsDatePicker = null;

  function syncToolbarUI(win) {
    const hasCustom = Boolean(state.dateFrom || state.dateTo);
    const isAll = !hasCustom && state.range === 'all';
    document.querySelectorAll('#lstatsRangeTabs [data-ls-range]').forEach((b) => {
      b.classList.toggle('active', !hasCustom && b.dataset.lsRange === state.range);
    });

    const todayVal = getTodayStr();
    const curWin = !hasCustom && !isAll
      ? ledgerCharts.getLedgerStatsWindow({ range: state.range, anchorDate: todayVal, todayStr: todayVal })
      : null;
    const isCurrentPeriod = Boolean(curWin && win && curWin.startDate === win.startDate && curWin.endDate === win.endDate);

    const dateNav = $('lstatsDateNav');
    const dateLabel = $('lstatsDateLabel');
    if (dateNav && dateLabel) {
      dateNav.classList.remove('hidden');
      dateNav.classList.toggle('is-custom-range', hasCustom);
      dateNav.classList.toggle('is-all-mode', isAll);
      dateLabel.textContent = hasCustom ? win.shortLabel : (isAll ? '全部紀錄' : win.label);
    }
    $('btnLstatsPrev')?.classList.toggle('hidden', hasCustom || isAll);
    $('btnLstatsNext')?.classList.toggle('hidden', hasCustom || isAll);
    const todayBtn = $('btnLstatsToday');
    if (todayBtn) {
      todayBtn.classList.toggle('hidden', isAll);
      todayBtn.classList.toggle('is-current', isCurrentPeriod);
    }

    const drBtn = $('btnLstatsDateRange');
    if (drBtn) drBtn.classList.toggle('has-value', hasCustom);

    ledgerStatsDatePicker?.syncFromState();

    document.querySelectorAll('#lstatsStatusPills [data-ls-status]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lsStatus === state.statusScope);
    });
  }

  function renderAll() {
    if (!state.mounted || !state.snapshot) return;

    const isCustom = state.activeSection === 'custom';
    document.querySelectorAll('#statsMainTabs [data-stats-section]').forEach((btn) => {
      const active = btn.dataset.statsSection === state.activeSection;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    $('lstatsOverviewSection')?.classList.toggle('hidden', isCustom);
    $('lstatsCustomSection')?.classList.toggle('hidden', !isCustom);

    if (isCustom) {
      renderCustomSection();
      return;
    }
    renderOverviewSection();
  }

  function renderOverviewSection() {
    const snap = state.snapshot;
    const preWin = ledgerCharts.getLedgerStatsWindow({
      range: state.range,
      anchorDate: state.anchorDate || getTodayStr(),
      dateFrom: state.dateFrom,
      dateTo: state.dateTo,
      todayStr: getTodayStr()
    });
    const fxSnap = maybeRefreshFxForWindow(preWin, false);
    const fxOv = fxRates.loadFxOverrides();
    const data = ledgerCharts.computeLedgerStatsData({
      categories: snap.categories,
      entries: snap.entries,
      range: state.range,
      anchorDate: state.anchorDate || getTodayStr(),
      dateFrom: state.dateFrom,
      dateTo: state.dateTo,
      todayStr: getTodayStr(),
      currency: state.currency,
      defaultCurrency: getDefaultCurrency(),
      statusScope: state.statusScope,
      includeUncat: state.includeUncat,
      fxSnapshot: fxSnap,
      fxOverrides: fxOv
    });
    state.computed = data;
    syncToolbarUI(data.window);
    renderCurrencySwitcher(data);
    renderFxBar(data);
    syncScopeSlotAndSummary(data);

    const uncatCb = $('lstatsIncludeUncat');
    if (uncatCb) uncatCb.checked = state.includeUncat;

    // Mobile tab visibility
    const ovSec = $('lstatsOverviewSection');
    if (ovSec) ovSec.dataset.activeMobileTab = state.mobileTab;
    document.querySelectorAll('#lstatsMobileTabs [data-ls-mtab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lsMtab === state.mobileTab);
    });

    // KPI Cards (respects global "統計與報表僅顯示支出" & "報表顯示金額")
    const expOnly = isExpenseOnly();
    const showAmt = isShowAmount();
    const isMob = isMobileViewport();
    const cur = data.displayCurrency || data.activeCurrency;
    const isConvDisplay = Boolean(data.isConvertedMode && data.usedFxPairs?.length);
    const kpi = data.kpi;
    const fmtKpi = (v, signed = false) => showAmt
      ? ledgerCharts.formatKpiMoney(v, cur, { isMobile: isMob, isConverted: isConvDisplay, signed })
      : MASKED_AMT;
    const fmtExact = (v, signed = false) => showAmt
      ? ledgerCharts.formatMoney(v, cur, { signed })
      : '';

    const kpiGrid = $('lstatsKpiGrid');
    if (kpiGrid) {
      if (expOnly) {
        const expText = fmtKpi(kpi.totalExpense);
        const expExact = fmtExact(kpi.totalExpense);
        const isSingleDay = data.window?.range === 'daily' || kpi.windowDays <= 1;
        const avgLabel = isSingleDay ? '單筆平均' : '日均支出';
        const avgVal = isSingleDay ? kpi.avgExpensePerEntry : kpi.avgDailyExpense;
        const avgText = fmtKpi(avgVal);
        const avgExact = fmtExact(avgVal);
        const avgSub = isSingleDay ? '每筆平均支出' : `共 ${kpi.windowDays} 天`;
        kpiGrid.innerHTML = `
          <div class="stats-kpi-card">
            <div class="stats-kpi-label"><i class="kpi-dot" style="background:#d0634f"></i>總支出</div>
            <div class="stats-kpi-value is-exp${kpiValSizeClass(expText)}" title="${escapeHtml(expExact)}">${escapeHtml(expText)}</div>
            <div class="stats-kpi-sub">${escapeHtml(cur)}</div>
          </div>
          <div class="stats-kpi-card">
            <div class="stats-kpi-label"><i class="kpi-dot" style="background:#6685b2"></i>支出筆數</div>
            <div class="stats-kpi-value">${kpi.expenseCount} <span class="kpi-unit">筆</span></div>
            <div class="stats-kpi-sub">${escapeHtml(data.window.shortLabel)}</div>
          </div>
          <div class="stats-kpi-card">
            <div class="stats-kpi-label"><i class="kpi-dot" style="background:#cfa055"></i>${avgLabel}</div>
            <div class="stats-kpi-value${kpiValSizeClass(avgText)}" title="${escapeHtml(avgExact)}">${escapeHtml(avgText)}</div>
            <div class="stats-kpi-sub">${escapeHtml(avgSub)}</div>
          </div>
        `;
      } else {
        const netCls = showAmt ? (kpi.netBalance < 0 ? 'is-exp' : (kpi.netBalance > 0 ? 'is-inc' : '')) : '';
        const netSub = kpi.savingsRate !== null
          ? `儲蓄率 ${kpi.savingsRate}%`
          : `共 ${kpi.totalCount} 筆`;
        const expSub = (showAmt && kpi.avgDailyExpense > 0)
          ? `${kpi.expenseCount} 筆 · 日均 ${ledgerCharts.formatKpiMoney(kpi.avgDailyExpense, cur, { isMobile: isMob })}`
          : `${kpi.expenseCount} 筆`;
        const incSub = `${kpi.incomeCount} 筆`;
        const expText = fmtKpi(kpi.totalExpense);
        const incText = fmtKpi(kpi.totalIncome);
        const netText = fmtKpi(kpi.netBalance, true);
        kpiGrid.innerHTML = `
          <div class="stats-kpi-card">
            <div class="stats-kpi-label"><i class="kpi-dot" style="background:#d0634f"></i>總支出</div>
            <div class="stats-kpi-value is-exp${kpiValSizeClass(expText)}" title="${escapeHtml(fmtExact(kpi.totalExpense))}">${escapeHtml(expText)}</div>
            <div class="stats-kpi-sub" title="${escapeHtml(expSub)}">${escapeHtml(expSub)}</div>
          </div>
          <div class="stats-kpi-card">
            <div class="stats-kpi-label"><i class="kpi-dot" style="background:#4f8567"></i>總收入</div>
            <div class="stats-kpi-value is-inc${kpiValSizeClass(incText)}" title="${escapeHtml(fmtExact(kpi.totalIncome))}">${escapeHtml(incText)}</div>
            <div class="stats-kpi-sub">${escapeHtml(incSub)}</div>
          </div>
          <div class="stats-kpi-card">
            <div class="stats-kpi-label"><i class="kpi-dot" style="background:#6685b2"></i>淨結餘</div>
            <div class="stats-kpi-value ${netCls}${kpiValSizeClass(netText)}" title="${escapeHtml(fmtExact(kpi.netBalance, true))}">${escapeHtml(netText)}</div>
            <div class="stats-kpi-sub">${escapeHtml(netSub)}</div>
          </div>
        `;
      }
    }

    // Planned Hint Banner
    const hintEl = $('lstatsPlannedHint');
    if (hintEl) {
      const ph = data.plannedHint;
      const showHint = state.statusScope === 'actual' && ph && (expOnly ? ph.expense > 0 : ph.count > 0);
      if (showHint) {
        let msgText = '';
        if (expOnly) {
          msgText = showAmt
            ? `本區間另有 ${ph.expenseCount || 0} 筆未入帳預約支出（${ledgerCharts.formatMoney(ph.expense, cur)}）`
            : `本區間另有 ${ph.expenseCount || 0} 筆未入帳預約支出`;
        } else if (showAmt) {
          const parts = [];
          if (ph.expense > 0) parts.push(`支出 ${ledgerCharts.formatMoney(ph.expense, cur)}`);
          if (ph.income > 0) parts.push(`收入 ${ledgerCharts.formatMoney(ph.income, cur)}`);
          msgText = `本區間另有 ${ph.count} 筆未入帳預約（${parts.join('、')}）`;
        } else {
          msgText = `本區間另有 ${ph.count} 筆未入帳預約`;
        }
        hintEl.innerHTML = `
          <button type="button" class="lstats-planned-hint-btn" id="btnLstatsIncludePlanned">
            <span class="lstats-planned-dot" aria-hidden="true"></span>
            <span>${escapeHtml(msgText)}</span>
            <span class="lstats-planned-action">含預約檢視 ›</span>
          </button>
        `;
        hintEl.classList.remove('hidden');
      } else {
        hintEl.classList.add('hidden');
        hintEl.innerHTML = '';
      }
    }

    // Donut type pills (locked to expense & hidden when expenseOnly)
    if (expOnly) state.donutType = 'expense';
    ovSec?.classList.toggle('is-expense-only', expOnly);
    $('lstatsDonutToolbar')?.classList.toggle('hidden', expOnly);
    document.querySelectorAll('#lstatsOverviewSection .lstats-mobile-type-pills').forEach((el) => {
      el.classList.toggle('hidden', expOnly);
    });
    document.querySelectorAll('#lstatsOverviewSection [data-ls-donut-type]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lsDonutType === state.donutType);
    });
    const catTitle = $('lstatsCatCardTitle');
    if (catTitle) catTitle.textContent = state.donutType === 'income' ? '收入分類' : '支出分類';

    renderOverviewCategoryChart();
    renderOverviewTagChart();
    renderOverviewTrendChart();
  }

  function getOverviewCatItems() {
    const data = state.computed;
    if (!data) return { items: [], total: 0, chart: null, drilledParent: null };
    const chart = data.categoryCharts[state.donutType] || data.categoryCharts.expense;
    if (state.catViewMode === 'flat') {
      return { items: chart.flatItems, total: chart.total, chart, drilledParent: null };
    }
    if (state.drillParentSyncId) {
      const parentItem = chart.groupItems.find((g) => g.parentSyncId === state.drillParentSyncId);
      if (parentItem && parentItem.children && parentItem.children.length > 0) {
        return { items: parentItem.children, total: parentItem.value, chart, drilledParent: parentItem };
      }
      state.drillParentSyncId = null;
    }
    return { items: chart.groupItems, total: chart.total, chart, drilledParent: null };
  }

  function renderOverviewCategoryChart() {
    const { items, total, chart, drilledParent } = getOverviewCatItems();
    const cur = state.computed?.displayCurrency || state.computed?.activeCurrency || getDefaultCurrency();
    const modePills = $('lstatsCatViewModePills');
    if (modePills) {
      modePills.classList.toggle('hidden', !chart?.hasSubCategories);
      modePills.querySelectorAll('[data-ls-cat-mode]').forEach((b) => {
        b.classList.toggle('active', b.dataset.lsCatMode === state.catViewMode);
      });
    }

    const drillBar = $('lstatsCatDrillBar');
    if (drillBar) {
      if (drilledParent && state.catViewMode === 'group') {
        drillBar.innerHTML = `
          <button type="button" class="stats-drill-back" id="btnLstatsDrillBack">← 全部大類</button>
          <span class="stats-drill-sep">/</span>
          <span class="stats-drill-current">
            <span class="color-dot" style="background:${escapeHtml(drilledParent.color)}"></span>
            ${escapeHtml(drilledParent.name)} 細項
          </span>
        `;
        drillBar.classList.remove('hidden');
      } else {
        drillBar.classList.add('hidden');
        drillBar.innerHTML = '';
      }
    }

    if (state.activeCatSlice >= items.length) state.activeCatSlice = -1;
    const showAmt = isShowAmount();
    const mount = $('lstatsCatChartMount');
    if (mount) {
      const showDrillSlot = state.catViewMode === 'group' && !drilledParent && Boolean(chart?.hasSubCategories);
      const centerSubLabel = state.donutType === 'income' ? '總收入' : '總支出';
      mount.innerHTML = ledgerCharts.renderLedgerDonutChartHTML({
        chartKey: 'lscat',
        items,
        total,
        currency: cur,
        activeIndex: state.activeCatSlice,
        emptyText: state.donutType === 'income' ? '此區間尚無收入紀錄' : '此區間尚無支出紀錄',
        emptyHint: '可切換上方區間、狀態或幣別檢視其他紀錄',
        footnote: items.length > 0 ? '點擊切片或圖例可展開下方收支明細' : '',
        showDrillSlot,
        centerSubLabel,
        showAmount: showAmt
      });
    }

    const detailMount = $('lstatsCatDetailMount');
    if (detailMount) {
      const actItem = state.activeCatSlice >= 0 ? items[state.activeCatSlice] : null;
      if (actItem && actItem.entries && actItem.entries.length > 0) {
        detailMount.innerHTML = ledgerCharts.renderLedgerDetailPanelHTML({
          title: actItem.name,
          color: actItem.color,
          entries: actItem.entries,
          currency: cur,
          sortBy: state.detailSort.ovCat,
          panelKey: 'ovCat',
          showAmount: showAmt
        });
      } else {
        detailMount.innerHTML = '';
      }
    }
  }

  function renderOverviewTagChart() {
    const data = state.computed;
    const chart = data?.tagCharts?.[state.donutType] || { items: [], total: 0, hasMultiTag: false };
    const cur = data?.displayCurrency || data?.activeCurrency || getDefaultCurrency();
    const showAmt = isShowAmount();
    if (state.activeTagSlice >= chart.items.length) state.activeTagSlice = -1;

    const mount = $('lstatsTagChartMount');
    if (mount) {
      const hasDedupDiff = Boolean(
        chart.hasMultiTag && chart.dedupTotal != null && Math.abs(chart.dedupTotal - chart.total) > 0.005
      );
      const centerSubLabel = hasDedupDiff
        ? (state.donutType === 'income' ? '實際收入' : '實際支出')
        : (showAmt ? '#標籤金額' : '#標籤佔比');
      const note = hasDedupDiff
        ? (showAmt
          ? `※ 部分紀錄含複數 #標籤，各標籤分別計入（累計加總 ${ledgerCharts.formatMoney(chart.total, cur)}），中心為去重後實際合計`
          : '※ 部分紀錄含複數 #標籤，各標籤分別計入，中心為去重後實際統計')
        : (chart.hasMultiTag
          ? '＊含多標籤紀錄，各標籤皆計入完整數值；點擊項目可展開明細'
          : (chart.items.length > 0 ? '點擊切片或圖例可展開下方收支明細' : ''));
      mount.innerHTML = ledgerCharts.renderLedgerDonutChartHTML({
        chartKey: 'lstag',
        items: chart.items,
        total: chart.total,
        centerTotal: chart.dedupTotal != null ? chart.dedupTotal : chart.total,
        currency: cur,
        activeIndex: state.activeTagSlice,
        emptyText: '此區間尚無 #標籤 紀錄',
        emptyHint: '在記帳「編號／標籤」輸入 #餐旅、#咖啡 等詞彙即可自動彙總',
        footnote: note,
        centerSubLabel,
        showAmount: showAmt
      });
    }

    const detailMount = $('lstatsTagDetailMount');
    if (detailMount) {
      const actItem = state.activeTagSlice >= 0 ? chart.items[state.activeTagSlice] : null;
      if (actItem && actItem.entries && actItem.entries.length > 0) {
        detailMount.innerHTML = ledgerCharts.renderLedgerDetailPanelHTML({
          title: actItem.name,
          color: actItem.color,
          entries: actItem.entries,
          currency: cur,
          sortBy: state.detailSort.ovTag,
          panelKey: 'ovTag',
          showAmount: showAmt
        });
      } else {
        detailMount.innerHTML = '';
      }
    }
  }

  function renderOverviewTrendChart() {
    const data = state.computed;
    const expOnly = isExpenseOnly();
    const showAmt = isShowAmount();
    const trend = data?.trend || { points: [], subtitle: '' };
    const cur = data?.displayCurrency || data?.activeCurrency || getDefaultCurrency();
    const trendTitle = document.querySelector('#lstatsTrendCard h4');
    if (trendTitle) trendTitle.textContent = expOnly ? '支出趨勢' : '收支趨勢';
    $('lstatsTrendModePills')?.classList.toggle('hidden', expOnly);
    document.querySelectorAll('#lstatsTrendModePills [data-ls-trend-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lsTrendMode === state.trendMode);
    });
    const sub = $('lstatsTrendSubtitle');
    if (sub) sub.textContent = expOnly ? String(trend.subtitle || '').replace(/收支/g, '支出') : (trend.subtitle || '');
    const mount = $('lstatsTrendChartMount');
    if (mount) {
      mount.innerHTML = ledgerCharts.renderLedgerTrendChartHTML({
        points: trend.points,
        mode: expOnly ? 'expense' : state.trendMode,
        currency: cur,
        activeIndex: state.activeTrendIdx,
        hitAttr: 'data-ltrend-idx',
        expenseOnly: expOnly,
        showAmount: showAmt
      });
    }
  }

  // ---------- Custom Analysis Section ----------

  function renderCustomSection() {
    const snap = state.snapshot;
    if (!snap) return;

    const preWin = ledgerCharts.getLedgerStatsWindow({
      range: state.range,
      anchorDate: state.anchorDate || getTodayStr(),
      dateFrom: state.dateFrom,
      dateTo: state.dateTo,
      todayStr: getTodayStr()
    });
    const fxSnap = maybeRefreshFxForWindow(preWin, false);
    const fxOv = fxRates.loadFxOverrides();
    const effectiveTypeFilter = customState.typeFilter || 'expense';
    const data = ledgerCharts.computeLedgerCustomStatsData({
      categories: snap.categories,
      entries: snap.entries,
      range: state.range,
      anchorDate: state.anchorDate || getTodayStr(),
      dateFrom: state.dateFrom,
      dateTo: state.dateTo,
      todayStr: getTodayStr(),
      currency: state.currency,
      defaultCurrency: getDefaultCurrency(),
      statusScope: state.statusScope,
      typeFilter: effectiveTypeFilter,
      categoryKeys: customState.categoryKeys,
      tags: customState.tags,
      tagMode: customState.tagMode,
      tagGroups: customState.tagGroups,
      fxSnapshot: fxSnap,
      fxOverrides: fxOv
    });
    customState.computed = data;
    syncToolbarUI(data.window);
    renderCurrencySwitcher(data);
    renderFxBar(data);
    syncScopeSlotAndSummary(data);

    renderCustomPresets();
    renderCustomFilterPanel(snap, data);
    renderCustomKpi(data);
    renderCustomDonuts();
    renderCustomTrend();
  }

  function renderCustomPresets() {
    const mount = $('lstatsCustomPresetChips');
    const block = $('lstatsCustomPresetBlock');
    const countEl = $('lstatsPresetCount');
    const toggleBtn = $('btnToggleLstatsPresetBlock');
    if (!mount) return;
    const hasPresets = customState.presets.length > 0;
    const isExpanded = customState.presetBlockExpanded;
    if (countEl) countEl.textContent = hasPresets ? `(${customState.presets.length})` : '';
    if (block) {
      block.classList.toggle('sub-collapsed', !isExpanded);
      block.classList.toggle('is-empty', !hasPresets);
    }
    toggleBtn?.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
    mount.classList.toggle('hidden', !hasPresets || !isExpanded);
    if (!hasPresets) {
      mount.innerHTML = '';
      return;
    }
    mount.innerHTML = customState.presets.map((p) => {
      const isAct = customState.activePresetId === p.id;
      return `
        <span class="custom-preset-chip${isAct ? ' active' : ''}" data-lsc-preset-apply="${escapeHtml(p.id)}">
          <button type="button" class="custom-preset-apply" data-lsc-preset-apply="${escapeHtml(p.id)}" title="套用「${escapeHtml(p.name)}」">${escapeHtml(p.name)}</button>
          <button type="button" class="custom-preset-del" data-lsc-preset-del="${escapeHtml(p.id)}" aria-label="刪除 ${escapeHtml(p.name)}" title="刪除此常用條件">×</button>
        </span>
      `;
    }).join('');
  }

  function renderCustomFilterPanel(snap, data) {
    const card = $('lstatsCustomFilterCard');
    const body = $('lstatsCustomFilterBody');
    const toggleBtn = $('btnToggleLstatsFilter');
    if (card) card.classList.toggle('collapsed', !customState.filterExpanded);
    if (body) body.classList.toggle('hidden', !customState.filterExpanded);
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', customState.filterExpanded ? 'true' : 'false');

    const catCount = customState.categoryKeys.length;
    const tagCount = getEffectiveCustomTagCount();
    const modeLabel = customState.tagMode.toUpperCase();
    const summaryEl = $('lstatsFilterSummary');
    if (summaryEl) {
      const parts = [];
      if (state.statusScope === 'all') parts.push('含預約');
      else if (state.statusScope === 'planned') parts.push('僅預約');
      if (data && data.canConvertAll && !data.isConvertedMode && data.displayCurrency) {
        parts.push(data.displayCurrency);
      }
      if (catCount > 0) parts.push(`${catCount}個分類`);
      if (tagCount > 0) parts.push(`${tagCount}個標籤(${modeLabel})`);
      summaryEl.textContent = parts.length ? parts.join(' · ') : '未選';
    }

    const hasGroups = customState.tagMode === 'cmb' && (customState.tagGroups || []).some((g) => g.tags.length > 0);
    $('btnClearLstatsFilters')?.classList.toggle('hidden', catCount === 0 && tagCount === 0 && !hasGroups);

    // Type pills (always available in Custom Analysis; defaults to expense)
    const effTypeFilter = customState.typeFilter || 'expense';
    $('lstatsCustomTypePills')?.classList.remove('hidden');
    document.querySelectorAll('#lstatsCustomTypePills [data-lsc-type]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lscType === effTypeFilter);
    });

    // Sub-block collapse states (matches Task Custom Analysis .sub-collapsed)
    const catBlock = $('lstatsCustomCatBlock');
    const catTreeMount = $('lstatsCustomCatTreeMount');
    catBlock?.classList.toggle('sub-collapsed', !customState.catBlockExpanded);
    catTreeMount?.classList.toggle('hidden', !customState.catBlockExpanded);
    $('btnToggleLstatsCatBlock')?.setAttribute('aria-expanded', customState.catBlockExpanded ? 'true' : 'false');

    const tagBlock = $('lstatsCustomTagBlock');
    const tagBody = $('lstatsCustomTagBlockBody');
    tagBlock?.classList.toggle('sub-collapsed', !customState.tagBlockExpanded);
    tagBody?.classList.toggle('hidden', !customState.tagBlockExpanded);
    $('btnToggleLstatsTagBlock')?.setAttribute('aria-expanded', customState.tagBlockExpanded ? 'true' : 'false');

    // 2-level Category Tree (single-level uses compact .custom-cat-leaf-chip)
    if (catTreeMount) {
      const tree = ledgerCharts.buildLedgerCustomCategoryTree(
        snap.categories,
        snap.entries,
        customState.categoryKeys,
        effTypeFilter
      );
      const selectedSet = new Set(customState.categoryKeys);
      const sectionsHtml = tree.sections.map((sec) => {
        if (!sec.groups.length) return '';
        const groupsHtml = sec.groups.map((g) => {
          if (!g.hasChildren) {
            const checked = selectedSet.has(g.parentKey);
            return `
              <label class="custom-cat-leaf-chip${checked ? ' checked' : ''}">
                <input type="checkbox" data-lsc-cat-key="${escapeHtml(g.parentKey)}"${checked ? ' checked' : ''}>
                <span class="color-dot" style="background:${escapeHtml(g.color)}"></span>
                <span class="custom-cat-name">${escapeHtml(g.name)}</span>
              </label>
            `;
          }
          const isExpanded = customState.expandedCatGroups.has(g.parentKey);
          const checkedNames = [];
          if (g.directItem && g.directItem.checked) checkedNames.push(g.directItem.name);
          for (const ch of g.children) {
            if (ch.checked) checkedNames.push(ch.name);
          }
          let summaryText = '無';
          let summaryCls = 'is-none';
          let summaryTitle = '尚未勾選細項';
          if (g.allChecked) {
            summaryText = '全選';
            summaryCls = 'is-all';
            summaryTitle = '已全選此大類所有細項';
          } else if (checkedNames.length > 0) {
            summaryText = checkedNames.length <= 2
              ? checkedNames.join('、')
              : `${checkedNames.slice(0, 2).join('、')}…(+${checkedNames.length - 2})`;
            summaryCls = 'is-partial';
            summaryTitle = checkedNames.join('、');
          }
          return `
            <div class="custom-cat-group${isExpanded ? ' is-expanded' : ' is-collapsed'}" data-parent-group="${escapeHtml(g.parentKey)}">
              <div class="custom-cat-parent-header">
                <label class="custom-cat-parent-check${g.allChecked ? ' checked' : ''}" title="全選／取消此大類">
                  <input type="checkbox" data-lsc-cat-parent="${escapeHtml(g.parentKey)}" data-group-keys="${escapeHtml(JSON.stringify(g.groupKeys))}" data-indeterminate="${g.someChecked ? '1' : '0'}"${g.allChecked ? ' checked' : ''}>
                  <span class="color-dot" style="background:${escapeHtml(g.color)}"></span>
                </label>
                <button type="button" class="custom-cat-parent-toggle" data-toggle-cat-group="${escapeHtml(g.parentKey)}" aria-expanded="${isExpanded ? 'true' : 'false'}">
                  <span class="custom-cat-parent-name">${escapeHtml(g.name)}</span>
                  ${!isExpanded ? `<span class="custom-cat-group-summary ${summaryCls}" title="${escapeHtml(summaryTitle)}">${escapeHtml(summaryText)}</span>` : ''}
                  <span class="custom-cat-group-chevron" aria-hidden="true">${isExpanded ? '▾' : '▸'}</span>
                </button>
              </div>
              ${isExpanded ? `
                <div class="custom-cat-children">
                  <label class="custom-cat-child-chip${g.directItem.checked ? ' checked' : ''}">
                    <input type="checkbox" data-lsc-cat-key="${escapeHtml(g.directItem.key)}"${g.directItem.checked ? ' checked' : ''}>
                    <span class="color-dot" style="background:${escapeHtml(g.directItem.color)}"></span>
                    <span class="custom-cat-name">${escapeHtml(g.directItem.name)}</span>
                  </label>
                  ${g.children.map((ch) => `
                    <label class="custom-cat-child-chip${ch.checked ? ' checked' : ''}">
                      <input type="checkbox" data-lsc-cat-key="${escapeHtml(ch.key)}"${ch.checked ? ' checked' : ''}>
                      <span class="color-dot" style="background:${escapeHtml(ch.color)}"></span>
                      <span class="custom-cat-name">${escapeHtml(ch.name)}</span>
                    </label>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          `;
        }).join('');
        return tree.sections.length > 1
          ? `<div class="lstats-cat-section"><div class="lstats-cat-section-title">${escapeHtml(sec.label)}</div><div class="lstats-cat-section-items">${groupsHtml}</div></div>`
          : groupsHtml;
      }).join('');

      const uncatHtml = `
        <label class="custom-cat-leaf-chip${tree.uncatChecked ? ' checked' : ''}">
          <input type="checkbox" data-lsc-cat-key="uncat"${tree.uncatChecked ? ' checked' : ''}>
          <span class="color-dot" style="background:#94a3b8"></span>
          <span class="custom-cat-name">未分類</span>
        </label>
      `;
      catTreeMount.innerHTML = sectionsHtml + uncatHtml;
      catTreeMount.querySelectorAll('input[data-indeterminate="1"]').forEach((el) => {
        el.indeterminate = true;
      });
    }

    // Tag mode pills
    document.querySelectorAll('#lstatsTagModePills [data-lsc-tag-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lscTagMode === customState.tagMode);
    });

    // CMB Group Builder (matches Task Custom Analysis classes)
    const isCmb = customState.tagMode === 'cmb';
    const isNorMode = customState.tagMode === 'nor';
    $('lstatsCmbWrap')?.classList.toggle('hidden', !isCmb);
    let activeGrp = null;
    if (isCmb) {
      activeGrp = ensureActiveCmbGroup();
      const cmbMount = $('lstatsCmbGroupsMount');
      if (cmbMount) {
        cmbMount.innerHTML = customState.tagGroups.map((g, idx) => {
          const isActive = g.id === activeGrp.id;
          const grpLogic = g.logic === 'and' ? 'and' : (g.logic === 'nor' ? 'nor' : 'or');
          const isGrpNor = grpLogic === 'nor';
          const canDelete = customState.tagGroups.length > 1;
          const tagsHtml = g.tags.length > 0
            ? g.tags.map((tg) => `
                <button type="button" class="cmb-group-tag-chip${isGrpNor ? ' is-nor-exclude' : ''}" data-lcmb-rm-group="${escapeHtml(g.id)}" data-lcmb-rm-tag="${escapeHtml(tg)}" title="從此組移除 #${escapeHtml(tg)}">
                  <span>${isGrpNor ? '− ' : ''}#${escapeHtml(tg)}</span>
                  <span aria-hidden="true">×</span>
                </button>
              `).join('')
            : `<span class="cmb-group-empty">尚未加入標籤</span>`;
          return `
            <div class="cmb-group-card${isActive ? ' active' : ''}${isGrpNor ? ' is-nor' : ''}" data-lcmb-select-group="${escapeHtml(g.id)}">
              <div class="cmb-group-head">
                <span class="cmb-group-badge">組${idx + 1}</span>
                <input type="text" class="cmb-group-name-input" data-lcmb-name="${escapeHtml(g.id)}" value="${escapeHtml(g.name || '')}" placeholder="組名" maxlength="24">
                <div class="cmb-logic-pills">
                  <button type="button" class="cmb-logic-btn${grpLogic === 'or' ? ' active' : ''}" data-lcmb-logic-group="${escapeHtml(g.id)}" data-lcmb-logic="or">OR</button>
                  <button type="button" class="cmb-logic-btn${grpLogic === 'and' ? ' active' : ''}" data-lcmb-logic-group="${escapeHtml(g.id)}" data-lcmb-logic="and">AND</button>
                  <button type="button" class="cmb-logic-btn is-nor-btn${grpLogic === 'nor' ? ' active' : ''}" data-lcmb-logic-group="${escapeHtml(g.id)}" data-lcmb-logic="nor" title="排除含任一所選標籤的紀錄">NOR</button>
                </div>
                ${canDelete ? `<button type="button" class="cmb-group-del-btn" data-lcmb-del-group="${escapeHtml(g.id)}" aria-label="刪除群組" title="刪除群組">×</button>` : ''}
              </div>
              <div class="cmb-group-tags">${tagsHtml}</div>
            </div>
          `;
        }).join('');
      }
    }

    const isNorTarget = isNorMode || (isCmb && activeGrp?.logic === 'nor');
    const tagInputEl = $('lstatsTagInput');
    if (tagInputEl) {
      tagInputEl.placeholder = isNorTarget
        ? '輸入要排除的 #標籤 後按 Enter（無標籤紀錄保留）'
        : '輸入 #標籤 後按 Enter 加入（如 #咖啡）';
    }

    renderCustomTagSuggestions(snap, data);
  }

  function renderCustomTagSuggestions(snap, data) {
    const tagChipsMount = $('lstatsTagChipsMount');
    if (!tagChipsMount) return;
    const isCmb = customState.tagMode === 'cmb';
    const isNorMode = customState.tagMode === 'nor';
    const activeGrp = isCmb ? ensureActiveCmbGroup() : null;
    const isNorTarget = isNorMode || (isCmb && activeGrp?.logic === 'nor');
    const activeTargetTags = isCmb ? (activeGrp?.tags || []) : customState.tags;
    const selectedMap = new Map();
    for (const tg of activeTargetTags) {
      selectedMap.set(tg.toLowerCase(), tg);
    }
    const tagInputEl = $('lstatsTagInput');
    const livePrefix = ledgerCharts.normalizeTagInput(tagInputEl?.value || '');
    if (livePrefix) {
      const pLower = livePrefix.toLowerCase();
      const matches = ledgerCharts.collectAllLedgerHashTags(snap?.entries || [], snap?.categories || [])
        .filter((tg) => tg.toLowerCase().startsWith(pLower))
        .slice(0, 12);
      if (!matches.length) {
        tagChipsMount.innerHTML = `<span class="custom-tag-empty">找不到「#${escapeHtml(livePrefix)}」開頭的標籤</span>`;
      } else {
        tagChipsMount.innerHTML = matches.map((display) => {
          const inActive = selectedMap.has(display.toLowerCase());
          return `
            <button type="button" class="custom-tag-chip${inActive ? ' active' : ''}${inActive && isNorTarget ? ' is-nor-exclude' : ''}" data-lsc-toggle-tag="${escapeHtml(display)}" title="${inActive ? '已加入，點擊移除' : (isNorTarget ? `排除 #${escapeHtml(display)}` : `加入 #${escapeHtml(display)}`)}">
              <span>${inActive && isNorTarget ? '− ' : ''}#${escapeHtml(display)}</span>
              ${inActive ? '<span class="custom-tag-x" aria-hidden="true">×</span>' : ''}
            </button>
          `;
        }).join('');
      }
      return;
    }

    const topRangeList = data?.topRangeTags || data?.rangeTopTags || [];
    const topRangeMap = new Map();
    for (const item of topRangeList) {
      const key = item.key || (item.tag || '').toLowerCase();
      topRangeMap.set(key, item);
    }

    const chipItems = [];
    if (!isCmb) {
      for (const [k, display] of selectedMap.entries()) {
        const inRange = topRangeMap.has(k);
        chipItems.push(`
          <button type="button" class="custom-tag-chip active${isNorMode ? ' is-nor-exclude' : ''}${inRange ? '' : ' zero-in-range'}" data-lsc-toggle-tag="${escapeHtml(display)}" title="${inRange ? '點擊取消選取' : '此區間無紀錄，點擊取消選取'}">
            <span>${isNorMode ? '− ' : ''}#${escapeHtml(display)}</span>
            <span class="custom-tag-x" aria-hidden="true">×</span>
          </button>
        `);
      }
      for (const item of topRangeList) {
        const key = item.key || (item.tag || '').toLowerCase();
        const disp = item.display || item.tag;
        if (selectedMap.has(key)) continue;
        chipItems.push(`
          <button type="button" class="custom-tag-chip" data-lsc-toggle-tag="${escapeHtml(disp)}" title="${isNorMode ? `排除 #${escapeHtml(disp)}` : `加入 #${escapeHtml(disp)}`}">
            <span>#${escapeHtml(disp)}</span>
          </button>
        `);
      }
    } else {
      for (const item of topRangeList) {
        const key = item.key || (item.tag || '').toLowerCase();
        const disp = item.display || item.tag;
        const inActiveGrp = selectedMap.has(key);
        chipItems.push(`
          <button type="button" class="custom-tag-chip${inActiveGrp ? ' active' : ''}${inActiveGrp && isNorTarget ? ' is-nor-exclude' : ''}" data-lsc-toggle-tag="${escapeHtml(disp)}" title="${inActiveGrp ? '從目前群組移除' : '加入目前群組'}">
            <span>${inActiveGrp && isNorTarget ? '− ' : ''}#${escapeHtml(disp)}</span>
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

  function renderCustomKpi(data) {
    const emptyGuide = $('lstatsCustomEmptyGuide');
    const resultsWrap = $('lstatsCustomResultsWrap');
    if (!data || !data.hasAnyFilter) {
      emptyGuide?.classList.remove('hidden');
      resultsWrap?.classList.add('hidden');
      return;
    }
    emptyGuide?.classList.add('hidden');
    resultsWrap?.classList.remove('hidden');
    const grid = $('lstatsCustomKpiGrid');
    if (!grid) return;
    const showAmt = isShowAmount();
    const effType = customState.typeFilter || 'expense';
    const isMob = isMobileViewport();
    const cur = data.displayCurrency || data.activeCurrency;
    const isConvDisplay = Boolean(data.isConvertedMode && data.usedFxPairs?.length);
    const kpi = data.kpi;
    const fmtKpi = (v, signed = false) => showAmt
      ? ledgerCharts.formatKpiMoney(v, cur, { isMobile: isMob, isConverted: isConvDisplay, signed })
      : MASKED_AMT;
    const fmtExact = (v, signed = false) => showAmt
      ? ledgerCharts.formatMoney(v, cur, { signed })
      : '';

    if (effType === 'all') {
      const netCls = showAmt ? (kpi.netBalance < 0 ? 'is-exp' : (kpi.netBalance > 0 ? 'is-inc' : '')) : '';
      const expText = fmtKpi(kpi.totalExpense);
      const incText = fmtKpi(kpi.totalIncome);
      const netText = fmtKpi(kpi.netBalance, true);
      grid.innerHTML = `
        <div class="stats-kpi-card">
          <div class="stats-kpi-label"><i class="kpi-dot" style="background:#d0634f"></i>符合支出</div>
          <div class="stats-kpi-value is-exp${kpiValSizeClass(expText)}" title="${escapeHtml(fmtExact(kpi.totalExpense))}">${escapeHtml(expText)}</div>
          <div class="stats-kpi-sub">${kpi.expenseCount} 筆</div>
        </div>
        <div class="stats-kpi-card">
          <div class="stats-kpi-label"><i class="kpi-dot" style="background:#4f8567"></i>符合收入</div>
          <div class="stats-kpi-value is-inc${kpiValSizeClass(incText)}" title="${escapeHtml(fmtExact(kpi.totalIncome))}">${escapeHtml(incText)}</div>
          <div class="stats-kpi-sub">${kpi.incomeCount} 筆</div>
        </div>
        <div class="stats-kpi-card">
          <div class="stats-kpi-label"><i class="kpi-dot" style="background:#6685b2"></i>淨結餘</div>
          <div class="stats-kpi-value ${netCls}${kpiValSizeClass(netText)}" title="${escapeHtml(fmtExact(kpi.netBalance, true))}">${escapeHtml(netText)}</div>
          <div class="stats-kpi-sub">共 ${kpi.count} 筆</div>
        </div>
      `;
    } else {
      const isInc = effType === 'income';
      const amtText = fmtKpi(kpi.totalAmount);
      const avgText = fmtKpi(kpi.avgAmount);
      grid.innerHTML = `
        <div class="stats-kpi-card">
          <div class="stats-kpi-label"><i class="kpi-dot" style="background:${isInc ? '#4f8567' : '#d0634f'}"></i>${isInc ? '符合收入' : '符合支出'}</div>
          <div class="stats-kpi-value ${isInc ? 'is-inc' : 'is-exp'}${kpiValSizeClass(amtText)}" title="${escapeHtml(fmtExact(kpi.totalAmount))}">${escapeHtml(amtText)}</div>
          <div class="stats-kpi-sub">已排除重複</div>
        </div>
        <div class="stats-kpi-card">
          <div class="stats-kpi-label"><i class="kpi-dot" style="background:#6685b2"></i>符合筆數</div>
          <div class="stats-kpi-value">${kpi.count} <span class="kpi-unit">筆</span></div>
          <div class="stats-kpi-sub">${escapeHtml(data.window.shortLabel)}</div>
        </div>
        <div class="stats-kpi-card">
          <div class="stats-kpi-label"><i class="kpi-dot" style="background:#cfa055"></i>單筆平均</div>
          <div class="stats-kpi-value${kpiValSizeClass(avgText)}" title="${escapeHtml(fmtExact(kpi.avgAmount))}">${escapeHtml(avgText)}</div>
          <div class="stats-kpi-sub">${escapeHtml(cur)}</div>
        </div>
      `;
    }
  }

  function renderCustomDonuts() {
    const data = customState.computed;
    if (!data || !data.hasAnyFilter) return;
    const cur = data.displayCurrency || data.activeCurrency;
    const showAmt = isShowAmount();
    const sec = $('lstatsCustomSection');
    if (sec) sec.dataset.activeCustomDonutTab = customState.mobileDonutTab;
    document.querySelectorAll('#lstatsCustomMobileDonutTabs [data-lsc-donut-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lscDonutTab === customState.mobileDonutTab);
    });

    // Category Donut
    const catItems = data.categoryChart.items || [];
    if (customState.activeCatSlice >= catItems.length) customState.activeCatSlice = -1;
    const catSub = $('lstatsCustomCatSub');
    if (catSub) catSub.textContent = `${catItems.length} 項`;
    const catMount = $('lstatsCustomCatChartMount');
    if (catMount) {
      catMount.innerHTML = ledgerCharts.renderLedgerDonutChartHTML({
        chartKey: 'lsc_cat',
        items: catItems,
        total: data.categoryChart.total,
        currency: cur,
        activeIndex: customState.activeCatSlice,
        emptyText: '無符合篩選條件的收支紀錄',
        footnote: catItems.length > 0 ? '點擊切片或圖例可展開下方明細' : '',
        centerSubLabel: '合計金額',
        showAmount: showAmt
      });
    }
    const catDetail = $('lstatsCustomCatDetailMount');
    if (catDetail) {
      const act = customState.activeCatSlice >= 0 ? catItems[customState.activeCatSlice] : null;
      catDetail.innerHTML = act && act.entries?.length
        ? ledgerCharts.renderLedgerDetailPanelHTML({
            title: act.name,
            color: act.color,
            entries: act.entries,
            currency: cur,
            sortBy: state.detailSort.cuCat,
            panelKey: 'cuCat',
            showAmount: showAmt
          })
        : '';
    }

    // Tag / CMB Donut
    const tagChart = data.tagChart || { items: [], total: 0, hasMultiTag: false, subLabel: '' };
    const tagItems = tagChart.items || [];
    if (customState.activeTagSlice >= tagItems.length) customState.activeTagSlice = -1;
    const tagSub = $('lstatsCustomTagSub');
    if (tagSub) tagSub.textContent = tagChart.subLabel || '';
    const tagMount = $('lstatsCustomTagChartMount');
    if (tagMount) {
      const isCmb = Boolean(tagChart.isCmbGroups || customState.tagMode === 'cmb');
      const hasDedupDiff = Boolean(
        tagChart.hasMultiTag && tagChart.dedupTotal != null && Math.abs(tagChart.dedupTotal - tagChart.total) > 0.005
      );
      const centerSubLabel = hasDedupDiff
        ? '實際合計'
        : (isCmb ? '群組對比' : (showAmt ? '#標籤金額' : '#標籤佔比'));
      const footnote = hasDedupDiff
        ? (showAmt
          ? `※ 部分紀錄${isCmb ? '同時符合多組組合，各組合' : '含複數 #標籤，各標籤'}分別計入（累計加總 ${ledgerCharts.formatMoney(tagChart.total, cur)}），中心為去重後實際合計`
          : `※ 部分紀錄${isCmb ? '同時符合多組組合，各組合' : '含複數 #標籤，各標籤'}分別計入，中心為去重後實際統計`)
        : (tagChart.hasMultiTag
          ? '＊多標籤／多群組各自計入；點擊項目展開明細'
          : (tagItems.length > 0 ? '點擊切片或圖例可展開下方明細' : ''));
      tagMount.innerHTML = ledgerCharts.renderLedgerDonutChartHTML({
        chartKey: 'lsc_tag',
        items: tagItems,
        total: tagChart.total,
        centerTotal: tagChart.dedupTotal != null ? tagChart.dedupTotal : tagChart.total,
        currency: cur,
        activeIndex: customState.activeTagSlice,
        emptyText: customState.tagMode === 'cmb' ? '尚無符合群組的紀錄' : '尚無符合的 #標籤 紀錄',
        footnote,
        centerSubLabel,
        showAmount: showAmt
      });
    }
    const tagDetail = $('lstatsCustomTagDetailMount');
    if (tagDetail) {
      const act = customState.activeTagSlice >= 0 ? tagItems[customState.activeTagSlice] : null;
      tagDetail.innerHTML = act && act.entries?.length
        ? ledgerCharts.renderLedgerDetailPanelHTML({
            title: act.name,
            color: act.color,
            entries: act.entries,
            currency: cur,
            sortBy: state.detailSort.cuTag,
            panelKey: 'cuTag',
            showAmount: showAmt
          })
        : '';
    }
  }

  function renderCustomTrend() {
    const data = customState.computed;
    if (!data || !data.hasAnyFilter) return;
    const showAmt = isShowAmount();
    const effType = customState.typeFilter || 'expense';
    const isSingleType = effType !== 'all';
    const isMulti = customState.trendView === 'multi';
    document.querySelectorAll('#lstatsCustomTrendViewPills [data-lsc-trend-view]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lscTrendView === customState.trendView);
    });
    $('lstatsCustomTrendDimPills')?.classList.toggle('hidden', !isMulti);
    $('lstatsCustomTrendModePills')?.classList.toggle('hidden', isMulti || isSingleType);

    document.querySelectorAll('#lstatsCustomTrendDimPills [data-lsc-trend-dim]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lscTrendDim === customState.trendDim);
    });
    document.querySelectorAll('#lstatsCustomTrendModePills [data-lsc-trend-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.lscTrendMode === customState.trendMode);
    });

    const sub = $('lstatsCustomTrendSubtitle');
    if (sub) {
      const rawSub = String(data.trend.subtitle || '');
      sub.textContent = effType === 'expense'
        ? rawSub.replace(/收支/g, '支出')
        : (effType === 'income' ? rawSub.replace(/收支/g, '收入') : rawSub);
    }
    const mount = $('lstatsCustomTrendChartMount');
    if (!mount) return;

    if (isMulti) {
      const series = customState.trendDim === 'tag'
        ? data.trend.multiSeries.tag
        : data.trend.multiSeries.category;
      mount.innerHTML = ledgerCharts.renderLedgerMultiTrendLineHTML({
        buckets: data.trend.buckets,
        series,
        currency: data.displayCurrency || data.activeCurrency,
        activeIndex: customState.activeTrendIdx,
        hitAttr: 'data-lcustom-trend-idx',
        showAmount: showAmt
      });
    } else {
      const mode = effType === 'expense'
        ? 'expense'
        : (effType === 'income' ? 'income' : customState.trendMode);
      mount.innerHTML = ledgerCharts.renderLedgerTrendChartHTML({
        points: data.trend.totalPoints,
        mode,
        currency: data.displayCurrency || data.activeCurrency,
        activeIndex: customState.activeTrendIdx,
        hitAttr: 'data-lcustom-trend-idx',
        expenseOnly: effType === 'expense',
        showAmount: showAmt
      });
    }
  }

  function onCustomFilterChanged() {
    customState.activePresetId = null;
    customState.activeCatSlice = -1;
    customState.activeTagSlice = -1;
    customState.activeTrendIdx = -1;
    persistCustomFilterState();
    renderCustomSection();
  }

  function addOrToggleCustomTag(rawTag, forceAddOnly = false) {
    const clean = ledgerCharts.normalizeTagInput(rawTag);
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (customState.tagMode === 'cmb') {
      const grp = ensureActiveCmbGroup();
      const exists = grp.tags.some((t) => t.toLowerCase() === lower);
      const nextTags = exists
        ? (forceAddOnly ? grp.tags : grp.tags.filter((t) => t.toLowerCase() !== lower))
        : [...grp.tags, clean];
      customState.tagGroups = customState.tagGroups.map((g) => g.id === grp.id ? { ...g, tags: nextTags } : g);
    } else {
      const exists = customState.tags.some((t) => t.toLowerCase() === lower);
      customState.tags = exists
        ? (forceAddOnly ? customState.tags : customState.tags.filter((t) => t.toLowerCase() !== lower))
        : [...customState.tags, clean];
    }
    onCustomFilterChanged();
  }

  function setDateRange(fromVal, toVal) {
    let f = fromVal && /^\d{4}-\d{2}-\d{2}$/.test(fromVal) ? fromVal : null;
    let t = toVal && /^\d{4}-\d{2}-\d{2}$/.test(toVal) ? toVal : null;
    if (f && t && f > t) {
      const tmp = f;
      f = t;
      t = tmp;
    }
    state.dateFrom = f;
    state.dateTo = t;
    state.activeCatSlice = -1;
    state.activeTagSlice = -1;
    state.activeTrendIdx = -1;
    customState.activeCatSlice = -1;
    customState.activeTagSlice = -1;
    customState.activeTrendIdx = -1;
    renderAll();
  }

  function wireEvents() {
    const resetLedgerHighlights = () => {
      state.activeCatSlice = -1;
      state.activeTagSlice = -1;
      state.activeTrendIdx = -1;
      customState.activeCatSlice = -1;
      customState.activeTagSlice = -1;
      customState.activeTrendIdx = -1;
    };

    const closeLedgerDatePop = () => {
      state.dateRangePopOpen = false;
      ledgerStatsDatePicker?.resetPicking();
      $('lstatsDateRangePop')?.classList.add('hidden');
      $('btnLstatsDateRange')?.setAttribute('aria-expanded', 'false');
    };

    ledgerStatsDatePicker = createDateRangePicker({
      containerEl: $('lstatsDateRangePop'),
      theme: 'ledger',
      mode: 'popover',
      getTodayStr,
      getState: () => ({
        range: state.range,
        anchorDate: state.anchorDate || getTodayStr(),
        dateFrom: state.dateFrom,
        dateTo: state.dateTo
      }),
      onChange: (next) => {
        state.range = next.range;
        state.anchorDate = next.anchorDate;
        state.dateFrom = next.dateFrom;
        state.dateTo = next.dateTo;
        state.drillParentSyncId = null;
        resetLedgerHighlights();
        renderAll();
      },
      onRequestClose: closeLedgerDatePop
    });

    // Date navigation
    $('btnLstatsPrev')?.addEventListener('click', () => {
      state.anchorDate = ledgerCharts.shiftAnchorDate(state.range, state.anchorDate || getTodayStr(), -1);
      resetLedgerHighlights();
      renderAll();
    });
    $('btnLstatsNext')?.addEventListener('click', () => {
      state.anchorDate = ledgerCharts.shiftAnchorDate(state.range, state.anchorDate || getTodayStr(), 1);
      resetLedgerHighlights();
      renderAll();
    });
    $('btnLstatsToday')?.addEventListener('click', () => {
      state.dateFrom = null;
      state.dateTo = null;
      state.anchorDate = getTodayStr();
      closeLedgerDatePop();
      resetLedgerHighlights();
      renderAll();
    });

    // Shared date range popover toggle
    $('btnLstatsDateRange')?.addEventListener('click', (e) => {
      e.stopPropagation();
      state.dateRangePopOpen = !state.dateRangePopOpen;
      if (state.dateRangePopOpen) {
        ledgerStatsDatePicker?.syncFromState({ resetView: true });
      }
      $('lstatsDateRangePop')?.classList.toggle('hidden', !state.dateRangePopOpen);
      $('btnLstatsDateRange')?.setAttribute('aria-expanded', state.dateRangePopOpen ? 'true' : 'false');
    });
    document.addEventListener('click', (e) => {
      if (!state.dateRangePopOpen) return;
      if (e.target.closest('#lstatsDrWrap')) return;
      closeLedgerDatePop();
    });

    // Overview & Custom collapsible scope (Status / Currency / FX)
    $('btnToggleLstatsOvScope')?.addEventListener('click', () => {
      state.ovScopeExpanded = !state.ovScopeExpanded;
      syncScopeSlotAndSummary(state.computed);
    });
    $('btnToggleLstatsScopeBlock')?.addEventListener('click', () => {
      customState.scopeBlockExpanded = !customState.scopeBlockExpanded;
      syncScopeSlotAndSummary(customState.computed);
    });

    // Status scope 3-state
    $('lstatsStatusPills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ls-status]');
      if (!btn) return;
      state.statusScope = btn.dataset.lsStatus;
      state.activeCatSlice = -1;
      state.activeTagSlice = -1;
      state.activeTrendIdx = -1;
      renderAll();
    });

    // Currency switcher
    $('lstatsCurrencyWrap')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ls-currency]');
      if (!btn) return;
      state.currency = btn.dataset.lsCurrency;
      state.editingFxCurrency = null;
      state.activeCatSlice = -1;
      state.activeTagSlice = -1;
      state.activeTrendIdx = -1;
      customState.activeCatSlice = -1;
      customState.activeTagSlice = -1;
      customState.activeTrendIdx = -1;
      renderAll();
    });

    // FX info bar & inline manual override editor (3C)
    $('lstatsFxBar')?.addEventListener('click', (e) => {
      if (e.target.closest('#btnLstatsFxRefresh')) {
        const win = state.computed?.window || customState.computed?.window;
        maybeRefreshFxForWindow(win, true);
        return;
      }
      const chip = e.target.closest('[data-fx-edit-cur]');
      if (chip) {
        const cur = chip.dataset.fxEditCur;
        state.editingFxCurrency = state.editingFxCurrency === cur ? null : cur;
        renderFxBar(state.activeSection === 'custom' ? customState.computed : state.computed);
        if (state.editingFxCurrency) $('lstatsFxOverrideInput')?.focus();
        return;
      }
      if (e.target.closest('#btnLstatsFxCancel')) {
        state.editingFxCurrency = null;
        renderFxBar(state.activeSection === 'custom' ? customState.computed : state.computed);
        return;
      }
      if (e.target.closest('#btnLstatsFxResetOne')) {
        const targetCur = getDefaultCurrency();
        if (state.editingFxCurrency) {
          fxRates.clearFxOverride(targetCur, state.editingFxCurrency);
          showToast(`已恢復 ${state.editingFxCurrency} 自動匯率`);
        }
        state.editingFxCurrency = null;
        renderAll();
        return;
      }
      if (e.target.closest('#btnLstatsFxApply')) {
        const val = Number($('lstatsFxOverrideInput')?.value);
        if (!Number.isFinite(val) || val <= 0) {
          showToast('請輸入大於 0 的有效匯率');
          return;
        }
        const targetCur = getDefaultCurrency();
        if (state.editingFxCurrency && fxRates.setFxOverride(targetCur, state.editingFxCurrency, val)) {
          showToast(`已設定 1 ${state.editingFxCurrency} = ${fxRates.formatFxRate(val)} ${targetCur}`);
        }
        state.editingFxCurrency = null;
        renderAll();
      }
    });
    $('lstatsFxBar')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.id === 'lstatsFxOverrideInput') {
        e.preventDefault();
        $('btnLstatsFxApply')?.click();
      } else if (e.key === 'Escape' && e.target.id === 'lstatsFxOverrideInput') {
        state.editingFxCurrency = null;
        renderFxBar(state.activeSection === 'custom' ? customState.computed : state.computed);
      }
    });

    // Planned hint quick switch
    $('lstatsPlannedHint')?.addEventListener('click', (e) => {
      if (e.target.closest('#btnLstatsIncludePlanned')) {
        state.statusScope = 'all';
        renderAll();
      }
    });

    // Overview mobile tabs
    $('lstatsMobileTabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ls-mtab]');
      if (!btn) return;
      state.mobileTab = btn.dataset.lsMtab;
      const ovSec = $('lstatsOverviewSection');
      if (ovSec) ovSec.dataset.activeMobileTab = state.mobileTab;
      document.querySelectorAll('#lstatsMobileTabs [data-ls-mtab]').forEach((b) => {
        b.classList.toggle('active', b.dataset.lsMtab === state.mobileTab);
      });
    });

    // Donut type (expense / income)
    $('lstatsOverviewSection')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ls-donut-type]');
      if (!btn) return;
      state.donutType = btn.dataset.lsDonutType === 'income' ? 'income' : 'expense';
      state.drillParentSyncId = null;
      state.activeCatSlice = -1;
      state.activeTagSlice = -1;
      renderOverviewSection();
    });

    // Include uncategorized
    $('lstatsIncludeUncat')?.addEventListener('change', (e) => {
      state.includeUncat = Boolean(e.target.checked);
      state.activeCatSlice = -1;
      state.activeTagSlice = -1;
      renderOverviewSection();
    });

    // Category view mode (group / flat)
    $('lstatsCatViewModePills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ls-cat-mode]');
      if (!btn) return;
      state.catViewMode = btn.dataset.lsCatMode === 'flat' ? 'flat' : 'group';
      state.drillParentSyncId = null;
      state.activeCatSlice = -1;
      renderOverviewCategoryChart();
    });

    // Category drill-back
    $('lstatsCatDrillBar')?.addEventListener('click', (e) => {
      if (e.target.closest('#btnLstatsDrillBack')) {
        state.drillParentSyncId = null;
        state.activeCatSlice = -1;
        renderOverviewCategoryChart();
      }
    });

    // Overview Category & Tag donut click (toggle detail panel + drill chip)
    $('lstatsCatChartMount')?.addEventListener('click', (e) => {
      const drillBtn = e.target.closest('[data-ld-drill-parent]');
      if (drillBtn) {
        e.stopPropagation();
        state.drillParentSyncId = drillBtn.dataset.ldDrillParent;
        state.activeCatSlice = -1;
        renderOverviewCategoryChart();
        return;
      }
      const slice = e.target.closest('[data-chart="lscat"][data-slice-idx]');
      if (!slice) return;
      const idx = Number(slice.dataset.sliceIdx);
      state.activeCatSlice = state.activeCatSlice === idx ? -1 : idx;
      renderOverviewCategoryChart();
    });
    $('lstatsTagChartMount')?.addEventListener('click', (e) => {
      const slice = e.target.closest('[data-chart="lstag"][data-slice-idx]');
      if (!slice) return;
      const idx = Number(slice.dataset.sliceIdx);
      state.activeTagSlice = state.activeTagSlice === idx ? -1 : idx;
      renderOverviewTagChart();
    });

    // Overview Trend mode & hover/click
    $('lstatsTrendModePills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ls-trend-mode]');
      if (!btn) return;
      state.trendMode = btn.dataset.lsTrendMode;
      renderOverviewTrendChart();
    });
    const ovTrendMount = $('lstatsTrendChartMount');
    if (ovTrendMount) {
      const pickTrend = (e) => {
        const hit = e.target.closest('[data-ltrend-idx]');
        if (!hit) return;
        const idx = Number(hit.dataset.ltrendIdx);
        if (state.activeTrendIdx !== idx) {
          state.activeTrendIdx = idx;
          renderOverviewTrendChart();
        }
      };
      ovTrendMount.addEventListener('click', pickTrend);
      ovTrendMount.addEventListener('mouseover', (e) => {
        if (isMobileViewport()) return;
        pickTrend(e);
      });
      ovTrendMount.addEventListener('mouseleave', () => {
        if (isMobileViewport()) return;
        if (state.activeTrendIdx !== -1) {
          state.activeTrendIdx = -1;
          renderOverviewTrendChart();
        }
      });
    }

    // Detail panel sort & close (delegated on #ledgerStatsRoot)
    $('ledgerStatsRoot')?.addEventListener('click', (e) => {
      const sortBtn = e.target.closest('[data-lstats-detail-sort]');
      if (sortBtn) {
        const key = sortBtn.dataset.detailPanel;
        const nextSort = sortBtn.dataset.lstatsDetailSort === 'date' ? 'date' : 'amount';
        if (key && state.detailSort[key] !== nextSort) {
          state.detailSort[key] = nextSort;
          if (key === 'ovCat') renderOverviewCategoryChart();
          else if (key === 'ovTag') renderOverviewTagChart();
          else if (key === 'cuCat' || key === 'cuTag') renderCustomDonuts();
        }
        return;
      }
      const closeBtn = e.target.closest('[data-lstats-detail-close]');
      if (closeBtn) {
        const key = closeBtn.dataset.lstatsDetailClose;
        if (key === 'ovCat') { state.activeCatSlice = -1; renderOverviewCategoryChart(); }
        else if (key === 'ovTag') { state.activeTagSlice = -1; renderOverviewTagChart(); }
        else if (key === 'cuCat') { customState.activeCatSlice = -1; renderCustomDonuts(); }
        else if (key === 'cuTag') { customState.activeTagSlice = -1; renderCustomDonuts(); }
      }
    });

    // ---------- Custom Analysis Events ----------
    $('btnLstatsSavePreset')?.addEventListener('click', () => {
      const row = $('lstatsPresetSaveRow');
      if (!row) return;
      row.classList.remove('hidden');
      const input = $('lstatsPresetNameInput');
      if (input) {
        input.value = '';
        input.focus();
      }
    });
    $('btnLstatsCancelSavePreset')?.addEventListener('click', () => {
      $('lstatsPresetSaveRow')?.classList.add('hidden');
    });
    const confirmSavePreset = () => {
      const input = $('lstatsPresetNameInput');
      const name = (input?.value || '').trim().slice(0, 30);
      if (!name) {
        showToast('請輸入常用條件名稱');
        return;
      }
      const id = `lpreset_${Date.now()}`;
      const newPreset = {
        id,
        name,
        typeFilter: customState.typeFilter,
        categoryKeys: [...customState.categoryKeys],
        tags: [...customState.tags],
        tagMode: customState.tagMode,
        tagGroups: ledgerCharts.normalizeTagGroups(customState.tagGroups),
        createdAt: new Date().toISOString()
      };
      customState.presets = [newPreset, ...customState.presets].slice(0, 20);
      customState.activePresetId = id;
      customState.presetBlockExpanded = true;
      ledgerCharts.saveLedgerCustomPresets(customState.presets);
      $('lstatsPresetSaveRow')?.classList.add('hidden');
      renderCustomPresets();
      showToast(`已儲存常用條件「${name}」`);
    };
    $('btnLstatsConfirmSavePreset')?.addEventListener('click', confirmSavePreset);
    $('lstatsPresetNameInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        confirmSavePreset();
      }
    });

    $('lstatsCustomPresetChips')?.addEventListener('click', async (e) => {
      const delBtn = e.target.closest('[data-lsc-preset-del]');
      if (delBtn) {
        e.stopPropagation();
        const pid = delBtn.dataset.lscPresetDel;
        const target = customState.presets.find((p) => p.id === pid);
        const ok = await confirmAction({
          message: `是否刪除常用條件「${target?.name || ''}」？`,
          okText: '刪除',
          cancelText: '取消',
          danger: true
        });
        if (!ok) return;
        customState.presets = customState.presets.filter((p) => p.id !== pid);
        if (customState.activePresetId === pid) customState.activePresetId = null;
        ledgerCharts.saveLedgerCustomPresets(customState.presets);
        renderCustomPresets();
        showToast('已刪除常用條件');
        return;
      }
      const applyBtn = e.target.closest('[data-lsc-preset-apply]');
      if (!applyBtn) return;
      const pid = applyBtn.dataset.lscPresetApply;
      const preset = customState.presets.find((p) => p.id === pid);
      if (!preset) return;
      customState.activePresetId = pid;
      customState.typeFilter = preset.typeFilter || 'expense';
      customState.categoryKeys = [...(preset.categoryKeys || [])];
      customState.tags = [...(preset.tags || [])];
      customState.tagMode = preset.tagMode || 'or';
      customState.tagGroups = ledgerCharts.normalizeTagGroups(preset.tagGroups || []);
      customState.activeCmbGroupId = customState.tagGroups[0]?.id || null;
      customState.activeCatSlice = -1;
      customState.activeTagSlice = -1;
      customState.activeTrendIdx = -1;
      if (isMobileViewport()) {
        customState.filterExpanded = false;
      }
      persistCustomFilterState();
      renderCustomSection();
    });

    // Outer & sub filter collapse toggles
    $('btnToggleLstatsPresetBlock')?.addEventListener('click', () => {
      customState.presetBlockExpanded = !customState.presetBlockExpanded;
      renderCustomPresets();
    });
    $('btnToggleLstatsFilter')?.addEventListener('click', (e) => {
      if (e.target.closest('#btnClearLstatsFilters')) return;
      customState.filterExpanded = !customState.filterExpanded;
      renderCustomFilterPanel(state.snapshot, customState.computed);
    });
    $('btnClearLstatsFilters')?.addEventListener('click', (e) => {
      e.stopPropagation();
      customState.categoryKeys = [];
      customState.tags = [];
      customState.tagGroups = customState.tagMode === 'cmb' ? [{ id: `lgrp_${Date.now()}`, name: '', logic: 'or', tags: [] }] : [];
      customState.activeCmbGroupId = customState.tagGroups[0]?.id || null;
      onCustomFilterChanged();
    });
    $('btnToggleLstatsCatBlock')?.addEventListener('click', () => {
      customState.catBlockExpanded = !customState.catBlockExpanded;
      renderCustomFilterPanel(state.snapshot, customState.computed);
    });
    $('btnLstatsCatSelectAll')?.addEventListener('click', () => {
      if (!state.snapshot) return;
      const tree = ledgerCharts.buildLedgerCustomCategoryTree(
        state.snapshot.categories,
        state.snapshot.entries,
        [],
        customState.typeFilter || 'expense'
      );
      const keys = ['uncat'];
      for (const sec of tree.sections) {
        for (const g of sec.groups) {
          for (const k of g.groupKeys) keys.push(k);
        }
      }
      customState.categoryKeys = Array.from(new Set(keys));
      onCustomFilterChanged();
    });
    $('btnLstatsCatClear')?.addEventListener('click', () => {
      customState.categoryKeys = [];
      onCustomFilterChanged();
    });
    $('btnToggleLstatsTagBlock')?.addEventListener('click', () => {
      customState.tagBlockExpanded = !customState.tagBlockExpanded;
      renderCustomFilterPanel(state.snapshot, customState.computed);
    });

    // Custom type filter
    $('lstatsCustomTypePills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lsc-type]');
      if (!btn) return;
      const next = btn.dataset.lscType;
      if (customState.typeFilter === next) return;
      customState.typeFilter = next;
      customState.categoryKeys = [];
      onCustomFilterChanged();
    });

    // Category tree checkboxes & group collapse toggle
    const lscCatTreeEl = $('lstatsCustomCatTreeMount');
    lscCatTreeEl?.addEventListener('click', (e) => {
      const toggleBtn = e.target.closest('[data-toggle-cat-group]');
      if (!toggleBtn) return;
      const gKey = toggleBtn.dataset.toggleCatGroup;
      if (!gKey) return;
      if (customState.expandedCatGroups.has(gKey)) {
        customState.expandedCatGroups.delete(gKey);
      } else {
        customState.expandedCatGroups.add(gKey);
      }
      if (state.snapshot) {
        renderCustomFilterPanel(state.snapshot, customState.computed);
      }
    });
    lscCatTreeEl?.addEventListener('change', (e) => {
      const cb = e.target;
      if (!cb || cb.type !== 'checkbox') return;
      const set = new Set(customState.categoryKeys);
      if (cb.dataset.lscCatParent) {
        let keys = [];
        try { keys = JSON.parse(cb.dataset.groupKeys || '[]'); } catch { keys = [cb.dataset.lscCatParent]; }
        if (cb.checked) keys.forEach((k) => set.add(k));
        else keys.forEach((k) => set.delete(k));
      } else if (cb.dataset.lscCatKey) {
        if (cb.checked) set.add(cb.dataset.lscCatKey);
        else set.delete(cb.dataset.lscCatKey);
      }
      customState.categoryKeys = Array.from(set);
      onCustomFilterChanged();
    });

    // Tag mode pills
    $('lstatsTagModePills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lsc-tag-mode]');
      if (!btn) return;
      const rawMode = btn.dataset.lscTagMode;
      const nextMode = (rawMode === 'and' || rawMode === 'nor' || rawMode === 'cmb') ? rawMode : 'or';
      if (customState.tagMode === nextMode) return;
      customState.tagMode = nextMode;
      if (nextMode === 'cmb') {
        if (!customState.tagGroups.length) {
          const id = `lgrp_${Date.now()}`;
          customState.tagGroups = [{ id, name: '', logic: 'or', tags: [...customState.tags] }];
          customState.activeCmbGroupId = id;
        } else {
          ensureActiveCmbGroup();
        }
      }
      onCustomFilterChanged();
    });

    // CMB group actions
    $('btnLstatsAddCmbGroup')?.addEventListener('click', () => {
      const id = `lgrp_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      customState.tagGroups = [...customState.tagGroups, { id, name: '', logic: 'or', tags: [] }];
      customState.activeCmbGroupId = id;
      onCustomFilterChanged();
    });
    const cmbMount = $('lstatsCmbGroupsMount');
    cmbMount?.addEventListener('click', (e) => {
      const rmBtn = e.target.closest('[data-lcmb-rm-tag]');
      if (rmBtn) {
        e.stopPropagation();
        const gid = rmBtn.dataset.lcmbRmGroup;
        const lower = rmBtn.dataset.lcmbRmTag.toLowerCase();
        customState.tagGroups = customState.tagGroups.map((g) =>
          g.id === gid ? { ...g, tags: g.tags.filter((t) => t.toLowerCase() !== lower) } : g
        );
        onCustomFilterChanged();
        return;
      }
      const delBtn = e.target.closest('[data-lcmb-del-group]');
      if (delBtn) {
        e.stopPropagation();
        const gid = delBtn.dataset.lcmbDelGroup;
        customState.tagGroups = customState.tagGroups.filter((g) => g.id !== gid);
        if (customState.activeCmbGroupId === gid) customState.activeCmbGroupId = customState.tagGroups[0]?.id || null;
        onCustomFilterChanged();
        return;
      }
      const logicBtn = e.target.closest('[data-lcmb-logic-group]');
      if (logicBtn) {
        e.stopPropagation();
        const gid = logicBtn.dataset.lcmbLogicGroup;
        const rawLogic = logicBtn.dataset.lcmbLogic;
        const nextLogic = (rawLogic === 'and' || rawLogic === 'nor') ? rawLogic : 'or';
        customState.tagGroups = customState.tagGroups.map((g) => g.id === gid ? { ...g, logic: nextLogic } : g);
        onCustomFilterChanged();
        return;
      }
      const card = e.target.closest('[data-lcmb-select-group]');
      if (card) {
        const gid = card.dataset.lcmbSelectGroup;
        if (customState.activeCmbGroupId !== gid) {
          customState.activeCmbGroupId = gid;
          renderCustomFilterPanel(state.snapshot, customState.computed);
        }
      }
    });
    cmbMount?.addEventListener('change', (e) => {
      const nameInput = e.target.closest('[data-lcmb-name]');
      if (!nameInput) return;
      const gid = nameInput.dataset.lcmbName;
      customState.tagGroups = customState.tagGroups.map((g) =>
        g.id === gid ? { ...g, name: nameInput.value.trim().slice(0, 24) } : g
      );
      persistCustomFilterState();
      renderCustomDonuts();
      renderCustomTrend();
    });

    // Tag input & live prefix search (no # required)
    const tagInput = $('lstatsTagInput');
    const commitTagInput = () => {
      const val = (tagInput?.value || '').trim();
      if (!val) return;
      addOrToggleCustomTag(val, true);
      if (tagInput) tagInput.value = '';
      renderCustomTagSuggestions(state.snapshot, customState.computed);
    };
    $('btnLstatsAddTag')?.addEventListener('click', commitTagInput);
    tagInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitTagInput();
      }
    });
    tagInput?.addEventListener('input', () => {
      renderCustomTagSuggestions(state.snapshot, customState.computed);
    });
    $('lstatsTagChipsMount')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lsc-toggle-tag]');
      if (!btn) return;
      addOrToggleCustomTag(btn.dataset.lscToggleTag, false);
      if (tagInput && tagInput.value.trim()) {
        tagInput.value = '';
        renderCustomTagSuggestions(state.snapshot, customState.computed);
      }
    });

    // Custom mobile donut tab
    $('lstatsCustomMobileDonutTabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lsc-donut-tab]');
      if (!btn) return;
      customState.mobileDonutTab = btn.dataset.lscDonutTab === 'tag' ? 'tag' : 'category';
      renderCustomDonuts();
    });

    // Custom donuts click (detail expand)
    $('lstatsCustomCatChartMount')?.addEventListener('click', (e) => {
      const slice = e.target.closest('[data-chart="lsc_cat"][data-slice-idx]');
      if (!slice) return;
      const idx = Number(slice.dataset.sliceIdx);
      customState.activeCatSlice = customState.activeCatSlice === idx ? -1 : idx;
      renderCustomDonuts();
    });
    $('lstatsCustomTagChartMount')?.addEventListener('click', (e) => {
      const slice = e.target.closest('[data-chart="lsc_tag"][data-slice-idx]');
      if (!slice) return;
      const idx = Number(slice.dataset.sliceIdx);
      customState.activeTagSlice = customState.activeTagSlice === idx ? -1 : idx;
      renderCustomDonuts();
    });

    // Custom trend controls
    $('lstatsCustomTrendViewPills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lsc-trend-view]');
      if (!btn) return;
      customState.trendView = btn.dataset.lscTrendView === 'multi' ? 'multi' : 'total';
      customState.activeTrendIdx = -1;
      renderCustomTrend();
    });
    $('lstatsCustomTrendDimPills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lsc-trend-dim]');
      if (!btn) return;
      customState.trendDim = btn.dataset.lscTrendDim === 'tag' ? 'tag' : 'category';
      customState.activeTrendIdx = -1;
      renderCustomTrend();
    });
    $('lstatsCustomTrendModePills')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lsc-trend-mode]');
      if (!btn) return;
      customState.trendMode = btn.dataset.lscTrendMode;
      customState.activeTrendIdx = -1;
      renderCustomTrend();
    });
    const cuTrendMount = $('lstatsCustomTrendChartMount');
    if (cuTrendMount) {
      const pickCuTrend = (e) => {
        const hit = e.target.closest('[data-lcustom-trend-idx]');
        if (!hit) return;
        const idx = Number(hit.dataset.lcustomTrendIdx);
        if (customState.activeTrendIdx !== idx) {
          customState.activeTrendIdx = idx;
          renderCustomTrend();
        }
      };
      cuTrendMount.addEventListener('click', pickCuTrend);
      cuTrendMount.addEventListener('mouseover', (e) => {
        if (isMobileViewport()) return;
        pickCuTrend(e);
      });
      cuTrendMount.addEventListener('mouseleave', () => {
        if (isMobileViewport()) return;
        if (customState.activeTrendIdx !== -1) {
          customState.activeTrendIdx = -1;
          renderCustomTrend();
        }
      });
    }
  }

  // ---------- Public Modal API ----------

  async function openModal(initialSection = 'overview', opts = {}) {
    ensureMounted();
    state.isOpen = true;
    state.activeSection = initialSection === 'custom' ? 'custom' : 'overview';

    // Pull current filter context from ledger list (or mobile overview override) unless preserving current state
    if (!opts.keepCurrentWindow) {
      const ctx = getLedgerContext() || {};
      const ovRange = opts.fromMobileOverview && getMobileLedgerOverviewRange ? getMobileLedgerOverviewRange() : null;
      if (ovRange) {
        state.range = ovRange.range || 'monthly';
        state.anchorDate = ovRange.anchorDate || getTodayStr();
        state.dateFrom = null;
        state.dateTo = null;
      } else {
        state.range = ctx.range || 'monthly';
        state.anchorDate = ctx.anchorDate || getTodayStr();
        state.dateFrom = ctx.dateFrom || null;
        state.dateTo = ctx.dateTo || null;
      }
      state.currency = ctx.currency && ctx.currency !== 'all' ? ctx.currency : null;
    }

    state.drillParentSyncId = null;
    state.editingFxCurrency = null;
    state.activeCatSlice = -1;
    state.activeTagSlice = -1;
    state.activeTrendIdx = -1;
    customState.activeCatSlice = -1;
    customState.activeTagSlice = -1;
    customState.activeTrendIdx = -1;
    state.dateRangePopOpen = false;
    $('lstatsDateRangePop')?.classList.add('hidden');
    $('btnLstatsDateRange')?.setAttribute('aria-expanded', 'false');

    const hasSavedFilters = customState.categoryKeys.length > 0 || getEffectiveCustomTagCount() > 0;
    customState.filterExpanded = !(isMobileViewport() && hasSavedFilters);

    await ensureSnapshot(true);
    renderAll();

    const modal = $('statsModal');
    const card = $('statsModalCard');
    if (card) {
      card.style.transform = '';
      card.classList.remove('sheet-dragging');
      card.classList.add('is-ledger-stats');
    }
    if (modal) {
      modal.style.opacity = '';
      modal.classList.remove('hidden');
    }
  }

  function closeModal() {
    state.isOpen = false;
    state.dateRangePopOpen = false;
    $('lstatsDateRangePop')?.classList.add('hidden');
    $('btnLstatsDateRange')?.setAttribute('aria-expanded', 'false');
    $('statsModalCard')?.classList.remove('is-ledger-stats');
  }

  function setActiveSection(section) {
    state.activeSection = section === 'custom' ? 'custom' : 'overview';
    customState.activeCatSlice = -1;
    customState.activeTagSlice = -1;
    customState.activeTrendIdx = -1;
    renderAll();
  }

  async function refreshIfOpen() {
    if (!state.isOpen || !state.mounted) return;
    await ensureSnapshot(true);
    renderAll();
  }

  // ---------- Mobile Timer-Tab Overview Card (Plan 1A: Ledger tab) ----------

  async function renderMobileLedgerOverview(cardEl) {
    if (!cardEl) return;
    cardEl.classList.add('is-ledger-overview');
    const snap = await ensureSnapshot(true);
    const ctx = getLedgerContext() || {};
    const ovOverride = getMobileLedgerOverviewRange ? getMobileLedgerOverviewRange() : null;
    const range = ovOverride?.range || ctx.range || 'monthly';
    const anchor = ovOverride?.anchorDate || ctx.anchorDate || getTodayStr();
    const dateFrom = ovOverride ? null : (ctx.dateFrom || null);
    const dateTo = ovOverride ? null : (ctx.dateTo || null);
    const currency = ctx.currency && ctx.currency !== 'all' ? ctx.currency : null;

    const preWin = ledgerCharts.getLedgerStatsWindow({
      range,
      anchorDate: anchor,
      dateFrom,
      dateTo,
      todayStr: getTodayStr()
    });
    const targetDate = fxRates.resolveTargetFxDate(preWin, getTodayStr());
    const fxSnap = fxRates.getCachedFxSync(targetDate);
    const fxOv = fxRates.loadFxOverrides();

    const data = ledgerCharts.computeLedgerStatsData({
      categories: snap.categories,
      entries: snap.entries,
      range,
      anchorDate: anchor,
      dateFrom,
      dateTo,
      todayStr: getTodayStr(),
      currency,
      defaultCurrency: getDefaultCurrency(),
      statusScope: 'actual',
      includeUncat: true,
      fxSnapshot: fxSnap,
      fxOverrides: fxOv
    });

    const expOnly = isExpenseOnly();
    const showAmt = isShowAmount();
    const cur = data.displayCurrency || data.activeCurrency;
    const isConverted = Boolean(data.isConvertedMode && data.usedFxPairs?.length);
    const curTag = isConverted ? `≈${cur}` : cur;
    const basePeriod = data.window.isCustomRange
      ? data.window.shortLabel
      : (range === 'all' ? '全部紀錄' : data.window.shortLabel);
    const periodLabel = showAmt ? `${basePeriod} · ${curTag}` : basePeriod;

    let numsHtml = '';
    let isTight = false;
    if (expOnly) {
      const isSingleDay = data.window?.range === 'daily' || data.kpi.windowDays <= 1;
      const expVal = showAmt ? ledgerCharts.formatOverviewNum(data.kpi.totalExpense) : MASKED_AMT;
      const cntVal = `${data.kpi.expenseCount}筆`;
      const avgLbl = isSingleDay ? '單筆平均' : '日均支出';
      const avgVal = showAmt
        ? ledgerCharts.formatOverviewNum(isSingleDay ? data.kpi.avgExpensePerEntry : data.kpi.avgDailyExpense)
        : MASKED_AMT;
      isTight = expVal.length >= 6 || cntVal.length >= 6 || avgVal.length >= 6;
      numsHtml = `
        <div class="mobile-stats-num-item">
          <span class="mobile-stats-num-val is-exp">${escapeHtml(expVal)}</span>
          <span class="mobile-stats-num-lbl">總支出</span>
        </div>
        <div class="mobile-stats-num-item">
          <span class="mobile-stats-num-val">${escapeHtml(cntVal)}</span>
          <span class="mobile-stats-num-lbl">支出筆數</span>
        </div>
        <div class="mobile-stats-num-item">
          <span class="mobile-stats-num-val">${escapeHtml(avgVal)}</span>
          <span class="mobile-stats-num-lbl">${avgLbl}</span>
        </div>
      `;
    } else {
      const expVal = showAmt ? ledgerCharts.formatOverviewNum(data.kpi.totalExpense) : MASKED_AMT;
      const incVal = showAmt ? ledgerCharts.formatOverviewNum(data.kpi.totalIncome) : MASKED_AMT;
      const netVal = showAmt ? ledgerCharts.formatOverviewNum(data.kpi.netBalance, { signed: true }) : MASKED_AMT;
      isTight = expVal.length >= 6 || incVal.length >= 6 || netVal.length >= 6;
      const netCls = showAmt ? (data.kpi.netBalance < 0 ? 'is-exp' : (data.kpi.netBalance > 0 ? 'is-inc' : '')) : '';
      numsHtml = `
        <div class="mobile-stats-num-item">
          <span class="mobile-stats-num-val is-exp">${escapeHtml(expVal)}</span>
          <span class="mobile-stats-num-lbl">總支出</span>
        </div>
        <div class="mobile-stats-num-item">
          <span class="mobile-stats-num-val is-inc">${escapeHtml(incVal)}</span>
          <span class="mobile-stats-num-lbl">總收入</span>
        </div>
        <div class="mobile-stats-num-item">
          <span class="mobile-stats-num-val ${netCls}">${escapeHtml(netVal)}</span>
          <span class="mobile-stats-num-lbl">淨結餘</span>
        </div>
      `;
    }
    const expCat = data.categoryCharts.expense;
    const barHtml = ledgerCharts.renderMiniStackedBarHTML(expCat.groupItems, expCat.total);
    const calIconSvg = `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><line x1="3" y1="9.5" x2="21" y2="9.5"/><line x1="8" y1="2.5" x2="8" y2="6.5"/><line x1="16" y1="2.5" x2="16" y2="6.5"/></svg>`;
    const eyeIconSvg = showAmt
      ? `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`
      : `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

    cardEl.innerHTML = `
      <div class="mobile-stats-head">
        <div class="mobile-stats-head-left">
          <div class="mobile-overview-domain-tabs" role="tablist" aria-label="概覽類型">
            <button type="button" class="mobile-overview-domain-btn" data-overview-domain="tasks" role="tab" aria-selected="false">任務</button>
            <button type="button" class="mobile-overview-domain-btn active is-ledger" data-overview-domain="ledger" role="tab" aria-selected="true">帳務</button>
          </div>
          <button type="button" class="ledger-amt-eye-btn${showAmt ? '' : ' is-masked'}" id="btnMobileOverviewShowAmt" aria-label="${showAmt ? '隱藏報表金額' : '顯示報表金額'}" aria-pressed="${showAmt ? 'false' : 'true'}" title="${showAmt ? '隱藏金額' : '顯示金額'}">${eyeIconSvg}</button>
        </div>
        <button type="button" class="mobile-stats-period-btn is-ledger" id="btnMobileOverviewRange" title="切換概覽統計區間"><span>${escapeHtml(periodLabel)}</span>${calIconSvg}</button>
      </div>
      <div class="mobile-stats-nums${isTight ? ' ledger-nums-tight' : ''}">
        ${numsHtml}
      </div>
      ${barHtml}
      <div class="mobile-stats-actions">
        <button type="button" class="btn mobile-stats-detail-btn is-ledger" id="btnMobileOpenStats">
          <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
          <span>詳細圖表</span>
        </button>
        <button type="button" class="btn mobile-stats-detail-btn mobile-stats-custom-btn is-ledger" id="btnMobileOpenCustomStats">
          <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
          <span>自訂分析</span>
        </button>
      </div>
    `;

    // Background fetch latest/historical FX if cache is stale or missing
    if (data.isConvertedMode && fxSnap.needsFetch) {
      const fetchKey = `ov_${targetDate || '__latest__'}`;
      if (state.fxFetchingKey !== fetchKey) {
        state.fxFetchingKey = fetchKey;
        fxRates.fetchFxRates({ date: targetDate, forceRefresh: false }).then(() => {
          if (state.fxFetchingKey === fetchKey) state.fxFetchingKey = null;
          if (cardEl.classList.contains('is-ledger-overview')) {
            renderMobileLedgerOverview(cardEl);
          }
        });
      }
    }
  }

  return {
    openModal,
    closeModal,
    setActiveSection,
    refreshIfOpen,
    invalidateSnapshot,
    renderMobileLedgerOverview,
    isOpen: () => state.isOpen,
    getActiveSection: () => state.activeSection
  };
}
