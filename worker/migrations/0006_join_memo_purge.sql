-- 加入／メモ／14か月未利用削除（join-memo-purge）

PRAGMA foreign_keys = ON;

INSERT OR IGNORE INTO config (key, value) VALUES
  ('purge_inactive_months', '14'),
  ('purge_batch_size', '20'),
  ('join_notice_years_label', '1年以上'),
  ('join_notice_detail', 'しばらくアプリをご利用にならない場合、参加の記録やメモは自動で消えることがあります（目安: 1年2か月未利用）。');

CREATE TABLE IF NOT EXISTS purge_log (
  id TEXT PRIMARY KEY NOT NULL,
  ran_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  months REAL NOT NULL,
  batch_size INTEGER NOT NULL,
  deleted_members INTEGER NOT NULL DEFAULT 0,
  deleted_memos INTEGER NOT NULL DEFAULT 0,
  deleted_attendance INTEGER NOT NULL DEFAULT 0,
  dry_run INTEGER NOT NULL DEFAULT 0,
  detail TEXT
);
