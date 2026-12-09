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
| **Phase 3.5** | **手機版畫面版型精修**（依真機操作體驗優化排版、間距、觸控區塊） | ⏳ **下一步（開新對話處理）** |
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

## Phase 3.5：手機版畫面版型調整（下一階段）

### 目標
針對實際手機螢幕（iOS / Android）使用體驗，重新檢視並精修 `web/css/app.css`、`web/index.html`、`web/js/app.js` 之行動版排版：
* 頂部番茄鐘控制區、篩選列與快速新增區的高度與折行精簡（提升任務清單可視區域）。
* 分類膠囊、日期導覽、統計膠囊在小螢幕上的視覺層級與間距優化。
* 任務列、Bottom Sheet 詳情頁、排期日曆 Modal 與同步視窗的手機操作手感微調。

---

## Phase 4：桌面版 `PomodoroTaskClock v1.2.0` 雲端同步整合（選用）

1. `PomodoroTaskClock` 之 `db.rs` 平滑遷移補上 `sync_id`、`updated_at`、`deleted_at`。
2. 串接同一套 Cloudflare Workers API（`/api/auth/login`、`/api/sync`），實現桌面 `.exe` 與手機網頁全自動即時同步。
3. 同步前保留最近 7 天本機備份快照，未登入者維持 100% 單機運作。

---

## 下次開新對話時的建議起始指令

> 「請先閱讀 `D:\seika\AI\Projects\PomodoroTaskWeb\doc\spec.md` 與 `dev-plan.md`，目前 Phase 0–3 已完成並上線 Cloudflare Workers + D1，接著要進行 **Phase 3.5：手機版畫面版型調整**。以下是我希望調整的手機版畫面問題：……」
