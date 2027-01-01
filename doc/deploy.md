# PomodoroTaskWeb — Cloudflare Workers + Static Assets + D1 部署與維運指南

本專案採用 **Cloudflare Workers + Static Assets + D1（SQLite）** 同網域整合架構，完全適用免費層（\$0、免綁信用卡）。靜態檔案（`web/`）直接由 Cloudflare 邊緣節點提供（不計入 Worker 請求額度），僅 `/api/*` 會呼叫 `src/worker.js`。

---

## 1. 手動部署（已斷開 Git 自動建置）

> ⚠️ **既有遠端 D1 資料庫增量遷移指令（若資料庫為早期版本建立，上線對應版本前需執行）**：
> * **`v2.1.0`（Phase 5.2 兩層分類階層）**：
>   ```powershell
>   npx.cmd wrangler d1 execute pomodoro-task-web-db --remote --file="./migrations/0001_add_parent_sync_id.sql"
>   ```
>   *(若該表尚未含 `parent_sync_id`，執行 `ALTER TABLE categories ADD COLUMN parent_sync_id TEXT NULL;`。)*
> * **Phase 6.1（獨立記帳本資料表 ＋ 白名單欄位）**：
>   ```powershell
>   npx.cmd wrangler d1 execute pomodoro-task-web-db --remote --file="./migrations/0002_ledger.sql"
>   npx.cmd wrangler d1 execute pomodoro-task-web-db --remote --file="./migrations/0003_ledger_whitelist.sql"
>   ```
> * **Phase 7.1（兩層親子任務 `tasks.parent_sync_id`）**：
>   ```powershell
>   npx.cmd wrangler d1 execute pomodoro-task-web-db --remote --file="./migrations/0004_task_parent.sql"
>   ```
> *(全新資料庫直接套用最新版 `schema.sql` 即可，無須重複執行上述遷移。)*

改完程式碼並測試確認後，在 `D:\seika\AI\Projects\PomodoroTaskWeb` 執行：

* **Git Bash**：
  ```bash
  npx wrangler deploy
  ```
* **PowerShell**：
  ```powershell
  npx.cmd wrangler deploy
  ```
*(首次在本機執行會開啟瀏覽器登入授權 Cloudflare 一次，之後每次約 5–10 秒完成上線。)*

---

## 2. Cloudflare 後台環境設定總覽

* **D1 資料庫**：`pomodoro-task-web-db`（已寫入 `wrangler.toml` 綁定變數 `DB`，初始化結構見 `schema.sql`）。
* **Variables and Secrets**（僅存於 Cloudflare 後台，**絕不寫進 `wrangler.toml` 或 Git**）：
  * `JWT_SECRET`（Secret）：32 字元以上隨機亂數，用於簽署 HS256 JWT。
  * `INVITE_CODE`（Secret，選填）：邀請碼；不想再開放新註冊時直接刪除此變數並 Deploy 即可（已註冊帳號不受影響）。
  * `ALLOWED_EMAILS`（Secret，選填）：Email 白名單（逗號／分號／空白分隔）。
  * `MAX_USERS`（Text，選填）：帳號人數上限（預設 `50`）。
  * > 🔒 若 `INVITE_CODE` 與 `ALLOWED_EMAILS` 皆未設定，後端預設自動關閉新帳號註冊（Fail-Closed）。

---

## 3. 帳號管理與忘記密碼處理

* **管理員身分**：第一位註冊的帳號自動為 `role = 'admin'`；日後若需手動調整，可於 D1 Console 執行：
  ```sql
  UPDATE users SET role = 'admin' WHERE email = 'your@email.com';
  ```
* **自助變更密碼**：登入後點「☁ 同步 → 🔑 變更密碼」。
* **朋友忘記密碼**：管理員登入後點「☁ 同步 → 🛠 管理員重設朋友密碼」，設定臨時密碼給朋友登入後再自行變更。
* **記帳雲端同步白名單**：管理員登入後點「☁ 同步 → 📒 記帳同步白名單」，可將指定成員 Email 加入或移出記帳同步白名單；未在白名單內的一般帳號仍可正常同步任務與專注紀錄，記帳資料僅安全保存於本機 IndexedDB。

---

## 4. 雲端 D1 資料庫備份

1. **D1 Time Travel（免費自動備份）**：內建過去 7 天任意時間點還原。
2. **整庫匯出 `.sql`**：
   ```bash
   npx wrangler d1 export pomodoro-task-web-db --remote --output=backup.sql
   ```
3. **個人 JSON 備份**：網頁版「📤 匯出入 → 匯出 JSON 備份」（`pomodoro-backup-web_YYYYMMDD.json`，與桌面版 `.exe` 雙向相容），且每次同步前本機自動保留最近 **3 份**安全快照（超出自動清除，可於同步視窗下載或一鍵還原）。
