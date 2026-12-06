/**
 * そしじ庵イベント告知 — 画面（foundation + auth-roles）
 * 閲覧は未ログイン可。入力者／管理者／制作代行はパスフレーズログイン。
 */
(function () {
  const TABS = [
    { n: 1, ic: "📅", t: "今月" },
    { n: 2, ic: "📰", t: "お知らせ" },
    { n: 3, ic: "👥", t: "集計" },
    { n: 4, ic: "✍️", t: "募集" },
    { n: 5, ic: "🔐", t: "立場" },
  ];
  const FS = [
    { px: 16, t: "小" },
    { px: 18, t: "やや小" },
    { px: 20, t: "標準" },
    { px: 23, t: "大" },
    { px: 26, t: "特大" },
  ];
  const ROLE_LABEL = {
    viewer: "閲覧（ログイン不要）",
    member: "参加者",
    editor: "入力者",
    admin: "管理者",
    maker: "制作代行",
  };

  let tab = 1;
  let tabStack = [];
  let fsLevel = 2;
  let health = null;
  let healthError = null;
  let session = {
    role: "viewer",
    member: null,
    capabilities: {
      browse: true,
      editEvents: false,
      memos: false,
      proxyAttendance: false,
      manageAdmins: false,
    },
  };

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
    toast._tm = setTimeout(() => t.classList.remove("on"), 2600);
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

  function applyFsButtons() {
    $("fsDown").classList.toggle("is-disabled", fsLevel === 0);
    $("fsUp").classList.toggle("is-disabled", fsLevel === FS.length - 1);
    $("fsDown").disabled = fsLevel === 0;
    $("fsUp").disabled = fsLevel === FS.length - 1;
  }

  function isDemoEnv() {
    return (
      window.AnApi.usingMock() ||
      (health && String(health.env || "") === "development")
    );
  }

  function syncBanner() {
    const b = $("banner");
    if (healthError) {
      b.className = "banner err";
      b.replaceChildren(
        document.createTextNode("API に接続できません（骨格表示中）。" + healthError)
      );
      return;
    }
    const who = session.member
      ? ROLE_LABEL[session.role] + "／" + session.member.name
      : ROLE_LABEL.viewer;
    b.className = "banner ok";
    b.replaceChildren();
    b.append(
      document.createTextNode("いまの立場: " + who + "。閲覧はログイン不要です。")
    );
    if (isDemoEnv()) {
      b.append(
        el("span", {
          class: "demo-only",
          text: window.AnApi.usingMock()
            ? "【デモ帯】モックコード: editor-demo / admin-demo / maker-demo"
            : "【デモ帯】開発用コード: editor-demo / admin-demo / maker-demo（本番では出しません）",
        })
      );
    }
  }

  function makerPanel(title, ...kids) {
    return el(
      "div",
      { class: "maker-panel" },
      el("p", { class: "maker-label", text: "制作メモ（参加者の画面には混ぜません）" }),
      title ? el("h3", { text: title }) : null,
      ...kids
    );
  }

  function syncHeaderAuth() {
    const box = $("authStatus");
    if (!box) return;
    box.replaceChildren();
    if (session.member) {
      box.append(
        el("span", {
          class: "badge b-ai",
          text: ROLE_LABEL[session.role] + "／" + session.member.name,
        }),
        el("button", {
          type: "button",
          id: "logoutBtn",
          text: "ログアウト",
          onclick: async () => {
            await window.AnApi.logout();
            session = {
              role: "viewer",
              member: null,
              capabilities: {
                browse: true,
                editEvents: false,
                memos: false,
                proxyAttendance: false,
                manageAdmins: false,
              },
            };
            toast("ログアウトしました（閲覧のみ）");
            render();
          },
        })
      );
    } else {
      box.append(
        el("span", { class: "badge b-gray", text: "閲覧のみ" }),
        el("button", {
          type: "button",
          text: "ログイン",
          onclick: () => setTab(5),
        })
      );
    }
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

  function feeLabel(ev) {
    if (ev.fee_label) return ev.fee_label;
    if (ev.fee_yen == null || ev.fee_yen === "") return "";
    return Number(ev.fee_yen) + "円";
  }

  function closeModal() {
    const bg = $("modalBg");
    const modal = $("modal");
    if (bg) bg.classList.remove("on");
    if (modal) modal.replaceChildren();
  }

  function openModal(nodes) {
    const bg = $("modalBg");
    const modal = $("modal");
    if (!bg || !modal) return;
    modal.replaceChildren(...nodes.filter((n) => n != null && n !== false));
    bg.classList.add("on");
  }

  function savedJoinName() {
    try {
      const v = JSON.parse(localStorage.getItem("an_join_member") || "null");
      if (v && v.name) return String(v.name);
    } catch (_) {}
    return "";
  }

  async function registerAttendance(eventId, memberName, status, asProxy) {
    const name = String(memberName || "").trim();
    if (!name) {
      toast("お名前を入力してください");
      return false;
    }
    try {
      if (asProxy) {
        await window.AnApi.proxyAttendance({
          event_id: eventId,
          member_name: name,
          status,
          proxy: true,
        });
      } else {
        await window.AnApi.selfAttendance({
          event_id: eventId,
          member_name: name,
          status,
        });
        try {
          localStorage.setItem(
            "an_join_member",
            JSON.stringify({ name, at: new Date().toISOString() })
          );
        } catch (_) {}
      }
      toast(status === "going" ? "参加で登録しました" : "キャンセルしました");
      return true;
    } catch (err) {
      toast(err.message || "登録に失敗");
      return false;
    }
  }

  /** 見本の detail() 相当：お知らせ枠タップで詳細を開く */
  function openEventDetail(ev) {
    const nameIn = el("input", {
      class: "t",
      maxlength: "20",
      placeholder: "あおい",
      "aria-label": "お名前",
      value: savedJoinName(),
      autocomplete: "name",
    });
    const parts = [
      ev.photo_url || ev.photo
        ? el("img", {
            src: ev.photo_url || ev.photo,
            alt: (ev.title || "") + "の写真",
            style: "width:100%;border-radius:12px",
          })
        : null,
      el("h3", {
        text: (ev.emoji ? ev.emoji + " " : "") + (ev.title || "（無題）"),
      }),
      ev.instructor
        ? el("p", { class: "ev-instructor", text: "講師：" + ev.instructor })
        : null,
      ev.subtitle ? el("p", { class: "meta", text: ev.subtitle }) : null,
      el(
        "p",
        {},
        el("b", { text: "日時　" }),
        (ev.event_date || "") + (ev.event_time ? " " + ev.event_time : "")
      ),
      ev.place ? el("p", {}, el("b", { text: "場所　" }), ev.place) : null,
      feeLabel(ev)
        ? el("p", {}, el("b", { text: "参加費　" }), feeLabel(ev))
        : null,
      ev.bring
        ? el("p", {}, el("b", { text: "持ち物　" }), el("span", { class: "ev-bring", text: ev.bring }))
        : null,
      ev.body ? el("p", { class: "pre", style: "white-space:pre-wrap", text: ev.body }) : null,
      el("p", {
        class: "meta",
        text: "ご自身で「参加する」「キャンセルする」を選べます。うまくいかないときは、管理者にお手伝いいただけます。",
      }),
      el("label", { class: "f", text: "お名前" }, nameIn),
      el(
        "div",
        { class: "btns" },
        el("button", {
          class: "btn green",
          style: "flex:1",
          text: "参加する",
          onclick: async () => {
            if (await registerAttendance(ev.id, nameIn.value, "going", false)) {
              closeModal();
            }
          },
        }),
        el("button", {
          class: "btn red",
          style: "flex:1",
          text: "キャンセルする",
          onclick: async () => {
            if (await registerAttendance(ev.id, nameIn.value, "canceled", false)) {
              closeModal();
            }
          },
        })
      ),
    ];
    if (session.capabilities.proxyAttendance) {
      parts.push(
        makerPanel(
          "代わりの登録（管理者など）",
          el("p", {
            class: "meta",
            text: session.capabilities.proxyGoing
              ? "電話などで受けたお申し込みを、代わりに登録できます。"
              : "キャンセルのお手伝いだけできます。参加の登録は管理者へ。",
          }),
          el(
            "div",
            { class: "btns" },
            session.capabilities.proxyGoing
              ? el("button", {
                  class: "btn sub",
                  style: "flex:1",
                  text: "代わりに参加にする",
                  onclick: async () => {
                    if (await registerAttendance(ev.id, nameIn.value, "going", true)) {
                      closeModal();
                    }
                  },
                })
              : null,
            el("button", {
              class: "btn sub",
              style: "flex:1",
              text: "代わりにキャンセル",
              onclick: async () => {
                if (
                  await registerAttendance(ev.id, nameIn.value, "canceled", true)
                ) {
                  closeModal();
                }
              },
            })
          )
        )
      );
    }
    parts.push(
      el(
        "div",
        { class: "btns" },
        el("button", {
          class: "btn sub wide",
          text: "閉じる",
          onclick: closeModal,
        })
      )
    );
    openModal(parts);
  }

  function eventCard(ev, opts) {
    opts = opts || {};
    const kids = [];
    if (ev.is_new) {
      kids.push(el("span", { class: "newtag", "aria-label": "新着", text: "NEW" }));
    }
    kids.push(
      el("h3", {
        class: "ev-title",
        text: (ev.emoji ? ev.emoji + " " : "") + (ev.title || "（無題）"),
      })
    );
    if (ev.instructor) {
      kids.push(el("p", { class: "ev-instructor", text: "講師：" + ev.instructor }));
    }
    if (ev.subtitle) {
      kids.push(el("p", { class: "ev-subtitle", text: ev.subtitle }));
    }
    if (ev.event_date) {
      kids.push(
        el("p", {
          class: "ev-row meta",
          text:
            "📅 " +
            ev.event_date +
            (ev.event_time ? " " + ev.event_time : "") +
            (ev.place ? " ／ " + ev.place : ""),
        })
      );
    }
    const fee = feeLabel(ev);
    if (fee) kids.push(el("p", { class: "ev-row" }, el("b", { text: "参加費　" }), fee));
    if (ev.bring) {
      kids.push(
        el("p", { class: "ev-row" }, el("b", { text: "持ち物　" })),
        el("p", { class: "ev-bring", text: ev.bring })
      );
    }
    if (ev.body) kids.push(el("p", { class: "ev-row", text: ev.body }));
    if (ev.status && ev.status !== "published") {
      kids.push(
        el("span", {
          class:
            "badge " +
            (ev.status === "pending"
              ? "b-amber"
              : ev.status === "returned"
                ? "b-red"
                : "b-gray"),
          text:
            ev.status === "pending"
              ? "承認待ち"
              : ev.status === "returned"
                ? "差し戻し"
                : ev.status,
        })
      );
    }
    if (ev.status === "returned" && ev.return_note) {
      kids.push(el("div", { class: "warn", text: "管理者より：" + ev.return_note }));
    }
    if (opts.openDetail) {
      kids.push(
        el("p", { class: "meta", text: "タップすると詳しい案内が開きます。" })
      );
    }
    if (opts.extra) kids.push(opts.extra);
    const card = el(
      "article",
      {
        class:
          "ev-card" +
          (ev.is_new ? " is-new" : "") +
          (opts.openDetail ? " is-clickable" : ""),
        "data-id": ev.id || "",
        tabindex: opts.openDetail ? "0" : null,
        role: opts.openDetail ? "button" : null,
        "aria-label": opts.openDetail
          ? (ev.title || "イベント") + "の詳細を開く"
          : null,
      },
      ...kids
    );
    if (opts.openDetail) {
      const open = () => openEventDetail(ev);
      card.addEventListener("click", open);
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
    }
    return card;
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
        el("span", { class: "badge b-ai", text: "閲覧可" })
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
    root.append(
      el("p", {
        class: "meta",
        text: "一般表示は開催日の3か月前から（サーバ側で期間外を除外）。",
      })
    );
    const rem = staffRemindersBox();
    if (rem) root.append(rem);
    const list = el("div", { id: "monthEvents" });
    root.append(list);
    window.AnApi.listEvents()
      .then((r) => {
        const ym = y + "-" + String(m + 1).padStart(2, "0");
        const items = (r.events || []).filter(
          (ev) => ev.event_date && String(ev.event_date).indexOf(ym) === 0
        );
        list.replaceChildren();
        if (!items.length) {
          list.append(
            el("p", {
              class: "meta",
              text: "今月の公開イベントはまだありません（ログイン不要で閲覧できます）。",
            })
          );
          return;
        }
        items.forEach((ev) => list.append(eventCard(ev)));
      })
      .catch((err) => {
        list.replaceChildren(el("p", { class: "err", text: err.message }));
      });
    return root;
  }

  function staffRemindersBox() {
    if (!session.capabilities.editEvents && !session.capabilities.memos) {
      return null;
    }
    const box = el("div", { class: "card staff-reminders" });
    box.append(el("h3", { text: "表示開始リマインド（職員）" }));
    box.append(
      el("p", {
        class: "meta",
        text: "開催の3か月前から一般表示・申込開始。到達前後をアプリ内だけで知らせます（LINE追加なし）。",
      })
    );
    const list = el("div");
    box.append(list);
    window.AnApi.listReminders()
      .then((r) => {
        const items = r.reminders || [];
        list.replaceChildren();
        if (!items.length) {
          list.append(el("p", { class: "meta", text: "いま該当するリマインドはありません。" }));
          return;
        }
        items.forEach((item) => {
          list.append(
            el(
              "div",
              {
                class:
                  "notice-banner " +
                  (item.kind === "display_opened" ? "amber" : "ai"),
              },
              el("span", { text: item.message })
            )
          );
        });
      })
      .catch((err) => {
        list.replaceChildren(el("p", { class: "err", text: err.message }));
      });
    return box;
  }

  function tabNotice() {
    const root = el("section", {}, el("h2", { text: "最新のお知らせ" }));
    const rem = staffRemindersBox();
    if (rem) root.append(rem);
    const list = el("div");
    root.append(
      el("p", {
        class: "meta",
        text: "最近のお知らせです。気になる行事をタップすると、くわしい案内が開きます。",
      }),
      list
    );
    window.AnApi.listEvents("notice")
      .then((r) => {
        const items = r.events || [];
        list.replaceChildren();
        if (!items.length) {
          list.append(el("p", { text: "お知らせはまだありません。" }));
          return;
        }
        items.forEach((ev) => list.append(eventCard(ev, { openDetail: true })));
      })
      .catch((err) => {
        list.replaceChildren(el("p", { class: "err", text: err.message }));
      });
    return root;
  }

  function attendanceSelfCard() {
    const eventIn = el("input", {
      class: "t",
      placeholder: "イベントID",
      "aria-label": "イベントID",
      value: "demo-event",
    });
    const nameIn = el("input", {
      class: "t",
      maxlength: "20",
      placeholder: "ご本人のお名前",
      "aria-label": "お名前",
      autocomplete: "name",
    });
    const statusSel = el(
      "select",
      { class: "t", "aria-label": "参加状態" },
      el("option", { value: "going", text: "参加する" }),
      el("option", { value: "canceled", text: "キャンセル" })
    );

    async function submitSelf() {
      const member_name = (nameIn.value || "").trim();
      if (!member_name) {
        toast("お名前を入力してください");
        return;
      }
      try {
        const r = await window.AnApi.selfAttendance({
          event_id: eventIn.value.trim() || "demo-event",
          member_name,
          status: statusSel.value,
        });
        toast(
          (statusSel.value === "going" ? "参加を受け付けました: " : "キャンセルしました: ") +
            (r.attendance && r.attendance.member_name
              ? r.attendance.member_name
              : member_name)
        );
      } catch (err) {
        toast(err.message || "参加登録に失敗");
      }
    }

    return el(
      "div",
      { class: "card" },
      el("h3", { text: "参加・キャンセルの登録" }),
      el("p", {
        class: "meta",
        text: "ご自身のお名前で登録してください。うまくいかないときは、管理者にお手伝いいただけます。",
      }),
      el("label", { class: "f", text: "行事" }, eventIn),
      el("label", { class: "f", text: "お名前" }, nameIn),
      el("label", { class: "f", text: "どうしますか" }, statusSel),
      el("button", {
        class: "btn wide",
        text: "登録する",
        onclick: submitSelf,
      })
    );
  }

  function attendanceProxyCard() {
    if (!session.capabilities.proxyAttendance) {
      return null;
    }
    const eventIn = el("input", {
      class: "t",
      placeholder: "イベントID（後続で選択UI）",
      "aria-label": "イベントID",
      value: "demo-event",
    });
    const memberSel = el("select", { class: "t", "aria-label": "参加者名" });
    memberSel.append(el("option", { value: "", text: "名前を選ぶ／下で新規" }));
    const nameIn = el("input", {
      class: "t",
      maxlength: "20",
      placeholder: "名簿にない場合はここへ",
      "aria-label": "新しい名前",
      autocomplete: "off",
    });
    const statusKids = [];
    if (session.capabilities.proxyGoing) {
      statusKids.push(el("option", { value: "going", text: "参加" }));
    }
    if (session.capabilities.proxyCancel !== false) {
      statusKids.push(el("option", { value: "canceled", text: "キャンセル" }));
    }
    if (!statusKids.length) {
      statusKids.push(el("option", { value: "canceled", text: "キャンセル" }));
    }
    const statusSel = el(
      "select",
      { class: "t", "aria-label": "参加状態" },
      ...statusKids
    );
    window.AnApi.listMembers().then((r) => {
      (r.members || [])
        .filter((m) => m.role === "member" || m.role === "editor")
        .forEach((m) => {
          memberSel.append(el("option", { value: m.name, text: m.name }));
        });
    }).catch(() => {});

    async function submitProxy() {
      const member_name = (memberSel.value || nameIn.value || "").trim();
      if (!member_name) {
        toast("名前を選択するか入力してください");
        return;
      }
      try {
        const r = await window.AnApi.proxyAttendance({
          event_id: eventIn.value.trim() || "demo-event",
          member_name,
          status: statusSel.value,
          proxy: true,
        });
        toast(
          (statusSel.value === "going" ? "代わりに参加へ: " : "代わりにキャンセルへ: ") +
            (r.attendance && r.attendance.member_name
              ? r.attendance.member_name
              : member_name)
        );
        nameIn.value = "";
      } catch (err) {
        toast(err.message || "登録できませんでした");
      }
    }

    return makerPanel(
      "代わりの登録（お手伝い）",
      el("p", {
        class: "meta",
        text: session.capabilities.proxyGoing
          ? "ご本人の登録が基本です。電話などで受けた内容を、代わりに登録できます。"
          : "ご本人の登録が基本です。キャンセルのお手伝いだけできます。",
      }),
      el("label", { class: "f", text: "行事" }, eventIn),
      el("label", { class: "f", text: "お名前（名簿）" }, memberSel),
      el("label", { class: "f", text: "新しいお名前" }, nameIn),
      el("label", { class: "f", text: "内容" }, statusSel),
      el("button", {
        class: "btn wide",
        text: "代わりに登録する",
        onclick: submitProxy,
      })
    );
  }

  function tabStats() {
    const root = el("section", {}, el("h2", { text: "参加者の集計" }));
    root.append(attendanceSelfCard());
    const proxy = attendanceProxyCard();
    if (proxy) root.append(proxy);
    root.append(
      el("div", {
        class: "note",
        text: "この画面では、参加者のお名前を消すボタンはありません（必要なときは記録メモ側で扱います）。",
      })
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
      toast("文をコピーしました");
    } catch (_) {
      toast("コピーできませんでした。長押しでコピーしてください");
    }
  }

  function igPanel() {
    if (!session.capabilities.memos) return null;
    const out = el("pre", {
      class: "prebox",
      text: "下のボタンで告知／報告の文面を表示します。",
    });
    const eventIdIn = el("input", {
      class: "t",
      placeholder: "イベントID（写真参照の保存用）",
      "aria-label": "イベントID",
    });
    const noticeFile = el("input", {
      class: "t",
      type: "file",
      accept: "image/*",
      multiple: "multiple",
      "aria-label": "告知用（既存写真欄）",
    });
    const reportFile = el("input", {
      class: "t",
      type: "file",
      accept: "image/*",
      multiple: "multiple",
      "aria-label": "開催報告用（別枠）",
    });
    const reportList = el("ul", { class: "meta", id: "igReportList" });

    async function saveMedia(kind, input, reuse) {
      if (!eventIdIn.value.trim()) {
        toast("写真を紐づけるイベントIDを入力してください");
        return;
      }
      const files = Array.from(input.files || []);
      const refs = files.map((f) => ({
        name: f.name,
        size: f.size,
        type: f.type,
        localOnly: true,
      }));
      try {
        const r = await window.AnApi.saveIgMedia({
          event_id: eventIdIn.value.trim(),
          kind,
          refs,
          reuse_event_photos: reuse,
        });
        toast(
          (kind === "report" ? "報告写真枠" : "告知写真欄") +
            "に " +
            (r.stored || 0) +
            " 件の参照を保存（API投稿なし）"
        );
        if (kind === "report") {
          reportList.replaceChildren(
            ...refs.map((x) => el("li", { text: x.name + "（別枠・未アップロード実体）" }))
          );
          if (!refs.length) {
            reportList.append(el("li", { text: "ファイル未選択（枠のみ更新可）" }));
          }
        }
      } catch (err) {
        toast(err.message || "保存失敗");
      }
    }

    return makerPanel(
      "📷 インスタ準自動（文面コピー＋写真欄）",
      el("p", {
        class: "meta",
        text: "API自動投稿はまだなし。告知写真は既存写真欄OK。開催報告は別アップロード枠。",
      }),
      el("label", { class: "f", text: "イベントID" }, eventIdIn),
      el(
        "div",
        { class: "placeholder" },
        el("strong", { text: "告知用写真（既存写真欄を流用）" }),
        el("p", {
          class: "meta",
          text: "イベントの当日写真欄と同じ枠。参照メタのみ保存（D1にバイナリなし）。",
        }),
        noticeFile,
        el("button", {
          class: "btn sub wide",
          type: "button",
          text: "告知写真欄に参照を保存",
          onclick: () => saveMedia("notice", noticeFile, true),
        })
      ),
      el(
        "div",
        { class: "placeholder" },
        el("strong", { text: "開催報告写真（告知とは別枠）" }),
        el("p", {
          class: "meta",
          text: "報告専用のアップロード枠。告知写真とは混ぜません。",
        }),
        reportFile,
        reportList,
        el("button", {
          class: "btn sub wide",
          type: "button",
          text: "報告写真枠に参照を保存",
          onclick: () => saveMedia("report", reportFile, false),
        })
      ),
      el("div", { class: "btns" },
        el("button", {
          class: "btn sub grow",
          text: "告知用文面",
          onclick: async () => {
            const r = await window.AnApi.igPreview({ kind: "notice", ...SAMPLE_EV });
            out.textContent = r.caption || "";
          },
        }),
        el("button", {
          class: "btn sub grow",
          text: "報告用文面",
          onclick: async () => {
            const r = await window.AnApi.igPreview({ kind: "report", ...SAMPLE_EV });
            out.textContent = r.caption || "";
          },
        })
      ),
      out,
      el("button", {
        class: "btn wide ig",
        text: "表示中の文をコピー",
        onclick: () => copyText(out.textContent || ""),
      })
    );
  }

  function memosPanel() {
    if (!session.capabilities.memos) return null;
    const list = el("div", { id: "memoList" });
    const historyBox = el("div", { id: "memoHistory", class: "memo-history" });
    const bodyIn = el("textarea", {
      class: "t",
      "aria-label": "記録メモ本文",
      placeholder: "住まい・趣味・世代など（自由入力）",
    });
    const memberSel = el("select", { class: "t", "aria-label": "対象メンバー" });
    memberSel.append(el("option", { value: "", text: "メンバーを選択" }));

    async function loadDetail(memberId) {
      historyBox.replaceChildren(el("p", { class: "meta", text: "読み込み中…" }));
      if (!memberId) {
        bodyIn.value = "";
        historyBox.replaceChildren(
          el("p", { class: "meta", text: "メンバーを選ぶと参加履歴が出ます。" })
        );
        return;
      }
      try {
        const detail = await window.AnApi.getMemo(memberId);
        bodyIn.value = (detail.memo && detail.memo.body) || "";
        const hist = detail.attendance_history || [];
        historyBox.replaceChildren(
          el("h4", { text: "参加行事（履歴）" }),
          hist.length
            ? null
            : el("p", { class: "meta", text: "まだ参加記録がありません。" }),
          ...hist.map((h) =>
            el(
              "div",
              { class: "arow" },
              el("span", {
                class: "an",
                text: h.event_title || h.event_id || "（行事）",
              }),
              el("span", {
                class: "badge b-gray",
                text:
                  h.status === "going"
                    ? "参加"
                    : h.status === "canceled"
                      ? "キャンセル"
                      : h.status || "",
              }),
              el("span", {
                class: "meta",
                text: [h.event_date, h.event_time].filter(Boolean).join(" "),
              })
            )
          )
        );
      } catch (err) {
        historyBox.replaceChildren(el("p", { class: "err", text: err.message }));
      }
    }

    async function refresh() {
      try {
        const members = await window.AnApi.listMembers();
        const keep = memberSel.value;
        memberSel.replaceChildren(el("option", { value: "", text: "メンバーを選択" }));
        (members.members || []).forEach((m) => {
          memberSel.append(
            el("option", { value: m.id, text: m.name + "（" + m.role + "）" })
          );
        });
        if (keep) memberSel.value = keep;
        const memos = await window.AnApi.listMemos();
        list.replaceChildren();
        (memos.memos || []).forEach((m) => {
          list.append(
            el(
              "div",
              { class: "arow" },
              el("span", { class: "an", text: m.member_name || m.member_id }),
              el("span", { class: "meta", text: (m.body || "").slice(0, 40) })
            )
          );
        });
        if (!(memos.memos || []).length) {
          list.append(el("p", { class: "meta", text: "まだメモはありません。" }));
        }
        await loadDetail(memberSel.value);
      } catch (err) {
        list.replaceChildren(el("p", { class: "err", text: err.message }));
      }
    }

    memberSel.addEventListener("change", () => loadDetail(memberSel.value));

    const box = el(
      "div",
      { class: "card" },
      el("h3", { text: "記録メモ（管理者のみ）" }),
      el("p", {
        class: "meta",
        text: "管理者3名＋制作代行のみ。非管理者には API も画面も出しません。加入者削除はこの画面だけ。",
      }),
      el("label", { class: "f", text: "対象" }, memberSel),
      historyBox,
      el("label", { class: "f", text: "メモ（住まい・趣味・世代など自由入力）" }, bodyIn),
      el("div", { class: "btns" },
        el("button", {
          class: "btn grow",
          text: "メモを保存",
          onclick: async () => {
            if (!memberSel.value) {
              toast("対象メンバーを選んでください");
              return;
            }
            try {
              await window.AnApi.saveMemo(memberSel.value, bodyIn.value);
              toast("メモを保存しました");
              refresh();
            } catch (err) {
              toast(err.message || "保存失敗");
            }
          },
        }),
        el("button", {
          class: "btn red grow",
          text: "この加入者を削除",
          onclick: async () => {
            if (!memberSel.value) {
              toast("対象メンバーを選んでください");
              return;
            }
            if (!confirm("加入者を削除しますか？（メモ・出席も消えます）")) return;
            try {
              await window.AnApi.deleteMember(memberSel.value);
              toast("削除しました");
              memberSel.value = "";
              bodyIn.value = "";
              refresh();
            } catch (err) {
              toast(err.message || "削除失敗");
            }
          },
        })
      ),
      el("h4", { text: "メモ一覧" }),
      list
    );
    refresh();
    return box;
  }

  function purgePanel() {
    if (!session.capabilities.memos) return null;
    const out = el("pre", { class: "prebox", id: "purgeOut", text: "未実行" });
    const monthsIn = el("input", {
      class: "t",
      type: "number",
      value: "14",
      min: "0",
      step: "0.1",
      "aria-label": "未利用月数",
    });
    return makerPanel(
      "未利用の自動削除（試験）",
      el("p", {
        class: "meta",
        text: "本番 Cron は日次。基準は記録メモ更新日（メモ未作成なら加入の created_at）。",
      }),
      el("label", { class: "f", text: "閾値（か月）" }, monthsIn),
      el(
        "div",
        { class: "btns" },
        el("button", {
          class: "btn sub grow",
          text: "ドライラン",
          onclick: async () => {
            try {
              const r = await window.AnApi.purgeInactive({
                months: Number(monthsIn.value),
                dry_run: true,
              });
              out.textContent = JSON.stringify(r, null, 2);
              toast("候補 " + (r.candidateCount || 0) + " 件");
            } catch (err) {
              toast(err.message || "失敗");
            }
          },
        }),
        el("button", {
          class: "btn red grow",
          text: "本削除を実行",
          onclick: async () => {
            if (
              !confirm(
                "本当に未利用メンバーを削除しますか？（試験用の短い月数に注意）"
              )
            ) {
              return;
            }
            try {
              const r = await window.AnApi.purgeInactive({
                months: Number(monthsIn.value),
                execute: true,
              });
              out.textContent = JSON.stringify(r, null, 2);
              toast("削除 " + (r.deleted_members || 0) + " 名");
            } catch (err) {
              toast(err.message || "失敗");
            }
          },
        })
      ),
      out
    );
  }

  function field(label, input) {
    return el("label", { class: "f", text: label }, input);
  }

  function announceForm(root) {
    const editingId = { value: "" };
    const titleIn = el("input", { class: "t", maxlength: "40", "aria-label": "タイトル" });
    const subtitleIn = el("input", {
      class: "t",
      maxlength: "40",
      placeholder: "補足のイベント名（任意）",
      "aria-label": "補足名",
    });
    const instructorIn = el("input", {
      class: "t",
      maxlength: "30",
      placeholder: "空なら非表示",
      "aria-label": "講師名",
    });
    const feeIn = el("input", {
      class: "t",
      type: "number",
      inputmode: "numeric",
      placeholder: "例: 500（表示時に円が付く）",
      "aria-label": "参加費",
    });
    const bringIn = el("textarea", {
      class: "t bring",
      placeholder: "改行可",
      "aria-label": "持ち物",
    });
    const dateIn = el("input", { class: "t", type: "date", "aria-label": "開催日" });
    const timeIn = el("input", { class: "t", placeholder: "14:00〜16:00", "aria-label": "時間" });
    const placeIn = el("input", { class: "t", "aria-label": "場所" });
    const bodyIn = el("textarea", { class: "t", "aria-label": "説明" });
    const emojiIn = el("input", { class: "t", value: "🍵", maxlength: "4", "aria-label": "絵文字" });
    const preview = el("div");
    const ruleHint = el("p", {
      class: "meta",
      text: "入力は開催の1年3か月前から。一般表示・申込は開催の3か月前から（サーバでも検査）。",
    });
    window.AnApi.policy()
      .then((p) => {
        const nr = (p.policy && p.policy.noticeRules) || {};
        if (nr.inputMonthsBefore) {
          const d = new Date();
          d.setMonth(d.getMonth() + Number(nr.inputMonthsBefore));
          const max =
            d.getFullYear() +
            "-" +
            String(d.getMonth() + 1).padStart(2, "0") +
            "-" +
            String(d.getDate()).padStart(2, "0");
          dateIn.setAttribute("max", max);
          ruleHint.textContent =
            "入力は開催の " +
            nr.inputMonthsBefore +
            " か月前から（開催日は " +
            max +
            " まで）。一般表示は " +
            (nr.displayMonthsBefore || 3) +
            " か月前から。お知らせ一覧は公開後 " +
            (nr.noticeWeeks || 4) +
            " 週間。";
        }
      })
      .catch(() => {});

    function payload() {
      return {
        event_id: editingId.value || undefined,
        title: titleIn.value,
        subtitle: subtitleIn.value,
        instructor: instructorIn.value,
        fee_yen: feeIn.value === "" ? null : Number(feeIn.value),
        bring: bringIn.value,
        body: bodyIn.value,
        event_date: dateIn.value || null,
        event_time: timeIn.value || null,
        place: placeIn.value || null,
        emoji: emojiIn.value || null,
      };
    }

    function showPreview(ev) {
      preview.replaceChildren(
        el("p", { class: "meta", text: "プレビュー" }),
        eventCard({
          ...ev,
          fee_label: feeLabel(ev),
          is_new: false,
          status: ev.status || "draft",
        })
      );
    }

    const mineBox = el("div");
    async function refreshMine() {
      try {
        const r = await window.AnApi.listEvents("mine");
        mineBox.replaceChildren(el("h3", { text: "自分の下書き・差し戻し" }));
        const items = (r.events || []).filter((e) =>
          ["draft", "returned", "pending"].includes(e.status)
        );
        if (!items.length) {
          mineBox.append(el("p", { class: "meta", text: "まだありません。" }));
          return;
        }
        items.forEach((ev) => {
          const actions = el("div", { class: "btns" });
          if (ev.status === "draft" || ev.status === "returned") {
            actions.append(
              el("button", {
                class: "btn sub grow",
                text: "読み込む",
                onclick: () => {
                  editingId.value = ev.id;
                  titleIn.value = ev.title || "";
                  subtitleIn.value = ev.subtitle || "";
                  instructorIn.value = ev.instructor || "";
                  feeIn.value = ev.fee_yen == null ? "" : String(ev.fee_yen);
                  bringIn.value = ev.bring || "";
                  bodyIn.value = ev.body || "";
                  dateIn.value = ev.event_date || "";
                  timeIn.value = ev.event_time || "";
                  placeIn.value = ev.place || "";
                  emojiIn.value = ev.emoji || "🍵";
                  showPreview(ev);
                  toast("編集用に読み込みました");
                },
              }),
              el("button", {
                class: "btn grow",
                text: "承認待ちへ送る",
                onclick: async () => {
                  await window.AnApi.submitEvent(ev.id);
                  toast("承認待ちにしました");
                  refreshMine();
                  refreshQueue();
                },
              })
            );
          } else {
            actions.append(el("span", { class: "badge b-amber", text: "承認待ち" }));
          }
          mineBox.append(eventCard(ev, { extra: actions }));
        });
      } catch (err) {
        mineBox.replaceChildren(el("p", { class: "err", text: err.message }));
      }
    }

    const queueBox = el("div");
    async function refreshQueue() {
      if (!session.capabilities.memos) {
        queueBox.replaceChildren();
        return;
      }
      try {
        const r = await window.AnApi.listEvents("pending");
        queueBox.replaceChildren(
          el("h3", { text: "承認キュー（管理者）" }),
          el("p", {
            class: "meta",
            text: "承認で公開し、グループLINEへお知らせを出します。",
          })
        );
        const items = r.events || [];
        if (!items.length) {
          queueBox.append(el("p", { class: "meta", text: "承認待ちはありません。" }));
          return;
        }
        items.forEach((ev) => {
          const noteIn = el("input", {
            class: "t",
            placeholder: "差し戻し理由",
            "aria-label": "差し戻し理由",
          });
          const actions = el(
            "div",
            { class: "btns" },
            el("button", {
              class: "btn green grow",
              text: "承認して公開",
              onclick: async () => {
                const res = await window.AnApi.approveEvent(ev.id);
                toast("公開しました");
                refreshQueue();
                refreshMine();
              },
            }),
            el("button", {
              class: "btn red grow",
              text: "差し戻す",
              onclick: async () => {
                await window.AnApi.returnEvent(ev.id, noteIn.value);
                toast("差し戻しました");
                refreshQueue();
                refreshMine();
              },
            })
          );
          queueBox.append(
            el("div", { class: "queue-item" }, eventCard(ev), noteIn, actions)
          );
        });
      } catch (err) {
        queueBox.replaceChildren(el("p", { class: "err", text: err.message }));
      }
    }

    root.append(
      el("div", { class: "card" },
        el("h3", { text: "告知の作成・修正" }),
        el("p", {
          class: "meta",
          text: "講師はタイトル直下（空なら非表示）。参加費は数値のみ入力→表示時に「円」。持ち物は改行可。",
        }),
        ruleHint,
        field("タイトル", titleIn),
        field("補足のイベント名", subtitleIn),
        field("講師名", instructorIn),
        field("参加費（円の数字）", feeIn),
        field("持ち物", bringIn),
        field("開催日", dateIn),
        field("時間", timeIn),
        field("場所", placeIn),
        field("説明", bodyIn),
        field("絵文字", emojiIn),
        el("div", { class: "btns" },
          el("button", {
            class: "btn grow",
            text: editingId.value ? "更新して下書き保存" : "下書き保存",
            onclick: async () => {
              try {
                const p = payload();
                let r;
                if (editingId.value) {
                  r = await window.AnApi.updateEvent(p);
                } else {
                  r = await window.AnApi.draftEvent(p);
                  editingId.value = r.event.id;
                }
                showPreview(r.event);
                toast("保存しました（" + r.event.status + "）");
                refreshMine();
              } catch (err) {
                toast(err.message || "保存失敗");
              }
            },
          }),
          el("button", {
            class: "btn sub grow",
            text: "承認待ちへ送る",
            onclick: async () => {
              try {
                let id = editingId.value;
                if (!id) {
                  const r = await window.AnApi.draftEvent(payload());
                  id = r.event.id;
                  editingId.value = id;
                } else {
                  await window.AnApi.updateEvent(payload());
                }
                await window.AnApi.submitEvent(id);
                toast("承認待ちに送りました");
                refreshMine();
                refreshQueue();
              } catch (err) {
                toast(err.message || "送信失敗");
              }
            },
          })
        ),
        preview
      ),
      mineBox,
      queueBox
    );
    refreshMine();
    refreshQueue();
  }

  function tabRecruit() {
    const root = el("section", {}, el("h2", { text: "募集の画面" }));
    if (!session.capabilities.editEvents) {
      root.append(
        stubCard("募集入力", [
          "入力者または管理者でログインすると使えます。",
        ])
      );
      root.append(
        makerPanel(
          null,
          el("p", {
            class: "meta",
            text: "入力者は下書き／編集。公開・メモ・加入削除は管理者／制作代行。",
          })
        )
      );
    } else {
      announceForm(root);
    }
    const memos = memosPanel();
    if (memos) root.append(memos);
    root.append(igPanel());
    return root;
  }

  function tabAuth() {
    const root = el("section", {}, el("h2", { text: "立場とログイン" }));
    root.append(
      el("div", { class: "card" },
        el("h3", { text: "いまの立場" }),
        el("p", {
          text: session.member
            ? ROLE_LABEL[session.role] + "／" + session.member.name
            : ROLE_LABEL.viewer,
        }),
        el("p", {
          class: "meta",
          text: "閲覧はログイン不要。LINE ログインは必須にしません。",
        }),
        el("p", {
          class: "note",
          text: "参加やキャンセルは、ご自身で登録できます。困ったときは管理者にお手伝いいただけます。",
        }),
        el(
          "p",
          { class: "meta" },
          "はじめての方は ",
          el("a", { href: "join.html", text: "受付ページ" }),
          " からお名前を登録してください。"
        ),
        session.capabilities.memos || session.capabilities.editEvents
          ? el(
              "p",
              { class: "meta" },
              "印刷用のQRは ",
              el("a", { href: "qr.html", text: "こちら" }),
              "。"
            )
          : null
      )
    );
    const purge = purgePanel();
    if (purge) root.append(purge);

    if (session.member) {
      root.append(
        el("div", { class: "card" },
          el("h3", { text: "セッション" }),
          el("button", {
            class: "btn sub wide",
            text: "ログアウトして閲覧のみに戻る",
            onclick: async () => {
              await window.AnApi.logout();
              session = {
                role: "viewer",
                member: null,
                capabilities: {
                  browse: true,
                  editEvents: false,
                  memos: false,
                  proxyAttendance: false,
                  manageAdmins: false,
                },
              };
              render();
            },
          })
        )
      );
      if (session.capabilities.manageAdmins) {
        const slotBox = makerPanel("管理者3枠（差し替え）");
        const slotList = el("div");
        const assignName = el("input", {
          class: "t",
          maxlength: "20",
          placeholder: "差し替える本番の名前",
          "aria-label": "差し替え名",
        });
        const assignSlot = el(
          "select",
          { class: "t", "aria-label": "枠" },
          el("option", { value: "1", text: "枠1" }),
          el("option", { value: "2", text: "枠2" }),
          el("option", { value: "3", text: "枠3" })
        );
        slotBox.append(
          el("p", {
            class: "meta",
            text: "仮登録表示名は A・B・C。ここで本番名に差し替えます。",
          }),
          slotList,
          el("label", { class: "f", text: "枠" }, assignSlot),
          el("label", { class: "f", text: "名前" }, assignName),
          el("button", {
            class: "btn wide",
            text: "この枠に割り当てる",
            onclick: async () => {
              try {
                await window.AnApi.assignAdminSlot(
                  Number(assignSlot.value),
                  assignName.value
                );
                toast("枠" + assignSlot.value + "を差し替えました");
                render();
              } catch (err) {
                toast(err.message || "差し替え失敗");
              }
            },
          })
        );
        window.AnApi.adminSlots().then((r) => {
          slotList.replaceChildren();
          (r.slots || []).forEach((s) => {
            slotList.append(
              el(
                "div",
                { class: "arow" },
                el("span", {
                  class: "an",
                  text: "枠" + s.slot + ": " + (s.name || "（空）"),
                }),
                el("button", {
                  class: "btn red",
                  text: "仮に戻す",
                  onclick: async () => {
                    await window.AnApi.clearAdminSlot(s.slot);
                    toast("枠" + s.slot + "を仮登録に戻しました");
                    render();
                  },
                })
              )
            );
          });
        }).catch((err) => toast(err.message));
        root.append(slotBox);

        const lineBox = makerPanel(
          "LINE接続設定枠",
          el("p", {
            class: "meta",
            text: "公式未取得のため接続枠のみ。本番への送信はまだしません。",
          })
        );
        const ch = el("input", { class: "t", placeholder: "チャネルID", "aria-label": "チャネルID" });
        const oname = el("input", { class: "t", placeholder: "公式アカウント名", "aria-label": "公式名" });
        const gid = el("input", { class: "t", placeholder: "groupId", "aria-label": "groupId" });
        window.AnApi.lineConfig().then((r) => {
          const c = r.config || {};
          ch.value = c.line_channel_id || "";
          oname.value = c.line_official_account_name || "";
          gid.value = c.line_group_id || "";
        }).catch(() => {});
        lineBox.append(
          el("label", { class: "f", text: "チャネルID" }, ch),
          el("label", { class: "f", text: "公式名" }, oname),
          el("label", { class: "f", text: "groupId" }, gid),
          el("button", {
            class: "btn sub wide",
            text: "接続枠を保存（送信はしない）",
            onclick: async () => {
              await window.AnApi.saveLineConfig({
                line_channel_id: ch.value,
                line_official_account_name: oname.value,
                line_group_id: gid.value,
                line_connected: "0",
              });
              toast("LINE接続枠を保存しました");
            },
          })
        );
        root.append(lineBox);

        if (session.role === "maker" || session.role === "admin") {
          root.append(
            makerPanel(
              "制作代行の無効化",
              el("p", {
                class: "meta",
                text: "移管後に制作代行を止めます。パスのローテも忘れずに。",
              }),
              el("button", {
                class: "btn red wide",
                text: "制作代行を無効にする",
                onclick: async () => {
                  await window.AnApi.setMakerEnabled(false);
                  toast("制作代行を無効化しました");
                  if (session.role === "maker") {
                    await window.AnApi.logout();
                    session = {
                      role: "viewer",
                      member: null,
                      capabilities: {
                        browse: true,
                        editEvents: false,
                        memos: false,
                        proxyAttendance: false,
                        manageAdmins: false,
                      },
                    };
                  }
                  render();
                },
              })
            )
          );
        }
      }
      return root;
    }

    const nameIn = el("input", {
      class: "t",
      maxlength: "20",
      placeholder: "お名前",
      autocomplete: "username",
      "aria-label": "名前",
    });
    const roleIn = el(
      "select",
      { class: "t", "aria-label": "ロール" },
      el("option", { value: "editor", text: "入力者" }),
      el("option", { value: "admin", text: "管理者（3枠）" }),
      el("option", { value: "maker", text: "制作代行" })
    );
    const passIn = el("input", {
      class: "t",
      type: "password",
      placeholder: "パスフレーズ／招待コード",
      autocomplete: "current-password",
      "aria-label": "パスフレーズ",
    });
    root.append(
      el("div", { class: "card" },
        el("h3", { text: "ログイン" }),
        el("p", {
          class: "meta",
          text: "入力者・管理者の方がお使いになる画面です。お名前とコードを入れてください。",
        }),
        el("label", { class: "f", text: "名前" }, nameIn),
        el("label", { class: "f", text: "立場" }, roleIn),
        el("label", { class: "f", text: "コード" }, passIn),
        el("button", {
          class: "btn wide",
          text: "ログイン",
          onclick: async () => {
            try {
              const r = await window.AnApi.login({
                name: nameIn.value,
                role: roleIn.value,
                passcode: passIn.value,
              });
              const me = await window.AnApi.me();
              session = {
                role: me.role,
                member: me.member,
                capabilities: me.capabilities,
                slot: me.slot,
              };
              toast(
                "ログインしました（" +
                  ROLE_LABEL[session.role] +
                  (r.slot ? "・枠" + r.slot : "") +
                  "）"
              );
              passIn.value = "";
              render();
            } catch (err) {
              toast(err.message || "ログイン失敗");
            }
          },
        })
      )
    );
    return root;
  }

  function setTab(n) {
    const next = Number(n);
    if (![1, 2, 3, 4, 5].includes(next) || next === tab) return;
    tabStack.push(tab);
    tab = next;
    render();
  }

  function render() {
    const top = $("topnav");
    const main = $("main");
    const visibleTabs = TABS.filter((t) => {
      if (t.n === 5) return true;
      return true;
    });
    top.replaceChildren(
      el(
        "nav",
        { class: "toptabs tabs5", "aria-label": "タブ" },
        ...visibleTabs.map((t) =>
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
            : tab === 4
              ? tabRecruit()
              : tabAuth();
    main.replaceChildren(body);
    syncBanner();
    syncHeaderAuth();
  }

  function goBack() {
    if ($("modalBg") && $("modalBg").classList.contains("on")) {
      closeModal();
      return;
    }
    if (tabStack.length) {
      tab = tabStack.pop();
      render();
      return;
    }
    toast("これ以上戻れません。下の「閉じる」で案内を見てください。");
  }

  function closeGuide() {
    toast(
      "LINE内ブラウザの場合は右上メニューから閉じるか、トークへ戻ってください。Safari ならタブを閉じてください。"
    );
  }

  async function refreshSession() {
    try {
      if (!window.AnApi.getToken() && !window.AnApi.usingMock()) {
        session = {
          role: "viewer",
          member: null,
          capabilities: {
            browse: true,
            editEvents: false,
            memos: false,
            proxyAttendance: false,
            manageAdmins: false,
          },
        };
        return;
      }
      if (!window.AnApi.getToken() && window.AnApi.usingMock()) {
        return;
      }
      const me = await window.AnApi.me();
      session = {
        role: me.role,
        member: me.member,
        capabilities: me.capabilities,
        slot: me.slot,
      };
      if (me.member && window.AnApi.ping) {
        window.AnApi.ping().catch(() => {});
      }
    } catch (_) {
      window.AnApi.setToken("");
      session = {
        role: "viewer",
        member: null,
        capabilities: {
          browse: true,
          editEvents: false,
          memos: false,
          proxyAttendance: false,
          manageAdmins: false,
        },
      };
    }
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
    const modalBg = $("modalBg");
    if (modalBg) {
      modalBg.addEventListener("click", (e) => {
        if (e.target === modalBg) closeModal();
      });
    }

    try {
      health = await window.AnApi.health();
      healthError = null;
    } catch (err) {
      health = null;
      healthError = String(err.message || err);
    }

    await refreshSession();
    render();
  }

  boot();
})();
