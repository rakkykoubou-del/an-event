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

  function syncBanner() {
    const b = $("banner");
    if (healthError) {
      b.className = "banner err";
      b.textContent = "API に接続できません（骨格表示中）。" + healthError;
      return;
    }
    const who = session.member
      ? ROLE_LABEL[session.role] + "／" + session.member.name
      : ROLE_LABEL.viewer;
    const mode = window.AnApi.usingMock()
      ? "ローカルモック"
      : (health && health.env) || "api";
    b.className = "banner ok";
    b.textContent =
      "いまの立場: " + who + "（" + mode + "）。閲覧はログイン不要です。";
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
          text: "職員ログイン",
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
    root.append(cal);
    root.append(
      stubCard("公開イベント（ログイン不要）", [
        "未ログインでも告知を閲覧できます。",
        "参加の自己登録は主経路にしません。出席は管理者が代行します。",
      ])
    );
    return root;
  }

  function tabNotice() {
    const root = el("section", {}, el("h2", { text: "最新のお知らせ" }));
    root.append(
      stubCard("お知らせ（直近4週間）", [
        "承認・公開された告知のみ表示（後続フェーズで接続）。",
        "いまはスタブのため件数 0 です。",
      ])
    );
    return root;
  }

  function attendanceProxyCard() {
    if (!session.capabilities.proxyAttendance) {
      return stubCard("集計", [
        "参加登録は管理者が代行します。",
        "管理者／制作代行でログインすると、名前選択＋参加／キャンセルが出ます。",
      ]);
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
    const statusSel = el(
      "select",
      { class: "t", "aria-label": "参加状態" },
      el("option", { value: "going", text: "参加" }),
      el("option", { value: "canceled", text: "キャンセル" })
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
        });
        toast(
          (statusSel.value === "going" ? "参加にしました: " : "キャンセルにしました: ") +
            (r.attendance && r.attendance.member_name
              ? r.attendance.member_name
              : member_name)
        );
        nameIn.value = "";
      } catch (err) {
        toast(err.message || "代行操作に失敗");
      }
    }

    return el(
      "div",
      { class: "card" },
      el("h3", { text: "参加代行（名前選択＋参加／キャンセル）" }),
      el("p", {
        class: "meta",
        text: "仮決め: 管理者が操作。自己参加は主経路にしません。",
      }),
      el("label", { class: "f", text: "イベントID" }, eventIn),
      el("label", { class: "f", text: "お名前（名簿）" }, memberSel),
      el("label", { class: "f", text: "新規名前" }, nameIn),
      el("label", { class: "f", text: "操作" }, statusSel),
      el("button", {
        class: "btn wide",
        text: "代行で反映する",
        onclick: submitProxy,
      })
    );
  }

  function tabStats() {
    const root = el("section", {}, el("h2", { text: "参加者の集計" }));
    root.append(attendanceProxyCard());
    root.append(
      el("div", { class: "note" }, "集計画面に参加者削除ボタンは置きません（削除は記録メモ側）。")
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
    if (!session.capabilities.memos) {
      return el("div", {
        class: "note",
        text: "インスタ文面ツールは管理者／制作代行向けです。",
      });
    }
    const out = el("pre", {
      class: "prebox",
      text: "下のボタンで告知／報告の文面を表示します。",
    });
    return el(
      "div",
      { class: "card ig-card" },
      el("h3", { text: "📷 インスタ準自動（文面コピー＋写真欄）" }),
      el("p", {
        class: "meta",
        text: "仮決め: API自動投稿はまだ。見本の写真欄を後続で流用予定。",
      }),
      el("div", { class: "placeholder" },
        el("strong", { text: "📷 当日の写真（流用枠）" }),
        el("p", {
          class: "meta",
          text: "ここに見本HTML相当の写真一覧／インスタ可フラグを接続します（今回は枠のみ）。",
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
    const bodyIn = el("textarea", {
      class: "t",
      "aria-label": "記録メモ本文",
      placeholder: "住まい・趣味・世代など（自由入力）",
    });
    const memberSel = el("select", { class: "t", "aria-label": "対象メンバー" });
    memberSel.append(el("option", { value: "", text: "メンバーを選択" }));

    async function refresh() {
      try {
        const members = await window.AnApi.listMembers();
        memberSel.replaceChildren(el("option", { value: "", text: "メンバーを選択" }));
        (members.members || []).forEach((m) => {
          memberSel.append(
            el("option", { value: m.id, text: m.name + "（" + m.role + "）" })
          );
        });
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
      } catch (err) {
        list.replaceChildren(el("p", { class: "err", text: err.message }));
      }
    }

    const box = el(
      "div",
      { class: "card" },
      el("h3", { text: "記録メモ（管理者のみ）" }),
      el("p", {
        class: "meta",
        text: "非管理者には API も画面も出しません。開設直後は制作代行も可。",
      }),
      el("label", { class: "f", text: "対象" }, memberSel),
      el("label", { class: "f", text: "メモ" }, bodyIn),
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
              bodyIn.value = "";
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
              refresh();
            } catch (err) {
              toast(err.message || "削除失敗");
            }
          },
        })
      ),
      list
    );
    refresh();
    return box;
  }

  function tabRecruit() {
    const root = el("section", {}, el("h2", { text: "募集の画面" }));
    if (!session.capabilities.editEvents) {
      root.append(
        stubCard("募集入力", [
          "入力者／管理者／制作代行でログインすると使えます。",
          "仮決め: 入力者は下書き／編集。公開承認は管理者のみ。",
        ])
      );
    } else {
      const titleIn = el("input", {
        class: "t",
        placeholder: "イベント名",
        "aria-label": "イベント名",
      });
      const draftId = el("input", {
        class: "t",
        placeholder: "承認するイベントID（管理者）",
        "aria-label": "イベントID",
      });
      root.append(
        el("div", { class: "card" },
          el("h3", { text: "告知下書き（入力者可）" }),
          el("p", {
            class: "meta",
            text: "仮決め: 入力者=下書き／編集。公開承認・メモ・加入削除は管理者（＋制作代行）。",
          }),
          el("label", { class: "f", text: "タイトル" }, titleIn),
          el("button", {
            class: "btn wide",
            text: "下書き保存",
            onclick: async () => {
              try {
                const r = await window.AnApi.draftEvent({ title: titleIn.value });
                draftId.value = r.event.id;
                toast("下書きを作成: " + r.event.id);
              } catch (err) {
                toast(err.message || "失敗");
              }
            },
          }),
          session.capabilities.memos
            ? el("button", {
                class: "btn green wide",
                text: "管理者: このIDを公開承認（LINEはスタブ）",
                onclick: async () => {
                  try {
                    await window.AnApi.approveEvent(draftId.value);
                    toast("公開しました（LINE通知はスタブ）");
                  } catch (err) {
                    toast(err.message || "承認失敗");
                  }
                },
              })
            : el("p", {
                class: "meta",
                text: "公開承認ボタンは管理者ログイン時のみ表示されます。",
              })
        )
      );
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
        })
      )
    );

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
        const slotBox = el("div", { class: "card" }, el("h3", { text: "管理者3枠（仮登録→差し替え）" }));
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
            text: "仮決め: 制作側が仮名で枠を埋め、ここで本番名に差し替えます。",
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

        const lineBox = el("div", { class: "card" },
          el("h3", { text: "LINE接続設定枠（スタブ）" }),
          el("p", {
            class: "meta",
            text: "仮決め: 公式未作成想定。channel / 公式名 / groupId の保存枠のみ。送信はスタブ継続。",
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
              toast("LINE接続枠を保存しました（スタブ）");
            },
          })
        );
        root.append(lineBox);

        if (session.role === "maker" || session.role === "admin") {
          root.append(
            el("div", { class: "card" },
              el("h3", { text: "制作代行の無効化" }),
              el("p", {
                class: "meta",
                text: "移管後に制作代行を止めます。パスフレーズ自体のローテも忘れずに。",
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
        el("h3", { text: "職員ログイン" }),
        el("p", {
          class: "meta",
          text: window.AnApi.usingMock()
            ? "モック用コード: editor-demo / admin-demo / maker-demo"
            : "Workers Secrets（または開発フォールバック）のコードを使います。",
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
