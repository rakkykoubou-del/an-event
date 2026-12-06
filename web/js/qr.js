/**
 * 受付／一覧用 QR 表示・印刷（クライアント生成）
 */
(function () {
  const $ = (id) => document.getElementById(id);

  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.entries(attrs).forEach(([k, v]) => {
        if (k === "text") node.textContent = v;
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

  function originBase() {
    try {
      const u = new URL(location.href);
      // Pages が /an-event/ 配下のとき pathname のディレクトリを含める
      const path = u.pathname.replace(/\/[^/]*$/, "/");
      return u.origin + path.replace(/\/+$/, "");
    } catch (_) {
      return "";
    }
  }

  function makeQrDataUrl(text) {
    if (typeof qrcode !== "function") {
      throw new Error("QRライブラリが読み込めません");
    }
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    return qr.createDataURL(8, 4);
  }

  function sheet(appName, target) {
    const img = el("img", {
      alt: target.label + " のQRコード",
      width: "280",
      height: "280",
    });
    try {
      img.src = makeQrDataUrl(target.url);
    } catch (err) {
      img.alt = err.message;
    }
    return el(
      "section",
      { class: "sheet", "data-target": target.id },
      el("h2", { text: appName }),
      el("p", { class: "purpose", text: target.label }),
      el("div", { class: "qr-box" }, img),
      el(
        "ol",
        { class: "steps" },
        ...(String(target.steps || "")
          .split("→")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => el("li", { text: s })))
      ),
      el("p", { class: "url-line", text: target.url }),
      el("p", {
        class: "sheet-foot",
        text: "URLが変わったら再印刷してください。ホーム画面追加は使いません。",
      })
    );
  }

  async function boot() {
    const controls = $("controls");
    const sheets = $("sheets");
    let cfg = { appName: "そしじ庵 イベント", targets: [], publicBaseUrl: "" };
    try {
      cfg = await window.AnApi.qrConfig();
      $("banner").textContent = "QR · API接続OK";
      $("banner").classList.add("ok");
    } catch (_) {
      $("banner").textContent = "QR · オフライン／モック";
    }

    const base = cfg.publicBaseUrl || originBase();
    const baseIn = el("input", {
      class: "t",
      value: base,
      "aria-label": "公開ベースURL",
      placeholder: "https://example.github.io/an-event",
    });

    const targets = (cfg.targets || [
      { id: "home", label: "一覧／トップ", path: "/index.html", steps: "カメラで読み取り → ブラウザで開く → イベント一覧" },
      { id: "join", label: "受付・初加入", path: "/join.html", steps: "カメラで読み取り → ブラウザで開く → お名前を入力" },
    ]).map((t) => {
      const path = t.path || "/";
      const url =
        (baseIn.value || base).replace(/\/+$/, "") +
        (path.startsWith("/") ? path : "/" + path);
      return { ...t, url };
    });

    function renderSheets() {
      const b = baseIn.value.replace(/\/+$/, "");
      sheets.replaceChildren(
        ...targets.map((t) => {
          const path = t.path || "/";
          const url = b + (path.startsWith("/") ? path : "/" + path);
          return sheet(cfg.appName || "そしじ庵 イベント", { ...t, url });
        })
      );
    }

    controls.replaceChildren(
      el("h3", { text: "印刷設定" }),
      el("p", {
        class: "meta",
        text: "クライアント側でQRを生成します（外部サービス不要）。A4で印刷してください。",
      }),
      el("label", { class: "f", text: "公開ベースURL" }, baseIn),
      el("p", {
        class: "meta",
        text:
          cfg.publicBaseUrl
            ? "サーバ設定の app_public_base_url を初期表示しています。"
            : "未設定のため、いま開いているページのオリジンを使います。本番では config に固定URLを入れてください。",
      }),
      el(
        "div",
        { class: "btns" },
        el("button", {
          class: "btn sub grow",
          type: "button",
          text: "QRを更新",
          onclick: () => {
            renderSheets();
            toast("QRを更新しました");
          },
        }),
        el("button", {
          class: "btn grow",
          type: "button",
          text: "印刷プレビュー",
          onclick: () => window.print(),
        })
      )
    );

    renderSheets();
  }

  $("btnPrint").addEventListener("click", () => window.print());
  boot();
})();
