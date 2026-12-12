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
| **Phase 4** | 桌面版 `PomodoroTaskClock v2.0.0` 雲端同步整合（Cloudflare Workers + D1 雙向增量 LWW 互通） | ✅ **已完成並上線** |
| **Phase 4.5** | **跨平台體驗精修與同步去重強化**（SW `v23`：篩選底部抽屜、長按拖曳、左滑切日、防誤刪確認、裝置感應設定） | ✅ **已完成並上線** |
| **Phase 5 (`v2.1.0`)** | **統計圖表功能**（純原生 SVG 任務分類圓餅圖、任務數／專注時間折線圖、手機版番茄鐘頁空白區統計區塊） | 📋 待開發 |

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

## Phase 4 & 4.5：桌面版 v2.0.0 雲端同步整合與體驗精修（已完成並上線）

* **桌面版 `v2.0.0` 雙向增量同步**：對接既有 `/api/auth/*` 與 `/api/sync`，首次同步採 Pull-only 去重認領遠端 `syncId` 與分類別名保護，杜絕跨裝置重複分類與任務脫鉤；本機自動保留 7 份安全快照。
* **防誤操作與操作效率**：
  * 取消已完成任務勾選時跳出「是否清除完成紀錄？」確認視窗（確認後提示「已清除完成紀錄」2 秒）；任務詳情顯示完成時間 `(yyyy-MM-dd HH:mm)`。
  * 備註旁新增 `[複製]` 與 `[清空]`（附二次確認）；儲存變更 Toast 改為 5 秒並提供「復原另存」開啟草稿預覽。
  * 番茄達標自動完成後，休息階段仍正確歸屬於原任務，待返回專注階段再切換至下一項未完成任務。
  * `每週 / 每月 / 每年` 中已完成之待安排任務改移至清單底部「已完成（未指定日期）」，不再釘選於上方。
* **行動端與視覺精修（SW `ptw-app-shell-v23`）**：
  * 雲端同步視窗改為極簡無框 2D SVG 風格；全站關閉按鈕統一為圓形無框 2D `X` 圖示；寬螢幕詳情抽屜採響應式寬度 `clamp(360px, 34vw, 500px)`。
  * 任務清單支援**長按任意位置上下拖曳排序**（移除 `⋮⋮` 把手）與**直接左右滑動切換日期**；手機版詳情頁支援往下滑關閉。
  * 手機版篩選改為**底部滑出抽屜（Bottom Sheet）**，搭配單行橫滑「已套用篩選標籤列」與常駐精簡統計列；設定頁依裝置（桌機／iOS／Android）自動隱藏不適用區塊並採 2D 手機圖示。

---

## Phase 5（`v2.1.0` / 桌面辦公室版 `v1.4.0-redmine`）：統計圖表規劃（待開發）

1. 純原生 SVG 輕量圖表（零外部套件、開啟時即時聚合計算、離線可用）：
   * **任務分類甜甜圈圓餅圖**（可切換依任務數／依專注時間）。
   * **趨勢折線圖**（可切換完成任務數／專注時間，依每週／每月／每年自動調整 X 軸粒度）。
2. **手機版專屬規劃**：於「番茄鐘」頁籤中，計時區與設定區中間的空白區塊設計為統計區塊；桌機 Web 與桌面版則提供統計按鈕／彈窗入口。

---

## 下次開新對話時的建議起始指令

> 「請先閱讀 `D:\seika\AI\Projects\PomodoroTaskWeb\doc\spec.md` 與 `dev-plan.md`，目前 Phase 0–4.5（含 Web SW `v23`、桌面個人雲端同步版 `v2.0.0`、辦公室離線版 `v1.3.0-redmine`）均已完成上線，接著要開新分支進行 **`v2.1.0`（及 `v1.4.0-redmine`）統計圖表功能** 開發，請先討論確認設計細節後再執行。」
