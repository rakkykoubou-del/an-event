-- そしじ庵イベント告知アプリ — 初期スキーマ（foundation）
-- 空テーブル＋最小制約。認証・本番LINE・Cron削除は後続フェーズ。

PRAGMA foreign_keys = ON;

-- 参加者／ロール保持者
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member'
    CHECK (role IN ('member', 'editor', 'admin', 'maker')),
  last_active_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_members_name ON members(name);
CREATE INDEX IF NOT EXISTS idx_members_last_active ON members(last_active_at);
CREATE INDEX IF NOT EXISTS idx_members_role ON members(role);

-- 管理者枠（最大3名・制作代行は別扱い）を明示するための補助表
-- members.role='admin' と併用。枠の入れ替え用。
CREATE TABLE IF NOT EXISTS admin_slots (
  slot INTEGER PRIMARY KEY CHECK (slot BETWEEN 1 AND 3),
  member_id TEXT UNIQUE REFERENCES members(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO admin_slots (slot) VALUES (1), (2), (3);

-- イベント告知
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,              -- 補足位置のイベント名など
  instructor TEXT,            -- 講師名（空なら非表示）
  host_name TEXT,
  fee_yen INTEGER,            -- 参加費（円）。表示時に「円」を付ける
  bring TEXT,                 -- 持ち物（改行可）
  emoji TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending', 'published', 'returned', 'canceled')),
  posted_at TEXT,             -- 公開（お知らせ）日時
  event_date TEXT,            -- 開催日 YYYY-MM-DD
  event_time TEXT,
  deadline TEXT,              -- 申込締切 YYYY-MM-DD
  capacity INTEGER,           -- NULL = 制限なし
  return_note TEXT,
  cancel_note TEXT,
  created_by TEXT REFERENCES members(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_events_status_date ON events(status, event_date);
CREATE INDEX IF NOT EXISTS idx_events_posted ON events(posted_at);

-- 出席（参加登録は管理者代行が主経路）
CREATE TABLE IF NOT EXISTS attendance (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'going'
    CHECK (status IN ('going', 'canceled', 'late_cancel')),
  registered_by TEXT REFERENCES members(id) ON DELETE SET NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (event_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_attendance_member ON attendance(member_id);

-- 記録メモ（管理者APIのみ。本文は JSON テキスト可）
CREATE TABLE IF NOT EXISTS memos (
  member_id TEXT PRIMARY KEY NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  updated_by TEXT REFERENCES members(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- アプリ設定（line_group_id 等。秘密トークンは Workers Secrets）
CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO config (key, value) VALUES
  ('line_group_id', ''),
  ('app_name', 'そしじ庵 イベント'),
  ('purge_inactive_months', '14'),
  ('notice_weeks', '4'),
  ('display_months_before', '3'),
  ('input_months_before', '15');
