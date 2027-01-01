#!/usr/bin/env node
/**
 * PomodoroTaskWeb — Permanent Pre-Deploy Verification Suite
 * Run: `node scripts/verify.mjs`
 *
 * Checks:
 *  1. JS syntax (`node --check`) across web/js, web/sw.js, src/worker.js, functions/
 *  2. Static ESM export/import & injected-dependency / factory-return contract audit
 *  3. Complex realistic fixture tests (multi-#tag tasks, 2-level & hidden categories,
 *     custom dateFrom/dateTo ranges, multi-currency FX, masked amounts, planned/actual)
 *  4. Service Worker CACHE_NAME & `?v=` version sync between web/sw.js and web/index.html
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT, 'web');
const JS_DIR = path.join(WEB_DIR, 'js');

let failures = 0;
function pass(msg) {
  console.log(`  [PASS] ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`  [FAIL] ${msg}`);
}

function walkJs(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkJs(full));
    else if (ent.isFile() && ent.name.endsWith('.js')) out.push(full);
  }
  return out;
}

// =========================================================================
// CHECK 1: JS Syntax
// =========================================================================
console.log('\n=== CHECK 1: JS Syntax ===');
const jsTargets = [
  ...walkJs(JS_DIR),
  path.join(WEB_DIR, 'sw.js'),
  path.join(ROOT, 'src', 'worker.js'),
  ...walkJs(path.join(ROOT, 'functions'))
].filter((f) => fs.existsSync(f));

for (const file of jsTargets) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    fail(`Syntax error in ${path.relative(ROOT, file)}: ${err.stderr?.toString() || err.message}`);
  }
}
if (failures === 0) pass(`All ${jsTargets.length} JS files passed syntax check`);

// =========================================================================
// CHECK 2: ESM Export / Import & Factory Contract Audit
// =========================================================================
console.log('\n=== CHECK 2: ESM Exports & Factory Contracts ===');
const webJsFiles = fs.readdirSync(JS_DIR).filter((f) => f.endsWith('.js'));
const exportsByFile = {};
for (const f of webJsFiles) {
  const src = fs.readFileSync(path.join(JS_DIR, f), 'utf8');
  const set = new Set();
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class)\s+(\w+)/g)) {
    set.add(m[1]);
  }
  for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of m[1].split(',')) {
      const clean = part.trim().split(/\s+as\s+/);
      const name = (clean[1] || clean[0] || '').trim();
      if (name) set.add(name);
    }
  }
  exportsByFile[f] = set;
}

let contractErrors = 0;
for (const f of webJsFiles) {
  const src = fs.readFileSync(path.join(JS_DIR, f), 'utf8');
  for (const m of src.matchAll(/import\s+\*\s+as\s+(\w+)\s+from\s+['"]\.\/([^'"?]+)(?:\?[^'"]*)?['"]/g)) {
    const [, alias, target] = m;
    const avail = exportsByFile[target];
    if (!avail) { fail(`${f} imports missing file ./${target}`); contractErrors++; continue; }
    const used = new Set([...src.matchAll(new RegExp(`\\b${alias}\\.(\\w+)`, 'g'))].map((x) => x[1]));
    for (const prop of used) {
      if (!avail.has(prop)) {
        fail(`${f} uses ${alias}.${prop}, NOT exported by ${target}`);
        contractErrors++;
      }
    }
  }
  for (const m of src.matchAll(/import\s*\{([^}]+)\}\s+from\s+['"]\.\/([^'"?]+)(?:\?[^'"]*)?['"]/g)) {
    const [, list, target] = m;
    const avail = exportsByFile[target];
    if (!avail) { fail(`${f} imports missing file ./${target}`); contractErrors++; continue; }
    for (const part of list.split(',')) {
      const orig = part.trim().split(/\s+as\s+/)[0].trim();
      if (orig && !avail.has(orig)) {
        fail(`${f} imports { ${orig} } which is NOT exported by ${target}`);
        contractErrors++;
      }
    }
  }
}

const injectedPairs = [
  ['stats-ui.js', 'statsCharts', 'stats-charts.js'],
  ['ledger-stats-ui.js', 'ledgerCharts', 'ledger-stats-charts.js'],
  ['ledger-ui.js', 'db', 'storage-idb.js']
];
for (const [f, objName, target] of injectedPairs) {
  const src = fs.readFileSync(path.join(JS_DIR, f), 'utf8');
  const avail = exportsByFile[target];
  const used = new Set([...src.matchAll(new RegExp(`\\b${objName}\\.(\\w+)`, 'g'))].map((x) => x[1]));
  for (const prop of used) {
    if (!avail.has(prop)) {
      fail(`${f} calls injected ${objName}.${prop}, NOT exported by ${target}`);
      contractErrors++;
    }
  }
}

const appSrc = fs.readFileSync(path.join(JS_DIR, 'app.js'), 'utf8');
const factoryChecks = [
  ['statsUI', 'stats-ui.js'],
  ['ledgerUI', 'ledger-ui.js'],
  ['ledgerStatsUI', 'ledger-stats-ui.js']
];
for (const [instanceName, factoryFile] of factoryChecks) {
  const fSrc = fs.readFileSync(path.join(JS_DIR, factoryFile), 'utf8');
  const m = fSrc.match(/return\s*\{([\s\S]*?)\}\s*;\s*\}\s*$/);
  if (!m) { fail(`Cannot parse return object of ${factoryFile}`); contractErrors++; continue; }
  const retKeys = new Set();
  for (const line of m[1].split('\n')) {
    const t = line.trim();
    const km = t.match(/^(\w+)\s*[,:]/) || t.match(/^(\w+)$/);
    if (km) retKeys.add(km[1]);
  }
  const calls = new Set([...appSrc.matchAll(new RegExp(`\\b${instanceName}\\.(\\w+)`, 'g'))].map((x) => x[1]));
  for (const c of calls) {
    if (!retKeys.has(c)) {
      fail(`app.js calls ${instanceName}.${c}, NOT returned by ${factoryFile}`);
      contractErrors++;
    }
  }
}
if (contractErrors === 0) pass('All ESM imports, injected chart/db calls, and factory contracts verified');

// =========================================================================
// CHECK 3: Complex Realistic Fixture Regression Tests
// =========================================================================
console.log('\n=== CHECK 3: Complex Fixture Regression Tests ===');
try {
  const statsCharts = await import(pathToFileURL(path.join(JS_DIR, 'stats-charts.js')).href);
  const ledgerCharts = await import(pathToFileURL(path.join(JS_DIR, 'ledger-stats-charts.js')).href);

  // 3A. Task stats with multi-#tag, 2-level hierarchy, hidden category, custom date range
  assert.equal(typeof statsCharts.formatMetricValue, 'function', 'formatMetricValue must be exported');
  assert.equal(statsCharts.formatMetricValue(90, 'focus'), '1時30分');
  assert.equal(statsCharts.formatMetricValue(3, 'completed'), '3 筆');

  const taskCats = [
    { id: 1, syncId: 'cat-work', name: '工作', color: '#6E9E83', parentSyncId: null, isHidden: false },
    { id: 2, syncId: 'cat-dev', name: '開發', color: '#4a89dc', parentSyncId: 'cat-work', isHidden: false },
    { id: 3, syncId: 'cat-hidden', name: '私密', color: '#999999', parentSyncId: null, isHidden: true }
  ];
  const tasks = [
    { id: 101, syncId: 't-1', title: '多標籤任務', categoryId: 2, scheduleType: 'day', scheduledDate: '2026-12-10', refCode: '#專案A #緊急', isCompleted: true, completedAt: '2026-12-10 15:00:00' },
    { id: 102, syncId: 't-2', title: '單標籤任務', categoryId: 1, scheduleType: 'day', scheduledDate: '2026-12-12', refCode: '#專案A', isCompleted: false },
    { id: 103, syncId: 't-3', title: '跨週任務', categoryId: 2, scheduleType: 'week', scheduledDate: '2026-12-07', refCode: '#緊急 #前端', isCompleted: true, completedAt: '2026-12-09 11:00:00' },
    { id: 104, syncId: 't-4', title: '隱藏分類任務', categoryId: 3, scheduleType: 'day', scheduledDate: '2026-12-10', refCode: '#私密', isCompleted: true, completedAt: '2026-12-10 12:00:00' }
  ];
  const sessions = [
    { id: 201, taskId: 101, phase: 'work', durationSeconds: 1500, startedAt: '2026-12-10 14:30:00', endedAt: '2026-12-10 14:55:00' },
    { id: 205, taskId: 101, phase: 'shortBreak', durationSeconds: 300, startedAt: '2026-12-10 14:55:00', endedAt: '2026-12-10 15:00:00' },
    { id: 202, taskId: 101, phase: 'manual', durationSeconds: 900, startedAt: '2026-12-10 15:00:00', endedAt: '2026-12-10 15:15:00' },
    { id: 203, taskId: 103, phase: 'work', durationSeconds: 1800, startedAt: '2026-12-09 10:00:00', endedAt: '2026-12-09 10:30:00' },
    { id: 206, taskId: 103, phase: 'longBreak', durationSeconds: 900, startedAt: '2026-12-09 10:30:00', endedAt: '2026-12-09 10:45:00' },
    { id: 204, taskId: 104, phase: 'work', durationSeconds: 3600, startedAt: '2026-12-10 11:00:00', endedAt: '2026-12-10 12:00:00' }
  ];

  // Overview with multi-tag dedup + hidden category exclusion (focus mode excludes break)
  const ov = statsCharts.computeStatsData({
    categories: taskCats,
    tasks,
    sessions,
    range: 'monthly',
    anchorDate: '2026-12-15',
    statsTimeMode: 'focus'
  });
  assert.equal(ov.kpi.totalTasks, 3, 'hidden task must be excluded');
  assert.equal(ov.kpi.totalFocusMinutes, 70, '25+15+30 = 70m, hidden & breaks excluded in focus mode');
  assert.equal(ov.kpi.breakMinutes, 0, 'breakMinutes must be 0 in focus mode');
  assert.equal(ov.tagCharts.hasMultiTag, true);
  assert.equal(ov.tagCharts.focus.dedupTotal, 70);
  assert.ok(ov.tagCharts.focus.total > ov.tagCharts.focus.dedupTotal, 'multi-tag sum exceeds dedupTotal');

  // Cycle mode includes shortBreak + longBreak in KPI, category/tag charts, and trend
  const ovCycle = statsCharts.computeStatsData({
    categories: taskCats,
    tasks,
    sessions,
    range: 'monthly',
    anchorDate: '2026-12-15',
    statsTimeMode: 'cycle'
  });
  assert.equal(ovCycle.kpi.totalFocusMinutes, 90, '70m + 5m shortBreak + 15m longBreak = 90m in cycle mode');
  assert.equal(ovCycle.kpi.breakMinutes, 20, 'breakMinutes must be 20m in cycle mode');
  assert.equal(ovCycle.categoryCharts.focus.total, 90, 'category donut total matches cycle KPI');
  assert.equal(ovCycle.tagCharts.focus.dedupTotal, 90, 'tag donut dedupTotal matches cycle KPI');

  const customCycleData = statsCharts.computeCustomStatsData({
    categories: taskCats,
    tasks,
    sessions,
    range: 'monthly',
    anchorDate: '2026-12-15',
    selectedTags: ['專案A'],
    tagMode: 'or',
    statsTimeMode: 'cycle'
  });
  assert.equal(customCycleData.kpi.totalFocusMinutes, 45, 'task 101: 25m work + 15m manual + 5m shortBreak = 45m');
  assert.equal(customCycleData.kpi.breakMinutes, 5);
  const tagDonutHtml = statsCharts.renderDonutChartHTML({
    chartKey: 'tag',
    items: ov.tagCharts.focus.items,
    total: ov.tagCharts.focus.total,
    centerTotal: ov.tagCharts.focus.dedupTotal,
    centerSubLabel: '實際投入',
    metric: 'focus',
    footnote: `累計 ${statsCharts.formatMetricValue(ov.tagCharts.focus.total, 'focus')}`
  });
  assert.ok(tagDonutHtml.includes('1時10分') || tagDonutHtml.includes('1.2h') || tagDonutHtml.includes('70分'));

  // Custom date range (both bounds & single bound)
  const customRangeOv = statsCharts.computeStatsData({
    categories: taskCats,
    tasks,
    sessions,
    range: 'monthly',
    anchorDate: '2026-12-15',
    dateFrom: '2026-12-10',
    dateTo: '2026-12-11'
  });
  assert.equal(customRangeOv.window.isCustomRange, true);
  assert.equal(customRangeOv.kpi.totalFocusMinutes, 40, 'only 12/10 sessions (25+15m) in 12/10~12/11');
  assert.equal(customRangeOv.kpi.totalTasks, 2, '12/10 day task + overlapping 12/07 week task');

  const singleBoundOv = statsCharts.computeStatsData({
    categories: taskCats,
    tasks,
    sessions,
    range: 'monthly',
    anchorDate: '2026-12-15',
    dateFrom: '2026-12-10',
    dateTo: null
  });
  assert.equal(singleBoundOv.kpi.totalTasks, 3);

  // Task custom analysis (OR / AND / CMB + custom date range)
  const customTaskData = statsCharts.computeCustomStatsData({
    categories: taskCats,
    tasks,
    sessions,
    range: 'monthly',
    anchorDate: '2026-12-15',
    dateFrom: '2026-12-01',
    dateTo: '2026-12-15',
    selectedTags: ['專案A', '緊急'],
    tagMode: 'or'
  });
  assert.equal(customTaskData.hasAnyFilter, true);
  assert.equal(customTaskData.kpi.totalFocusMinutes, 70);
  assert.equal(customTaskData.tagCharts.focus.dedupTotal, 70);
  const multiTrendHtml = statsCharts.renderMultiTrendLineHTML({
    buckets: customTaskData.trend.total.points,
    series: customTaskData.trend.byTag.series,
    metric: 'focus'
  });
  assert.ok(multiTrendHtml.includes('<svg'));

  // Task custom analysis NOR & CMB-NOR (must retain untagged tasks & exclude any task having excluded tag)
  const tasksWithUntagged = [
    ...tasks,
    { id: 105, syncId: 't-5', title: '無標籤任務', categoryId: 1, scheduleType: 'day', scheduledDate: '2026-12-11', refCode: null, isCompleted: true, completedAt: '2026-12-11 10:00:00' }
  ];
  const sessionsWithUntagged = [
    ...sessions,
    { id: 207, taskId: 105, phase: 'work', durationSeconds: 1200, startedAt: '2026-12-11 09:40:00', endedAt: '2026-12-11 10:00:00' }
  ];
  const taskNorData = statsCharts.computeCustomStatsData({
    categories: taskCats,
    tasks: tasksWithUntagged,
    sessions: sessionsWithUntagged,
    range: 'monthly',
    anchorDate: '2026-12-15',
    selectedTags: ['緊急'],
    tagMode: 'nor'
  });
  assert.equal(taskNorData.hasAnyFilter, true);
  assert.equal(taskNorData.tagCharts.isNorExclude, true);
  assert.equal(taskNorData.kpi.totalTasks, 2, 'NOR #緊急 keeps single-tag t-2 and untagged t-5 (excludes t-1, t-3, hidden t-4)');
  assert.equal(taskNorData.kpi.totalFocusMinutes, 20, 'untagged task t-5 20m is retained in NOR mode');

  const taskCmbNorData = statsCharts.computeCustomStatsData({
    categories: taskCats,
    tasks: tasksWithUntagged,
    sessions: sessionsWithUntagged,
    range: 'monthly',
    anchorDate: '2026-12-15',
    tagMode: 'cmb',
    tagGroups: [
      { id: 'g1', name: '', logic: 'nor', tags: ['緊急'] },
      { id: 'g2', name: '前端組', logic: 'or', tags: ['前端'] }
    ]
  });
  assert.equal(taskCmbNorData.hasAnyFilter, true);
  assert.equal(taskCmbNorData.tagCharts.isCmbGroups, true);
  assert.equal(taskCmbNorData.kpi.totalFocusMinutes, 50, 'g1(NOR #緊急: t-5 20m) + g2(#前端: t-3 30m) = 50m');
  assert.ok(taskCmbNorData.tagCharts.focus.items.some((it) => it.name === '排除 #緊急' && it.value === 20), 'CMB NOR group retains untagged task in slice');

  // 3A-2. Smart tag suggestion list (Plan A + pinned selected tags)
  const tagAll = ['A', 'B', 'C', '信用卡', '現金', '轉帳', 'Cube', '大戶'];
  const tagFreq = ['信用卡', '現金', '轉帳', '大戶'];
  // (1) Unfocused with `#A #B #C`: must NOT filter to `#C`, pins A/B/C in front of frequent tags
  const rUnfocused = statsCharts.resolveTagSuggestionList({
    text: '#A #B #C',
    cursorPos: 8,
    isFocused: false,
    allTags: tagAll,
    frequentTags: tagFreq,
    selectedTags: ['A', 'B', 'C']
  });
  assert.equal(rUnfocused.mode, 'frequent');
  assert.deepEqual(rUnfocused.tags.slice(0, 4), ['A', 'B', 'C', '信用卡']);
  // (2) Focused at end of completed lone exact `#A`: does NOT lock bar to only `#A`
  const rCompleted = statsCharts.resolveTagSuggestionList({
    text: '#B #A',
    cursorPos: 5,
    isFocused: true,
    allTags: tagAll,
    frequentTags: tagFreq,
    selectedTags: ['B', 'A']
  });
  assert.equal(rCompleted.mode, 'frequent');
  assert.ok(rCompleted.tags.length > 1);
  // (3) Focused at `#C` when both `C` and `Cube` exist: enters prefix mode showing both
  const rAmbig = statsCharts.resolveTagSuggestionList({
    text: '#A #C',
    cursorPos: 5,
    isFocused: true,
    allTags: tagAll,
    frequentTags: tagFreq,
    selectedTags: ['A', 'C']
  });
  assert.equal(rAmbig.mode, 'prefix');
  assert.deepEqual(rAmbig.tags, ['C', 'Cube']);
  // (4) Focused typing bare prefix `信`: enters prefix mode showing `信用卡`
  const rTyping = statsCharts.resolveTagSuggestionList({
    text: '#A 信',
    cursorPos: 4,
    isFocused: true,
    allTags: tagAll,
    frequentTags: tagFreq,
    selectedTags: ['A']
  });
  assert.equal(rTyping.mode, 'prefix');
  assert.deepEqual(rTyping.tags, ['信用卡']);
  // (5) Focused typing non-matching keyword `拉麵`: falls back to frequent mode
  const rNoMatch = statsCharts.resolveTagSuggestionList({
    text: '拉麵',
    cursorPos: 2,
    isFocused: true,
    allTags: tagAll,
    frequentTags: tagFreq,
    selectedTags: []
  });
  assert.equal(rNoMatch.mode, 'frequent');
  assert.deepEqual(rNoMatch.tags, tagFreq);

  pass('Task stats (multi-tag dedup, hidden exclusion, custom dateFrom/dateTo, custom analysis, smart tag suggestions) passed');

  // 3B. Ledger stats with multi-currency, multi-#tag dedup, custom range, masked amounts
  const lCats = [
    { id: 1, syncId: 'lc-food', name: '食', kind: 'expense', color: '#D0634F', parentSyncId: null, isHidden: false },
    { id: 2, syncId: 'lc-drink', name: '飲料', kind: 'expense', color: '#6685B2', parentSyncId: 'lc-food', isHidden: false }
  ];
  const lEntries = [
    { id: 1, entryDate: '2026-12-05', entryType: 'expense', status: 'actual', amount: 100, currency: 'NTD', categoryId: 2, categorySyncId: 'lc-drink', refCode: '#信用卡 #大戶' },
    { id: 2, entryDate: '2026-12-10', entryType: 'expense', status: 'actual', amount: 1000, currency: 'JPY', categoryId: 1, categorySyncId: 'lc-food', refCode: '#信用卡 #202612日本' },
    { id: 3, entryDate: '2026-12-12', entryType: 'expense', status: 'planned', amount: 500, currency: 'NTD', categoryId: 2, categorySyncId: 'lc-drink', refCode: '#現金' }
  ];
  const fxSnapshot = { rates: { USD: 1, TWD: 32, NTD: 32, JPY: 160 }, source: 'test', date: '2026-12-15' }; // 1000 JPY = 200 NTD
  const lOv = ledgerCharts.computeLedgerStatsData({
    categories: lCats,
    entries: lEntries,
    range: 'monthly',
    anchorDate: '2026-12-15',
    dateFrom: '2026-12-01',
    dateTo: '2026-12-15',
    statusScope: 'actual',
    selectedCurrency: ledgerCharts.ALL_CONVERTED_CURRENCY,
    defaultCurrency: 'NTD',
    fxSnapshot
  });
  assert.equal(lOv.kpi.totalExpense, 300, '100 NTD + 1000 JPY (200 NTD) = 300 NTD');
  assert.equal(lOv.tagCharts.expense.dedupTotal, 300);
  const maskedTrend = ledgerCharts.renderLedgerTrendChartHTML({
    points: lOv.trend.points,
    currency: 'NTD',
    showAmount: false
  });
  assert.ok(!maskedTrend.includes('text-anchor="end" class="trend-axis-label"'), 'masked trend hides Y-axis amounts');
  assert.equal(ledgerCharts.formatKpiMoney(53492, 'NTD', { isMobile: true }), '$5.3萬', 'mobile KPI >=10k uses X.Y萬 with 1-char symbol');
  assert.equal(ledgerCharts.formatKpiMoney(6949.6, 'NTD', { isMobile: true }), '$6,950', 'mobile KPI <10k rounds to integer');
  assert.equal(ledgerCharts.formatKpiMoney(12500, 'JPY', { isMobile: true }), '¥1.3萬', 'mobile KPI JPY uses ¥ symbol');
  assert.equal(ledgerCharts.formatKpiMoney(53492, 'NTD', { isMobile: false }), 'NT$53,492', 'desktop KPI keeps exact full amount');

  // Ledger custom analysis NOR & CMB-NOR (retains untagged entries)
  const lEntriesWithUntagged = [
    ...lEntries,
    { id: 4, entryDate: '2026-12-08', entryType: 'expense', status: 'actual', amount: 150, currency: 'NTD', categoryId: 1, categorySyncId: 'lc-food', refCode: null }
  ];
  const lNor = ledgerCharts.computeLedgerCustomStatsData({
    categories: lCats,
    entries: lEntriesWithUntagged,
    range: 'monthly',
    anchorDate: '2026-12-15',
    statusScope: 'actual',
    typeFilter: 'expense',
    currency: ledgerCharts.ALL_CONVERTED_CURRENCY,
    defaultCurrency: 'NTD',
    tags: ['202612日本'],
    tagMode: 'nor',
    fxSnapshot
  });
  assert.equal(lNor.hasAnyFilter, true);
  assert.equal(lNor.tagChart.isNorExclude, true);
  assert.equal(lNor.kpi.totalExpense, 250, 'NOR #202612日本 keeps 100 NTD (#信用卡 #大戶) + 150 NTD (untagged) = 250 NTD');

  const lCmbNor = ledgerCharts.computeLedgerCustomStatsData({
    categories: lCats,
    entries: lEntriesWithUntagged,
    range: 'monthly',
    anchorDate: '2026-12-15',
    statusScope: 'actual',
    typeFilter: 'expense',
    currency: ledgerCharts.ALL_CONVERTED_CURRENCY,
    defaultCurrency: 'NTD',
    tagMode: 'cmb',
    tagGroups: [
      { id: 'lg1', name: '', logic: 'nor', tags: ['信用卡'] },
      { id: 'lg2', name: '日本行', logic: 'or', tags: ['202612日本'] }
    ],
    fxSnapshot
  });
  assert.equal(lCmbNor.kpi.totalExpense, 350, 'lg1(NOR #信用卡: 150 untagged) + lg2(#202612日本: 200 NTD) = 350 NTD');
  assert.ok(lCmbNor.tagChart.items.some((it) => it.name === '排除 #信用卡' && it.value === 150));

  pass('Ledger stats (multi-currency FX, multi-tag dedup, custom range, NOR/CMB-NOR, amount masking, KPI formatting) passed');

  // 3C. Shared date-range-picker pure date utilities
  const drp = await import(pathToFileURL(path.join(WEB_DIR, 'js', 'date-range-picker.js')).href);
  const q4 = drp.computeDatePresetRange('thisQuarter', '2026-12-31');
  assert.deepEqual(q4, { from: '2026-10-01', to: '2026-12-31' }, 'Q4 quarter preset matches 10/01~12/31');
  const d90 = drp.computeDatePresetRange('last90', '2026-12-31');
  assert.deepEqual(d90, { from: '2026-10-03', to: '2026-12-31' }, 'last90 preset matches 90 inclusive days');
  assert.equal(drp.shiftPeriodAnchor('monthly', '2026-03-31', -1), '2026-02-28', 'monthly shift clamps Feb end');
  const drpWin = drp.getPeriodWindow({ range: 'monthly', anchorDate: '2025-08-01', todayStr: '2026-12-31' });
  assert.equal(drpWin.label, '2025 年 8 月');
  pass('Shared date-range-picker utilities (presets, anchor shift, window) passed');

  // 3D. Phase 7.1 Two-level parent-child task pure business rules
  const storageMod = await import(pathToFileURL(path.join(WEB_DIR, 'js', 'storage-idb.js')).href);
  const famTasks = [
    { id: 1, syncId: 'p1', title: '年度企劃', parentSyncId: null, isCompleted: false, deletedAt: null },
    { id: 2, syncId: 'c1', title: '步驟一', parentSyncId: 'p1', scheduleType: 'day', scheduledDate: '2027-01-15', isCompleted: true, deletedAt: null },
    { id: 3, syncId: 'c2', title: '步驟二', parentSyncId: 'p1', scheduleType: 'day', scheduledDate: '2027-03-03', isCompleted: false, deletedAt: null },
    { id: 4, syncId: 'c3', title: '已刪子項', parentSyncId: 'p1', scheduleType: 'day', scheduledDate: '2027-04-01', isCompleted: false, deletedAt: '2027-01-01 00:00:00' },
    { id: 5, syncId: 'solo', title: '獨立任務', parentSyncId: null, isCompleted: false, deletedAt: null }
  ];
  const guardBlocked = storageMod.checkParentCompletionGuard(famTasks[0], famTasks);
  assert.equal(guardBlocked.blocked, true, 'parent with incomplete child c2 must be blocked');
  assert.equal(guardBlocked.message, '尚有未完成的子任務');
  assert.equal(guardBlocked.incompleteCount, 1, 'deleted incomplete child c3 must be ignored');

  const famTasksAllDone = famTasks.map((t) => (t.syncId === 'c2' ? { ...t, isCompleted: true } : t));
  const guardOk = storageMod.checkParentCompletionGuard(famTasksAllDone[0], famTasksAllDone);
  assert.equal(guardOk.blocked, false, 'parent with all active children completed must be allowed');

  assert.equal(storageMod.checkParentAssignmentValid('p1', 'p1', famTasks).valid, false, 'self-parent rejected');
  assert.equal(storageMod.checkParentAssignmentValid('solo', 'c1', famTasks).valid, false, '3rd level rejected');
  assert.equal(storageMod.checkParentAssignmentValid('p1', 'solo', famTasks).valid, false, 'parent with children cannot become child');
  assert.equal(storageMod.checkParentAssignmentValid('solo', 'p1', famTasks).valid, true, 'standalone -> top-level parent allowed');
  assert.equal(storageMod.checkParentAssignmentValid('c1', null, famTasks).valid, true, 'unlinking child allowed');

  const spanSameYear = storageMod.computeChildDateSpan([famTasks[1], famTasks[2], famTasks[3]]);
  assert.equal(spanSameYear.label, '01/15–03/03', 'same-year child span formats MM/DD–MM/DD and ignores deleted');
  const spanCrossYear = storageMod.computeChildDateSpan([
    { scheduleType: 'day', scheduledDate: '2026-12-20', deletedAt: null },
    { scheduleType: 'day', scheduledDate: '2027-01-05', deletedAt: null }
  ]);
  assert.equal(spanCrossYear.label, '26/12/20–27/01/05', 'cross-year child span includes 2-digit year');

  const subSum = storageMod.computeSubtasksSummary(
    [famTasks[1], famTasks[2]],
    [
      { taskId: 2, phase: 'work', durationSeconds: 1500, endedAt: '2027-01-15 10:00:00' },
      { taskId: 3, phase: 'manual', durationSeconds: 1800, endedAt: '2027-01-16 14:00:00' }
    ],
    0
  );
  assert.equal(subSum.total, 2);
  assert.equal(subSum.completed, 1);
  assert.equal(subSum.totalPomodoros, 1);
  assert.equal(subSum.totalWorkMinutes, 55);
  assert.equal(subSum.activeDaysCount, 2);

  const sortTestKids = [
    { id: 10, isCompleted: true, scheduledDate: '2027-01-10', sortOrder: 1 },
    { id: 11, isCompleted: false, scheduledDate: null, sortOrder: 2 },
    { id: 12, isCompleted: false, scheduledDate: '2027-02-01', sortOrder: 3 },
    { id: 13, isCompleted: false, scheduledDate: '2027-01-15', sortOrder: 4 },
    { id: 14, isCompleted: true, scheduledDate: '2027-01-20', sortOrder: 5 }
  ];
  assert.deepEqual(
    storageMod.sortDetailSubtasks(sortTestKids, 'asc').map((x) => x.id),
    [13, 12, 11, 10, 14],
    'asc keeps incomplete on top (oldest->newest, null last), then completed (oldest->newest)'
  );
  assert.deepEqual(
    storageMod.sortDetailSubtasks(sortTestKids, 'desc').map((x) => x.id),
    [12, 13, 11, 14, 10],
    'desc keeps incomplete on top (newest->oldest, null last), then completed (newest->oldest)'
  );
  pass('Phase 7.1 two-level parent-child validation, completion guard, sort, date span & summary passed');
} catch (err) {
  fail(`Regression test failed: ${err.stack || err.message}`);
}

// =========================================================================
// CHECK 4: SW & index.html Version Synchronization
// =========================================================================
console.log('\n=== CHECK 4: SW & index.html Version Sync ===');
const swSrc = fs.readFileSync(path.join(WEB_DIR, 'sw.js'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
const cacheMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]ptw-app-shell-v(\d+)['"]/);
if (!cacheMatch) {
  fail('Cannot parse CACHE_NAME version in web/sw.js');
} else {
  const swVer = cacheMatch[1];
  const swQueryVers = [...swSrc.matchAll(/\?v=(\d+)/g)].map((m) => m[1]);
  const htmlQueryVers = [...htmlSrc.matchAll(/\?v=(\d+)/g)].map((m) => m[1]);
  const badSw = swQueryVers.filter((v) => v !== swVer);
  const badHtml = htmlQueryVers.filter((v) => v !== swVer);
  if (badSw.length > 0) fail(`web/sw.js has mismatched ?v= (${badSw.join(',')}) vs CACHE_NAME v${swVer}`);
  if (badHtml.length > 0) fail(`web/index.html has mismatched ?v= (${badHtml.join(',')}) vs CACHE_NAME v${swVer}`);
  if (badSw.length === 0 && badHtml.length === 0) {
    pass(`CACHE_NAME (v${swVer}) matches all ${swQueryVers.length} sw.js and ${htmlQueryVers.length} index.html ?v= refs`);
  }
}

console.log('');
if (failures > 0) {
  console.error(`VERIFY FAILED: ${failures} issue(s) found.`);
  process.exit(1);
}
console.log('ALL_VERIFY_CHECKS_PASSED');
