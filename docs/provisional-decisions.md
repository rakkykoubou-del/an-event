# 運用方針（ユーザー確定）

最終更新: 2026-12-06（Asia/Tokyo）  
状態: **確定**（仮決めから昇格）  
API: `GET /api/policy`（`confirmed: true`）／ D1 `config.provisional_policy_version=2026-12-06-confirmed-v1`

| # | 確定内容 | config / 実装 |
|---|---|---|
| 1 | 管理者3枠の仮登録表示名は **A・B・C**。設定で本番名に差し替え可 | `admin_bootstrap_mode=maker_preregister_abc`、プレースホルダ、`/api/admin/slots/assign` |
| 2 | 入力者=下書き／編集。**公開・メモ・加入削除は管理者｜制作代行** | `editor_can_*=0` |
| 3 | **参加**代行=管理者｜制作代行。**キャンセル**代行=入力者｜管理者｜制作代行 | `attendance_proxy_going_roles` / `attendance_proxy_cancel_roles` |
| 4 | 14か月未利用削除の基準は **記録メモ更新日**。メモ未作成なら **`members.created_at`** | `inactivity_basis=memo_updated_at` |
| 5 | IG告知写真=**既存写真欄OK**。報告写真は**別アップロード枠**。API投稿はまだなし | `ig_notice_reuses_event_photos=1`、`ig_report_separate_upload=1`、`ig_api_post_enabled=0` |
| 6 | LINE公式**未取得** → 接続枠のみ・**本番 push なし（スタブ継続）** | `line_connected=0` |

開発用パス（Secrets 未設定時）: `admin-demo` / `editor-demo` / `maker-demo`
