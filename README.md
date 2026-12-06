# そしじ庵 イベント告知アプリ

iPhone向けのイベント告知・参加確認 Web アプリです。  
制作側アカウントで構築し、完成後に庵側へ移管する前提です。

## 構成

| 層 | 置き場 | 役割 |
|---|---|---|
| 静的 UI | `web/` | GitHub Pages（タブ・下段バーの画面骨格） |
| API / Cron | `worker/` | Cloudflare Workers + D1 |
| UI 見本（参照専用） | `samples/an_event_offline.html` | オフライン IndexedDB 見本。本番では使わない |

確定方針の要約:

- ホーム画面追加は使わない（QR / Safariブックマーク / LINE内リンク）
- 閲覧は LINE 不要。参加登録は管理者代行
- 告知承認時にグループ LINE へ公式から 1 通
- 秘密情報は **Workers Secrets のみ**（静的フロントに埋め込まない）

## リポジトリ構成

```
web/                 # GitHub Pages にデプロイする静的フロント
  index.html
  join.html          # 初加入（名前自己入力）
  qr.html            # 受付／一覧 QR 印刷
  css/app.css / qr-print.css
  js/api.js / app.js / join.js / qr.js
  js/vendor/qrcode.js
worker/
  wrangler.toml
  src/index.js       # API + Cron 削除
  migrations/        # D1 スキーマ
samples/             # 見本 HTML（参照専用）
```

## ローカルでの試し方

### 1. 画面だけ（API モック）

`web/` を静的サーバで開きます。`meta api-base` が空のため、ヘルスチェックはモック応答になります。

```bash
cd web
python3 -m http.server 8788 --bind 127.0.0.1
# ブラウザで http://127.0.0.1:8788/
```

確認ポイント:

- タブ「今月 / お知らせ / 集計 / 募集 / 立場」が切り替わる
- 未ログインで閲覧できる（立場＝閲覧）
- `http://127.0.0.1:8788/join.html` で名前自己入力→大見出し「ご参加ありがとうございます。」＋注意文
- `http://127.0.0.1:8788/qr.html` で一覧／初加入 QR の A4 印刷プレビュー
- 「立場」で `editor-demo` / `admin-demo` / `maker-demo` ログイン（モック）
- 集計で本人の参加／キャンセル（ログイン不要）と、管理者などの職員代行が見える
- 募集タブの記録メモ（履歴＋加入者削除）は管理者／制作代行
- お知らせは公開から4週間、一般表示は開催3か月前から、入力は1年3か月前から
- 集計に参加者削除ボタンがないこと
- 下段の「戻る」「閉じる」、文字サイズ切替

### 2. Workers + D1（疎通・認証）

Cloudflare アカウントと [Wrangler](https://developers.cloudflare.com/workers/wrangler/) が必要です。

```bash
cd worker
npm install
cp .dev.vars.example .dev.vars   # ローカル用パスフレーズ
npx wrangler login               # リモート操作時

# D1 作成（初回のみ）— 出力の database_id を wrangler.toml に貼る
npx wrangler d1 create an-event

# ローカル D1 にマイグレーション適用
npm run db:local

# ローカル Workers
npm run dev
# → 通常 http://127.0.0.1:8787/api/health
```

認証の試し方:

```bash
# 管理者ログイン
curl -sS -X POST http://127.0.0.1:8787/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"name":"管理者A","role":"admin","passcode":"admin-demo"}'

# 返った token でメモ（管理者以外は 403）
curl -sS http://127.0.0.1:8787/api/memos -H "authorization: Bearer <token>"

# 初加入（公開）
curl -sS -X POST http://127.0.0.1:8787/api/join \
  -H 'content-type: application/json' -d '{"name":"花子"}'

# 未利用削除ドライラン（months を小さくして試験可）
curl -sS -X POST http://127.0.0.1:8787/api/admin/purge-inactive \
  -H "authorization: Bearer <token>" -H 'content-type: application/json' \
  -d '{"months":0.001}'
# 本削除は {"months":0.001,"execute":true}
```

フロントからつなぐ場合は `web/index.html` / `web/join.html` の:

```html
<meta name="api-base" content="http://127.0.0.1:8787">
```

を設定します（CORS は `wrangler.toml` の `CORS_ORIGINS`）。

### ロール早見

| ロール | 入り方 | できること |
|---|---|---|
| 閲覧 | なし | 告知閲覧 |
| 入力者 | `EDITOR_PASSCODE` | 告知下書き／編集。キャンセル代行可。公開・メモ・加入削除は不可 |
| 管理者 | `ADMIN_PASSCODE`＋名前（最大3枠・仮名A/B/C） | 公開承認・メモ・加入削除・参加／キャンセル代行・枠差し替え |
| 制作代行 | `MAKER_PASSCODE` | 管理者相当。移管後に無効化可 |

確定方針: [`docs/provisional-decisions.md`](docs/provisional-decisions.md) ／ `GET /api/policy`  
制作代行手順: [`docs/maker-ops.md`](docs/maker-ops.md)

## GitHub Pages デプロイ

1. リポジトリ **Settings → Pages**
2. Source を **GitHub Actions** にする
3. `main` に `web/` の変更をマージすると、`.github/workflows/pages.yml` が `web/` を公開する
4. URL 例: `https://rakkykoubou-del.github.io/an-event/`

初回は Actions の実行許可が必要な場合があります。  
本番 API を接続するときは、Pages 上の `index.html` の `api-base`（またはビルド時置換）に Workers の URL を入れ、Workers の `CORS_ORIGINS` に Pages オリジンを追加します。

## Cloudflare Workers / D1 デプロイ

```bash
cd worker
# wrangler.toml の database_id を本番 D1 のものに更新済みであること
npm run db:remote
npm run deploy
```

### シークレット（値はリポジトリに書かない）

```bash
npx wrangler secret put SESSION_SECRET
npx wrangler secret put ADMIN_PASSCODE
npx wrangler secret put EDITOR_PASSCODE
npx wrangler secret put MAKER_PASSCODE
npx wrangler secret put LINE_CHANNEL_ACCESS_TOKEN
# Instagram 自動投稿（後続。準自動のみなら不要）
npx wrangler secret put IG_ACCESS_TOKEN
```

`wrangler.toml` の `[vars]` にトークンを書かないでください。

### Cron

`0 15 * * *`（UTC ≒ JST 翌0:00）で `purgeInactiveMembers` が動きます。  
`role=member` かつ `COALESCE(memos.updated_at, members.created_at)` が **14か月**超の人を少量バッチ削除（メモ・出席も）。職員ロールは対象外。閾値は `config.purge_inactive_months` / 手動 API の `months` で試験可能。

## 将来の Instagram 自動／準自動投稿の拡張方針

見本 HTML は **準自動（A案）**: アプリが告知／報告の文と画像を用意し、人が Instagram アプリで投稿する。本番でもまずこれを踏襲し、後から自動投稿を差し込む。

| 段階 | 内容 | 今回 |
|---|---|---|
| 準自動 | 文面プレビュー＋コピー、投稿済み status 更新 | **フックあり**（募集タブのインスタ欄、`/api/instagram/preview`） |
| 設定 | `config` の `ig_*`（URL・ハッシュタグ・締め文・mode） | **枠あり** |
| イベント列 | `ig_notice_*` / `ig_report_*`（caption・hashtags・status・posted_at） | **スキーマあり** |
| ジョブ | `instagram_jobs`（draft／ready／posted／failed） | **テーブルのみ** |
| 自動投稿 | Instagram Graph API（`IG_ACCESS_TOKEN` Secrets） | **未接続**（スタブ） |

写真バイナリは D1 に直保存しない。自動投稿時はオブジェクトストレージ等の参照を `media_json` に載せる想定。

## いま実装済み / まだやらないこと

| 済み | 後続 |
|---|---|
| モノレポ骨格・README・Pages 手順 | LINE Messaging 本番接続 |
| D1 スキーマ＋ Instagram 拡張枠 | IG Graph 自動投稿 |
| 簡易認証・管理者3枠・制作代行無効化 | QR 印刷・移管実施 |
| 告知UI差分・承認／差し戻し・LINEスタブ＋ログ | お知らせ期間ルール本実装 |
| 初加入・記録メモ履歴・本人参加＋職員代行・14か月 Cron 削除 | |
| お知らせ4週間／表示3か月前／入力15か月前・職員リマインド | |
| 受付／一覧 QR 印刷（`qr.html`） | |

## 庵側で後から必要な手作業（この段階では不要なものが多い）

- Cloudflare アカウントの制作側作成と、完成後の移管了承（アカウント新規作成は制作側で可）
- LINE 公式・Messaging API・グループ招待は **まだ不要**（承認／通知フェーズで実施）
- 管理者 3 名の表示名は認証フェーズで共有

## ライセンス・移管

制作側 GitHub（`rakkykoubou-del/an-event`）で開発し、完成後に庵側オーナーへ移管します。
