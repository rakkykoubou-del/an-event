-- 認証・ロール（簡易パスフレーズ。LINE Login は必須にしない）

PRAGMA foreign_keys = ON;

-- 制作代行の有効／無効（移管後は 0 にする）
INSERT OR IGNORE INTO config (key, value) VALUES
  ('maker_enabled', '1'),
  ('session_ttl_hours', '168');

-- 参加メンバーの名前自己登録用（閲覧は未ログイン可。member は名簿）
-- members.role は既存: member | editor | admin | maker

-- 管理者枠の空スロット確認用インデックス（既存 admin_slots を利用）
