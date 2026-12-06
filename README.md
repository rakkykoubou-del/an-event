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
  css/app.css
  js/api.js          # API クライアント（未設定時はモック）
  js/app.js          # 画面骨格
worker/
  wrangler.toml
  src/index.js       # /api/health など
  migrations/        # D1 初期スキーマ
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

- タブ「今月 / お知らせ / 集計 / 募集」が切り替わる
- 下段の「戻る」「閉じる」が出る
- 文字サイズ切替が動く
- バナーに「ローカルモック」と出る

### 2. Workers + D1（疎通）

Cloudflare アカウントと [Wrangler](https://developers.cloudflare.com/workers/wrangler/) が必要です。

```bash
cd worker
npm install
npx wrangler login

# D1 作成（初回のみ）— 出力の database_id を wrangler.toml に貼る
npx wrangler d1 create an-event

# ローカル D1 にマイグレーション適用
npm run db:local

# ローカル Workers
npm run dev
# → 通常 http://127.0.0.1:8787/api/health
```

`GET /api/health` の JSON で `ok: true` と `d1.tables`（members, events, …）を確認します。

フロントからつなぐ場合は `web/index.html` の:

```html
<meta name="api-base" content="http://127.0.0.1:8787">
```

を設定します（CORS は `wrangler.toml` の `CORS_ORIGINS`）。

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
npx wrangler secret put LINE_CHANNEL_ACCESS_TOKEN
# Instagram 自動投稿（後続。準自動のみなら不要）
npx wrangler secret put IG_ACCESS_TOKEN
# 後続フェーズ用（未使用でも枠だけ用意可）
npx wrangler secret put ADMIN_PASSCODE
npx wrangler secret put MAKER_PASSCODE
```

`wrangler.toml` の `[vars]` にトークンを書かないでください。

### Cron

`0 15 * * *`（UTC）で scheduled ハンドラが動きます。foundation では **削除のフックのみ**（本実装は後続）。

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

| 済み（foundation） | 後続 |
|---|---|
| モノレポ骨格・README | 本格認証・ロール |
| D1 初期スキーマ＋ Instagram 拡張列／ジョブ表 | 告知 UI 差分・承認フロー |
| `GET /api/health`・イベント／Instagram スタブ | LINE Messaging 本番送信・Instagram Graph 本番 |
| 画面骨格（タブ＋下段バー＋IG文面コピー） | 記録メモ本番・自動削除 Cron 本体 |
| Pages / Workers 手順 | QR 印刷・移管手順の実施 |

## 庵側で後から必要な手作業（この段階では不要なものが多い）

- Cloudflare アカウントの制作側作成と、完成後の移管了承（アカウント新規作成は制作側で可）
- LINE 公式・Messaging API・グループ招待は **まだ不要**（承認／通知フェーズで実施）
- 管理者 3 名の表示名は認証フェーズで共有

## ライセンス・移管

制作側 GitHub（`rakkykoubou-del/an-event`）で開発し、完成後に庵側オーナーへ移管します。
