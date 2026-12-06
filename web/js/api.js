/**
 * Workers API クライアント（foundation スタブ）
 * 本番URLは window.__API_BASE__ または meta[name="api-base"] で上書き。
 * 未設定時はモック応答を返し、画面骨格をローカルでも確認できる。
 */
(function (global) {
  const meta = document.querySelector('meta[name="api-base"]');
  const configured =
    (global.__API_BASE__ && String(global.__API_BASE__).trim()) ||
    (meta && meta.content && meta.content.trim()) ||
    "";

  function usingMock() {
    return !configured;
  }

  async function request(path, options) {
    if (usingMock()) {
      return mock(path, options);
    }
    const url = configured.replace(/\/+$/, "") + path;
    const res = await fetch(url, {
      ...options,
      headers: {
        accept: "application/json",
        ...(options && options.headers),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || res.statusText || "request_failed");
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function mock(path) {
    await new Promise((r) => setTimeout(r, 120));
    if (path === "/api/health") {
      return {
        ok: true,
        service: "an-event-api",
        env: "mock",
        time: new Date().toISOString(),
        d1: { ok: true, tables: ["(local mock)"] },
        secrets: { lineTokenConfigured: false },
        stub: true,
      };
    }
    if (path === "/api/events") {
      return {
        ok: true,
        stub: true,
        events: [],
        note: "API_BASE 未設定のためモックです",
      };
    }
    if (path === "/api/instagram/config") {
      return {
        ok: true,
        stub: true,
        config: {
          ig_account_url: "",
          ig_default_hashtags: "#そしじ庵 #イベント",
          ig_notice_closing: "お申込みは、グループLINEのアプリからどうぞ。",
          ig_enabled: "0",
          ig_mode: "semi",
        },
        secrets: { igTokenConfigured: false },
      };
    }
    if (path === "/api/instagram/preview") {
      const body = (options && options.body && JSON.parse(options.body)) || {};
      const kind = body.kind === "report" ? "report" : "notice";
      const tags = body.hashtags || "#そしじ庵 #イベント";
      const title = body.title || "（サンプル）お茶会";
      const caption =
        kind === "report"
          ? [
              "【開催報告】",
              "🍵 " + title + "（" + (body.event_date || "日付未設定") + "）",
              "",
              "ご参加いただいた皆さま、ありがとうございました！",
              "",
              "（ここに、当日の様子をひとこと）",
              "",
              tags,
            ].join("\n")
          : [
              "【イベントのお知らせ】",
              "🍵 " + title,
              "",
              "📅 " + (body.event_date || "日付未設定"),
              body.place ? "📍 " + body.place : null,
              body.fee_yen != null ? "💴 " + body.fee_yen + "円" : null,
              "",
              "お申込みは、グループLINEのアプリからどうぞ。",
              "",
              tags,
            ]
              .filter(Boolean)
              .join("\n");
      return {
        ok: true,
        stub: true,
        kind,
        mode: "semi",
        status: "draft",
        caption,
        hashtags: tags,
      };
    }
    return { ok: false, error: "not_found", path, stub: true };
  }

  global.AnApi = {
    getBase: () => configured || null,
    usingMock,
    health: () => request("/api/health"),
    listEvents: () => request("/api/events"),
    igConfig: () => request("/api/instagram/config"),
    igPreview: (payload) =>
      request("/api/instagram/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload || {}),
      }),
  };
})(window);
