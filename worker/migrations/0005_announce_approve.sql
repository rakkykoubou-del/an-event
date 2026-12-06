-- 告知／承認／LINE 通知ログ（announce-approve-line）

PRAGMA foreign_keys = ON;

-- 告知本文（補足・説明）
ALTER TABLE events ADD COLUMN body TEXT;

-- NEW 表示日数（見本は7日。差し替え可）
INSERT OR IGNORE INTO config (key, value) VALUES
  ('new_badge_days', '7');

-- 承認時 LINE 送信ログ（スタブでも残す）
CREATE TABLE IF NOT EXISTS line_notify_log (
  id TEXT PRIMARY KEY NOT NULL,
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'approve_push',
  to_target TEXT,
  text TEXT NOT NULL,
  stub INTEGER NOT NULL DEFAULT 1,
  ok INTEGER NOT NULL DEFAULT 0,
  detail TEXT,
  created_by TEXT REFERENCES members(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_line_notify_event ON line_notify_log(event_id);
CREATE INDEX IF NOT EXISTS idx_line_notify_created ON line_notify_log(created_at);
