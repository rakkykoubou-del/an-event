/**
 * そしじ庵イベント告知 API
 * foundation + auth-roles
 */

import {
  assignAdminSlot,
  bearerToken,
  canEditEvents,
  canManageMemos,
  canProxyAttendance,
  claimAdminSlot,
  cleanName,
  clearAdminSlot,
  isStaff,
  listAdminSlots,
  mintToken,
  passcodeFor,
  sessionSecret,
  touchLastActive,
  upsertMember,
  verifyToken,
} from "./auth.js";

/**
 * @typedef {{
 *   DB: D1Database,
 *   CORS_ORIGINS?: string,
 *   APP_ENV?: string,
 *   LINE_CHANNEL_ACCESS_TOKEN?: string,
 *   IG_ACCESS_TOKEN?: string,
 *   SESSION_SECRET?: string,
 *   ADMIN_PASSCODE?: string,
 *   EDITOR_PASSCODE?: string,
 *   MAKER_PASSCODE?: string,
 * }} Env
 */

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

/** @param {Env} env @param {string|null} origin */
function corsHeaders(env, origin) {
  const allowed = String(env.CORS_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allow =
    origin && allowed.includes(origin) ? origin : allowed[0] || "*";
  return {
    "access-control-allow-origin": allow,
    "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
    "access-control-allow-headers": "content-type, authorization",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
}

/** @param {unknown} data @param {number} status @param {Record<string,string>} extra */
function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extra },
  });
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

/** @param {Env} env @param {string[]} keys */
async function configMap(env, keys) {
  const out = {};
  for (const key of keys) {
    const row = await env.DB.prepare("SELECT value FROM config WHERE key = ?")
      .bind(key)
      .first()
      .catch(() => null);
    out[key] = row?.value ?? "";
  }
  return out;
}

async function setConfig(env, key, value) {
  await env.DB.prepare(
    `INSERT INTO config (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  )
    .bind(key, String(value))
    .run();
}

/** @param {Env} env @param {Request} request */
async function currentUser(env, request) {
  const secret = sessionSecret(env);
  const token = bearerToken(request);
  const payload = await verifyToken(token, secret);
  if (!payload || !payload.memberId) {
    return { role: "viewer", member: null, token: null };
  }
  const member = await env.DB.prepare("SELECT * FROM members WHERE id = ?")
    .bind(payload.memberId)
    .first();
  if (!member) return { role: "viewer", member: null, token: null };
  if (member.role === "maker") {
    const cfg = await configMap(env, ["maker_enabled"]);
    if (cfg.maker_enabled === "0") {
      return { role: "viewer", member: null, token: null, makerDisabled: true };
    }
  }
  if (member.role === "admin") {
    const slot = await env.DB.prepare(
      "SELECT slot FROM admin_slots WHERE member_id = ?"
    )
      .bind(member.id)
      .first();
    if (!slot) {
      return { role: "viewer", member: null, token: null, adminSlotLost: true };
    }
  }
  return { role: member.role, member, token, slot: payload.slot || null };
}

function forbid(msg = "forbidden") {
  return json({ ok: false, error: "forbidden", message: msg }, 403);
}

function unauthorized(msg = "login_required") {
  return json({ ok: false, error: "unauthorized", message: msg }, 401);
}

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
    String(
      ev[kind === "notice" ? "ig_notice_hashtags" : "ig_report_hashtags"] || ""
    ).trim() ||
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

  const lines = [
    "【イベントのお知らせ】",
    `${emoji ? emoji + " " : ""}${title}`,
    "",
  ];
  if (date) lines.push(`📅 ${date}${time ? " " + time : ""}`);
  if (place) lines.push(`📍 ${place}`);
  if (fee) lines.push(`💴 ${fee}`);
  if (bring && bring !== "なし") lines.push(`🎒 持ち物：${bring}`);
  if (ev.deadline) lines.push(`✍️ 申込締切：${ev.deadline}`);
  lines.push("", closing, "", tags);
  return { caption: lines.join("\n"), hashtags: tags };
}

async function sendLinePushStub(env, payload) {
  if (!env.LINE_CHANNEL_ACCESS_TOKEN) {
    return { ok: false, stub: true, reason: "LINE_CHANNEL_ACCESS_TOKEN unset" };
  }
  return {
    ok: false,
    stub: true,
    reason: "LINE push not enabled yet",
    preview: payload,
  };
}

async function sendInstagramStub(env, payload) {
  if (!env.IG_ACCESS_TOKEN) {
    return { ok: false, stub: true, reason: "IG_ACCESS_TOKEN unset" };
  }
  return {
    ok: false,
    stub: true,
    reason: "Instagram auto-post not enabled",
    preview: payload,
  };
}

async function purgeInactiveHook(env) {
  const row = await env.DB.prepare(
    "SELECT value FROM config WHERE key = 'purge_inactive_months'"
  )
    .first()
    .catch(() => null);
  return {
    ran: false,
    stub: true,
    months: Number(row?.value || 14),
  };
}

/** @param {Request} request @param {Env} env */
async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const user = await currentUser(env, request);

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
        sessionSecretConfigured: Boolean(sessionSecret(env)),
        adminPassConfigured: Boolean(passcodeFor(env, "admin")),
        editorPassConfigured: Boolean(passcodeFor(env, "editor")),
        makerPassConfigured: Boolean(passcodeFor(env, "maker")),
      },
    });
  }

  // --- 認証 ---
  if (path === "/api/me" && request.method === "GET") {
    if (!user.member) {
      return json({
        ok: true,
        role: "viewer",
        member: null,
        capabilities: {
          browse: true,
          editEvents: false,
          memos: false,
          proxyAttendance: false,
          manageAdmins: false,
        },
      });
    }
    return json({
      ok: true,
      role: user.role,
      member: {
        id: user.member.id,
        name: user.member.name,
        role: user.member.role,
      },
      slot: user.slot || null,
      capabilities: {
        browse: true,
        editEvents: canEditEvents(user.role),
        memos: canManageMemos(user.role),
        proxyAttendance: canProxyAttendance(user.role),
        manageAdmins: user.role === "maker" || user.role === "admin",
      },
    });
  }

  if (path === "/api/auth/login" && request.method === "POST") {
    const body = await readBody(request);
    const role = String(body.role || "");
    if (!["editor", "admin", "maker"].includes(role)) {
      return json({ ok: false, error: "bad_role" }, 400);
    }
    const nr = cleanName(body.name);
    if (!nr.ok) return json({ ok: false, error: "bad_name", message: nr.msg }, 400);

    if (role === "maker") {
      const cfg = await configMap(env, ["maker_enabled"]);
      if (cfg.maker_enabled === "0") {
        return json(
          {
            ok: false,
            error: "maker_disabled",
            message: "制作代行は無効化されています（移管後）。",
          },
          403
        );
      }
    }

    const expected = passcodeFor(env, role);
    if (!expected) {
      return json(
        {
          ok: false,
          error: "passcode_unset",
          message: "サーバにパスフレーズが未設定です。",
        },
        503
      );
    }
    if (String(body.passcode || "") !== expected) {
      return json({ ok: false, error: "bad_passcode", message: "コードが違います" }, 401);
    }

    const member = await upsertMember(env.DB, nr.name, role);
    let slot = null;
    if (role === "admin") {
      const claimed = await claimAdminSlot(env.DB, member.id);
      if (!claimed.ok) {
        return json(claimed, 403);
      }
      slot = claimed.slot;
      await env.DB.prepare("UPDATE members SET role = 'admin' WHERE id = ?")
        .bind(member.id)
        .run();
      member.role = "admin";
    }

    await touchLastActive(env.DB, member.id);

    const cfg = await configMap(env, ["session_ttl_hours"]);
    const ttl = Number(cfg.session_ttl_hours || 168);
    const token = await mintToken(
      { memberId: member.id, role: member.role, name: member.name, slot },
      sessionSecret(env),
      ttl
    );
    return json({
      ok: true,
      token,
      role: member.role,
      member: { id: member.id, name: member.name, role: member.role },
      slot,
      provisional: {
        note: "仮決め運用中。ユーザー回答で差し替え可",
        adminBootstrap: "maker_preregister",
      },
    });
  }

  if (path === "/api/auth/logout" && request.method === "POST") {
    // ステートレスJWT相当のためサーバ側失効なし。クライアントが破棄する。
    return json({ ok: true });
  }

  // 制作代行の無効化（maker 自身、または管理者）
  if (path === "/api/auth/maker" && request.method === "POST") {
    if (!canManageMemos(user.role)) return forbid();
    const body = await readBody(request);
    const enabled = body.enabled === true || body.enabled === "1" ? "1" : "0";
    // 無効化は maker または admin。再有効化は maker パスが残っていれば admin でも可（移管用）
    if (enabled === "0" && user.role !== "maker" && user.role !== "admin") {
      return forbid();
    }
    await setConfig(env, "maker_enabled", enabled);
    return json({ ok: true, maker_enabled: enabled });
  }

  // 管理者3枠
  if (path === "/api/admin/slots" && request.method === "GET") {
    if (!canManageMemos(user.role)) return forbid("管理者／制作代行のみ");
    const slots = await listAdminSlots(env.DB);
    return json({ ok: true, slots, max: 3 });
  }

  if (path === "/api/admin/slots/clear" && request.method === "POST") {
    if (user.role !== "maker" && user.role !== "admin") return forbid();
    const body = await readBody(request);
    const result = await clearAdminSlot(env.DB, body.slot, {
      restorePlaceholder: body.restorePlaceholder !== false,
    });
    if (!result.ok) return json(result, 400);
    return json(result);
  }

  // 管理者枠の差し替え（制作側仮登録 → 本番名）
  if (path === "/api/admin/slots/assign" && request.method === "POST") {
    if (user.role !== "maker" && user.role !== "admin") return forbid();
    const body = await readBody(request);
    const result = await assignAdminSlot(env.DB, body.slot, body.name);
    if (!result.ok) return json(result, 400);
    return json(result);
  }

  // 仮決めポリシー（フロント差し替え用に公開。秘密なし）
  if (path === "/api/policy" && request.method === "GET") {
    const cfg = await configMap(env, [
      "provisional_policy_version",
      "admin_bootstrap_mode",
      "editor_can_publish",
      "editor_can_manage_memos",
      "editor_can_delete_members",
      "attendance_proxy_modes",
      "inactivity_basis",
      "inactivity_touch_on",
      "ig_mode",
      "ig_api_post_enabled",
      "line_connected",
      "line_channel_id",
      "line_official_account_name",
      "line_group_id",
      "maker_enabled",
    ]);
    return json({
      ok: true,
      provisional: true,
      policy: {
        version: cfg.provisional_policy_version || "unset",
        admins: {
          mode: cfg.admin_bootstrap_mode || "maker_preregister",
          slots: 3,
          replaceableInSettings: true,
        },
        editor: {
          canDraftEdit: true,
          canPublish: cfg.editor_can_publish === "1",
          canManageMemos: cfg.editor_can_manage_memos === "1",
          canDeleteMembers: cfg.editor_can_delete_members === "1",
        },
        attendanceProxy: {
          modes: String(cfg.attendance_proxy_modes || "going,canceled").split(
            ","
          ),
          operators: ["admin", "maker"],
        },
        inactivity: {
          basis: cfg.inactivity_basis || "last_active_at",
          touchOn: String(cfg.inactivity_touch_on || "login,attendance").split(
            ","
          ),
          months: 14,
          pendingUserConfirm: true,
        },
        instagram: {
          mode: cfg.ig_mode || "semi",
          apiPostEnabled: cfg.ig_api_post_enabled === "1",
          captionCopy: true,
          reusePhotoUi: true,
        },
        line: {
          connected: cfg.line_connected === "1",
          channelId: cfg.line_channel_id || "",
          officialAccountName: cfg.line_official_account_name || "",
          groupIdSet: Boolean(cfg.line_group_id),
          stubOnly: cfg.line_connected !== "1",
        },
        makerEnabled: cfg.maker_enabled !== "0",
      },
    });
  }

  // LINE 接続設定枠（値の保存のみ。実送信はスタブ継続）
  if (path === "/api/line/config" && request.method === "GET") {
    if (!canManageMemos(user.role)) return forbid();
    const cfg = await configMap(env, [
      "line_connected",
      "line_channel_id",
      "line_official_account_name",
      "line_group_id",
    ]);
    return json({
      ok: true,
      stub: true,
      config: cfg,
      secrets: {
        lineTokenConfigured: Boolean(env.LINE_CHANNEL_ACCESS_TOKEN),
      },
      note: "公式未作成想定。接続枠のみ。送信はスタブ。",
    });
  }

  if (path === "/api/line/config" && request.method === "PUT") {
    if (!canManageMemos(user.role)) return forbid();
    const body = await readBody(request);
    const keys = [
      "line_channel_id",
      "line_official_account_name",
      "line_group_id",
      "line_connected",
    ];
    for (const k of keys) {
      if (body[k] != null) await setConfig(env, k, body[k]);
    }
    return json({ ok: true, stub: true });
  }

  // 加入者削除（管理者／制作代行。集計ではなくメモ／名簿側）
  if (path === "/api/members/delete" && request.method === "POST") {
    if (!canManageMemos(user.role)) return forbid("加入者削除は管理者／制作代行のみ");
    const body = await readBody(request);
    const memberId = String(body.member_id || "");
    if (!memberId) return json({ ok: false, error: "member_id_required" }, 400);
    if (user.member && memberId === user.member.id) {
      return json({ ok: false, error: "cannot_delete_self" }, 400);
    }
    const target = await env.DB.prepare("SELECT * FROM members WHERE id = ?")
      .bind(memberId)
      .first();
    if (!target) return json({ ok: false, error: "member_not_found" }, 404);
    if (target.role === "admin" || target.role === "maker") {
      return json(
        { ok: false, error: "cannot_delete_staff", message: "職員ロールは枠設定から外してください" },
        400
      );
    }
    await env.DB.prepare("DELETE FROM memos WHERE member_id = ?")
      .bind(memberId)
      .run();
    await env.DB.prepare("DELETE FROM attendance WHERE member_id = ?")
      .bind(memberId)
      .run();
    await env.DB.prepare("DELETE FROM members WHERE id = ?")
      .bind(memberId)
      .run();
    return json({ ok: true, deleted: memberId });
  }

  // 告知下書き（入力者可）／公開は管理者のみ（仮決め）
  if (path === "/api/events/draft" && request.method === "POST") {
    if (!canEditEvents(user.role)) return forbid();
    const body = await readBody(request);
    const title = String(body.title || "").trim();
    if (!title) return json({ ok: false, error: "title_required" }, 400);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO events (id, title, instructor, host_name, fee_yen, bring, emoji, status, event_date, event_time, deadline, place, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        title,
        body.instructor || null,
        user.member.name,
        body.fee_yen == null ? null : Number(body.fee_yen),
        body.bring || null,
        body.emoji || null,
        body.event_date || null,
        body.event_time || null,
        body.deadline || null,
        body.place || null,
        user.member.id,
        now,
        now
      )
      .run();
    await touchLastActive(env.DB, user.member.id);
    return json({ ok: true, event: { id, title, status: "draft" } });
  }

  if (path === "/api/events/submit" && request.method === "POST") {
    if (!canEditEvents(user.role)) return forbid();
    const body = await readBody(request);
    const id = String(body.event_id || "");
    const ev = await env.DB.prepare("SELECT * FROM events WHERE id = ?")
      .bind(id)
      .first();
    if (!ev) return json({ ok: false, error: "event_not_found" }, 404);
    await env.DB.prepare(
      "UPDATE events SET status = 'pending', updated_at = ? WHERE id = ?"
    )
      .bind(new Date().toISOString(), id)
      .run();
    return json({ ok: true, event: { id, status: "pending" } });
  }

  if (path === "/api/events/approve" && request.method === "POST") {
    if (!canManageMemos(user.role)) {
      return forbid("公開承認は管理者／制作代行のみ（入力者は不可・仮決め）");
    }
    const body = await readBody(request);
    const id = String(body.event_id || "");
    const ev = await env.DB.prepare("SELECT * FROM events WHERE id = ?")
      .bind(id)
      .first();
    if (!ev) return json({ ok: false, error: "event_not_found" }, 404);
    const now = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE events SET status = 'published', posted_at = ?, updated_at = ? WHERE id = ?"
    )
      .bind(now, now, id)
      .run();
    // LINE はスタブ（公式未作成想定）
    const lineCfg = await configMap(env, ["line_connected", "line_group_id"]);
    const notify = await sendLinePushStub(env, {
      to: lineCfg.line_group_id || "(unset)",
      text: `NEWイベントが追加されました☆\n「${ev.title}」`,
    });
    return json({
      ok: true,
      event: { id, status: "published", posted_at: now },
      lineNotify: {
        ...notify,
        skippedBecauseStub: lineCfg.line_connected !== "1",
      },
    });
  }

  // 公開イベント一覧（未ログイン可）
  if (path === "/api/events" && request.method === "GET") {
    const staff = isStaff(user.role);
    const q = staff
      ? "SELECT * FROM events ORDER BY event_date DESC LIMIT 100"
      : "SELECT * FROM events WHERE status = 'published' ORDER BY event_date DESC LIMIT 100";
    const rows = await env.DB.prepare(q).all().catch(() => ({ results: [] }));
    return json({ ok: true, events: rows.results || [], role: user.role });
  }

  // メンバー一覧（参加代行用）
  if (path === "/api/members" && request.method === "GET") {
    if (!canProxyAttendance(user.role)) return forbid();
    const rows = await env.DB.prepare(
      "SELECT id, name, role, last_active_at FROM members ORDER BY name LIMIT 500"
    ).all();
    return json({ ok: true, members: rows.results || [] });
  }

  // 名前だけの名簿登録（閲覧者の自己名。参加表明の主経路ではない）
  if (path === "/api/members/register" && request.method === "POST") {
    const body = await readBody(request);
    const nr = cleanName(body.name);
    if (!nr.ok) return json({ ok: false, error: "bad_name", message: nr.msg }, 400);
    const member = await upsertMember(env.DB, nr.name, "member");
    return json({
      ok: true,
      member: { id: member.id, name: member.name, role: member.role },
      note: "参加登録（出席）は管理者が代行します",
    });
  }

  // 参加代行
  if (path === "/api/attendance" && request.method === "POST") {
    if (!canProxyAttendance(user.role)) return forbid("参加代行は管理者／制作代行のみ");
    const body = await readBody(request);
    const eventId = String(body.event_id || "");
    if (!eventId) return json({ ok: false, error: "event_id_required" }, 400);
    const ev = await env.DB.prepare("SELECT id FROM events WHERE id = ?")
      .bind(eventId)
      .first();
    if (!ev) return json({ ok: false, error: "event_not_found" }, 404);
    const nr = cleanName(body.member_name || body.name);
    if (!nr.ok) return json({ ok: false, error: "bad_name", message: nr.msg }, 400);
    const member = await upsertMember(env.DB, nr.name, "member");
    const status = ["going", "canceled", "late_cancel"].includes(body.status)
      ? body.status
      : "going";
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO attendance (event_id, member_id, status, registered_by, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(event_id, member_id) DO UPDATE SET
         status = excluded.status,
         registered_by = excluded.registered_by,
         note = excluded.note,
         updated_at = excluded.updated_at`
    )
      .bind(
        eventId,
        member.id,
        status,
        user.member.id,
        String(body.note || ""),
        now,
        now
      )
      .run();
    await touchLastActive(env.DB, member.id);
    await touchLastActive(env.DB, user.member.id);
    return json({
      ok: true,
      attendance: {
        event_id: eventId,
        member_id: member.id,
        member_name: member.name,
        status,
        registered_by: user.member.id,
      },
    });
  }

  if (path === "/api/attendance" && request.method === "GET") {
    const eventId = url.searchParams.get("event_id");
    if (!eventId) return json({ ok: false, error: "event_id_required" }, 400);
    // 集計の閲覧はログイン不要でも名前一覧を出す想定だが、個人情報配慮で staff のみ詳細
    if (!isStaff(user.role) && !canProxyAttendance(user.role)) {
      // 一般は人数のみ
      const c = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM attendance WHERE event_id = ? AND status = 'going'"
      )
        .bind(eventId)
        .first();
      return json({ ok: true, count: c?.n || 0, attendees: [] });
    }
    const rows = await env.DB.prepare(
      `SELECT a.event_id, a.member_id, a.status, a.registered_by, a.updated_at, m.name AS member_name
       FROM attendance a JOIN members m ON m.id = a.member_id
       WHERE a.event_id = ? ORDER BY m.name`
    )
      .bind(eventId)
      .all();
    return json({ ok: true, attendees: rows.results || [] });
  }

  // 記録メモ（管理者／制作代行のみ）
  if (path === "/api/memos" && request.method === "GET") {
    if (!canManageMemos(user.role)) return forbid("記録メモは管理者／制作代行のみ");
    const memberId = url.searchParams.get("member_id");
    if (memberId) {
      const row = await env.DB.prepare(
        `SELECT memos.*, members.name AS member_name
         FROM memos JOIN members ON members.id = memos.member_id
         WHERE memos.member_id = ?`
      )
        .bind(memberId)
        .first();
      return json({ ok: true, memo: row || null });
    }
    const rows = await env.DB.prepare(
      `SELECT memos.member_id, memos.body, memos.updated_at, memos.updated_by, members.name AS member_name
       FROM memos JOIN members ON members.id = memos.member_id
       ORDER BY members.name LIMIT 500`
    ).all();
    return json({ ok: true, memos: rows.results || [] });
  }

  if (path === "/api/memos" && request.method === "PUT") {
    if (!canManageMemos(user.role)) return forbid("記録メモは管理者／制作代行のみ");
    const body = await readBody(request);
    const memberId = String(body.member_id || "");
    if (!memberId) return json({ ok: false, error: "member_id_required" }, 400);
    const member = await env.DB.prepare("SELECT id FROM members WHERE id = ?")
      .bind(memberId)
      .first();
    if (!member) return json({ ok: false, error: "member_not_found" }, 404);
    const now = new Date().toISOString();
    const text = String(body.body ?? "");
    await env.DB.prepare(
      `INSERT INTO memos (member_id, body, updated_by, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(member_id) DO UPDATE SET body = excluded.body, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
    )
      .bind(memberId, text, user.member.id, now)
      .run();
    return json({ ok: true, member_id: memberId, updated_at: now });
  }

  // Instagram stubs（告知プレビューは閲覧可、ジョブ投入は staff）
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
    });
  }

  if (path === "/api/instagram/preview" && request.method === "POST") {
    const body = await readBody(request);
    const kind = body.kind === "report" ? "report" : "notice";
    const cfg = await configMap(env, [
      "ig_default_hashtags",
      "ig_notice_closing",
      "ig_mode",
    ]);
    const built = buildInstagramCaption(
      kind,
      {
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
      },
      cfg
    );
    return json({
      ok: true,
      stub: true,
      kind,
      mode: cfg.ig_mode || "semi",
      status: "draft",
      ...built,
    });
  }

  if (path === "/api/instagram/jobs" && request.method === "POST") {
    if (!canManageMemos(user.role)) return forbid();
    const body = await readBody(request);
    const kind = body.kind === "report" ? "report" : "notice";
    const result = await sendInstagramStub(env, {
      kind,
      caption: String(body.caption || ""),
    });
    return json({
      ok: true,
      stub: true,
      job: { status: "draft", kind },
      publish: result,
    });
  }

  if (path === "/api/line/notify-stub" && request.method === "POST") {
    if (!canEditEvents(user.role) && !canManageMemos(user.role)) return forbid();
    const body = await readBody(request);
    const title = String(body.title || "（タイトル未設定）");
    const groupId = (await configMap(env, ["line_group_id"])).line_group_id;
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
  /** @param {Request} request @param {Env} env */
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

  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      purgeInactiveHook(env).then((r) => {
        console.log("[cron] purge hook", JSON.stringify(r));
      })
    );
  },
};
