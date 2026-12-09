# PomodoroTaskWeb — Cloudflare Pages + D1 部署指南

本專案採用 **Cloudflare Pages + Pages Functions + D1（SQLite）** 同網域整合架構，完全適用免費層（\$0、免綁信用卡），一次 `git push` 即可自動部署前端 PWA 與後端同步 API。

---

## 1. 推送程式碼到 GitHub

在 `D:\seika\AI\Projects\PomodoroTaskWeb` 開啟 PowerShell 執行（請把 `<你的GitHub帳號>` 換成您的帳號）：

```powershell
cd D:\seika\AI\Projects\PomodoroTaskWeb
git init
git branch -M main
git add .
git commit -m "feat: Phase 0-3 PWA + Cloudflare Pages Functions & D1 sync"
git remote add origin https://github.com/<你的GitHub帳號>/PomodoroTaskWeb.git
git push -u origin main
```

> ✅ 專案已內建 `.gitignore`，`.dev.vars`、`.env`、`*.db` 等敏感與暫存檔均不會被推上 GitHub。

---

## 2. 設定 Cloudflare Pages Build Settings（解決空 Repo 建置失敗）

前往 **Cloudflare Dashboard → Workers & Pages → PomodoroTaskWeb → Settings → Builds & deployments → Build configurations**：

* **Framework preset**：`None`
* **Build command**：`（留空）`
* **Build output directory**：`web`

儲存後點一次 **Retry deployment**，即可看到網站成功上線（例如 `https://pomodorotaskweb.pages.dev`）。

---

## 3. 建立並初始化 Cloudflare D1 資料庫

1. 前往 **Cloudflare Dashboard → Storage & Databases → D1 SQL Database → Create**。
2. 資料庫名稱填入：`pomodoro-task-web-db`（或自訂），點 **Create**。
3. 進入該 D1 資料庫 → 切到 **Console** 分頁。
4. 複製專案根目錄 [schema.sql](./schema.sql) 的全部內容，貼上並執行 **Execute**（會建立 `users`、`categories`、`tasks`、`sessions` 與複合索引）。

---

## 4. 在 Cloudflare Pages 綁定 D1 與環境變數

前往 **Workers & Pages → PomodoroTaskWeb → Settings**：

### A. 綁定 D1 資料庫（Bindings）
* 點 **Bindings → Add → D1 database**
* **Variable name**：`DB`（必須完全大寫 `DB`）
* **D1 database**：選擇剛才建立的 `pomodoro-task-web-db`
* Production（以及需要的話 Preview）皆綁定後儲存。

### B. 設定環境變數（Variables and Secrets）
點 **Variables and Secrets → Add**，新增以下變數（建議勾選 **Encrypt / Secret**）：

| 變數名稱 | 說明 | 範例 |
| :--- | :--- | :--- |
| `JWT_SECRET` | **必填**，簽署登入憑證的隨機密鑰（建議至少 32 字元亂數） | 可用 PowerShell 產生：`[Convert]::ToBase64String((1..32 \| % {Get-Random -Max 256}))` |
| `INVITE_CODE` | 邀請碼（設定後註冊時須輸入此邀請碼） | `MyFriends2026!` |
| `ALLOWED_EMAILS` | Email 白名單（選填，若設定則僅名單內 Email 可註冊，逗號或空白分隔） | `a@gmail.com,b@gmail.com` |
| `MAX_USERS` | 註冊人數上限（選填，預設 `50`） | `50` |

> 🔒 **安全預設（Fail-Closed）**：若 `INVITE_CODE` 與 `ALLOWED_EMAILS` 兩者皆未設定，後端會預設關閉新帳號註冊，避免誤開放給陌生人。

### C. 重新部署讓綁定生效
前往 **Deployments** 分頁，對最新一筆部署點右上角 `...` → **Retry deployment**。

---

## 5. 上線後建議檢查清單

1. **測試註冊與同步**：
   * 開啟 `https://你的網址.pages.dev`，點右上角 **「☁ 同步」→「註冊新帳號」**，輸入 Email、自訂密碼（≥ 8 碼）與邀請碼，完成註冊後即自動執行首次同步（第一位註冊者自動成為管理員）。
   * 若您原本在桌面版 `PomodoroTaskClock.exe` 有舊資料：先從桌面版匯出 JSON → 在網頁版點 **「📤 匯出入 → 合併匯入」** → 3 秒後會自動同步上 Cloudflare D1！
2. **開啟免費 WAF 限流（防暴力登入）**：
   * 若您有綁定自訂網域，可在 Cloudflare Dashboard → Security → WAF → Rate limiting rules 新增規則：針對 URI Path 開頭為 `/api/auth/` 限制每分鐘最多 10 次請求。
3. **手機安裝 PWA 與離線測試**：
   * iOS Safari「分享 → 加入主畫面」；Android Chrome「安裝應用程式」。
   * 開啟飛航模式測試離線操作，恢復連線後即自動背景同步。
