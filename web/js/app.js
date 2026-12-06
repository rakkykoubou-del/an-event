/**
 * そしじ庵イベント告知 — 画面骨格（foundation）
 * 見本HTMLのタブ構成・下段バーを踏襲。IndexedDB本番化なし。APIはスタブ。
 */
(function () {
  const TABS = [
    { n: 1, ic: "📅", t: "今月" },
    { n: 2, ic: "📰", t: "お知らせ" },
    { n: 3, ic: "👥", t: "集計" },
    { n: 4, ic: "✍️", t: "募集" },
  ];
  const FS = [
    { px: 16, t: "小" },
    { px: 18, t: "やや小" },
    { px: 20, t: "標準" },
    { px: 23, t: "大" },
    { px: 26, t: "特大" },
  ];

  let tab = 1;
  let tabStack = [];
  let fsLevel = 2;
  let health = null;
  let healthError = null;

  const $ = (id) => document.getElementById(id);

  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.entries(attrs).forEach(([k, v]) => {
        if (k === "text") node.textContent = v;
        else if (k === "html") node.innerHTML = v;
        else if (k === "onclick") node.addEventListener("click", v);
        else if (v === false || v == null) return;
        else node.setAttribute(k, v === true ? "" : String(v));
      });
    }
    kids.flat().forEach((c) => {
      if (c == null || c === false) return;
      node.append(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  }

  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("on");
    clearTimeout(toast._tm);
    toast._tm = setTimeout(() => t.classList.remove("on"), 2400);
  }

  function applyFs(save) {
    document.documentElement.style.setProperty("--fs", FS[fsLevel].px + "px");
    $("fsNow").textContent = FS[fsLevel].t;
    if (save) {
      try {
        localStorage.setItem("an_fs", String(fsLevel));
      } catch (_) {}
    }
  }

  function syncBanner() {
    const b = $("banner");
    if (healthError) {
      b.className = "banner err";
      b.textContent =
        "API に接続できません（骨格表示中）。" + healthError;
      return;
    }
    if (!health) {
      b.className = "banner";
      b.textContent = "API 疎通を確認しています…";
      return;
    }
    const mode = window.AnApi.usingMock()
      ? "ローカルモック"
      : health.env || "api";
    const d1 = health.d1 && health.d1.ok ? "D1 OK" : "D1 未確認";
    b.className = "banner ok";
    b.textContent =
      "基盤プレビュー（" +
      mode +
      " / " +
      d1 +
      "）。ホーム画面追加は使いません。閲覧はログイン不要です。";
  }

  function stubCard(title, lines) {
    return el(
      "div",
      { class: "placeholder" },
      el("strong", { text: title }),
      ...lines.map((t) => el("p", { class: "meta", text: t }))
    );
  }

  function monthLabel(d) {
    return d.getFullYear() + "年" + (d.getMonth() + 1) + "月";
  }

  function tabMonth() {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const first = new Date(y, m, 1);
    const startDow = first.getDay();
    const days = new Date(y, m + 1, 0).getDate();
    const root = el("section", {}, el("h2", { text: "今月のイベント" }));
    root.append(
      el(
        "div",
        { class: "cal-head" },
        el("b", { text: monthLabel(now) }),
        el("span", { class: "badge b-ai", text: "骨格" })
      )
    );
    const cal = el("div", { class: "cal", "aria-label": "カレンダー" });
    ["日", "月", "火", "水", "木", "金", "土"].forEach((d, i) => {
      cal.append(
        el("div", {
          class: "dow" + (i === 0 ? " sun" : i === 6 ? " sat" : ""),
          text: d,
        })
      );
    });
    for (let i = 0; i < startDow; i++) cal.append(el("div", { class: "empty" }));
    for (let day = 1; day <= days; day++) {
      const dow = new Date(y, m, day).getDay();
      const isToday = day === now.getDate();
      cal.append(
        el("div", {
          class:
            "d" +
            (isToday ? " today" : "") +
            (dow === 0 ? " sun" : dow === 6 ? " sat" : ""),
          text: String(day),
        })
      );
    }
    root.append(cal);
    root.append(
      stubCard("イベント一覧（API接続後）", [
        "公開済みイベントがここに並びます。",
        "講師名はタイトル直下、参加費は「円」付き、持ち物は改行可。",
        "NEW 印は見本より 2pt 大きく表示します（後続フェーズ）。",
      ])
    );
    return root;
  }

  function tabNotice() {
    const root = el("section", {}, el("h2", { text: "最新のお知らせ" }));
    root.append(
      stubCard("お知らせ（直近4週間）", [
        "承認・公開された告知のみ表示します。",
        "一般への表示・申込開始は開催日の3か月前から（サーバ側で強制）。",
        "いまはスタブのため件数 0 です。",
      ])
    );
    return root;
  }

  function tabStats() {
    const root = el("section", {}, el("h2", { text: "参加者の集計" }));
    root.append(
      stubCard("集計（管理者代行登録）", [
        "参加登録は管理者が代行します（自己参加の主経路なし）。",
        "集計画面に参加者削除ボタンは置きません（削除は記録メモ側）。",
      ])
    );
    return root;
  }

  const SAMPLE_EV = {
    title: "秋のお茶会",
    emoji: "🍵",
    event_date: "2026-12-20",
    event_time: "14:00〜16:00",
    place: "庵 和室",
    fee_yen: 500,
    bring: "なし",
    deadline: "2026-12-18",
    hashtags: "#そしじ庵 #イベント",
  };

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast("文をコピーしました（インスタに貼り付けてください）");
    } catch (_) {
      toast("コピーできませんでした。文面を長押ししてコピーしてください");
    }
  }

  function igPanel() {
    const box = el(
      "div",
      { class: "card ig-card" },
      el("h3", { text: "📷 インスタ（管理者・拡張ポイント）" }),
      el("p", {
        class: "meta",
        text: "見本どおり準自動が第一段階：文面プレビュー→コピー→人が投稿。自動投稿は後から Graph API を差し込みます。",
      }),
      el("div", {},
        el("span", { class: "badge b-gray", text: "告知 status: draft" }),
        el("span", { class: "badge b-gray", text: "報告 status: draft" })
      )
    );
    const out = el("pre", {
      class: "prebox",
      id: "igPreviewOut",
      text: "下のボタンで告知／報告の文面を表示します。",
    });
    const btns = el(
      "div",
      { class: "btns" },
      el("button", {
        class: "btn sub grow",
        text: "告知用文面",
        onclick: async () => {
          try {
            const r = await window.AnApi.igPreview({
              kind: "notice",
              ...SAMPLE_EV,
            });
            out.textContent = r.caption || "";
            toast("告知用文面を表示しました（status: " + (r.status || "draft") + "）");
          } catch (err) {
            toast("プレビューに失敗: " + (err.message || err));
          }
        },
      }),
      el("button", {
        class: "btn sub grow",
        text: "報告用文面",
        onclick: async () => {
          try {
            const r = await window.AnApi.igPreview({
              kind: "report",
              ...SAMPLE_EV,
            });
            out.textContent = r.caption || "";
            toast("報告用文面を表示しました（status: " + (r.status || "draft") + "）");
          } catch (err) {
            toast("プレビューに失敗: " + (err.message || err));
          }
        },
      })
    );
    const copyBtn = el("button", {
      class: "btn wide ig",
      text: "表示中の文をコピー",
      onclick: () => {
        const t = out.textContent || "";
        if (!t || t.indexOf("下のボタン") === 0) {
          toast("先に告知用／報告用の文面を表示してください");
          return;
        }
        copyText(t);
      },
    });
    box.append(
      btns,
      out,
      copyBtn,
      el("p", {
        class: "meta",
        text: "将来: draft → ready → posted／failed。instagram_jobs と IG_ACCESS_TOKEN で自動投稿可能にする予定。",
      })
    );
    return box;
  }

  function tabRecruit() {
    const root = el(
      "section",
      {},
      el("h2", { text: "募集の画面（見本と作成）" })
    );
    root.append(
      stubCard("募集入力（後続フェーズ）", [
        "入力可能時期: 開催の1年3か月前から。",
        "送信後は管理者の承認待ち。承認時にグループLINEへ1通。",
        "認証・ロール実装後にフォームを接続します。",
      ]),
      igPanel(),
      el(
        "div",
        { class: "note" },
        "記録メモ・承認キュー・QR印刷は管理者向け画面として後続で追加します。"
      )
    );
    return root;
  }

  function setTab(n) {
    const next = Number(n);
    if (![1, 2, 3, 4].includes(next) || next === tab) return;
    tabStack.push(tab);
    tab = next;
    render();
  }

  function render() {
    const top = $("topnav");
    const main = $("main");
    top.replaceChildren(
      el(
        "nav",
        { class: "toptabs", "aria-label": "タブ" },
        ...TABS.map((t) =>
          el(
            "button",
            {
              "aria-current": tab === t.n ? "page" : "false",
              onclick: () => setTab(t.n),
            },
            el("span", { class: "ic", "aria-hidden": "true", text: t.ic }),
            t.t
          )
        )
      )
    );
    const body =
      tab === 1
        ? tabMonth()
        : tab === 2
          ? tabNotice()
          : tab === 3
            ? tabStats()
            : tabRecruit();
    main.replaceChildren(body);
    syncBanner();
  }

  function goBack() {
    // 下段「戻る」はアプリ内タブ履歴のみ。history.back() だと QR／LINE から開いたときにアプリ外へ飛ぶため使わない。
    if (tabStack.length) {
      tab = tabStack.pop();
      render();
      return;
    }
    toast("これ以上戻れません。下の「閉じる」で案内を見てください。");
  }

  function closeGuide() {
    const tip =
      "LINE内ブラウザの場合は右上のメニューから閉じるか、トーク画面へ戻ってください。Safari の場合はタブを閉じてください。";
    toast(tip);
    // スクリプトが開いた窓だけ閉じられる。通常の QR／LINE 起動では効かないので呼ばない。
  }

  function applyFsButtons() {
    $("fsDown").classList.toggle("is-disabled", fsLevel === 0);
    $("fsUp").classList.toggle("is-disabled", fsLevel === FS.length - 1);
    $("fsDown").disabled = fsLevel === 0;
    $("fsUp").disabled = fsLevel === FS.length - 1;
  }

  async function boot() {
    try {
      const v = parseInt(localStorage.getItem("an_fs"), 10);
      if (v >= 0 && v < FS.length) fsLevel = v;
    } catch (_) {}
    applyFs(false);
    applyFsButtons();

    $("fsDown").addEventListener("click", () => {
      if (fsLevel > 0) {
        fsLevel--;
        applyFs(true);
        applyFsButtons();
      }
    });
    $("fsUp").addEventListener("click", () => {
      if (fsLevel < FS.length - 1) {
        fsLevel++;
        applyFs(true);
        applyFsButtons();
      }
    });
    $("btnBack").addEventListener("click", goBack);
    $("btnClose").addEventListener("click", closeGuide);

    render();

    try {
      health = await window.AnApi.health();
      healthError = null;
    } catch (err) {
      health = null;
      healthError = String(err.message || err);
    }
    syncBanner();
  }

  boot();
})();
