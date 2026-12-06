-- ユーザー確定方針の反映（2026-12-06）

PRAGMA foreign_keys = ON;

-- ポリシー版を確定表記へ
INSERT INTO config (key, value, updated_at) VALUES
  ('provisional_policy_version', '2026-12-06-confirmed-v1', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT(key) DO UPDATE SET
  value = excluded.value,
  updated_at = excluded.updated_at;

UPDATE config SET value = 'maker_preregister_abc', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE key = 'admin_bootstrap_mode';

UPDATE config SET value = '0', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE key IN ('editor_can_publish', 'editor_can_manage_memos', 'editor_can_delete_members');

UPDATE config SET value = 'going,canceled', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE key = 'attendance_proxy_modes';

INSERT INTO config (key, value, updated_at) VALUES
  ('attendance_proxy_going_roles', 'admin,maker', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('attendance_proxy_cancel_roles', 'editor,admin,maker', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;

-- 未利用削除: 記録メモ更新日（なければ members.created_at）
UPDATE config SET value = 'memo_updated_at', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE key = 'inactivity_basis';
UPDATE config SET value = 'memo_update', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE key = 'inactivity_touch_on';

-- IG: 告知は既存写真欄、報告は別枠。API投稿なし
UPDATE config SET value = 'semi', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE key = 'ig_mode';
UPDATE config SET value = '0', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE key = 'ig_api_post_enabled';
INSERT INTO config (key, value, updated_at) VALUES
  ('ig_notice_reuses_event_photos', '1', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ig_report_separate_upload', '1', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;

-- LINE 公式未取得 → スタブ
UPDATE config SET value = '0', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE key = 'line_connected';

-- 管理者仮登録表示名 A・B・C（プレースホルダのみ。同名がいればスキップ）
UPDATE members SET name = 'A', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE id = 'admin-slot-1-placeholder'
   AND NOT EXISTS (SELECT 1 FROM members x WHERE x.name = 'A' AND x.id != 'admin-slot-1-placeholder');
UPDATE members SET name = 'B', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE id = 'admin-slot-2-placeholder'
   AND NOT EXISTS (SELECT 1 FROM members x WHERE x.name = 'B' AND x.id != 'admin-slot-2-placeholder');
UPDATE members SET name = 'C', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE id = 'admin-slot-3-placeholder'
   AND NOT EXISTS (SELECT 1 FROM members x WHERE x.name = 'C' AND x.id != 'admin-slot-3-placeholder');

-- IG 写真参照（バイナリは持たない）。告知は既存 event 写真欄と併用可、報告は別 JSON
ALTER TABLE events ADD COLUMN ig_notice_media_json TEXT;
ALTER TABLE events ADD COLUMN ig_report_media_json TEXT;
ALTER TABLE events ADD COLUMN event_photos_json TEXT;
