# PomodoroTaskWeb — 技術與功能規格書（v2.3 實作版）

本文件為 **PomodoroTaskWeb**（[PomodoroTaskClock](file:///D:/seika/AI/Projects/PomodoroTaskClock/doc/spec.md) `v2.3.0` 之網頁／手機 PWA 延伸專案）的需求與技術規格書，已同步記錄 **Phase 0–7.1**（截至 2027-01-02，SW `ptw-app-shell-v112`）實際落地之系統架構、**兩層親子任務（`tasks.parent_sync_id`）、統一親子合體大卡片、報表「Top 母任務投入排行」（點擊原地展開子任務投入明細）與長列表每批 60 筆分頁載入**（Phase 7.1）、獨立記帳本與記帳統計報表（Phase 6.1–6.2）、自訂分析 `NOR` 排除模式（含 `CMB` 群組內 `NOR`）、每日「跨日實作」分組與詳情建立日期／實作天數／逾期 `→|` 快捷改期（Phase 6.3）、全站 2D 平面 SVG 圖示規範與 `© 2027-YYYY` 半形年份起算規則、多幣別匯率代理、共用純自訂日期區間選擇器（`date-range-picker.js`）、一體式極簡報表 KPI 與快速遮罩眼睛鈕、跨換日線自動刷新、工時統計模式全站對齊、內建計算機鍵盤、可摺疊單選分類膠囊、統計圖表與自訂交叉分析、兩層分類階層、API 協議、行動端 UX 與資安設計。

---

## 1. 專案定位與核心原則

* **專案名稱**：`PomodoroTaskWeb`（與桌面版 `PomodoroTaskClock` 成對命名，聚焦「番茄鐘＋任務管理」，不含桌面浮動指針時鐘）
* **目標平台**：
  * 桌面／行動端瀏覽器（Chrome、Safari、Edge）
  * iOS / Android「加入主畫面」PWA（Progressive Web App）
* **核心原則**：
  1. **離線優先（Offline-First）**：所有資料與計時狀態均以本機 `IndexedDB`（與 `localStorage`）為第一真相來源，斷網、飛航模式皆可秒開、記任務、計時與結算。
  2. **零打包／輕量化**：延續桌面版原生 HTML5 / CSS / ES Modules 風格，無複雜前端框架與建置負擔，直接由靜態檔案部署至 Cloudflare Pages（永久免費、無頻寬上限）。
  3. **零蘋果稅（免 App Store 年費）**：透過 PWA + iOS 捷徑（`shortcuts://`）連動系統原生計時器達成 iOS 離線鎖屏響鈴與靈動島倒數。
  4. **與桌面版 `.exe` 無縫相容**：
     * Phase 1–2：完全相容桌面版 `v1.1.0` 之 JSON 備份（匯出／合併匯入／覆蓋還原）與 UTF-8 BOM CSV 匯出，**桌面 `.exe` 零變動即可互通資料**。
     * Phase 3–4：導入 Cloudflare Workers + D1（SQLite）支援 **50 人以內模式 A（獨立個人帳號）** 之背景增量雙向同步，並為桌面版提供選用之 `v1.2.0` 雲端同步擴充。

---

## 2. 系統架構與目錄規劃（實際架構：Cloudflare Workers + Static Assets + D1）

```text
PomodoroTaskWeb/
├── .gitignore                  # 排除 .dev.vars、.env、.wrangler/、*.db 與備份檔
├── wrangler.toml               # Cloudflare Workers + Static Assets + D1 (DB) 設定
├── schema.sql                  # Cloudflare D1（SQLite）多用戶資料表與索引定義
├── start-dev.ps1               # 本機靜態伺服器快速啟動腳本（localhost:8080）
├── scripts/
│   └── verify.mjs              # 自動化發版前健檢（JS 語法、ESM 契約、複雜回歸測試、SW 版本同步）
├── doc/
│   ├── spec.md                 # 本技術與功能規格書
│   ├── dev-plan.md             # 分階段開發與驗證進度
│   ├── deploy.md               # Cloudflare Workers + D1 部署與維運指南
│   ├── user-manual.md          # 使用者操作手冊（圖文完整版）
│   └── user-manual.pdf         # 使用者操作手冊 PDF 版
│   ├── migrations/             # D1 增量遷移腳本（0002_ledger.sql、0003_ledger_whitelist.sql、0004_task_parent.sql）
│   └── ...
├── src/
│   └── worker.js               # Cloudflare Worker 統一入口（/api/* 路由，其餘交由 ASSETS）
├── functions/
│   ├── _lib/
│   │   ├── crypto.js           # PBKDF2-SHA256 (100k + Salt)、HS256 JWT、定時比對
│   │   └── http.js             # JSON 讀寫上限、參數驗證與強制 JWT 驗簽（requireAuth）
│   └── api/
│       ├── auth/
│       │   ├── register.js     # 註冊（支援 INVITE_CODE / ALLOWED_EMAILS / MAX_USERS）
│       │   ├── login.js        # 登入（統一錯誤訊息防枚舉、簽發 HS256 JWT）
│       │   ├── me.js           # 驗證目前 JWT 與身分（含 ledgerSyncEnabled 權限）
│       │   ├── change-password.js      # 使用者自助變更密碼（驗舊密碼）
│       │   ├── admin-reset-password.js # 管理員協助重設朋友臨時密碼
│       │   └── admin-ledger-whitelist.js # 管理員查詢／增刪記帳同步白名單
│       ├── sync.js             # POST /api/sync 增量雙向 LWW 同步端點（含記帳白名單檢查）
│       └── fx.js               # GET /api/fx 歷史／最新參考匯率同源代理與快取端點
└── web/                        # PWA 靜態前端（由 Cloudflare Static Assets 直接託管，不消耗 Worker 次數）
    ├── _headers                # 嚴格 CSP 與安全標頭（script-src 'self'，sw.js 不快取）
    ├── index.html              # 主頁面（含 RWD、Bottom Sheet、雲端同步視窗）
    ├── manifest.webmanifest    # PWA Manifest（圖示、standalone、主題色）
    ├── sw.js                   # Service Worker（App Shell 離線快取，明確排除 /api/*）
    ├── icons/                  # favicon.svg（番本活力新版 #D0634F 番茄葉 7:29、上移 5%、rx=112）、icon-192/512.png、apple-touch-icon.png
    ├── css/
    │   └── app.css             # 核心樣式 + 莫蘭迪三域主題變數 + <= 900px 手機 RWD 斷點
    └── js/
        ├── app.js              # UI 互動與畫面渲染（零 Tauri IPC）
        ├── storage-idb.js      # IndexedDB (DB_VERSION=2) 資料層、任務／記帳雙模組 CRUD、匯出入與安全快照
        ├── color-picker.js     # 自訂 4×4 莫蘭迪色盤 ＋ 內建純前端 2D HSV 色盤 Popover（無 OS 原生色盤）
        ├── date-range-picker.js # 純原生共用日期區間與 5 模式內嵌自訂月曆選擇器（零原生 <input type="date">，共用 6 處）
        ├── stats-charts.js     # 純原生 SVG 統計圖表與自訂分析聚合引擎（總覽／自訂交叉／OR・AND・CMB／多線趨勢）
        ├── stats-ui.js         # 統計報表與自訂分析獨立 UI 控制器（createStatsUI 工廠介面）
        ├── ledger-ui.js        # 獨立記帳本 UI 控制器（createLedgerUI 工廠介面，延遲掛載）
        ├── fx-rates.js         # 多幣別匯率快取、歷史查詢、手動覆蓋與折算引擎（Phase 6.2）
        ├── ledger-stats-charts.js # 純原生 SVG 記帳統計圖表與自訂交叉分析聚合引擎（支援多幣別折算、去重合計與金額遮罩）
        ├── ledger-stats-ui.js  # 記帳統計報表與自訂分析獨立 UI 控制器（createLedgerStatsUI 工廠介面）
        ├── timer-engine.js     # endAtMs 時間戳防漂移番茄鐘狀態機與離線結算
        ├── sound.js            # Web Audio 柔和合成音 + 本機自訂音檔（IndexedDB）
        ├── mobile-bridge.js    # iOS 捷徑計時器連動、Wake Lock、通知／震動、Android Deep Link
        └── sync-client.js      # 增量雙向同步客戶端（相對路徑 /api/*、3 秒 debounce）
```

---

## 3. 資料模型設計（相容桌面版 v1.1.0 並預留雲端同步欄位）

### 3.1 IndexedDB Object Stores（本機資料庫：`pomodoro_task_web`）

所有記錄均採用與桌面版 `models.rs` 一致的 **camelCase** 欄位命名，並預先內建同步所需欄位（`syncId`、`updatedAt`、`deletedAt`），避免日後重構：

1. **`categories`（任務分類，支援最多 2 層階層）**
   * `id`: 本機自增整數（相容既有 UI 邏輯）
   * `syncId`: `string`（UUID v4，全域唯一鍵，供跨裝置同步去重）
   * `name`: `string`
   * `color`: `string`（預設 `#4a89dc`）
   * `sortOrder`: `number`（預設 `0`）
   * `isHidden`: `boolean`（預設 `false`；隱藏父分類時子分類一併隱藏）
   * `parentSyncId`: `string | null`（上層大類之 `syncId`，`null` 表示頂層大類；嚴格限制最多 2 層，刪除父分類時子分類自動升格為頂層）
   * `updatedAt`: `string`（ISO-8601 UTC 或 `YYYY-MM-DD HH:mm:ss`）
   * `deletedAt`: `string | null`（軟刪除 Tombstone，預設 `null`）

2. **`tasks`（任務清單）**
   * `id`: 本機自增整數
   * `syncId`: `string`（UUID v4）
   * `title`: `string`
   * `notes`: `string`（預設 `""`）
   * `categoryId`: `number | null`（另存 `categorySyncId` 供雲端關聯對應）
   * `parentSyncId`: `string | null`（所屬母任務之 `syncId`，`null` 表示獨立／頂層任務；嚴格限制最多 2 層，子任務停用重複週期、刪除母任務時旗下子任務自動升格為獨立任務；`/api/sync` 具備舊版未傳鍵防覆蓋保護）
   * `scheduleType`: `'none' | 'day' | 'week' | 'month' | 'year'`（預設 `'day'`）
   * `scheduledDate`: `string | null`（`YYYY-MM-DD` / 週一 `YYYY-MM-DD` / `YYYY-MM` / `YYYY` / `null`）
   * `estimatedPomodoros`: `number | null`（預設 `1`；`0` = 純待辦不可計時；`null` = 無上限可計時）
   * `completedPomodoros`: `number`（預設 `0`）
   * `isCompleted`: `boolean`（預設 `false`）
   * `completedAt`: `string | null`
   * `sortOrder`: `number`（預設 `0`）
   * `repeatRule`: `'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly' | 'custom_days'`
   * `repeatInterval`: `number`（`1–365`，預設 `1`）
   * `repeatGenerated`: `boolean`（防重複產生下一期旗標）
   * `workMinutes`: `number | null`（專注任務 `1–180` 分；純待辦 `1–1440` 分；`null` 跟隨全域）
   * `refCode`: `string | null`（編號／標籤欄位，最多 64 字元；所有 `#` 開頭詞彙自動解析為統計標籤，不含 `#` 之純單號不混入標籤統計）
   * `createdAt`: `string`
   * `updatedAt`: `string`
   * `deletedAt`: `string | null`

3. **`sessions`（專注與補記耗時紀錄，對應桌面版 `pomodoro_sessions`）**
   * `id`: 本機自增整數
   * `syncId`: `string`（UUID v4）
   * `taskId`: `number | null`（另存 `taskSyncId` 供雲端關聯）
   * `taskTitle`: `string | null`（歷史名稱快照）
   * `phase`: `'work' | 'shortBreak' | 'longBreak' | 'manual'`
   * `durationSeconds`: `number`
   * `startedAt`: `string`
   * `endedAt`: `string`
   * `focusQuality`: `'distracted' | 'normal' | 'flow' | null`
   * `updatedAt`: `string`
   * `deletedAt`: `string | null`

4. **`settings`（番茄鐘、音效、手機捷徑與同步設定）**
   * 以 key-value 儲存：
     * 番茄鐘設定（`workMinutes`、`shortBreakMinutes`、`longBreakMinutes`、`longBreakEnabled`、`longBreakInterval`、`autoCompleteOnTarget`、`autoStartBreak`、`autoStartNextWork`）
     * 音效設定（音量、靜音、三階段內建音效開關；自訂本機音檔僅限單機，不上傳雲端）
     * 手機計時輔助設定（`iosShortcutEnabled`、`iosShortcutName`、`wakeLockEnabled`、`androidWebhookUrl`）
     * 設定狀態／記帳偏好（`defaultCurrency` 預設 `'NTD'`、`showLedgerSummaryBar` 預設 `true`、`ledgerSummaryExpenseOnly` 預設 `false`〔獨立開關：統計與報表僅顯示支出，套用於帳本清單頂部、記帳報表與手機帳務概覽卡〕、`ledgerReportShowAmount` 預設 `true`〔獨立開關：報表顯示金額，關閉時遮罩／隱藏報表與概覽卡金額〕、`syncEndpoint`、`syncToken`、`lastSyncAt`）

5. **`ledger_categories`（記帳本分類，Phase 6.1 `DB_VERSION = 2`，完全獨立於任務分類）**
   * `id`, `syncId`, `name`, `kind`（`'expense' | 'income'`）, `color`, `sortOrder`, `isHidden`, `parentSyncId`（支援最多 2 層：大類 → 子分類）, `updatedAt`, `deletedAt`

6. **`ledger_entries`（記帳本收支紀錄，Phase 6.1 `DB_VERSION = 2`）**
   * `id`, `syncId`, `entryType`（`'expense' | 'income'`）, `status`（`'actual' | 'planned'`）, `amount`（數字，小數最多 4 位）, `currency`（預設 `'NTD'`，內建 `NTD/JPY/USD/CNY/EUR/HKD` 與自訂代碼）, `entryDate`（`YYYY-MM-DD`）, `categoryId`／`categorySyncId`, `refCode`（編號／`#標籤`）, `notes`, `sortOrder`
   * 週期重複與分期欄位：`repeatRule`（`'none' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom_days'`）、`repeatInterval`、`repeatMaxCount`（分期總期數，可為 `null`）、`repeatCurrentIndex`（目前第幾期）、`repeatSeriesId`、`repeatGenerated`、`remindDaysBefore`（預約收支前 N 天提醒）、`createdAt`, `updatedAt`, `deletedAt`

### 3.2 與桌面版 v1.1.0 JSON 備份格式 100% 雙向相容

桌面版 `v1.1.0` 匯出之 JSON 結構如下（匯入／匯出必須完全相容）：

```json
{
  "exportedAt": "2026-12-06 02:08:55",
  "version": "1.1.0",
  "categories": [
    { "id": 1, "name": "程式", "color": "#3b82f6", "sortOrder": 1, "isHidden": false }
  ],
  "tasks": [
    {
      "id": 1, "title": "開發番茄鐘", "notes": "", "categoryId": 1,
      "scheduleType": "day", "scheduledDate": "2026-12-03",
      "estimatedPomodoros": 1, "completedPomodoros": 1,
      "isCompleted": true, "completedAt": "2026-12-03 01:29:05",
      "sortOrder": 1, "repeatRule": "none", "repeatInterval": 1,
      "workMinutes": null,
      "createdAt": "2026-12-03 01:24:05", "updatedAt": "2026-12-03 01:30:14"
    }
  ],
  "sessions": [
    {
      "id": 1, "taskId": 1, "taskTitle": "開發番茄鐘", "phase": "work",
      "durationSeconds": 1500, "startedAt": "2026-12-03 01:24:05",
      "endedAt": "2026-12-03 01:29:05", "focusQuality": "flow"
    }
  ]
}
```

* **相容策略**：
  * 匯入舊版無 `syncId` 的桌面 JSON 時，自動補齊 `syncId` 與 `categorySyncId`／`taskSyncId`，並沿用「合併匯入（去重補入）」與「覆蓋還原（二次確認）」兩種模式。
  * Web 版匯出檔名區分為 `pomodoro-backup-web_YYYYMMDD.json` 與 `pomodoro-tasks-web_YYYYMMDD.csv`（UTF-8 BOM，含 `編號/單號`、`專注總時長(分鐘)`、`休息總時長(分鐘)`、`補記耗時(分鐘)`），並維持桌面版 `v1.1.0` 100% 相容格式。

### 3.3 本機資料儲存完整清單與清空機制
瀏覽器本機儲存的所有離線資料如下表，並於「設定」頁底部提供「本機資料重置 → 清空本機離線資料」（兩段式紅框確認，提示將清除所有任務／收支紀錄、分類與番茄鐘專注／休息紀錄，設定頁說明為「清除此瀏覽器內所有離線資料（任務、收支、分類、專注紀錄、安全快照、登入狀態與偏好設定）。不會刪除雲端帳號內的資料；若您尚未登入雲端，清空後資料將無法復原。」並需勾選了解不可復原後解鎖）。執行清空前會先停止計時器並自動登出雲端帳號（清除 `syncMeta`），**絕不將刪除行為同步至雲端 D1**，確保雲端資料完整安全：

| 儲存位置 | 項目 / Key | 內容說明 | 清空本機資料時 |
| :--- | :--- | :--- | :--- |
| **IndexedDB** (`pomodoro_task_web`) | `tasks` | 所有任務（含進行中、已完成、軟刪除 `deletedAt` 墓碑紀錄） | 完整清空 |
| **IndexedDB** (`pomodoro_task_web`) | `categories` | 所有自訂與預設分類（重整後自動重建預設 4 類） | 完整清空 |
| **IndexedDB** (`pomodoro_task_web`) | `sessions` | 所有番茄鐘專注、休息與補記耗時紀錄 | 完整清空 |
| **IndexedDB** (`pomodoro_task_web`) | `ledger_categories` | 記帳本自訂與預設支出／收入分類（重整後自動重建預設分類） | 完整清空 |
| **IndexedDB** (`pomodoro_task_web`) | `ledger_entries` | 記帳本所有實收實支與預約分期紀錄（含軟刪除墓碑） | 完整清空 |
| **IndexedDB** (`pomodoro_task_web`) | `settings.sync_meta` | 雲端登入憑證（JWT）、Email、最後同步時間 | 完整清空（自動登出，不動雲端） |
| **IndexedDB** (`pomodoro_task_web`) | `settings.safety_snapshots` | 本機最近 3 份同步前自動安全快照 | 完整清空 |
| **IndexedDB** (`pomodoro_task_web`) | `settings.pomodoro` ＋自訂音檔 | 專注／休息時間、預設番茄、換日時間、音效與手機輔助設定 | 完整清空（恢復預設） |
| **localStorage** | `ptw_timer_state_v1` | 目前倒數計時器狀態快照（進行中／暫停／綁定任務） | 完整清空 |
| **localStorage** | `ptw_dismissed_quality_sid` | 已關閉的專心度評分提示紀錄（防重整重複彈出） | 完整清空 |
| **localStorage** | `ptw_custom_stats_presets_v1` | 自訂分析已儲存之本機「常用條件」清單 | 完整清空 |
| **localStorage** | `ptw_custom_stats_state_v1` | 自訂分析上次篩選狀態（分類／標籤／OR・AND・CMB 群組） | 完整清空 |
| **localStorage** | `ptw_ledger_custom_stats_presets_v1` | 記帳自訂分析已儲存之本機「常用條件」清單 | 完整清空 |
| **localStorage** | `ptw_ledger_custom_stats_state_v1` | 記帳自訂分析上次篩選狀態（分類／標籤／OR・AND・CMB 群組） | 完整清空 |
| **localStorage** | `ptw_fx_rates_cache_v1` | 多幣別匯率本機快取（最新匯率 12 小時 TTL＋最近 40 筆歷史日期） | 完整清空 |
| **localStorage** | `ptw_fx_overrides_v1` | 多幣別匯率手動覆蓋表 | 完整清空 |

---

## 4. 核心功能規格

### 4.1 承襲桌面版 v1.1.0 之完整任務與統計功能
完整保留並相容 [PomodoroTaskClock spec.md](file:///D:/seika/AI/Projects/PomodoroTaskClock/doc/spec.md) 第 4.2 與 4.3 節之核心行為：
* 五種時間區間檢視：`日`（含頂部精簡淺黃底 `#fffbeb`／`#fde68a` ＋ 深綠超連結 `#2f6b4b` 之 2D 圖釘 `待安排提醒`〔同層待安排子任務去重不重複計數〕、當日任務下方可收合之極簡 `跨日實作` 分組〔僅於當日有專注或補記、但目前排期在他日之任務時顯示，含 `首日` 徽章、當日投入與 `→ 日期`〕與底部今日逾期折疊區）、`週`、`月`（含跨月週次）、`年`（12 月彙總卡片）、`全部`（含搜尋與狀態篩選）；「今天」按鈕採淡藍醒目樣式。過去日期／逾期之未完成任務於右側圓形按鈕以 2D `→|` 圖示取代 `▶`（一鍵延到今天）；過去日期已完成任務隱藏 `▶`；全站任務列分類色塊採無底色純淨 `● 分類名`。
* **兩層親子任務（`tasks.parent_sync_id`，Phase 7.1）**：
  * **統一親子合體大卡片（`.task-family-group`）**：所有母任務頂標題列統一採莫蘭迪鼠尾草綠底 `#dbe9e0`（標題加粗、覆寫 `min-height: 0` 瘦身列高、標題同排最右顯示全圓角半透白進度膠囊如 `20/21`），子任務列為純白底且不縮排（與母任務勾選框垂直對齊、同分類省略重複顯示）；平時與休息中無左邊條，專注進行／暫停時於該執行列（母或子）最左側亮起 `3px` 番茄陶紅 `#d0634f`。
  * **情境自適應展開與收合**：**每日檢視**固定展開（母任務排在別天或未排期時亦自動合體為單行精簡頂標題，省略「未排期」三字並省略排期跨度；長按拖曳頂標題整組移動、長按拖曳子列於組內排序）；**週／月／年／全部／起訖區間**預設收合（附 2D `▸/▾` 與子任務排期跨度如 `01/15–03/03`），點擊 `▸` 原地展開，已收納之子任務不重複出現於日期區段。
  * **完成卡控與提醒**：尚有未完成子任務時禁止勾選／存檔／自動達標完成母任務，點擊即跳彈窗「**尚有未完成的子任務**」；最後一筆子任務完成時顯示輕量 Toast「**「母任務名」子任務已全數完成**」。
  * **詳情抽屜親子模組**：無子任務者顯示預設收合之「所屬母任務」搜尋選單（子任務自動停用週期）；頂層任務於極淡鼠尾草白群組卡片 `#f5f8f6` 顯示可摺疊無框標題 `▸ 子任務 (done/total)`（0 筆預設收合、有子任務預設展開）、**固定顯示**之累計薄條（`累計 🍅 X ｜ 工時 ｜ 實作天數 ｜ 排期跨度`）、未完成置頂＋`時間↑/↓` 雙向切換、`▸ 已完成 (N)` 預設收合、單鍵 2D 斷鏈移出、桌機限高捲動、單行快速新增（繼承分類與 `#標籤`，不改母任務預估番茄數；桌機 `+` 鈕對齊 `30px × 30px`、手機維持 `40px × 40px`）以及靠左之 `+ 關聯現有任務` 搜尋收編器。
  * **長列表分頁載入（`v112`）**：任務清單於「全部」／「年度」／自訂日期區間、記帳清單於「全部」／自訂日期區間均採**每批 60 筆**漸進載入（切換區間／篩選條件自動重置為 60 筆，記帳以完整「日分組」切分不拆天），並提供「顯示更多（已顯示 X / 共 Y）」與「展開全部」按鈕。
  * **統計不重複與雙向相容**：全站 KPI、報表與圖表照真實任務與 `sessions` 獨立聚合零重複計算；JSON 雙趟匯出入保留親子關係、CSV 匯出新增「所屬母任務」欄；`/api/sync` 僅於封包顯式含 `parentSyncId` 鍵時更新欄位，防舊版客戶端誤洗回 `NULL`。
* 區間統計歸屬規則：預估番茄數依 `scheduledDate` 統計；已完成番茄數與專注時長依 `sessions.endedAt` 實際發生日統計。
* 整合式 5 模式排期日曆面板（日／週／月／年／未排期）。
* 分類彩色圓點下拉選單、頂部固定單排分類列（最左固定 `全部`、最右固定 `+ 管理分類`、中間 `未分類` 與各分類水平滑動且支援滑鼠滾輪橫向捲動，**支援複選多分類篩選**）、分類隱藏；刪除子分類時，原掛載任務自動改掛回上層大類。
* 主畫面關鍵字與 `#標籤` 搜尋支援空白分隔多詞與 **`OR / AND` 邏輯切換（預設 `OR`）**；手機「篩選抽屜」同步提供單行橫滑「常用 `#標籤`（可複選）」與 `任一(OR) | 同時(AND)` 切換。
* 任務列專注控制：專注計時中（`running`）已綁定任務的圓形按鈕高亮並切換為 `⏸`（點擊暫停），暫停中（`paused`）切回 `▶`（點擊繼續），其餘未綁定任務於專注未結束前均反灰 `disabled` 防誤切；專注結束進入休息或待機即全面取消高亮並解鎖。
* 任務詳情面板：支援單任務客製專注時長、純待辦預計耗時、任務名稱右方灰字 `(建立日期：YYYY-MM-DD HH:mm:ss)`（與完成日期同字級色調）、專注與耗時紀錄右方不縮小灰字 `(實作：n天)`（`n` 為不重複實際實作邏輯日數，`n = 0` 隱藏）、逾期任務排定時間右旁無框淺綠 `→|今天` ↔ `→|明天` 切換鈕（需按儲存生效）、補記耗時（`manual`，預設自動帶入任務所屬日期並可微調）、專注品質三態膠囊（分心／普通／心流，可再點清除；休息品質列關閉狀態持久化至 `localStorage`）、備註 `[轉唯讀]` ↔ `[回編輯]`（支援自由選字與 `http(s)://` 自動超連結）、複製任務草稿模式、7 種 Routine 例行重複自動生成；文案精簡為 `已完成`、`週期`、`編號 / #標籤（選填）`（同步套用於記帳詳情）；全站新增圖示一律採 2D 平面 SVG；手機版預估番茄支援短按點選與長按於手指正下方對齊目前值上下滑選。
* 管理任務分類、設定與匯入／匯出：分類管理採極簡無框設計，提供單顆 `↑` 同層排序（大類整組移動、子類同大類內移動並即時同步雲端 `sortOrder`）與 2D 垃圾桶刪除圖示；設定頁與匯入／匯出頁採與同步頁一致之 Notion / Linear 簡約風格（無底線 Header、無外框淺灰圓角卡、細線清單列，設定頁之「手機輔助」與「提示音設定」預設收合，底部提供兩段式紅框確認之「清空本機離線資料」）；設定頁提供「預設番茄」自動帶入新任務，並整合 `☑ 長休息` 於時間網格第一排；全站視窗圖示統一為 2D 平面 SVG。
* 自由專注自動建立「無設定任務」、達標自動打勾與切換至當日下一項未完成任務、已完成任務續做累加番茄。

### 4.2 離線無飄移番茄鐘引擎（`timer-engine.js`）
* **禁止以 `setInterval` 遞減剩餘秒數**。
* 持久化計時快照至 `localStorage`（鍵名 `ptw_timer_state`）：
  ```json
  {
    "status": "running | paused | idle",
    "phase": "work | shortBreak | longBreak",
    "taskId": 12,
    "startedAtMs": 1765210000000,
    "endAtMs": 1765211500000,
    "totalSeconds": 1500,
    "pausedRemainingSeconds": null,
    "completedWorkInCycle": 1
  }
  ```
* 每次畫面 `visibilitychange`（切回前景）或頁面重開時，立即計算 `remaining = Math.ceil((endAtMs - Date.now()) / 1000)`：
  * 若 `remaining > 0`：無縫接續顯示倒數。
  * 若 `remaining <= 0`：立即觸發「離線結算流程」（寫入 `sessions`、更新 `completedPomodoros`、觸發自動達標／Routine 下一期、顯示專注品質評分條）。

### 4.3 手機鎖屏響鈴與計時輔助（`mobile-bridge.js`）

#### A. iOS（免蘋果稅核心方案：iOS 捷徑連動）
* 設定頁提供開關：「**啟動計時時連動 iOS 系統計時器（透過捷徑）**」＋可自訂捷徑名稱（預設 `PomodoroTimer`）＋「**一鍵安裝捷徑**」iCloud 分享連結與簡易圖文指引。
* 捷徑內容（僅 2 步）：接收文字輸入（分鐘數或秒數）→ 執行系統動作「開始計時器」。
* 觸發方式：使用者按下開始計時時，先寫入 `ptw_timer_state`（確保 `endAtMs` 持久化），再呼叫：
  ```js
  window.location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(shortcutName)}&input=text&text=${minutes}`;
  ```
* 達成效果：100% 離線、鎖屏即時活動／靈動島倒數、時間到由系統時鐘準時響鈴。

#### B. Android（現階段 PWA 輔助方案）
* **技術備註**：現代 Android Chrome 基於安全限制，不允許網頁直接透過 `intent://` 呼叫系統時鐘的 `ACTION_SET_TIMER`（因缺少 `CATEGORY_BROWSABLE`）。
* 因此 Android 網頁端採用三層輔助：
  1. **Screen Wake Lock API**（`navigator.wakeLock.request('screen')`）：計時中可選擇保持螢幕常亮不休眠，避免背景節流並正常播放 Web Audio 提示音。
  2. **Web Notification + 震動 API**（`navigator.vibrate`）：搭配 Service Worker 顯示系統通知與震動。
  3. **進階自動化連動（選用）**：設定頁預留「自訂計時觸發 URL / Deep Link」（例如支援使用者搭配免費版 **MacroDroid** 或 **HTTP Shortcuts** 觸發 Android 原生計時器，與 iOS 捷徑同概念）。

### 4.4 手機端 RWD 互動改造重點（Phase 3.5 實作版）
* **響應式斷點**：
  * `> 900px`：維持桌面寬螢幕版面（頂部番茄鐘列＋左側清單＋右側 Slide-over 抽屜）。
  * `<= 900px`（手機／平板窄螢幕）：
    * **底部 3 分頁導覽列與三域莫蘭迪分色**（2D 簡約線條 SVG ＋ 橫排文字）：Phase 3.5 起為 `任務 / 篩選 / 番茄鐘`；**Phase 6.1（SW `v57`–`v74`）升級調整為 `記帳 ｜ 任務 ｜ 番茄鐘`**，置於暖灰底槽（`#ece9e5`），選中分頁採無外框微陰影浮鍵並各自亮對應代表色（**記帳**霧霾靜藍 `#6685B2`、**任務**鼠尾草綠 `#6E9E83`、**番茄鐘**番茄陶紅 `#D0634F`；完整色碼與預設分類莫蘭迪色表見 `doc/color-palette.md`），篩選按鈕則整合至各頁頂部列右側無框純漏斗圖示。任務頁與記帳頁未計時時隱藏番茄鐘，計時中皆統一於頂部顯示相同版型之迷你倒數列（右側為開始／暫停鈕，其左側附智慧副按鈕：專注未滿 1 分鐘顯示 `重設`、滿 1 分鐘切為 `結算`、休息階段顯示 `跳過`）。
    * **手機番茄鐘頁零位移版面（方案 A，SW `v68`／Phase 6.2 `v85`–`v97` 升級）**：專注／休息相位採用陶紅 `#D0634F`（專注）／鼠尾草綠 `#6E9E83`（短・長休息）／暖琥珀 `#CFA055`（暫停）；主控制列採圓形暖灰 `重設`／`跳過` 夾中央膠囊主鍵，下方設固定 `34px` 槽位（`#pomoMobileSlot`）於計時進行時原地切換 `本輪進度` ↔ `提前結算` 達成零位移；中段內嵌暖白 `#f9f7f4` **「任務 ｜ 帳務」雙頁籤統計概覽卡**（預設「任務」，垂直分隔線＋底部浮起 `詳細圖表`／`自訂分析` 雙鍵；移除右上角固定 `當日／本週／本月／年度` 前綴，改為含日曆圖示的獨立區間按鈕 `#btnMobileOverviewRange`，僅調整概覽卡自身顯示區間而不影響清單頁區間；切至「帳務」分頁時於 `[任務 | 帳務]` 右側顯示無外框 2D 眼睛遮罩按鈕 `#btnMobileOverviewShowAmt`〔含 `touch-action: manipulation`〕，一鍵切換並雙向同步「報表顯示金額」；任務維持綠系、帳務套用莫蘭迪藍主題，點擊底部按鈕進入詳細報表時自動帶入該概覽區間），下方為暖灰工具膠囊與底部進度條下方置中雙行品牌落款：`生活&錢錢都來番本活力` ＋ `© 2026 來杯珍奶壓壓驚` ＋ 柔和淡彩 2D 珍奶 SVG（桌機版則顯示於畫面最底端 `24px` 極細頁尾）。
    * **正式名稱「番本活力」與新版 PWA 桌面圖示（SW `v70`–`v71`）**：PWA `name`／`short_name`、`apple-mobile-web-app-title`、網頁分頁 `<title>` 與系統通知標題統一更名為 **「番本活力」**，狀態列 `theme-color` 同步改為 `#d0634f`。圖示採用新版 `#D0634F` 番茄陶紅底色搭配 `#9DDB95` 淺綠番茄葉與 7:29 指針（整體**上移 5%** 平衡視覺重心），產出圓角 `favicon.svg`（`rx="112"`）與滿版正方形 PNG（`icon-192.png`、`icon-512.png`、`apple-touch-icon.png`）。
    * **單列暖灰底槽浮起按鍵頂部列與桌機全靠左緊鄰排版（SW `v78`）**（Phase 3.5 原為 2 列，**Phase 6.1 起手機收斂為單列**）：手機隱藏第 1 列與 `◀ ▶`，維持 `日期框 / 今天 / 漏斗` 排列，點擊日期框開啟 5 模式自訂月曆彈窗（支援左右滑動換月；詳見 § 4.6）；桌機版（`> 900px` 與桌面 `.exe`）頂端列改為全靠左緊鄰（`.nav-row-top { justify-content: flex-start; flex-wrap: wrap; }`）——`日/週/月/年/全部` 緊鄰 `◀ 日期 日曆icon 今天 ▶`（加上 `flex-shrink: 0` 與 `white-space: nowrap` 防折行）緊鄰整組搜尋／篩選區（移除 `margin-left: auto`），視窗較窄時整組搜尋／篩選自然換至第 2 列靠左並維持精簡 `185px` 搜尋框。
    * **浮動「＋」新增鈕（FAB）、三句品牌標語與預設規則（SW `v89`）**：任務與帳本手機右下角 FAB 統一採用同款 2D 圓頭線條 SVG 十字圖示；點擊直接開啟完整任務詳情 Bottom Sheet（**新增模式**預設展開分類框並一律帶入**今日**日期，編輯與另存複製維持預設收合，桌機快速新增與補記耗時亦一律重設／預設為**今日**）；任務詳情 `📋 另存新任務` 比照帳本改為原地切換至「另存新任務」草稿確認流（保留原排程與欄位待使用者確認存檔）；排定時間＋重複週期、預估番茄＋單顆時長採 2 欄並列。三頁各配品牌標語（帳本：`錢錢沒有不見·它即將要翻本獲利`、任務：`生活常有疲倦·釋出待辦重展活力`、番茄鐘／桌機頁尾：`生活&錢錢都來番本活力`），置於清單結尾、空狀態與新增／編輯抽屜表單下方；空區間提示文案依裝置自動區分（桌機提示從上方新增，手機提示點右下角「＋」或左右滑動切換日期）。任務清單頂部區間統計條採三段式口徑：`任務 完成數/全部數 ｜ 🍅 完成番茄/預估番茄 ｜ 🕒 實際總時間/預估總時間`（預估為 0 時省略 `/0`；實際總時間整合專注＋補記耗時，並於設定為「統計完整循環」時同步納入實際／預估休息時間）。
    * **大字體與 iOS 友善輸入**：基礎字級 `16px`、任務標題 `17px`、所有輸入框 `>= 16px` 防止 iOS 自動縮放；Toast 提示於手機端改為上下排列避免文字遭按鈕擠壓。
    * **音效與離線快取**：內建 5 種 Web Audio 柔和合成音（離線免選檔），自訂音檔 `accept` 僅限音訊副檔名；`sw.js` 採 Network-First 搭配離線快取備援。
    * 排期日曆面板改為居中 Modal；同日拖曳排序改為**長按任務列任意位置（約 280ms）即可上下拖曳排序**（已移除左側 `⋮⋮` 把手，並防止 iOS 拖曳誤選文字與誤開詳情）。
    * **手機版進階手勢與極簡介面（`<= 900px`）**：
      * **左右滑動切換日期**：在任務清單區直接左右滑動即可切換前／後一日、週、月、年（自動避開 iOS 邊緣返回手勢與拖曳狀態）。
      * **底部滑出篩選抽屜（Bottom Sheet）與共用日期區間選擇器（SW `v94`、`v96`）**：點頂部漏斗開啟浮層抽屜（含搜尋、可摺疊 `日期區間`〔未自訂時摘要動態顯示頂部清單實際查詢區間；展開後一步直接嵌入共用元件 `web/js/date-range-picker.js` 從 `[日 | 週 | 月 | 年 | 全部]` 開始顯示，含月／年網格與純自訂月曆、`起始日期`／`結束日期` 雙框灰底提示與單邊 `×`、單排 5 快選 `今日 / 近7天 / 近30天 / 近90天 / 本季`，全程零原生 `<input type="date">` 並宣告 `touch-action: manipulation` 防 iOS 誤縮放〕、可摺疊 `任務狀態`、單行橫滑常用 `#標籤`、多列換行分類晶片與管理分類、即時筆數按鈕，支援往下滑動關閉）；桌機搜尋列同步以同一 `date-range-picker.js` 提供 `起訖` 浮動選單（未自訂時按鈕維持顯示 `起訖`），兩端共用起訖狀態並優先覆蓋頂部區間（任務採期間重疊判定、排除未排期、統計支援單邊區間）。關閉後上方僅於有篩選條件時顯示單行可橫滑「可點 `×` 單項移除之篩選中標籤列」，日期列下方常駐精簡三段式統計列。
      * **任務／帳本詳情 Bottom Sheet 與 iOS 穩定性強化（SW `v84`–`v85`、`v98`）**：手機下滑關閉手勢**僅限頂部把手列與標題列**（且 `touchstart / touchmove` 僅綁定於把手與標題列，讓 `.drawer-body` 與備註區零非被動觸控干擾）；關閉或切換列時若表單內容與開啟快照不同，跳出未儲存離開確認視窗（`繼續編輯`／`放棄並離開`）。移除手機 `.detail-drawer` 常駐 `will-change: transform`（僅拖曳時啟用）；抽屜外層與開啟時背景鎖定 `user-select: none`（僅 `input / textarea / .detail-notes-readonly` 開放選字），手機版取消 `.detail-notes-readonly` 獨立捲動（改隨整頁自然展開）並於抽屜開啟時鎖住底層捲動，徹底杜絕 iOS 備註唯讀反白拉出框外或巢狀捲動命中偏移；任務與帳本備註 `[轉唯讀]` 於欄位聚焦時先 `blur()` 延遲切換並兩段式重置手機視口防捲動凍結；關閉抽屜先 `blur()` 並加短暫防底欄穿透；廢除任務刪除 3 秒兩段點擊，任務與帳本刪除／清空皆統一改用確認視窗與防重入鎖；任務「補記耗時」移除原生 `<input type="date">`，改採純日模式自訂日曆避免 iOS 原生日曆關閉後點擊座標偏移。寬螢幕桌機採響應式寬度 `clamp(360px, 34vw, 500px)`；全站彈窗／抽屜統一採無外框圓形 2D SVG `X` 關閉鈕。
      * **跨換日線自動刷新機制（SW `v98`）**：採單次精準 `setTimeout`（依設定 `dayStartHour` 排程至下個邏輯換日點，待機零輪詢）搭配 `visibilitychange`／`focus`／`pageshow` 切回前景補檢；僅在原本停於昨天的「今天」時自動推進錨點日期與快速新增預設日，若正在檢視歷史區間則不硬跳，並在不關閉進行中表單、不中斷計時器前提下靜默刷新任務清單、帳本到期提醒、概覽卡與報表。
      * **裝置感應設定隱藏**：桌機網頁自動隱藏「手機鎖屏響鈴與計時輔助」區塊；iOS（含 iPadOS）自動隱藏「提示音設定」與 Android Webhook 欄位；Android 隱藏 iOS 捷徑區塊。
    * **細節防呆與專注體驗（Web + 桌面版一致）**：
      * 已完成任務於詳情頁顯示灰色完成時間 `(yyyy-MM-dd HH:mm)`；取消勾選已完成任務時跳出「是否清除完成紀錄？」確認視窗（確認後清除並提示 2 秒）防止誤刪。
      * 任務詳情「備註」旁提供 `[複製]`（複製並提示 2 秒）與 `[清空]`（二次確認視窗）。
      * 儲存變更後 Toast 提示 5 秒並提供「`復原另存`」（還原原任務並開啟複製草稿預覽，待按儲存才建立）。
      * 番茄數達預估自動完成時，即使未勾選自動開始休息，休息階段仍維持歸屬於該已完成任務，待返回專注階段才自動切換至當日下一項未完成任務。
      * `每週 / 每月 / 每年` 頁籤中，已完成之待安排任務不釘選，自動歸入清單底部「已完成（未指定日期）」分組。
      * 首次雲端同步採 Pull-only 優先認領遠端 `syncId` 並清理新裝置重複預設分類，避免跨裝置重複分類或遺失任務分類。

### 4.5 統計圖表、自訂交叉分析與兩層分類階層（Phase 5.1–5.3 / v2.2.0 ＋ SW `v87`–`v97` 精修版）
* **純原生 SVG 輕量圖表（`stats-charts.js`，零外部套件、即時聚合、離線可用、零新增資料表）**：
  * **頂部統一精簡控制列與工時統計口徑對齊（SW `v90`–`v97`）**：報表標頭將 `[任務 | 記帳]`、無外框眼睛金額遮罩鈕 `#btnStatsLedgerShowAmt`（僅切至「記帳」時顯示）、`[總覽 | 自訂分析]` 與關閉鈕整合於單列；下方為單行日期列 `[◀] 日期📅 [現在] [▶]`（點擊日期或日曆圖示開啟共用純自訂選擇器 `date-range-picker.js`；停在當期時「現在」淡化）。全站統計（總覽 KPI、自訂分析 KPI、甜甜圈圖、趨勢圖與手機番茄鐘概覽卡）全面遵循設定頁 `statsTimeMode`（`focus` 只統計專注＋補記耗時；`cycle` 統計完整循環含實際短／長休息並於副標註明，且與任務清單頂部 KPI 條統一以秒數合計四捨五入對齊）。
  * **隱藏分類全面排除**：所有統計（總覽 KPI／分類／`#標籤`／趨勢、手機概覽卡、自訂分析全圖表、區間常用標籤與任務詳情常用標籤建議）均統一排除隱藏分類及其旗下所有子分類。
  * **總覽分頁（v2.1.0 ＋ `v95` 視覺改版）**：
    * **一體式極簡數據帶 KPI**：單張白卡＋頂飾漸層條＋垂直細分隔線＋色點與主副數值（總投入時間、完成番茄數、任務完成率；手機入口卡片於大數字 ≥ 7 字元時自動切換寬比例單排防折行）。
    * **底線主頁籤 ＋ 手機卡頭單行微膠囊（`v95`）**：手機版 `分類 / #標籤 / 趨勢` 改為底線頁籤，移除獨立「圓餅統計依據」列，改於卡片標頭左側置放緊湊指標膠囊（`投入時間 / 已完成 / 全部`）、右側置放 `☑ 未分類` 與 `[大分類 | 細項]`，390px 單行不換行。
    * **任務分類甜甜圈圖**：支援 `投入時間 / 已完成 / 全部任務` 3 段切換，標題列提供 **`☑ 未分類`** 篩選（取消勾選時整份報表同步排除未分類與自由專注）；建立子分類後自動顯示 **`大分類 | 全部細項`** 切換，大分類圖例統一對齊顯示 **`細項 ›`**（無子分類者反灰停用），下鑽後直接掛於大類的任務顯示為 `<大類>(其他)`，高亮項目時中央將項目名稱與 `%` 數分行顯示。
    * **`#標籤` 甜甜圈圖與智慧免 `#` 標籤建議（SW `v78`、`v85`、`v88`）**：解析 `refCode` 中所有 `#` 開頭詞彙（含純數字如 `#12345`，支援複數並自動去重，多標籤任務各別計入完整數值並附註明），顯示 **Top 6＋其他（最多 7 組）**；**中心去重合計（方案 4A，SW `v85`）**：未選切片時圓餅中心改顯示去重後之實際合計，若存在複數標籤重複計算則於註腳標明各標籤累計加總與去重說明。任務詳情、任務篩選抽屜、帳本詳情與帳本篩選抽屜預設統一顯示**最近 30 天內最常使用的前 12 個 `#標籤`**（排除隱藏分類）；已選標籤自動置頂且保留既有常用標籤列（不再因輸入尾詞被單一標籤覆蓋）；全站 5 處輸入欄皆支援**免輸入 `#`** 即時比對開頭相符的歷史標籤（不分大小寫、前 12 名）；詳情點選已存在標籤即移除、新增補全後自動補半形空白（受 64 字元上限保護）。
    * **趨勢折線圖**：切換 `投入時間 / 完成任務數`；`每日` 顯示近 7 日趨勢（截至當日並高亮當日），其餘區間對應顯示該週 7 天／該月每日／該年 12 月／全部歷月趨勢。
    * **Top 母任務投入排行（`v112`）**：位於總覽「趨勢折線圖」下方（手機端併入 `趨勢` 分頁；無符合條件之母任務時自動隱藏），統計該區間內有投入（`> 0` 秒，遵循 `statsTimeMode`）之 **Top 5 母任務**（彙總母任務與所有子任務累計工時與番茄數，顯示排名、分類色點、母任務名、`done/total` 完成膠囊與相對橫向進度條）；點擊任一母任務列採**原地手風琴展開子任務投入明細**（列出「母任務本身投入」（若 > 0）與各子任務完成圖示、名稱、排期、區間番茄數與時長），不跳離報表視窗。
  * **自訂分析分頁（v2.2.0 ＋ `v89`–`v95` 精簡版面）**：
    * **可折疊「篩選」卡片（桌機左右 2 欄並排）**：將本機「常用條件（Preset）」併入篩選卡內為獨立可摺疊子區塊（命名儲存、一鍵套用、刪除防誤觸確認視窗）；保留「分類」與「`#標籤`」各自獨立子摺疊，標題右側以半形精簡顯示篩選摘要與 `清除條件`：
      * **跨大類樹狀多選（支援含細項大類折疊，`v89`）**：含子分類的大類預設收合，收合時顯示精簡摘要（`無`／`全選`／已選細項名或 `A、B…(+N)`），展開時隱藏摘要；支援跨大類勾選任意子分類、大類全選／半選、`<大類>(其他)` 直屬項目與 `未分類`。
      * **`#標籤` 四模式（`OR | AND | NOR | 組合`）**：提供單行輸入框與單行橫滑「區間最常用前 12 個 `#標籤`」（已選標籤統一主題色，零筆亦維持一致色）；**`NOR` 排除模式**採 `NOT (A OR B)`，含任一所選排除標籤即不計入、無 `#標籤` 紀錄完整保留，已選排除晶片採淡陶紅 `− #標籤` 樣式；`組合` 模式可自由建立多組標籤群組（各組可選填組名、獨立切換組內 `OR / AND / NOR`）進行跨組對比，並完整持久化至本機常用條件。
    * **去重 KPI 與交叉對比圖表**：上方採同款一體式極簡數據帶 KPI、「合計折線」與 `#標籤` 圓餅未選切片中心合計皆嚴格對多標籤／多群組任務去重；支援「分類／細項佔比」＋「`#標籤`／組合佔比」雙圓餅對比（手機採底線頁籤＋卡頭單行指標膠囊），以及 **`合計 | 多線`** 趨勢折線圖（多線模式支援切換 `依分類 | 依#標籤`，繪製前 6 名彩色折線與互動提示條）。
* **跨裝置入口配置**：
  * 任務頁不設報表入口，維持專注執行。
  * 桌機（`> 900px`）：右上角工具列 `統計` 按鈕開啟寬版雙欄儀表板 Modal（內切換 `總覽 | 自訂分析`）。
  * 手機（`<= 900px`）：番茄鐘頁籤內嵌精簡統計概覽卡（3 格數字＋橫向彩色分類條＋底部 **`[詳細圖表]`** 與 **`[自訂分析]`** 並排雙捷徑按鈕）；點擊展開滿版 Bottom Sheet（頂部切換 `總覽 | 自訂分析`，總覽內為 `分類 / #標籤 / 趨勢` 3 分頁，支援下滑關閉）。
* **兩層分類管理（草稿暫存 ＋ 置底固定新增列 ＋ 4×4 莫蘭迪與純前端 2D HSV 選色器 ＋ 雙確認寫入）**：任務與帳本分類管理視窗每列由左至右統一排列為 **`↑` 排序 ／ 2D 眼睛隱藏鈕（預設淡灰睜眼，隱藏轉暖琥珀斜線眼並淡化整列） ／ 子類 `↳` ／ 純色實心圓點選色鈕 ／ 名稱 ／ 上層大類選單 ／ 垃圾桶刪除鈕**；選色捨棄原生調色盤改用 `color-picker.js` 自訂 **4×4 莫蘭迪色盤 Popover**（純色圓點無外框線，點「自訂」原地展開**純前端 2D HSV 飽和度／明度方塊＋橫向色相拉條**，採 Pointer Events 自由滑動微調不誤關，按「套用」確定，亦支援 HEX 輸入；任務新增預設色 `#6e9e83`、記帳預設色 `#6685b2`，初次預設分類亦全面採用莫蘭迪色系）。「新增分類」區塊（`.cat-add-dock`）固定於底部操作列正上方、並對手機版所有 `<input>`／`<select>` 強制 `font-size: 16px` 防 iOS 縮放與選單收合觸控錯位；管理操作（改名、改色、隱藏、變更上層大類、`↑` 排序、新增與刪除）先暫存於記憶體草稿並即時與開啟時之初始快照比對，唯有存在差異時才啟用右下「存檔」按鈕（預設反灰 `disabled`）；按「存檔」跳出「確認儲存此次設定變更？」並透過單一 IndexedDB transaction（`saveCategoriesBatch` / `saveLedgerCategoriesBatch`）原子化寫入後留在管理頁，按「取消」／`X` 若有未存變更則跳「確認取消此次設定變更？」防誤觸還原。主畫面點擊大類篩選自動包含旗下所有子分類。

### 4.6 獨立記帳本與統一頂端列（Phase 6.1，個人版專屬，已同步桌面 `main`，SW `v78`）
* **完全獨立架構**：UI 控制器實作於 `web/js/ledger-ui.js`（`createLedgerUI(deps)`），採延遲掛載（未點開「記帳」分頁前不建立 DOM、不查詢 IndexedDB），與任務／番茄鐘資料表及業務邏輯 100% 解耦（已同步至桌面 `main` 個人版，辦公室版 `feat/redmine-sync` 不實作記帳功能）。
* **導覽與統一頂端列（記帳 ＋ 任務雙頁一致）**：
  * 桌機頂部工具列新增 `[記帳]` 切換鈕；手機底部導覽調整為 3 分頁 **`記帳 ｜ 任務 ｜ 番茄鐘`**，將「篩選與搜尋」收斂至記帳頁與任務頁各自頂部列最右側之無框純漏斗按鈕（桌機與手機皆保留頂部一致導覽）。
  * **手機單列對稱質感按鍵條（`<= 900px`）**：移除第 1 列 5 分頁與 `◀ ▶` 按鈕，整條採暖米灰底槽（`#ece9e5`）滿版貼齊，三鍵採無外框浮起純白微陰影按鈕（`[ 日期／全部膠囊（flex:1） ] [ 今天 ] [ ▽ ]`），篩選啟用時右側漏斗轉為極淡番茄粉底（`#fdece9`）＋番茄紅（`#e05a47`）並顯示藍點／篩選數徽章。
  * **5 模式自訂月曆彈窗與全月曆左右滑動**：點擊任務頁或記帳頁頂部日期膠囊，開啟整合式 5 模式自訂月曆彈窗（`日 / 週 / 月 / 年 / 全部`，點「全部」立即切換並關閉）；所有自訂月曆彈窗（含任務頂部／排定時間 `#schedulePopover` 與記帳頂部／詳情「收支日期」`#ledgerDatePopover`）皆支援手機單指左右滑動切換前／後月（月檢視切前／後年、年檢視切前／後 12 年），並附滑動防誤觸機制。
* **記帳核心功能與 UX**：
  * **收支詳情抽屜／Bottom Sheet（1:1 對齊任務詳情）**：
    * 第 1 列：等高膠囊切換 `支出 / 收入`（預設支出）與 `已實 / 預約`（預設已實）。
    * 第 2 區：**可摺疊單選「帳本分類」膠囊區**（置於金額上方、無「全部」與「未分類」；新增收支預設展開、編輯已建立收支預設收合；標題列靠左顯示 `帳本分類 › ● 大類 / 細項` 或 `未分類`；點選分類或再點取消後自動收合，新增模式金額為空時點分類立即開啟金額計算機）。
    * 第 3 區：**複合式金額幣別欄 ＋ 內建 4×5 四則運算計算機鍵盤（`#ledgerCalcKeypad`）**：手機版採 `readonly` + `inputmode="none"` 直接開啟無 `eval` 計算機面板（`pointerdown` 即時觸發無延遲、`.is-pressed` 按壓態、`⌫` 長按 350ms 後每 75ms 連續刪除；支援 `+ - × ÷` 先乘除後加減、即時試算預覽、除不盡四捨五入至小數點後最多 2 位、右下角依算式動態切換 `=` / `完成`，不呼叫 OS 原生鍵盤），桌機版支援實體鍵盤直接打算式並附計算機切換鈕；幣別預設 `NTD`，內建 `NTD / JPY / USD / CNY / EUR / HKD` 與自訂代碼。
    * 第 4 列：`收支日期` 採 1-tap 自動關閉日曆彈窗＋ `重複週期`（不重複／每天／每週／每月／每年／自訂每 N 天）；選擇重複後顯示 **分期總期數（無 / 1–12 / 手動輸入）** 與 **目前第幾期**（**SW `v85` 三態規則**：總期數為「無」時目前第幾期預設為「無（不計期數）」且不鎖死，仍可選第 1–12 期或手動輸入以支援定期定額無上限自動累算；總期數有值時自動帶入第 1 期；清單／提醒列／轉已實提示支援 `X/Y期`、`第 X 期`、無徽章三態），選擇 `預約` 時於下方顯示 **提前提醒**（比照分期總期數之點擊／長按上下滑選元件，選項為 `不提示 / 當天 / 前一天…前 30 天 / 手動輸入`，新增預約預設 `當天` `0`；`remindDaysBefore == null` 時不列入頂部提醒），全面沿用任務頁長按上下滑選＋放開即選 UX。
    * 第 5–6 區：`編號 / #標籤` 下方提供單行橫滑「最近 30 天內最常用前 12 個 `#標籤`」（輸入 `#<前綴>` 即時搜尋全部歷史標籤並補全）；`備註` 提供 `[轉唯讀]`／`[複製]`／`[清空]`（任務與帳本輸入欄提示統一為「勿輸入敏感資訊」）。
  * **桌機版面並排對齊與字級升級（SW `v72`–`v74`）**：桌機快記列固定於上方、清單獨立捲動並維持閱讀友善寬度 `max-width: 860px` 靠左切齊；右側 `#ledgerDetailDrawer` 移入 `.ledger-main-body` 改為並排推擠側欄（不遮住頂部工具列），編輯列顯示霧藍 `.selected` 高亮且**再點同一筆記帳列或提醒列即收合抽屜**；帳本清單共 12 處字級全面放大一號（分類 `15.5px`/手機 `16.5px`、金額 `16.5px`/手機 `17.5px`、色點 `10px`），手機內距與標語下方留白對齊任務頁。
  * **預約帳單到期提醒、暖米黃區隔、「轉已實」霧藍確認與週期下期提醒**：在設定提醒區間內自動彙總於清單頂部折疊提醒框；記帳全域主色採霧霾靜藍 `#6685B2`（含清單 `#標籤` 文字與**所有記帳確認視窗按鈕色系**），清單中之預約列採用暖米黃底色（`#faf4e8`）搭配左側 `3px` 琥珀邊條（`#eab366`），且清單與提醒列之預約金額採淺紅（`#e88b8b`）／淺綠（`#6bc4a2`）區別於已實金額；清單與提醒列「轉已實」採 `28×28` 圓形打勾按鈕，詳情抽屜底部採同系暖米白底＋琥珀棕框膠囊按鈕（`.ledger-paid-pill-btn`，保留「`轉已實`」文字），點擊時彈出霧藍確認視窗提示該筆分類金額與後續影響（避免誤觸），確認後轉為「已實收支」並更新為今天，同時**嚴格依據原預定 `entryDate`**自動生成下一期預約收支（**不跳期**，避免漏帳）並遞增 `repeatCurrentIndex`（若於詳情手動將狀態從「預約」改為「已實」存檔，亦於同一 IndexedDB 交易內自動產生下一期並保留原 `remindDaysBefore`），統一跳出 **3.5 秒** Toast 提示。週期任務完成（清單打勾／詳情存檔／番茄達標自動完成）則採**方案 2A**：依原排定日期維持週期節奏推進（保留每月錨點日如 31 號與閏日 2/29），若逾期多期則自動跳過已逾期期數直到嚴格落在邏輯今天（`dayStartHour`）之後最近一期（`week`/`month`/`year` 推至下週／下月／明年），建立後跳出 **3.5 秒** Toast／通知；停用長休息時番茄鐘頁改顯示「**本日番茄輪次：X 顆番茄**」（與當日概覽完成番茄口徑一致）。
  * **多幣別收支統計、統一篩選與起訖日期**：清單依日期分組並標示分類色圓點；區間收支列依幣別分別加總已實支出／收入／結餘與預約待繳；**手機收支摘要條（SW `v85`）**採右側「報表」按鈕固定、左側文字區無捲軸橫滑＋右側淡出漸層（橫滑 > 8px 或捲動改變時抑制點擊，普通點擊且區間有紀錄時進入報表，本區間尚無紀錄時不跳轉）。設定頁「記帳本設定」區塊提供 4 項獨立設定：**`帳本清單頂部顯示收支統計`**（預設開啟）、**`統計與報表僅顯示支出`**（獨立開關，同步套用於帳本清單頂部、記帳報表與手機帳務概覽卡）、**`報表顯示金額`**（獨立開關，預設顯示，關閉時遮罩／隱藏報表與概覽卡金額）、**`預設幣別`**。支援同日長按（280ms）拖曳排序（防文字選取）、清單左右滑動切換區間、Notion 風格手機篩選 Bottom Sheet（提供單排橫滑去數量之常用 `#標籤`、靠左摺疊「日期區間 `› ...`」〔未自訂時摘要動態顯示實際查詢區間，日／週固定含年份、月 `YYYY/MM`、年 `YYYY 年`、全部 `全部`；內含 `起始日期 ～ 結束日期` ＋ `近 7 天 / 近 30 天 / 本月 / 上月 / 全部` 快捷膠囊，點 `全部` 切至 `all` 模式，複用純日模式 `#ledgerDatePopover`，桌機搜尋列同步附霧藍 `起訖` 浮動選單；起 > 迄自動對調，覆蓋上方區間並停用 `◀ ▶`／左右滑〕、「收支類型與狀態 `› ...`」`支出/收入/已實/預約` 4 鍵複選〔同維度 OR、跨維度 AND〕、「幣別 `› ...`」與依類型動態顯示「支出分類／收入分類」雙區階層膠囊）；清單頂部已套用條件採與任務頁一致之橫滑可點 `×` 單項移除膠囊；並支援 CSV（UTF-8 BOM）＋ JSON 備份匯出入。

### 4.7 記帳本統計報表與多幣別匯率（Phase 6.2，SW `v79`–`v97`）
* **模組架構**：純原生 SVG 圖表與聚合引擎實作於 `web/js/ledger-stats-charts.js`，UI 控制器實作於 `web/js/ledger-stats-ui.js`（`createLedgerStatsUI(deps)`），匯率快取與手動覆蓋獨立於 `web/js/fx-rates.js`，共用純自訂日期選擇器為 `web/js/date-range-picker.js`，全面沿用記帳霧霾靜藍 `#6685B2` 視覺語彙並統一排除隱藏分類。
* **雙端入口配置**：
  * **桌機（`> 900px`）**：記帳頁右上角工具列 `報表` 按鈕開啟寬版居中儀表板 Modal（Header 同列整合 `[任務 | 記帳]`、無外框金額遮罩眼睛鈕 `#btnStatsLedgerShowAmt`、`[總覽 | 自訂分析]` 與關閉鈕）。
  * **手機（`<= 900px`）**：支援由記帳頁頂端收支摘要條（區間有紀錄時）點擊進入，或由番茄鐘頁「**任務 ｜ 帳務**」雙頁籤概覽卡（切至「帳務」時 `[任務 | 帳務]` 右側同位置顯示無外框眼睛遮罩鈕 `#btnMobileOverviewShowAmt`）底部 `詳細圖表`／`自訂分析` 直達（自動帶入該概覽卡獨立區間）。
* **頂部共用控制列與折疊式篩選／匯率整合（SW `v91`–`v94`）**：
  * 單行日期列 `[◀] 日期📅 [現在] [▶]` 共用 `date-range-picker.js` 純自訂 5 模式日／月／年選擇器與起訖區間快選（`今日 / 近7天 / 近30天 / 近90天 / 本季`）。
  * 「**`已實 / 含預約 / 僅預約`** ＋ 最左固定 **`全部`（折算為預設幣別）**與橫滑幣別列 ＋ 匯率設定」透過單一共用 DOM 整合為預設收合之薄條（總覽位於日期列下方 `#lstatsOvScopeBar` 摘要顯示如 `已實 · 全部(≈NTD) · 匯率 MM/DD`；自訂分析併入篩選卡內子折疊區塊）。
  * 透過同源代理端點 `GET /api/fx` 取得最新參考匯率（12 小時本機快取）與歷史區間參考匯率（最多快取 40 筆日期），並提供手動覆蓋匯率設定視窗（存於 `localStorage` 的 `ptw_fx_overrides_v1`），離線無快取時退回內建參考匯率確保報表可用。
* **總覽分頁（SW `v95`–`v97` 視覺精修）**：
  * **一體式極簡數據帶 KPI**：總支出／總收入／淨結餘（KPI 數值與 `title` 皆不加 `≈`；手機版萬以下四捨五入至整數、萬以上四捨五入至小數 1 位 `X.Y萬` 並保留 1 碼簡短幣別符號如 `\$5.3萬`、`¥1.3萬`，完整金額附於 `title`；桌機維持精確全額）與預約提醒條。
  * 分類甜甜圈圖（手機採底線主頁籤＋卡頭單行 `[支出 | 收入]` 微膠囊＋`☑ 未分類`＋`[大分類 | 細項]`，下鑽後以無框 `← 全部大類` 返回）、`#標籤` 甜甜圈圖（Top 6＋其他，中心採去重合計並附複數重複註腳）、趨勢折線圖，以及**點擊分類／標籤／趨勢項目就地展開收支明細**。
* **自訂分析分頁（比照任務自訂分析邏輯，SW `v90`–`v92`）**：
  * 尚未選擇任何篩選條件時顯示空白提示（不誤顯示總覽資料）。
  * 即使設定開啟「統計與報表僅顯示支出」，自訂分析仍放寬於分類正上方提供滿版三等分 **`[全部 | 支出 | 收入]`** 切換列（預設支出），以利臨時分析收入或收支結餘。
  * 常用條件（Preset）與狀態／幣別／匯率皆併入篩選卡獨立子折疊（桌機左右 2 欄並排），支援含細項大類預設收合與摘要顯示、`#標籤` `OR | AND | 組合` 群組對比（免 `#` 前綴即時搜尋、已選標籤統一霧藍主題色）、雙圓餅對比、`合計 | 多線` 趨勢折線圖與收支明細展開。
* **獨立設定與快速眼睛遮罩連動**：
  * 開啟 **`統計與報表僅顯示支出`** 時，帳本清單頂部摘要條、記帳總覽報表 KPI 與手機帳務概覽卡同步隱藏／不顯示總收入與淨結餘資料。
  * 關閉 **`報表顯示金額`**（或點擊報表／手機概覽卡無外框眼睛鈕雙向切換）時，手機帳務概覽卡、報表 KPI、預約提醒條、圓餅中心與圖例（僅保留名稱＋`%`）、趨勢 Y 軸／Tooltip 與展開明細面板全數遮罩／隱藏金額；清單頁頂部摘要條不受影響。

---

## 5. Phase 3 雲端同步與 50 人模式 A 資安架構（Cloudflare Workers + D1）

### 5.1 規模與額度定位
* 服務對象：**50 人以內群組（模式 A：各自獨立帳號與資料空間，互不干擾）**。
* 費用目標：**\$0**（Cloudflare Pages + Workers + D1 免費層，不綁信用卡）。

### 5.2 D1 資料表與索引設計（`schema.sql` 與 `migrations/`）
* `users`：`id TEXT PRIMARY KEY`, `email TEXT UNIQUE`, `password_hash TEXT`, `role TEXT`（首位註冊者自動為 `'admin'`，其餘為 `'user'`）, `is_active INTEGER`, `token_version INTEGER NOT NULL DEFAULT 1`（變更或重設密碼時遞增，即時撤銷舊 JWT）, **`ledger_sync_enabled INTEGER NOT NULL DEFAULT 0`**（Phase 6.1 記帳同步白名單開關）, `created_at TEXT`
* `categories` / `tasks` / `sessions` / **`ledger_categories` / `ledger_entries`**：皆包含 `user_id TEXT NOT NULL`、`sync_id TEXT NOT NULL`、`updated_at TEXT NOT NULL`、`deleted_at TEXT NULL`、`server_updated_at TEXT NOT NULL`，主鍵 `(user_id, sync_id)`。
* **強制建立複合索引**：各同步表皆建立 `(user_id, server_updated_at)` 複合索引，確保增量拉取避免跨裝置時鐘誤差且只讀取異動列數，大幅節省 D1 免費額度。
* **認證與帳號管理端點**：
  * `POST /api/auth/register`：Fail-Closed（未設 `INVITE_CODE` 與 `ALLOWED_EMAILS` 時關閉註冊）、支援邀請碼（Constant-time 比對＋錯誤時 800～2,000ms 隨機延遲）／Email 白名單／`MAX_USERS`（預設 50）。
  * `POST /api/auth/login`（帳密錯誤時 800～2,000ms 隨機延遲）、`GET /api/auth/me`
  * `POST /api/auth/change-password`：驗證 JWT 與舊密碼後更新密碼、遞增 `token_version`（使舊裝置 JWT 失效）並換發新 JWT。
  * `POST /api/auth/admin-reset-password`：嚴格即時驗證 D1 `role = 'admin'`，供管理員協助忘記密碼之成員設定臨時密碼並遞增 `token_version`。
  * `GET / POST /api/auth/admin-ledger-whitelist`：嚴格即時驗證 `role = 'admin'`，管理記帳雲端同步白名單（管理員帳號預設永遠啟用且不可移除；一般帳號預設僅同步任務／分類／專注資料，加入白名單後於下次同步自動補推本機既有記帳資料至雲端）。
  * `GET /api/fx`：同源最新／歷史參考匯率代理端點（支援 `?date=YYYY-MM-DD` 歷史日期查詢並附快取控制），符合嚴格 CSP `connect-src 'self'` 規範（Phase 6.2 新增）。

### 5.3 同步協議（Incremental LWW）
* `POST /api/sync`（單次請求合併 push + pull，減少請求次數）：
  * Request：`{ lastSyncAt, changes: { categories: [...], tasks: [...], sessions: [...], ledgerCategories?: [...], ledgerEntries?: [...] } }`
  * Server 端：依 JWT 解析 `user_id` 與白名單權限 → 驗證欄位與單次 Payload 上限（≤ 512 KB）→ 以 `updatedAt` 較新者勝出（Last-Write-Wins）寫入 D1（非白名單使用者之 `ledgerCategories`/`ledgerEntries` 完全跳過不讀寫 D1）→ 回傳 `serverTime`、`ledgerSyncAllowed` 與遠端增量異動。
* 觸發時機：App 開啟／切回前景時拉取；本地有異動後延遲 **3 秒 debounce** 批次推送；禁止高頻輪詢。
* **同步 Schema 版本自動補拉（`syncSchemaVersion = 2`）**：當已登入之舊版客戶端升級至新增同步欄位（如 Phase 7.1 `tasks.parentSyncId`）版本時，首次同步偵測到本機 `syncSchemaVersion < 2`，會自動執行一次 **Pull-only 全量補拉**（保留 `lastLocalSyncAt` 不重推本機未異動舊資料），依 LWW (`>=`) 補齊雲端新欄位後寫入 `syncSchemaVersion = 2`，後續維持輕量增量同步。

### 5.4 資安防護清單
1. **一人一憑證**：嚴禁共用單一密鑰；採獨立帳號密碼（PBKDF2/Argon2 雜湊）或 Google/GitHub OAuth＋白名單，核發短期 JWT。
2. **強制 Row-level 隔離**：所有 SQL 強制帶入 `WHERE user_id = ?`（取自驗證後的 JWT，絕不信任前端傳入的 `user_id`）。
3. **參數化查詢**：全面使用 D1 `.bind(...)`，杜絕 SQL Injection。
4. **防 XSS 與嚴格 CSP**：所有使用者文字一律經 `escapeHtml()` 或 `textContent` 渲染，並於 `_headers` 設定嚴格 CSP（`script-src 'self'`、`worker-src 'self'`、`connect-src 'self'`、`object-src 'none'`、`frame-ancestors 'none'`）；所有 `/api/*` 回應強制帶 `Cache-Control: no-store`、`Pragma: no-cache` 與 `X-Content-Type-Options: nosniff`。
5. **防暴力破解與憑證撤銷**：註冊邀請碼錯誤與登入帳密錯誤均加入 800～2,000ms 隨機延遲；密碼變更／重設時透過 `users.token_version` 即時撤銷舊 JWT。
6. **本機自動防呆備份**：同步前自動保留最近 **3 份**（超出 3 份自動清除）安全快照，並於同步視窗提供清單下載與一鍵還原（自動刷新時間戳覆寫雲端誤刪紀錄）。
