# PomodoroTaskWeb — 分階段開發與驗證計畫

本計畫規劃 **PomodoroTaskWeb** 從本機開發、Chrome 手機模式測試、與桌面版 `.exe` 資料互通，一路推進至 Cloudflare Pages 部署與 50 人免費雲端同步的完整執行步驟。

---

## 整體開發策略

* **先單機、再上雲、最後接桌面自動同步**：每一階段都產出「可實際使用與測試」的版本，降低開發風險。
* **桌面版 `PomodoroTaskClock v1.1.0` 在 Phase 1–3 維持零變動**，透過 100% 相容的 JSON 匯出／合併匯入即可與網頁版互通資料；待 Phase 4 再以選用升級（`v1.2.0`）補上桌面端自動雲端同步。

---

## Phase 0：專案初始化與前端基底建立（預估 0.5 天）

### 目標
建立專案骨架，讓純靜態網頁可在本機直接啟動。

### 工作項目
1. 建立 `web/` 目錄結構（`index.html`、`css/app.css`、`js/`、`icons/`、`manifest.webmanifest`、`sw.js`）。
2. 從 [PomodoroTaskClock/ui/](file:///D:/seika/AI/Projects/PomodoroTaskClock/ui) 複製 `pomodoro.html`、`pomodoro.css`、`pomodoro.js`、`sound.js` 作為初始參考基底。
3. 準備本機簡易啟動方式（如 Python `python -m http.server 8080` 或 `npx serve web`），確保支援 ES Modules 與 Service Worker 測試（`localhost` 瀏覽器自動視為安全來源）。

### 驗收標準
* 瀏覽器開啟 `http://localhost:8080` 可正常載入靜態頁面，無 404 資源錯誤。

---

## Phase 1：本機完整 PWA 離線版 ＋ Chrome 手機模式測試 ＋ 與 `.exe` 資料互通（預估 5–7 天）

### 目標
完成所有核心功能，在電腦上用 Chrome 開發者工具（手機模式）完成操作測試，並驗證與現有 `PomodoroTaskClock.exe` 的 JSON 備份雙向互通。

### 工作項目
1. **資料層抽象與 IndexedDB 實作（`js/storage-idb.js`）**
   * 實作 `categories`、`tasks`、`sessions`、`settings` 四個 Object Stores（含 `syncId`、`updatedAt`、`deletedAt`）。
   * 將原桌面版 `db.rs` 的核心查詢與業務邏輯移植至前端 JS：
     * 五種區間查詢（每日／每週／每月／每年／全部）與逾期折疊區
     * `📌 待安排提醒` 與區間統計（實際工時依 `endedAt` 歸屬）
     * Routine 7 種週期下一期自動生成與 `repeatGenerated` 防重複
     * 同日排序（`sortOrder`）、補記耗時（`manual`）、專注品質更新
2. **離線防漂移番茄鐘引擎（`js/timer-engine.js`）**
   * 改以 `endAtMs` 時間戳與 `localStorage` 持久化狀態，取代桌面版 Rust 背景執行緒。
   * 支援背景休眠／重開網頁自動結算番茄、自由專注建立「無設定任務」、達標自動打勾與切換下一項、已完成任務續做。
   * 整合 `sound.js`（Web Audio 柔和合成音＋音量／靜音控制）。
3. **手機端 RWD 與觸控體驗改造（`css/app.css` + `js/app.js`）**
   * 抽離 `window.__TAURI__` 呼叫，全面改接 `storage-idb.js` 與 `timer-engine.js`。
   * 加入 `<= 900px` 手機斷點：頂部精簡計時區、詳情頁改為全螢幕／Bottom Sheet、排期面板適配觸控、左側 `⋮⋮` 拖曳把手適配 Pointer Touch。
4. **手機計時輔助功能（`js/mobile-bridge.js`）**
   * **iOS 捷徑連動**：設定頁新增開關、捷徑名稱設定與 `shortcuts://run-shortcut` 觸發邏輯（並附上捷徑製作與安裝說明）。
   * **Android / 通用網頁輔助**：整合 Screen Wake Lock（計時保持恆亮）、Web Notification、震動提示，並預留自訂自動化 Deep Link URL 欄位（支援 MacroDroid 等工具）。
5. **PWA 離線化（`manifest.webmanifest` + `sw.js`）**
   * 實作 App Shell 快取策略，斷網狀態下仍可開啟網頁與操作全部功能。
6. **與桌面版 `.exe` 資料互通（JSON 匯出入 & CSV 匯出）**
   * 實作與 `PomodoroTaskClock v1.1.0` 完全相容的 JSON 匯出、合併匯入（去重）、覆蓋還原與 UTF-8 BOM CSV 匯出。

### 驗收標準（Phase 1 完成指標）
* [ ] 本機 `localhost` 啟動後，於 Chrome DevTools 切換 iPhone / Pixel 手機模式，所有頁面（5 區間檢視、新增、詳情、日曆排期、分類管理、設定、匯出入）版面無破版、按鈕好點擊。
* [ ] Chrome DevTools 勾選 `Offline` 離線模式重新整理頁面，仍可正常開啟、新增任務、啟動番茄鐘並於到期後正確結算。
* [ ] **雙向互通實測**：
  1. 從桌面版 `PomodoroTaskClock.exe` 匯出 `pomodoro-backup_*.json` → 匯入 `PomodoroTaskWeb`，分類、任務、備註、專注紀錄與統計數字完全一致。
  2. 在 `PomodoroTaskWeb` 新增任務並完成一顆番茄 → 匯出 JSON → 合併匯入回桌面版 `PomodoroTaskClock.exe`，資料無亂碼、無重複且正確顯示。

---

## Phase 2：部署至 Cloudflare Pages ＋ 真機實測（預估 1–2 天）

### 目標
免費上線 HTTPS 正式網址，並在真實手機（iOS / Android）驗證 PWA 安裝、離線計時與 iOS 捷徑鎖屏響鈴。

### 工作項目
1. 建立 GitHub Repository（或獨立分支）並串接 **Cloudflare Pages** 自動部署 `web/` 目錄（免綁信用卡、自動 HTTPS）。
2. 加入 `web/_headers` 設定嚴格 CSP 與安全標頭（防 XSS）。
3. 製作 iOS 捷徑範本（`PomodoroTimer`）並取得 iCloud 分享連結，填入網頁設定頁。
4. 真機實測清單：
   * iOS Safari「加入主畫面」→ 開啟飛航模式 → 啟動 1 分鐘測試番茄 → 觸發 iOS 捷徑 → 鎖屏確認靈動島倒數與準時響鈴 → 解鎖回 PWA 確認自動結算。
   * Android Chrome「安裝應用程式」→ 測試離線開啟、Wake Lock 常亮、震動與通知（及選用 MacroDroid 連動）。

### 驗收標準
* [ ] 透過免費 `*.pages.dev` 網址可在真機安裝為 PWA，飛航模式下可完整操作並於 iOS 鎖屏準時響鈴。

---

## Phase 3：Cloudflare Workers + D1 雲端同步後端（50 人模式 A）（預估 4–6 天）

### 目標
導入免費雲端增量雙向同步，支援最多 50 位成員各自獨立帳號在多台裝置間自動同步。

### 工作項目
1. 建立 `worker/` 專案，初始化 D1 SQLite 資料庫並套用 `schema.sql`（含 `(user_id, updated_at)` 複合索引）。
2. 實作認證模組 `auth.js`：
   * 採邀請制帳號（或 Google/GitHub OAuth＋50 人 Email 白名單）核發短期 JWT。
   * 嚴格禁止共用單一密鑰。
3. 實作增量同步端點 `POST /api/sync`（push + pull 合併、參數化 SQL、強制 `WHERE user_id = ?` 隔離、Payload 上限 512 KB、Last-Write-Wins）。
4. 在 Cloudflare 後台設定免費 WAF Rate Limiting（防暴力登入與異常流量）。
5. 前端實作 `js/sync-client.js`：
   * 設定頁新增「雲端同步登入／登出」、「立即同步」與上次同步時間顯示。
   * 異動後 3 秒 debounce 自動推送，開啟／切回前景自動拉取。

### 驗收標準
* [ ] 兩個獨立帳號互相無法讀取對方資料（防越權測試通過）。
* [ ] 同一帳號在手機 PWA 與電腦瀏覽器離線各新增／修改不同任務，連網後雙端自動收斂一致，且軟刪除正確同步。
* [ ] 模擬斷網與重新連線，不遺失任何專注紀錄。

---

## Phase 4：桌面版 `PomodoroTaskClock v1.2.0` 雲端同步整合（選用，預估 3–4 天）

### 目標
讓既有的 Windows `.exe` 桌面版也能直接連上 Phase 3 的 Cloudflare Workers API，免去手動匯出入 JSON。

### 工作項目（於 `PomodoroTaskClock` 專案進行）
1. `db.rs` 平滑資料庫遷移：三張表補上 `sync_id`、`updated_at`、`deleted_at`（不影響既有舊資料）。
2. `src-tauri/Cargo.toml` 加入輕量 HTTP 客戶端（如 `reqwest` 或 `ureq`），實作背景增量同步指令。
3. 同步前自動於 `%APPDATA%` 保留最近 7 天本機備份快照。
4. 設定視窗新增「雲端同步」頁籤（預設關閉，未登入者維持 100% 純離線單機運作）。

### 驗收標準
* [ ] 桌面 `.exe` 開始／完成任務後，數秒內手機 PWA 自動出現最新進度；反之亦然。
* [ ] 桌面 `.exe` 執行檔體積仍維持輕量，離線啟動速度無感下降。

---

## 開新對話時的建議起始指令

下次開啟新對話繼續開發時，可直接貼上：
> 「請先閱讀 `D:\seika\AI\Projects\PomodoroTaskWeb\doc\spec.md` 與 `dev-plan.md`，並參考 `D:\seika\AI\Projects\PomodoroTaskClock\ui\` 開始執行 **Phase 0 與 Phase 1**。」
