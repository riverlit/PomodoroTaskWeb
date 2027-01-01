-- Phase 7.1: Add two-level parent-child task support (tasks.parent_sync_id)
ALTER TABLE tasks ADD COLUMN parent_sync_id TEXT NULL;
