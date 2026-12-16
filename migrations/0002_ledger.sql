-- Phase 6.1: Add independent Ledger tables to Cloudflare D1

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
