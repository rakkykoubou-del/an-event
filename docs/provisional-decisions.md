# 仮決め（ユーザー回答で差し替え）

最終更新: 2026-12-06（Asia/Tokyo）  
API: `GET /api/policy` ／ D1 `config.provisional_policy_version`

回答が来たら **この表と `config` キー** を直し、必要なら UI 文言だけ追従する。

| # | 仮決め | config / 実装フック | 差し替え時 |
|---|---|---|---|
| 1 | 管理者3名は制作側が仮登録。設定画面で差し替え可 | `admin_bootstrap_mode=maker_preregister`、プレースホルダ members、`/api/admin/slots/assign` | 実名リストを枠に割当 |
| 2 | 入力者=下書き／編集。公開承認・メモ・加入削除は管理者（＋制作代行） | `editor_can_publish=0` 等、`/api/events/approve` は admin\|maker のみ | フラグを `1` にすれば入力者権限を広げられる |
| 3 | 参加代行=名前選択＋参加／キャンセル | `attendance_proxy_modes=going,canceled`、集計UI | モード列挙を変更 |
| 4 | 未利用=`last_active_at`（login / attendance / app_open で更新）。14か月 Cron 実装済み。詳細は回答待ち | `inactivity_basis` / `inactivity_touch_on` / `purge_inactive_months` | touch 条件・閾値の確定後に config 差し替え |
| 5 | IG準自動=文面コピー＋写真欄流用。API投稿はまだ | `ig_mode=semi`、`ig_api_post_enabled=0` | API 投稿時だけ `1` と Secrets |
| 6 | LINE公式未作成想定。接続設定枠のみ・送信スタブ | `line_connected=0`、`/api/line/config` | 公式作成後に Secrets＋`line_connected=1` |

開発用パス（Secrets 未設定時）: `admin-demo` / `editor-demo` / `maker-demo`
