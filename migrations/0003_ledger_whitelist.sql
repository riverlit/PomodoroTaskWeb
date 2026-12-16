-- Phase 6.1: Add ledger_sync_enabled whitelist column to users
ALTER TABLE users ADD COLUMN ledger_sync_enabled INTEGER NOT NULL DEFAULT 0;
