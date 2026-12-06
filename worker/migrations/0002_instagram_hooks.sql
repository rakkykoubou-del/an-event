-- Instagram 告知／開催報告の拡張ポイント（本番 API 接続は後続）
-- 見本HTMLの準自動（文面生成→コピー→人が投稿→済み印）をサーバ側でも表現できるようにする。

PRAGMA foreign_keys = ON;

-- events に Instagram 向けフィールドを追加
-- status 値はアプリ側で draft|ready|posted|failed を使用（ALTER の CHECK は D1 互換のため省略）
ALTER TABLE events ADD COLUMN place TEXT;
ALTER TABLE events ADD COLUMN ig_notice_caption TEXT;
ALTER TABLE events ADD COLUMN ig_notice_hashtags TEXT;
ALTER TABLE events ADD COLUMN ig_notice_status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE events ADD COLUMN ig_notice_posted_at TEXT;
ALTER TABLE events ADD COLUMN ig_notice_error TEXT;
ALTER TABLE events ADD COLUMN ig_report_caption TEXT;
ALTER TABLE events ADD COLUMN ig_report_hashtags TEXT;
ALTER TABLE events ADD COLUMN ig_report_status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE events ADD COLUMN ig_report_posted_at TEXT;
ALTER TABLE events ADD COLUMN ig_report_error TEXT;

CREATE INDEX IF NOT EXISTS idx_events_ig_notice_status ON events(ig_notice_status);
CREATE INDEX IF NOT EXISTS idx_events_ig_report_status ON events(ig_report_status);

-- 将来の投稿ジョブ（自動／準自動キュー）。foundation ではテーブルのみ。
CREATE TABLE IF NOT EXISTS instagram_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('notice', 'report')),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'ready', 'posted', 'failed')),
  caption TEXT,
  hashtags TEXT,
  media_json TEXT,          -- 将来: 画像参照の JSON（オブジェクトURL等）。D1にバイナリを直保存しない
  provider_post_id TEXT,    -- Instagram 側の投稿 ID（自動投稿時）
  error TEXT,
  created_by TEXT REFERENCES members(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  posted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_ig_jobs_status ON instagram_jobs(status, kind);
CREATE INDEX IF NOT EXISTS idx_ig_jobs_event ON instagram_jobs(event_id);

-- 接続・文面テンプレ枠（秘密トークンは Workers Secrets）
INSERT OR IGNORE INTO config (key, value) VALUES
  ('ig_account_url', ''),
  ('ig_default_hashtags', '#そしじ庵 #イベント'),
  ('ig_notice_closing', 'お申込みは、グループLINEのアプリからどうぞ。'),
  ('ig_enabled', '0'),
  ('ig_mode', 'semi');  -- semi=文面コピー準自動 / auto=Graph API 自動（未実装）
