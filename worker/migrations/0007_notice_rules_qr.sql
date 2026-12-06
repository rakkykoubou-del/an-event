-- お知らせ表示ルール／QR 印刷用設定

PRAGMA foreign_keys = ON;

INSERT OR IGNORE INTO config (key, value) VALUES
  ('reminder_lookback_days', '14'),
  ('app_public_base_url', ''),
  ('new_badge_days', '7');

-- 既存キーの再確認（0001 で投入済みなら無視）
INSERT OR IGNORE INTO config (key, value) VALUES
  ('notice_weeks', '4'),
  ('display_months_before', '3'),
  ('input_months_before', '15');
