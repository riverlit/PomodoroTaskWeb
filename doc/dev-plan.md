# PomodoroTaskWeb — 分階段開發與驗證計畫（進度更新）

本計畫記錄 **PomodoroTaskWeb** 從本機開發、PWA 離線化、Cloudflare Workers + D1 雲端同步上線，到後續手機版 UI 精修與桌面版自動同步的完整進度。

---

## 目前完成狀態總覽

| 階段 | 內容 | 狀態 |
| :--- | :--- | :--- |
| **Phase 0** | 專案骨架、PWA Manifest / Service Worker / 圖示、本機啟動腳本 | ✅ **已完成** |
| **Phase 1** | IndexedDB 資料層、防漂移番茄鐘、音效、手機輔助、桌面版 JSON/CSV 互通、初版 RWD | ✅ **已完成並驗收** |
| **Phase 2** | Cloudflare Workers + Static Assets 部署上線、CSP 安全標頭、`.gitignore` | ✅ **已完成上線** |
| **Phase 3** | Cloudflare D1 多用戶增量雙向同步、邀請碼／Email 白名單註冊、變更密碼、管理員重設密碼 | ✅ **已完成上線** |
| **Phase 3.5** | **手機版畫面版型精修**（iPhone 16 實機驗收：底部 3 分頁、極簡 2 列頂部、大字體、5 種內建提示音） | ✅ **已完成並上線** |
| **Phase 4** | 桌面版 `PomodoroTaskClock v1.2.0` 雲端同步整合（選用） | 📋 待規劃 |

---

## 已完成項目摘要（Phase 0–3）

* **本機與 PWA 核心**：
  * `web/js/storage-idb.js`：離線優先 IndexedDB（`pomodoro_task_web`），完整移植桌面版 `v1.1.0` 業務邏輯（5 種區間查詢與統計、換日時間、編號欄位、7 種 Routine、補記耗時、同日拖曳排序），並內建 `syncId` / `updatedAt` / `deletedAt` 與同步前 7 份安全快照。
  * Web 版匯出檔名：`pomodoro-backup-web_YYYYMMDD.json`、`pomodoro-tasks-web_YYYYMMDD.csv`（UTF-8 BOM），與桌面版 `v1.1.0` 雙向相容。
  * `web/js/timer-engine.js`、`sound.js`、`mobile-bridge.js`：`endAtMs` 防漂移與離線結算、Web Audio 合成音＋本機自訂音檔、iOS 捷徑連動、Wake Lock、通知與震動。
* **Cloudflare Workers + Static Assets + D1 上線**：
  * 統一入口 `src/worker.js` + `wrangler.toml`（靜態檔由 `[assets]` 直接提供不計入 Worker 次數，`/api/*` 走 Worker）。
  * 資料庫 `pomodoro-task-web-db` 已建立並套用 `schema.sql`（`users`、`categories`、`tasks`、`sessions` 與複合索引），已綁定 `DB`。
  * 認證與同步 API：`/api/auth/register`、`/api/auth/login`、`/api/auth/me`、`/api/auth/change-password`、`/api/auth/admin-reset-password`、`/api/sync`。
  * 部署模式已改為手動（Disconnect Git），日後發版於本機執行 `npx wrangler deploy`（PowerShell 用 `npx.cmd wrangler deploy`）。

---

## Phase 3.5：手機版畫面版型調整（已完成並上線）

針對 iPhone 16 標準版（393×852）與行動裝置實機操作體驗完成全面重構（`<= 900px` 專屬，桌面寬螢幕不受影響）：
* **原生 App 風格底部 3 分頁導覽**：採用 2D 簡約線條 SVG 圖示與橫排大字（`任務` ／ `篩選` ／ `番茄鐘`）。任務頁未計時時完全隱藏番茄鐘，計時中於頂部顯示迷你倒數列；番茄鐘頁全畫面置中大字倒數並集中同步／設定／匯出入工具。
* **極簡 2 列固定頂部**：固定「每日／每週／每月／每年／全部」與純日期導覽列（點擊日期膠囊直接觸發 iOS 原生月曆，每週模式自動精簡為 `yy-mm-dd ~ yy-mm-dd`）；搜尋、狀態、橫向滑動分類列（含右側固定「🏷 管理」按鈕）與整組換行之區間統計皆收合於「篩選」頁籤。
* **浮動新增鈕（FAB）與詳情頁精修**：右下角「＋」直接開啟完整任務詳情 Bottom Sheet（新增模式）；排定時間＋重複週期、預估番茄＋單顆時長改為 2 欄並列；專注紀錄取消獨立捲動、隨全頁滑動；Toast 改為上下排列避免擠壓文字。
* **全站大字體與防縮放**：基礎字級提升至 `16px`、任務標題 `17px`、所有輸入框 `17px` 避免 iOS Safari 自動放大。
* **音效與離線快取強化**：`sound.js` 內建 5 種 Web Audio 柔和合成音（柔和風鈴／清脆雙鈴／木琴三連音／溫暖頌缽／簡潔雙嗶聲）並修正音檔選取器 `accept` 屬性；`sw.js`（`v11`）改為 Network-First 搭配離線快取備援，避免發版後 HTML/CSS/JS 快取不同步。

---

## Phase 4：桌面版 `PomodoroTaskClock v1.2.0` 雲端同步整合（選用）

1. `PomodoroTaskClock` 之 `db.rs` 平滑遷移補上 `sync_id`、`updated_at`、`deleted_at`。
2. 串接同一套 Cloudflare Workers API（`/api/auth/login`、`/api/sync`），實現桌面 `.exe` 與手機網頁全自動即時同步。
3. 同步前保留最近 7 天本機備份快照，未登入者維持 100% 單機運作。

---

## 下次開新對話時的建議起始指令

> 「請先閱讀 `D:\seika\AI\Projects\PomodoroTaskWeb\doc\spec.md` 與 `dev-plan.md`，目前 Phase 0–3.5（含 Cloudflare Workers + D1 與手機版版型精修）均已完成上線，接著要進行 **Phase 4：桌面版 PomodoroTaskClock v1.2.0 雲端同步整合**（或針對特定功能進行擴充）。」
