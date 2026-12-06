/**
 * 初加入ページ — 名前自己入力＋案内文
 * 名前は平仮名・漢字どちらも可（苗字のみ・ニックネーム可）。漢字フルネーム必須にしない。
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

  /** 見本どおり：文字種を問わず空白整形のみ（漢字フルネーム必須にしない） */
  function normalizeName(raw) {
    const name = String(raw || "")
      .replace(/[\s\u3000]+/g, " ")
      .trim()
      .slice(0, 20);
    if (!name) return { ok: false, msg: "お名前を入力してください" };
    return { ok: true, name };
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
            "ご注意: しばらくご利用がない場合、参加の記録やメモは自動で削除されることがあります。",
        }),
        el("p", {
          class: "meta",
          text: result.is_new
            ? "お名前を受け付けました。"
            : "以前登録のあるお名前です。またよろしくお願いいたします。",
        }),
        el("p", {
          class: "note",
          text:
            "登録名: " +
            ((result.member && result.member.name) || "") +
            "。行事への参加やキャンセルは、ご自身で登録できます。困ったときは管理者にお手伝いいただけます。",
        }),
        el(
          "div",
          { class: "btns" },
          el("a", { class: "btn wide", href: "index.html", text: "イベント一覧を見る" })
        )
      )
    );
    $("banner").textContent = "登録が完了しました";
    $("banner").classList.add("ok");
  }

  async function boot() {
    const root = $("main");
    let copy = {
      headline: "ご参加ありがとうございます。",
      notice: {
        small:
          "ご注意: しばらくご利用がない場合、参加の記録やメモは自動で削除されることがあります。",
        name_hint:
          "お名前は平仮名でも漢字でも大丈夫です。下の名前だけでなく、苗字だけやニックネームでも登録できます。",
      },
    };
    try {
      copy = await window.AnApi.joinCopy();
      $("banner").textContent = "受付・初加入";
      $("banner").classList.add("ok");
    } catch (_) {
      $("banner").textContent = "受付・初加入";
    }

    const nameIn = el("input", {
      class: "t",
      maxlength: "20",
      autocomplete: "name",
      "aria-label": "お名前",
      placeholder: "あおい",
    });
    const err = el("p", { class: "err", id: "joinErr" });
    err.hidden = true;

    async function submit() {
      err.hidden = true;
      const nr = normalizeName(nameIn.value);
      if (!nr.ok) {
        err.textContent = nr.msg;
        err.hidden = false;
        return;
      }
      try {
        const result = await window.AnApi.join(nr.name);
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
        err.textContent = e.message || "登録に失敗しました。少し時間をおいてもう一度どうぞ。";
        err.hidden = false;
      }
    }

    const nameHint =
      (copy.notice && copy.notice.name_hint) ||
      "お名前は平仮名でも漢字でも大丈夫です。下の名前だけでなく、苗字だけやニックネームでも登録できます。";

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
            "ご注意: しばらくご利用がない場合、参加の記録やメモは自動で削除されることがあります。",
        }),
        el("p", {
          class: "meta",
          text: "下のお名前を入れて、名簿に登録してください。",
        }),
        el("p", { class: "note", text: nameHint })
      ),
      el(
        "div",
        { class: "card" },
        el("label", { class: "f", text: "お名前" }, nameIn),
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
