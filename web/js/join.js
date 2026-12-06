/**
 * 初加入ページ — 名前自己入力＋案内文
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
    toast._tm = setTimeout(() => t.classList.remove("on"), 2800);
  }

  function renderDone(result) {
    const msg = result.message || {};
    const root = $("main");
    root.replaceChildren(
      el(
        "section",
        { class: "join-hero" },
        el("h2", { class: "join-thanks", text: msg.headline || "ご参加ありがとうございます。" }),
        el("p", {
          class: "join-notice-small",
          text:
            msg.notice_small ||
            "ご注意: 1年以上ご利用がない場合、参加の記録やメモは自動で削除されることがあります。",
        }),
        el("p", {
          class: "meta",
          text: result.is_new
            ? "お名前を登録しました。"
            : "すでに登録のあるお名前です（最終利用を更新しました）。",
        }),
        el("p", {
          class: "note",
          text:
            "登録名: " +
            ((result.member && result.member.name) || "") +
            "。行事の参加登録は管理者が代行します。",
        }),
        el(
          "div",
          { class: "btns" },
          el("a", { class: "btn wide", href: "index.html", text: "イベント一覧を見る" })
        )
      )
    );
    $("banner").textContent = "登録完了";
    $("banner").classList.add("ok");
  }

  async function boot() {
    const root = $("main");
    let copy = {
      headline: "ご参加ありがとうございます。",
      notice: {
        small:
          "ご注意: 1年以上ご利用がない場合、参加の記録やメモは自動で削除されることがあります（目安: 1年2か月未利用）。",
      },
    };
    try {
      copy = await window.AnApi.joinCopy();
      $("banner").textContent = "API 接続OK · 初加入";
      $("banner").classList.add("ok");
    } catch (_) {
      $("banner").textContent = "オフライン／モック · 初加入";
    }

    const nameIn = el("input", {
      class: "t",
      maxlength: "40",
      autocomplete: "name",
      "aria-label": "お名前",
      placeholder: "例）山田 花子",
    });
    const err = el("p", { class: "err", id: "joinErr" });
    err.hidden = true;

    async function submit() {
      err.hidden = true;
      const name = String(nameIn.value || "").trim();
      if (!name) {
        err.textContent = "お名前を入力してください";
        err.hidden = false;
        return;
      }
      try {
        const result = await window.AnApi.join(name);
        try {
          localStorage.setItem(
            "an_join_member",
            JSON.stringify({
              id: result.member && result.member.id,
              name: result.member && result.member.name,
              at: new Date().toISOString(),
            })
          );
        } catch (_) {}
        renderDone(result);
        toast(result.is_new ? "ご登録ありがとうございます" : "おかえりなさい");
      } catch (e) {
        err.textContent = e.message || "登録に失敗しました";
        err.hidden = false;
      }
    }

    root.replaceChildren(
      el(
        "section",
        { class: "join-hero" },
        el("h2", {
          class: "join-thanks",
          text: copy.headline || "ご参加ありがとうございます。",
        }),
        el("p", {
          class: "join-notice-small",
          text:
            (copy.notice && (copy.notice.small || copy.notice.detail)) ||
            "ご注意: 1年以上ご利用がない場合、参加の記録やメモは自動で削除されることがあります。",
        }),
        el("p", {
          class: "meta",
          text: "下のお名前を入力して、名簿に登録してください。",
        })
      ),
      el(
        "div",
        { class: "card" },
        el("label", { class: "f", text: "お名前（自己入力）" }, nameIn),
        err,
        el("button", {
          class: "btn wide",
          type: "button",
          text: "登録する",
          onclick: submit,
        })
      )
    );

    nameIn.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        submit();
      }
    });
  }

  $("btnClose").addEventListener("click", () => {
    toast("タブを閉じてください（アプリ内からはブラウザを閉じられません）");
  });

  boot();
})();
