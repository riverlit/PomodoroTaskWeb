-- PomodoroTaskWeb Phase 3: Cloudflare D1 (SQLite) Multi-User Schema
-- All queries enforce row-level isolation via `WHERE user_id = ?`.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  is_active INTEGER NOT NULL DEFAULT 1,
  token_version INTEGER NOT NULL DEFAULT 1,
  ledger_sync_enabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  user_id TEXT NOT NULL,
  sync_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#4a89dc',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  parent_sync_id TEXT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT NULL,
  server_updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, sync_id)
);

CREATE INDEX IF NOT EXISTS idx_categories_user_server_updated
  ON categories(user_id, server_updated_at);

CREATE TABLE IF NOT EXISTS tasks (
  user_id TEXT NOT NULL,
  sync_id TEXT NOT NULL,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  category_sync_id TEXT NULL,
  schedule_type TEXT NOT NULL DEFAULT 'day',
  scheduled_date TEXT NULL,
  estimated_pomodoros INTEGER NULL,
  completed_pomodoros INTEGER NOT NULL DEFAULT 0,
  is_completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  repeat_rule TEXT NOT NULL DEFAULT 'none',
  repeat_interval INTEGER NOT NULL DEFAULT 1,
  repeat_generated INTEGER NOT NULL DEFAULT 0,
  work_minutes INTEGER NULL,
  ref_code TEXT NULL,
  parent_sync_id TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT NULL,
  server_updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, sync_id)
);

CREATE INDEX IF NOT EXISTS idx_tasks_user_server_updated
  ON tasks(user_id, server_updated_at);

CREATE TABLE IF NOT EXISTS sessions (
  user_id TEXT NOT NULL,
  sync_id TEXT NOT NULL,
  task_sync_id TEXT NULL,
  task_title TEXT NULL,
  phase TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  focus_quality TEXT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT NULL,
  server_updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, sync_id)
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_server_updated
  ON sessions(user_id, server_updated_at);

-- Phase 6.1: Ledger (記帳本) Tables
CREATE TABLE IF NOT EXISTS ledger_categories (
  user_id TEXT NOT NULL,
  sync_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'expense',
  color TEXT NOT NULL DEFAULT '#4a89dc',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  parent_sync_id TEXT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT NULL,
  server_updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, sync_id)
);

CREATE INDEX IF NOT EXISTS idx_ledger_categories_user_server_updated
  ON ledger_categories(user_id, server_updated_at);

CREATE TABLE IF NOT EXISTS ledger_entries (
  user_id TEXT NOT NULL,
  sync_id TEXT NOT NULL,
  entry_type TEXT NOT NULL DEFAULT 'expense',
  status TEXT NOT NULL DEFAULT 'actual',
  amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'NTD',
  entry_date TEXT NOT NULL,
  category_sync_id TEXT NULL,
  ref_code TEXT NULL,
  notes TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  repeat_rule TEXT NOT NULL DEFAULT 'none',
  repeat_interval INTEGER NOT NULL DEFAULT 1,
  repeat_max_count INTEGER NULL,
  repeat_current_index INTEGER NULL,
  repeat_series_id TEXT NULL,
  repeat_generated INTEGER NOT NULL DEFAULT 0,
  remind_days_before INTEGER NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT NULL,
  server_updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, sync_id)
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_user_server_updated
  ON ledger_entries(user_id, server_updated_at);
