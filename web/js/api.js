/**
 * Workers API クライアント（モック対応）
 * Authorization: Bearer <token> を付与。未設定 API 時はローカルモック。
 */
(function (global) {
  const TOKEN_KEY = "an_session_token";
  const meta = document.querySelector('meta[name="api-base"]');
  const configured =
    (global.__API_BASE__ && String(global.__API_BASE__).trim()) ||
    (meta && meta.content && meta.content.trim()) ||
    "";

  /** モック用メモリDB */
  const mockDb = {
    token: null,
    user: null,
    members: [],
    memos: {},
    attendance: {},
    events: [],
    slots: [
      { slot: 1, member_id: "ph-1", name: "A" },
      { slot: 2, member_id: "ph-2", name: "B" },
      { slot: 3, member_id: "ph-3", name: "C" },
    ],
    maker_enabled: "1",
    pass: {
      editor: "editor-demo",
      admin: "admin-demo",
      maker: "maker-demo",
    },
  };

  function usingMock() {
    return !configured;
  }

  function getToken() {
    try {
      return localStorage.getItem(TOKEN_KEY) || "";
    } catch (_) {
      return "";
    }
  }

  function setToken(t) {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (_) {}
  }

  async function request(path, options) {
    options = options || {};
    if (usingMock()) {
      return mock(path, options);
    }
    const headers = {
      accept: "application/json",
      ...(options.headers || {}),
    };
    const token = getToken();
    if (token) headers.authorization = "Bearer " + token;
    const res = await fetch(configured.replace(/\/+$/, "") + path, {
      ...options,
      headers,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || data.error || res.statusText);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function caps(role) {
    const proxyGoing = role === "admin" || role === "maker";
    const proxyCancel =
      role === "editor" || role === "admin" || role === "maker";
    return {
      browse: true,
      editEvents: role === "editor" || role === "admin" || role === "maker",
      memos: role === "admin" || role === "maker",
      proxyAttendance: proxyGoing || proxyCancel,
      proxyGoing,
      proxyCancel,
      manageAdmins: role === "admin" || role === "maker",
    };
  }

  async function mock(path, options) {
    await new Promise((r) => setTimeout(r, 80));
    const method = (options.method || "GET").toUpperCase();
    const body = options.body ? JSON.parse(options.body) : {};

    if (path === "/api/health") {
      return {
        ok: true,
        service: "an-event-api",
        env: "mock",
        time: new Date().toISOString(),
        d1: { ok: true, tables: ["(local mock)"] },
        secrets: {
          sessionSecretConfigured: true,
          adminPassConfigured: true,
        },
        stub: true,
      };
    }

    if (path === "/api/me" && method === "GET") {
      if (!mockDb.user) {
        return {
          ok: true,
          role: "viewer",
          member: null,
          capabilities: caps("viewer"),
        };
      }
      return {
        ok: true,
        role: mockDb.user.role,
        member: mockDb.user,
        slot: mockDb.user.slot || null,
        capabilities: caps(mockDb.user.role),
      };
    }

    if (path === "/api/auth/login" && method === "POST") {
      const role = body.role;
      const name = String(body.name || "").trim().slice(0, 20);
      if (!name) {
        const e = new Error("名前を入力してください");
        e.status = 400;
        throw e;
      }
      if (role === "maker" && mockDb.maker_enabled === "0") {
        const e = new Error("制作代行は無効化されています（移管後）。");
        e.status = 403;
        throw e;
      }
      if (body.passcode !== mockDb.pass[role]) {
        const e = new Error("コードが違います");
        e.status = 401;
        throw e;
      }
      let slot = null;
      if (role === "admin") {
        const existing = mockDb.slots.find((s) => s.name === name);
        if (existing) slot = existing.slot;
        else {
          const empty = mockDb.slots.find((s) => !s.member_id);
          const ph = mockDb.slots.find(
            (s) => s.member_id && String(s.member_id).indexOf("ph-") === 0
          );
          const target = empty || ph;
          if (!target) {
            const e = new Error("管理者枠（3名）が埋まっています。");
            e.status = 403;
            throw e;
          }
          target.member_id = "m-" + name;
          target.name = name;
          slot = target.slot;
        }
      }
      const member = { id: "m-" + name, name, role };
      mockDb.user = { ...member, slot };
      mockDb.token = "mock-token-" + role;
      setToken(mockDb.token);
      if (!mockDb.members.some((m) => m.name === name)) {
        mockDb.members.push(member);
      }
      return { ok: true, token: mockDb.token, role, member, slot };
    }

    if (path === "/api/auth/logout" && method === "POST") {
      mockDb.user = null;
      mockDb.token = null;
      setToken("");
      return { ok: true };
    }

    if (path === "/api/auth/maker" && method === "POST") {
      if (!mockDb.user || !caps(mockDb.user.role).memos) {
        const e = new Error("forbidden");
        e.status = 403;
        throw e;
      }
      mockDb.maker_enabled =
        body.enabled === true || body.enabled === "1" ? "1" : "0";
      return { ok: true, maker_enabled: mockDb.maker_enabled };
    }

    if (path === "/api/admin/slots" && method === "GET") {
      if (!mockDb.user || !caps(mockDb.user.role).memos) {
        const e = new Error("forbidden");
        e.status = 403;
        throw e;
      }
      return { ok: true, slots: mockDb.slots, max: 3 };
    }

    if (path === "/api/admin/slots/clear" && method === "POST") {
      if (!mockDb.user || !caps(mockDb.user.role).manageAdmins) {
        const e = new Error("forbidden");
        e.status = 403;
        throw e;
      }
      const s = mockDb.slots.find((x) => x.slot === Number(body.slot));
      if (s) {
        s.member_id = "ph-" + s.slot;
        s.name = s.slot === 1 ? "A" : s.slot === 2 ? "B" : "C";
      }
      return { ok: true, slot: Number(body.slot) };
    }

    if (path === "/api/admin/slots/assign" && method === "POST") {
      if (!mockDb.user || !caps(mockDb.user.role).manageAdmins) {
        const e = new Error("forbidden");
        e.status = 403;
        throw e;
      }
      const s = mockDb.slots.find((x) => x.slot === Number(body.slot));
      if (s) {
        s.member_id = "m-" + body.name;
        s.name = body.name;
      }
      return {
        ok: true,
        slot: Number(body.slot),
        member: { id: "m-" + body.name, name: body.name, role: "admin" },
      };
    }

    if (path === "/api/policy") {
      return {
        ok: true,
        provisional: false,
        confirmed: true,
        policy: {
          version: "2026-12-06-confirmed-v1",
          confirmedAt: "2026-12-06",
          admins: {
            mode: "maker_preregister_abc",
            slots: 3,
            placeholderNames: ["A", "B", "C"],
            replaceableInSettings: true,
          },
          editor: {
            canDraftEdit: true,
            canPublish: false,
            canManageMemos: false,
            canDeleteMembers: false,
            canProxyCancel: true,
          },
          attendance: {
            primary: "self",
            note: "本人基本・職員代行可",
            selfModes: ["going", "canceled"],
          },
          attendanceProxy: {
            modes: ["going", "canceled"],
            goingRoles: ["admin", "maker"],
            cancelRoles: ["editor", "admin", "maker"],
            note: "本人登録が基本。職員は代行可（入力者はキャンセル代行のみ）",
          },
          inactivity: {
            basis: "memo_updated_at",
            fallback: "members.created_at",
            note: "記録メモの updated_at。メモ未作成なら members.created_at",
            touchOn: ["memo_update"],
            months: 14,
            batchSize: 20,
            pendingUserConfirm: false,
          },
          join: {
            headline: "ご参加ありがとうございます。",
            yearsLabel: "1年以上",
            selfNameEntry: true,
            attendanceIsProxyOnly: false,
            selfAttendance: true,
          },
          noticeRules: {
            noticeWeeks: 4,
            displayMonthsBefore: 3,
            inputMonthsBefore: 15,
            newBadgeDays: 7,
            publicBaseUrl: "",
          },
          instagram: {
            mode: "semi",
            apiPostEnabled: false,
            captionCopy: true,
            noticeReusesEventPhotos: true,
            reportSeparateUpload: true,
          },
          line: {
            connected: false,
            stubOnly: true,
            note: "公式アカウント未取得のため本番 push なし（スタブ継続）",
          },
          makerEnabled: mockDb.maker_enabled !== "0",
        },
      };
    }

    if (path === "/api/join/copy" && method === "GET") {
      return {
        ok: true,
        headline: "ご参加ありがとうございます。",
        notice: {
          years_label: "1年以上",
          purge_months: 14,
          detail:
            "しばらくアプリをご利用にならない場合、参加の記録やメモは自動で消えることがあります。",
          small:
            "ご注意: しばらくご利用がない場合、参加の記録やメモは自動で削除されることがあります。",
          name_hint:
            "お名前は平仮名でも漢字でも大丈夫です。下の名前だけでなく、苗字だけやニックネームでも登録できます。",
        },
      };
    }

    if (path === "/api/join" && method === "POST") {
      const name = String(body.name || "").trim().slice(0, 40);
      if (!name) {
        const e = new Error("名前を入力してください");
        e.status = 400;
        throw e;
      }
      let member = mockDb.members.find((m) => m.name === name);
      const isNew = !member;
      if (!member) {
        member = {
          id: "m-" + name,
          name,
          role: "member",
          last_active_at: new Date().toISOString(),
        };
        mockDb.members.push(member);
      } else {
        member.last_active_at = new Date().toISOString();
      }
      return {
        ok: true,
        is_new: isNew,
        member,
        message: {
          headline: "ご参加ありがとうございます。",
          notice_small:
            "ご注意: しばらくご利用がない場合、参加の記録やメモは自動で削除されることがあります。",
          detail:
            "しばらくアプリをご利用にならない場合、参加の記録やメモは自動で消えることがあります。",
        },
        note: "ご自身で参加・キャンセルを登録できます。困ったときは管理者にお手伝いいただけます。",
      };
    }

    if (path === "/api/me/ping" && method === "POST") {
      if (!mockDb.user) {
        const e = new Error("unauthorized");
        e.status = 401;
        throw e;
      }
      return { ok: true, at: new Date().toISOString() };
    }

    if (path === "/api/admin/purge-inactive" && method === "POST") {
      if (!mockDb.user || !caps(mockDb.user.role).memos) {
        const e = new Error("forbidden");
        e.status = 403;
        throw e;
      }
      const dryRun = body.execute !== true;
      const months = Number(body.months || 14);
      return {
        ok: true,
        ran: true,
        stub: false,
        months,
        dryRun,
        candidateCount: 0,
        deleted_members: 0,
        deleted_memos: 0,
        deleted_attendance: 0,
        candidates: [],
      };
    }

    if (path === "/api/line/config") {
      if (!mockDb.user || !caps(mockDb.user.role).memos) {
        const e = new Error("forbidden");
        e.status = 403;
        throw e;
      }
      if (method === "PUT") return { ok: true, stub: true };
      return {
        ok: true,
        stub: true,
        config: {
          line_connected: "0",
          line_channel_id: "",
          line_official_account_name: "",
          line_group_id: "",
        },
      };
    }

    if (path === "/api/members/delete" && method === "POST") {
      if (!mockDb.user || !caps(mockDb.user.role).memos) {
        const e = new Error("forbidden");
        e.status = 403;
        throw e;
      }
      mockDb.members = mockDb.members.filter((m) => m.id !== body.member_id);
      delete mockDb.memos[body.member_id];
      return { ok: true, deleted: body.member_id };
    }

    if (path === "/api/events/draft" && method === "POST") {
      if (!mockDb.user || !caps(mockDb.user.role).editEvents) {
        const e = new Error("forbidden");
        e.status = 403;
        throw e;
      }
      const event = {
        id: "ev-" + Date.now(),
        title: body.title,
        subtitle: body.subtitle || null,
        instructor: body.instructor || null,
        fee_yen: body.fee_yen == null || body.fee_yen === "" ? null : Number(body.fee_yen),
        bring: body.bring || "",
        body: body.body || "",
        emoji: body.emoji || "🍵",
        event_date: body.event_date || null,
        event_time: body.event_time || null,
        place: body.place || null,
        status: "draft",
        created_by: mockDb.user.id,
        host_name: mockDb.user.name,
        posted_at: null,
        return_note: null,
        is_new: false,
        fee_label:
          body.fee_yen == null || body.fee_yen === ""
            ? ""
            : Number(body.fee_yen) + "円",
      };
      mockDb.events.unshift(event);
      return { ok: true, event };
    }

    if (path === "/api/events/update" && method === "POST") {
      const ev = mockDb.events.find((e) => e.id === body.event_id);
      if (!ev) {
        const e = new Error("event_not_found");
        e.status = 404;
        throw e;
      }
      Object.assign(ev, {
        title: body.title || ev.title,
        subtitle: body.subtitle,
        instructor: body.instructor,
        fee_yen: body.fee_yen == null || body.fee_yen === "" ? null : Number(body.fee_yen),
        bring: body.bring,
        body: body.body,
        emoji: body.emoji,
        event_date: body.event_date,
        event_time: body.event_time,
        place: body.place,
        fee_label:
          body.fee_yen == null || body.fee_yen === ""
            ? ""
            : Number(body.fee_yen) + "円",
      });
      return { ok: true, event: ev };
    }

    if (path === "/api/events/submit" && method === "POST") {
      const ev = mockDb.events.find((e) => e.id === body.event_id);
      if (!ev) {
        const e = new Error("event_not_found");
        e.status = 404;
        throw e;
      }
      ev.status = "pending";
      ev.return_note = null;
      return { ok: true, event: { id: ev.id, status: "pending" } };
    }

    if (path === "/api/events/approve" && method === "POST") {
      if (!mockDb.user || !caps(mockDb.user.role).memos) {
        const e = new Error("公開承認は管理者／制作代行のみ");
        e.status = 403;
        throw e;
      }
      const ev = mockDb.events.find((e) => e.id === body.event_id);
      if (!ev) {
        const e = new Error("event_not_found");
        e.status = 404;
        throw e;
      }
      ev.status = "published";
      ev.posted_at = new Date().toISOString();
      ev.is_new = true;
      const text = "NEWイベントが追加されました☆\n「" + ev.title + "」";
      return {
        ok: true,
        event: { id: ev.id, status: "published", posted_at: ev.posted_at },
        lineNotify: { stub: true, text, skippedBecauseStub: true },
      };
    }

    if (path === "/api/events/return" && method === "POST") {
      if (!mockDb.user || !caps(mockDb.user.role).memos) {
        const e = new Error("forbidden");
        e.status = 403;
        throw e;
      }
      const ev = mockDb.events.find((e) => e.id === body.event_id);
      if (!ev) {
        const e = new Error("event_not_found");
        e.status = 404;
        throw e;
      }
      ev.status = "returned";
      ev.return_note = body.return_note || body.note || "内容を直してください";
      return { ok: true, event: { id: ev.id, status: "returned", return_note: ev.return_note } };
    }

    if (path.indexOf("/api/events") === 0 && method === "GET") {
      const q = path.includes("?") ? path.split("?")[1] : "";
      const filter = new URLSearchParams(q).get("filter");
      let list = mockDb.events.slice();
      const todayYmd = new Date().toISOString().slice(0, 10);
      function addMonths(ymd, months) {
        const d = new Date(ymd + "T00:00:00Z");
        d.setUTCMonth(d.getUTCMonth() + months);
        return d.toISOString().slice(0, 10);
      }
      const displayLimit = addMonths(todayYmd, 3);
      const noticeCutoff = Date.now() - 4 * 7 * 86400000;
      if (filter === "pending") list = list.filter((e) => e.status === "pending");
      else if (filter === "mine" && mockDb.user)
        list = list.filter((e) => e.created_by === mockDb.user.id);
      else if (filter === "all") {
        /* staff dump */
      } else if (filter === "notice") {
        list = list.filter(
          (e) =>
            e.status === "published" &&
            e.posted_at &&
            Date.parse(e.posted_at) >= noticeCutoff &&
            (!e.event_date || e.event_date <= displayLimit)
        );
      } else {
        list = list.filter(
          (e) =>
            e.status === "published" &&
            (!e.event_date || e.event_date <= displayLimit)
        );
      }
      return {
        ok: true,
        events: list,
        role: mockDb.user ? mockDb.user.role : "viewer",
        new_badge_days: 7,
        rules: {
          noticeWeeks: 4,
          displayMonthsBefore: 3,
          inputMonthsBefore: 15,
          today: todayYmd,
        },
      };
    }

    if (path === "/api/reminders" && method === "GET") {
      if (!mockDb.user || !caps(mockDb.user.role).editEvents) {
        const e = new Error("forbidden");
        e.status = 403;
        throw e;
      }
      return {
        ok: true,
        reminders: [],
        rules: { displayMonthsBefore: 3, today: new Date().toISOString().slice(0, 10) },
      };
    }

    if (path === "/api/qr/config" && method === "GET") {
      return {
        ok: true,
        appName: "そしじ庵 イベント",
        publicBaseUrl: "",
        targets: [
          {
            id: "home",
            label: "一覧／トップ",
            path: "/index.html",
            url: "",
            steps: "カメラで読み取り → Safari／ブラウザで開く → イベント一覧",
          },
          {
            id: "join",
            label: "受付・初加入",
            path: "/join.html",
            url: "",
            steps: "カメラで読み取り → Safari／ブラウザで開く → お名前を入力",
          },
        ],
        note: "モック。印刷ページが現在のオリジンを使います。",
      };
    }

    if (path === "/api/members" && method === "GET") {
      if (!mockDb.user || !caps(mockDb.user.role).proxyAttendance) {
        const e = new Error("forbidden");
        e.status = 403;
        throw e;
      }
      return { ok: true, members: mockDb.members };
    }

    if (path === "/api/members/register" && method === "POST") {
      const name = String(body.name || "").trim().slice(0, 20);
      const member = { id: "m-" + name, name, role: "member" };
      if (!mockDb.members.some((m) => m.name === name)) mockDb.members.push(member);
      return { ok: true, member };
    }

    if (path === "/api/attendance" && method === "POST") {
      const proxy = Boolean(body.proxy) || body.mode === "proxy";
      const status = ["going", "canceled", "late_cancel"].includes(body.status)
        ? body.status
        : "going";
      if (proxy) {
        if (!mockDb.user || !caps(mockDb.user.role).proxyAttendance) {
          const e = new Error("職員代行の権限がありません");
          e.status = 403;
          throw e;
        }
        if (status === "going" && !caps(mockDb.user.role).proxyGoing) {
          const e = new Error("参加の代行は管理者／制作代行のみ（入力者はキャンセル代行可）");
          e.status = 403;
          throw e;
        }
      }
      const name = String(body.member_name || body.name || "").trim();
      const member = { id: "m-" + name, name, role: "member" };
      if (!mockDb.members.some((m) => m.name === name)) mockDb.members.push(member);
      const key = body.event_id || "demo";
      mockDb.attendance[key] = mockDb.attendance[key] || [];
      mockDb.attendance[key].push({
        member_name: name,
        status,
        mode: proxy ? "proxy" : "self",
      });
      return {
        ok: true,
        mode: proxy ? "proxy" : "self",
        attendance: {
          event_id: key,
          member_id: member.id,
          member_name: name,
          status,
          registered_by: proxy && mockDb.user ? mockDb.user.member.id : member.id,
        },
      };
    }

    if (path === "/api/attendance" && method === "GET") {
      return { ok: true, attendees: [], count: 0 };
    }

    if (path.indexOf("/api/memos") === 0 && method === "GET") {
      if (!mockDb.user || !caps(mockDb.user.role).memos) {
        const e = new Error("記録メモは管理者／制作代行のみ");
        e.status = 403;
        throw e;
      }
      const q = path.indexOf("?") >= 0 ? path.split("?")[1] : "";
      const params = new URLSearchParams(q);
      const mid = params.get("member_id");
      if (mid) {
        const member =
          mockDb.members.find((m) => m.id === mid) || {
            id: mid,
            name: mid,
            role: "member",
          };
        const hist = (mockDb.attendance[""] || [])
          .concat(
            Object.keys(mockDb.attendance).flatMap((eid) =>
              (mockDb.attendance[eid] || [])
                .filter((a) => a.member_id === mid || a.member_name === member.name)
                .map((a) => ({
                  event_id: eid,
                  status: a.status,
                  event_title: eid,
                  updated_at: a.updated_at || null,
                }))
            )
          );
        return {
          ok: true,
          memo: {
            member_id: mid,
            member_name: member.name,
            body: mockDb.memos[mid] || "",
            updated_at: null,
          },
          member,
          attendance_history: hist,
        };
      }
      return {
        ok: true,
        memos: Object.keys(mockDb.memos).map((id) => ({
          member_id: id,
          body: mockDb.memos[id],
          member_name: (mockDb.members.find((m) => m.id === id) || {}).name,
        })),
      };
    }

    if (path === "/api/memos" && method === "PUT") {
      if (!mockDb.user || !caps(mockDb.user.role).memos) {
        const e = new Error("記録メモは管理者／制作代行のみ");
        e.status = 403;
        throw e;
      }
      mockDb.memos[body.member_id] = String(body.body || "");
      return { ok: true, member_id: body.member_id };
    }

    if (path === "/api/instagram/config") {
      return {
        ok: true,
        stub: true,
        config: {
          ig_default_hashtags: "#そしじ庵 #イベント",
          ig_notice_closing: "お申込みは、グループLINEのアプリからどうぞ。",
          ig_mode: "semi",
          ig_enabled: "0",
          ig_account_url: "",
        },
      };
    }

    if (path === "/api/instagram/preview") {
      const kind = body.kind === "report" ? "report" : "notice";
      const tags = body.hashtags || "#そしじ庵 #イベント";
      const title = body.title || "秋のお茶会";
      const caption =
        kind === "report"
          ? ["【開催報告】", "🍵 " + title, "", "ありがとうございました！", "", tags].join(
              "\n"
            )
          : [
              "【イベントのお知らせ】",
              "🍵 " + title,
              "",
              "📅 " + (body.event_date || ""),
              "",
              tags,
            ].join("\n");
      return { ok: true, stub: true, kind, status: "draft", caption, hashtags: tags };
    }

    if (path === "/api/instagram/media" && method === "PUT") {
      if (!mockDb.user || !caps(mockDb.user.role).memos) {
        const e = new Error("forbidden");
        e.status = 403;
        throw e;
      }
      return {
        ok: true,
        stub: true,
        kind: body.kind === "report" ? "report" : "notice",
        event_id: body.event_id,
        stored: Array.isArray(body.refs) ? body.refs.length : 0,
        apiPostEnabled: false,
      };
    }

    return { ok: false, error: "not_found", path, stub: true };
  }

  // restore mock session from token presence is weak; for mock re-login each time is fine
  // If token exists in mock mode without user, clear it
  if (usingMock() && getToken() && !mockDb.user) {
    // keep token string but user null until login in mock — clear for clarity
    setToken("");
  }

  global.AnApi = {
    getBase: () => configured || null,
    usingMock,
    getToken,
    setToken,
    health: () => request("/api/health"),
    me: () => request("/api/me"),
    login: (payload) =>
      request("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload || {}),
      }).then((data) => {
        if (data.token) setToken(data.token);
        return data;
      }),
    logout: () =>
      request("/api/auth/logout", { method: "POST" }).then((data) => {
        setToken("");
        return data;
      }),
    setMakerEnabled: (enabled) =>
      request("/api/auth/maker", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled }),
      }),
    adminSlots: () => request("/api/admin/slots"),
    clearAdminSlot: (slot) =>
      request("/api/admin/slots/clear", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slot }),
      }),
    assignAdminSlot: (slot, name) =>
      request("/api/admin/slots/assign", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slot, name }),
      }),
    policy: () => request("/api/policy"),
    lineConfig: () => request("/api/line/config"),
    saveLineConfig: (payload) =>
      request("/api/line/config", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload || {}),
      }),
    listMembers: () => request("/api/members"),
    registerMember: (name) =>
      request("/api/members/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      }),
    joinCopy: () => request("/api/join/copy"),
    join: (name) =>
      request("/api/join", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      }),
    ping: () =>
      request("/api/me/ping", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    purgeInactive: (payload) =>
      request("/api/admin/purge-inactive", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload || {}),
      }),
    deleteMember: (member_id) =>
      request("/api/members/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ member_id }),
      }),
    selfAttendance: (payload) =>
      request("/api/attendance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          Object.assign({}, payload || {}, { proxy: false, mode: "self" })
        ),
      }),
    proxyAttendance: (payload) =>
      request("/api/attendance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          Object.assign({}, payload || {}, { proxy: true, mode: "proxy" })
        ),
      }),
    listAttendance: (event_id) =>
      request("/api/attendance?event_id=" + encodeURIComponent(event_id)),
    listMemos: () => request("/api/memos"),
    getMemo: (member_id) =>
      request("/api/memos?member_id=" + encodeURIComponent(member_id)),
    saveMemo: (member_id, body) =>
      request("/api/memos", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ member_id, body }),
      }),
    listEvents: (filter) =>
      request("/api/events" + (filter ? "?filter=" + encodeURIComponent(filter) : "")),
    listReminders: () => request("/api/reminders"),
    qrConfig: () => request("/api/qr/config"),
    saveIgMedia: (payload) =>
      request("/api/instagram/media", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload || {}),
      }),
    draftEvent: (payload) =>
      request("/api/events/draft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload || {}),
      }),
    updateEvent: (payload) =>
      request("/api/events/update", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload || {}),
      }),
    submitEvent: (event_id) =>
      request("/api/events/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ event_id }),
      }),
    approveEvent: (event_id) =>
      request("/api/events/approve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ event_id }),
      }),
    returnEvent: (event_id, return_note) =>
      request("/api/events/return", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ event_id, return_note }),
      }),
    igConfig: () => request("/api/instagram/config"),
    igPreview: (payload) =>
      request("/api/instagram/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload || {}),
      }),
  };
})(window);
