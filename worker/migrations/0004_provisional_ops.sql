-- ユーザー回答待ちの仮決め（差し替えやすい config キー）
-- 詳細は docs/provisional-decisions.md と Store 計画を参照。

PRAGMA foreign_keys = ON;

INSERT OR IGNORE INTO config (key, value) VALUES
  ('provisional_policy_version', '2026-12-06-v1'),
  -- 1) 管理者3名は制作側が仮登録し、設定画面で差し替え可
  ('admin_bootstrap_mode', 'maker_preregister'),
  -- 2) 入力者=下書き／編集。公開承認・メモ・加入削除は admin|maker
  ('editor_can_publish', '0'),
  ('editor_can_manage_memos', '0'),
  ('editor_can_delete_members', '0'),
  -- 3) 参加代行=名前選択＋参加／キャンセル（管理者操作）
  ('attendance_proxy_modes', 'going,canceled'),
  -- 4) 未利用判定の基準（ユーザー回答で差し替え）
  ('inactivity_basis', 'last_active_at'),
  ('inactivity_touch_on', 'login,attendance,app_open'),
  -- 5) IG は準自動（文面コピー＋写真欄）。API投稿はまだ
  ('ig_mode', 'semi'),
  ('ig_api_post_enabled', '0'),
  -- 6) LINE 公式未作成想定。接続設定枠のみ
  ('line_connected', '0'),
  ('line_channel_id', ''),
  ('line_official_account_name', '');

-- 制作側仮登録の管理者プレースホルダ（差し替え前提の仮名）
-- 既に枠が埋まっている場合は触らない
INSERT OR IGNORE INTO members (id, name, role, created_at, updated_at) VALUES
  ('admin-slot-1-placeholder', '（仮）管理者1', 'admin', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('admin-slot-2-placeholder', '（仮）管理者2', 'admin', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('admin-slot-3-placeholder', '（仮）管理者3', 'admin', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

UPDATE admin_slots SET member_id = 'admin-slot-1-placeholder', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE slot = 1 AND member_id IS NULL;
UPDATE admin_slots SET member_id = 'admin-slot-2-placeholder', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE slot = 2 AND member_id IS NULL;
UPDATE admin_slots SET member_id = 'admin-slot-3-placeholder', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE slot = 3 AND member_id IS NULL;
