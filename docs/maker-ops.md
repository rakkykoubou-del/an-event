# 制作代行向け運用手順

対象: そしじ庵イベント告知アプリの制作担当（`maker`）  
更新: 2026-12-06（Asia/Tokyo）  
方針の正本: [`provisional-decisions.md`](./provisional-decisions.md)（確定）／ `GET /api/policy`

この文書は **ローカル〜ステージングでの操作訓練** と **本番接続前の確認** 用です。秘密（パス・トークン）はチャットやリポジトリに書かないでください。

---

## 1. ロール早見

| 立場 | デモ用パス（ローカル） | 主な操作 |
|---|---|---|
| 閲覧 | なし | 告知の閲覧のみ |
| 入力者 | `editor-demo` | 下書き／編集、**キャンセル**代行 |
| 管理者 | `admin-demo`（枠は仮名 A・B・C） | 公開承認、メモ、加入削除、参加／キャンセル代行、枠差し替え |
| 制作代行 | `maker-demo` | 管理者相当。移管後に無効化 |

確定ルールの要点:

- 公開・記録メモ・加入者削除 → 管理者｜制作代行のみ  
- 参加代行 → 管理者｜制作代行／キャンセル代行 → 入力者も可  
- 未利用14か月削除の基準 → **記録メモ更新日**（未作成なら `members.created_at`）  
- LINE 公式未取得 → **本番 push なし（スタブ）**  
- IG → 文面コピー準自動。告知写真は既存欄、報告写真は別枠。API投稿なし  

---

## 2. ローカル起動

### 2.1 画面だけ（API モック）

```bash
cd web
python3 -m http.server 8788 --bind 127.0.0.1
```

ブラウザ: <http://127.0.0.1:8788/>  
（`meta api-base` が空ならモックで動きます）

主な URL:

| 画面 | URL |
|---|---|
| 一覧 | `/index.html` |
| 初加入 | `/join.html` |
| QR印刷 | `/qr.html` |

### 2.2 Workers + D1（実API）

```bash
cd worker
npm install
cp .dev.vars.example .dev.vars   # 中身は git に載せない
npm run db:local
npm run dev
# → http://127.0.0.1:8787/api/health
```

フロントを API に繋ぐとき、`web/index.html` / `join.html` / `qr.html` の:

```html
<meta name="api-base" content="http://127.0.0.1:8787">
```

を設定します（CORS は `worker/wrangler.toml` の `CORS_ORIGINS`）。

ヘルス確認:

```bash
curl -sS http://127.0.0.1:8787/api/health
curl -sS http://127.0.0.1:8787/api/policy
# confirmed: true であること
```

---

## 3. ログイン（立場タブ）

1. アプリを開き「立場」タブ  
2. 名前を入力（管理者は枠に入る名前。仮枠は A / B / C）  
3. 立場を選び、デモ用パスを入力してログイン  

制作代行の訓練用:

- 名前: 任意（例: `制作`）  
- 立場: 制作代行  
- パス: `maker-demo`  

管理者枠の差し替えは「立場」内の管理者3枠カードから。仮に戻すと表示名は再び A / B / C になります。

---

## 4. 加入（名前自己入力）

1. `/join.html` を開く  
2. お名前を自己入力して登録  
3. 大見出し「ご参加ありがとうございます。」と注意文（未利用で記録が消える旨）を確認  

※ 行事への「参加／キャンセル」はここではしません（代行のみ）。

---

## 5. 参加／キャンセル代行（集計タブ）

1. 管理者または制作代行でログイン（入力者はキャンセルのみ）  
2. 「集計」タブでイベントID・名前・操作を選ぶ  
3. 「代行で反映する」  

確認: 集計画面に **参加者を消すボタンが無い** こと（削除は記録メモ側）。

---

## 6. 告知の下書き〜承認

1. 入力者または管理者で「募集」タブ  
2. 開催日は **1年3か月（15か月）以内**（それより先はサーバが拒否）  
3. 下書き保存 → 「承認待ちへ送る」  
4. 管理者／制作代行が承認キューで「承認して公開」または差し戻し  

承認時:

- ステータスが `published`  
- グループ LINE へ送る文面はスタブ送信＋ `line_notify_log` に記録（公式未接続のため実 push なし）

お知らせタブは **公開から直近4週間**。一般表示は開催の **3か月前**から。

---

## 7. 記録メモ（募集タブ・権限者のみ）

1. 管理者／制作代行でログイン  
2. 募集タブ下部「記録メモ」  
3. メンバー選択 → 参加履歴確認 → 住まい・趣味・世代など自由入力 → 保存  
4. 加入者削除が必要なときだけ「この加入者を削除」（集計からは消さない）  

入力者・閲覧者にはメモ UI／API とも出しません。

---

## 8. QR 印刷

1. `/qr.html` を開く（立場タブからもリンク）  
2. 公開ベース URL を確認（未設定ならいま開いているオリジン）  
3. 「一覧／トップ」と「受付・初加入」の2シートを印刷プレビュー（A4）  
4. 本番では `config.app_public_base_url` を固定してから印刷。URL変更時は再印刷  

手順の案内例: カメラで読み取り → Safari／ブラウザで開く → 名前入力（加入）または一覧。

---

## 9. 未利用削除のドライラン

基準: `COALESCE(memos.updated_at, members.created_at)` が14か月超の `role=member`。

画面: 立場タブ「未利用の自動削除（試験）」で月数を短くしてドライラン。

API 例（管理者トークン）:

```bash
# ドライラン（削除しない）
curl -sS -X POST http://127.0.0.1:8787/api/admin/purge-inactive \
  -H "authorization: Bearer <token>" -H 'content-type: application/json' \
  -d '{"months":0.001}'

# 本削除は明示が必要
curl -sS -X POST http://127.0.0.1:8787/api/admin/purge-inactive \
  -H "authorization: Bearer <token>" -H 'content-type: application/json' \
  -d '{"months":0.001,"execute":true}'
```

本番 Cron は日次（UTC 15:00 ≒ JST 翌0:00）。試験以外で短い月数の本削除をしないこと。

---

## 10. LINE スタブ確認

現状: 公式未取得 → `line_connected=0`、本番 Messaging push なし。

確認手順:

1. 立場タブの LINE 接続枠に channel / 公式名 / groupId を保存できること（値は枠のみ）  
2. 告知を承認する  
3. ログを見る:

```bash
curl -sS http://127.0.0.1:8787/api/line/notify-log \
  -H "authorization: Bearer <admin-or-maker-token>"
```

文面の形: `NEWイベントが追加されました☆` ＋ 改行＋ `「タイトル」`  
`stub: true` / 接続未了の注記があることを確認。

通数目安（マニュアル用・公式接続後）:

| 規模 | 想定 |
|---|---|
| 現行約35人 | 承認1回あたりグループへ **1通**（人数分の個別送信ではない） |
| 将来約150人 | 同様に承認時1通。月の承認回数×1 が月間通数の目安 |

※ 無料枠・プラン上限は LINE 公式の最新案内を別途確認。

---

## 11. Instagram 文面コピー（準自動）

1. 管理者／制作代行で募集タブのインスタ欄  
2. 「告知用文面」「報告用文面」→ 表示をコピー  
3. 告知写真: **既存写真欄**に参照を保存可  
4. 開催報告写真: **別アップロード枠**（告知と混ぜない）  
5. Graph API 自動投稿は **まだ無効**（`ig_api_post_enabled=0`）  

写真バイナリは D1 に保存しません（参照メタのみ）。

---

## 12. 制作側チェックリスト（訓練）

- [ ] 閲覧のみで告知が見える  
- [ ] 入力者で下書き→承認待ち、公開ボタンが使えない  
- [ ] 入力者でキャンセル代行できる／参加代行は拒否される  
- [ ] 管理者または制作代行で承認・差し戻し  
- [ ] メモの閲覧・保存・加入者削除  
- [ ] `/join.html` で名前加入と案内文  
- [ ] `/qr.html` で A4 印刷プレビュー  
- [ ] 未利用削除ドライラン（短い月数）  
- [ ] 承認後に `line_notify_log` にスタブ1件  
- [ ] IG 文面コピー＋告知／報告の写真枠の違い  

管理者3名の操作練習は、立ち会いまたは録画で「一度は操作できた」ことを残す。

実データ: 開設直後〜移管前後は制作が画面から入力してよい。名簿・メモの **ファイルダウンロード保管は避け**、画面操作に留める。

---

## 13. 本番接続前チェックリスト

### Cloudflare / Pages

- [ ] 本番 D1 の `database_id` を `wrangler.toml` に設定済み  
- [ ] `npm run db:remote` でマイグレーション適用済み  
- [ ] Workers Secrets: `SESSION_SECRET` / `ADMIN_PASSCODE` / `EDITOR_PASSCODE` / `MAKER_PASSCODE`  
- [ ] GitHub Pages Source = Actions、`web/` が公開されている  
- [ ] Pages の `api-base` が本番 Workers URL  
- [ ] Workers `CORS_ORIGINS` に Pages オリジンを追加  
- [ ] `config.app_public_base_url` を本番 URL に設定し QR を印刷  

### LINE（公式取得後）

- [ ] Messaging API チャネル作成・グループ招待  
- [ ] `LINE_CHANNEL_ACCESS_TOKEN` を Secrets のみに設定  
- [ ] `/api/line/config` で `line_connected=1` と groupId  
- [ ] テストグループで承認→実1通を確認してから本番グループへ  

### Instagram（任意・後続）

- [ ] 準自動のまま運用できるか確認  
- [ ] 自動投稿にする場合のみ `IG_ACCESS_TOKEN` と `ig_api_post_enabled=1`  

### 移管前（handoff フェーズ）

- [ ] 制作代行を無効化できること（`/api/auth/maker`）  
- [ ] 管理者3枠が本番名になっていること  
- [ ] パスフレーズのローテーション手順を庵側と共有  

---

## 14. 困ったときの切り分け

| 症状 | 見る場所 |
|---|---|
| 画面は出るが API が失敗 | `api-base`、CORS、`/api/health` |
| ログインできない | パス／ロール、管理者枠が埋まっていないか |
| メモが 403 | 入力者では不可。admin／maker で入り直す |
| 遠い開催日が保存できない | 入力は開催の15か月前から（表示は3か月前から） |
| LINE が届かない | 公式未接続なら正常（スタブ＋ログのみ） |
| QR が別サイトを指す | `app_public_base_url` または印刷ページのベース URL |

問い合わせ時は「どの URL・どの立場・何時ごろ・何をしたか」を残すと切り分けが早いです。

---

## 関連

- リポジトリ README: 起動の最短手順  
- Store: `docs/maker-ops.md`（この文書のコピー／要約）  
- 計画: `maker-ops` 完了後は移管（`handoff`）へ  
