/**
 * そしじ庵イベント告知 API（foundation）
 * - GET /api/health … Workers + D1 疎通
 * - Instagram／LINE はスタブ／フックのみ（本番接続は後続）
 */

/**
 * @typedef {{
 *   DB: D1Database,
 *   CORS_ORIGINS?: string,
 *   APP_ENV?: string,
 *   LINE_CHANNEL_ACCESS_TOKEN?: string,
 *   IG_ACCESS_TOKEN?: string,
 * }} Env
 */

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

/**
 * @param {Env} env
 * @param {string | null} origin
 */
function corsHeaders(env, origin) {
  const allowed = String(env.CORS_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allow =
    origin && allowed.includes(origin)
      ? origin
      : allowed[0] || "*";
  return {
    "access-control-allow-origin": allow,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, authorization",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
}

/**
 * @param {unknown} data
 * @param {number} status
 * @param {Record<string, string>} extra
 */
function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extra },
  });
}

/**
 * @param {Env} env
 * @param {string[]} keys
 */
async function configMap(env, keys) {
  const out = {};
  for (const key of keys) {
    const row = await env.DB.prepare(
      "SELECT value FROM config WHERE key = ?"
    )
      .bind(key)
      .first()
      .catch(() => null);
    out[key] = row?.value ?? "";
  }
  return out;
}

/**
 * 見本HTMLの igNoticeText / igReportText に相当する文面生成（サーバ側フック）
 * @param {'notice'|'report'} kind
 * @param {Record<string, unknown>} ev
 * @param {Record<string, string>} cfg
 */
function buildInstagramCaption(kind, ev, cfg) {
  const emoji = String(ev.emoji || "").trim();
  const title = String(ev.title || "（タイトル未設定）");
  const date = String(ev.event_date || "");
  const time = String(ev.event_time || "");
  const place = String(ev.place || "");
  const fee =
    ev.fee_yen == null || ev.fee_yen === ""
      ? ""
      : `${Number(ev.fee_yen)}円`;
  const bring = String(ev.bring || "");
  const tags =
    String(ev[kind === "notice" ? "ig_notice_hashtags" : "ig_report_hashtags"] || "")
      .trim() ||
    cfg.ig_default_hashtags ||
    "#そしじ庵 #イベント";
  const closing =
    cfg.ig_notice_closing || "お申込みは、グループLINEのアプリからどうぞ。";

  if (kind === "report") {
    const lines = [
      "【開催報告】",
      `${emoji ? emoji + " " : ""}${title}${date ? `（${date}）` : ""}`,
      "",
      "ご参加いただいた皆さま、ありがとうございました！",
      "",
      "（ここに、当日の様子をひとこと）",
      "",
      tags,
    ];
    return { caption: lines.join("\n"), hashtags: tags };
  }

  const lines = ["【イベントのお知らせ】", `${emoji ? emoji + " " : ""}${title}`, ""];
  if (date) lines.push(`📅 ${date}${time ? " " + time : ""}`);
  if (place) lines.push(`📍 ${place}`);
  if (fee) lines.push(`💴 ${fee}`);
  if (bring && bring !== "なし") lines.push(`🎒 持ち物：${bring}`);
  if (ev.deadline) lines.push(`✍️ 申込締切：${ev.deadline}`);
  lines.push("", closing, "", tags);
  return { caption: lines.join("\n"), hashtags: tags };
}

/**
 * Instagram Graph API 投稿スタブ（本番接続は後続）
 * @param {Env} env
 * @param {{ kind: string, caption: string }} payload
 */
async function sendInstagramStub(env, payload) {
  if (!env.IG_ACCESS_TOKEN) {
    return { ok: false, stub: true, reason: "IG_ACCESS_TOKEN unset" };
  }
  return {
    ok: false,
    stub: true,
    reason: "Instagram auto-post not enabled in foundation phase",
    preview: payload,
  };
}

/**
 * LINE Messaging API 送信スタブ（本番接続は後続）
 * @param {Env} env
 * @param {{ to: string, text: string }} payload
 */
async function sendLinePushStub(env, payload) {
  if (!env.LINE_CHANNEL_ACCESS_TOKEN) {
    return { ok: false, stub: true, reason: "LINE_CHANNEL_ACCESS_TOKEN unset" };
  }
  return {
    ok: false,
    stub: true,
    reason: "LINE push not enabled in foundation phase",
    preview: payload,
  };
}

/**
 * 14か月未利用削除の Cron フック（本実装は後続）
 * @param {Env} env
 */
async function purgeInactiveHook(env) {
  const row = await env.DB.prepare(
    "SELECT value FROM config WHERE key = 'purge_inactive_months'"
  )
    .first()
    .catch(() => null);
  const months = Number(row?.value || 14);
  return {
    ran: false,
    stub: true,
    months,
    note: "purge cron hook only; batch delete comes in join-memo-purge phase",
  };
}

/**
 * @param {Request} request
 * @param {Env} env
 */
async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (path === "/api/health" && request.method === "GET") {
    let d1 = { ok: false };
    try {
      const r = await env.DB.prepare("SELECT 1 AS ok").first();
      const tables = await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name"
      ).all();
      d1 = {
        ok: r?.ok === 1,
        tables: (tables.results || []).map((t) => t.name),
      };
    } catch (err) {
      d1 = { ok: false, error: String(err?.message || err) };
    }

    return json({
      ok: d1.ok === true,
      service: "an-event-api",
      env: env.APP_ENV || "unknown",
      time: new Date().toISOString(),
      d1,
      secrets: {
        lineTokenConfigured: Boolean(env.LINE_CHANNEL_ACCESS_TOKEN),
        igTokenConfigured: Boolean(env.IG_ACCESS_TOKEN),
      },
    });
  }

  if (path === "/api/events" && request.method === "GET") {
    return json({
      ok: true,
      stub: true,
      events: [],
      note: "events API will be implemented in announce-approve-line phase",
    });
  }

  // Instagram 設定枠（秘密は返さない）
  if (path === "/api/instagram/config" && request.method === "GET") {
    const cfg = await configMap(env, [
      "ig_account_url",
      "ig_default_hashtags",
      "ig_notice_closing",
      "ig_enabled",
      "ig_mode",
    ]);
    return json({
      ok: true,
      stub: true,
      config: cfg,
      secrets: { igTokenConfigured: Boolean(env.IG_ACCESS_TOKEN) },
      note: "auto post uses Workers Secrets; UI uses semi (copy) first",
    });
  }

  // 告知／報告文面プレビュー（準自動の第一段階用フック）
  if (path === "/api/instagram/preview" && request.method === "POST") {
    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const kind = body.kind === "report" ? "report" : "notice";
    const cfg = await configMap(env, [
      "ig_default_hashtags",
      "ig_notice_closing",
      "ig_mode",
    ]);
    const ev = {
      title: body.title,
      emoji: body.emoji,
      event_date: body.event_date || body.date,
      event_time: body.event_time || body.time,
      place: body.place,
      fee_yen: body.fee_yen,
      bring: body.bring,
      deadline: body.deadline,
      ig_notice_hashtags: body.hashtags,
      ig_report_hashtags: body.hashtags,
    };
    const built = buildInstagramCaption(kind, ev, cfg);
    return json({
      ok: true,
      stub: true,
      kind,
      mode: cfg.ig_mode || "semi",
      status: "draft",
      ...built,
      extension: {
        nextStatuses: ["draft", "ready", "posted", "failed"],
        autoPost: "not_implemented",
      },
    });
  }

  // 自動投稿スタブ（ジョブ投入の差し込み口）
  if (path === "/api/instagram/jobs" && request.method === "POST") {
    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const kind = body.kind === "report" ? "report" : "notice";
    const result = await sendInstagramStub(env, {
      kind,
      caption: String(body.caption || ""),
    });
    return json({
      ok: true,
      stub: true,
      job: {
        status: "draft",
        kind,
        note: "instagram_jobs row insert + Graph API come in a later phase",
      },
      publish: result,
    });
  }

  if (path === "/api/line/notify-stub" && request.method === "POST") {
    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const title = String(body.title || "（タイトル未設定）");
    const groupId = (
      await env.DB.prepare(
        "SELECT value FROM config WHERE key = 'line_group_id'"
      )
        .first()
        .catch(() => null)
    )?.value;
    const text = `NEWイベントが追加されました☆\n「${title}」`;
    const result = await sendLinePushStub(env, {
      to: groupId || "(config.line_group_id empty)",
      text,
    });
    return json({ ok: true, ...result, text });
  }

  return json({ ok: false, error: "not_found", path }, 404);
}

export default {
  /**
   * @param {Request} request
   * @param {Env} env
   */
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const cors = corsHeaders(env, origin);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      const res = await handleApi(request, env);
      const headers = new Headers(res.headers);
      Object.entries(cors).forEach(([k, v]) => headers.set(k, v));
      return new Response(res.body, { status: res.status, headers });
    } catch (err) {
      return json(
        { ok: false, error: "internal", message: String(err?.message || err) },
        500,
        cors
      );
    }
  },

  /**
   * Cron: 削除本実装は後続。foundation ではログ相当の no-op。
   * @param {ScheduledController} _controller
   * @param {Env} env
   * @param {ExecutionContext} ctx
   */
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      purgeInactiveHook(env).then((r) => {
        console.log("[cron] purge hook", JSON.stringify(r));
      })
    );
  },
};
