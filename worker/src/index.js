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
  canProxyCancel,
  canProxyGoing,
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

/** Asia/Tokyo の今日 YYYY-MM-DD */
function tokyoTodayYmd() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * 開催日が入力可能か（開催日の 1年3か月＝15か月前から）
 * @param {string|null|undefined} eventDate
 * @param {number} inputMonthsBefore
 */
function canInputEventDate(eventDate, inputMonthsBefore = 15) {
  if (!eventDate) return { ok: true };
  const ymd = String(eventDate).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    return { ok: false, error: "bad_event_date", message: "開催日の形式が不正です" };
  }
  // SQLite 相当: date(event_date) <= date(today, '+N months')
  const today = tokyoTodayYmd();
  const limit = addMonthsYmd(today, Number(inputMonthsBefore) || 15);
  if (ymd > limit) {
    return {
      ok: false,
      error: "too_early_to_input",
      message:
        "開催日の " +
        (inputMonthsBefore || 15) +
        " か月前から入力できます（いま入力できるのは " +
        limit +
        " まで）。",
      input_until: limit,
    };
  }
  return { ok: true };
}

/** YYYY-MM-DD に月を加算（カレンダー日。月末は丸め） */
function addMonthsYmd(ymd, months) {
  const [y, m, d] = ymd.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1, 1));
  base.setUTCMonth(base.getUTCMonth() + months);
  const last = new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)
  ).getUTCDate();
  const day = Math.min(d, last);
  const yy = base.getUTCFullYear();
  const mm = String(base.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

async function noticeRuleConfig(env) {
  const cfg = await configMap(env, [
    "notice_weeks",
    "display_months_before",
    "input_months_before",
    "new_badge_days",
    "reminder_lookback_days",
    "app_public_base_url",
    "app_name",
  ]);
  return {
    noticeWeeks: Number(cfg.notice_weeks || 4),
    displayMonthsBefore: Number(cfg.display_months_before || 3),
    inputMonthsBefore: Number(cfg.input_months_before || 15),
    newBadgeDays: Number(cfg.new_badge_days || 7),
    reminderLookbackDays: Number(cfg.reminder_lookback_days || 14),
    publicBaseUrl: String(cfg.app_public_base_url || "").replace(/\/+$/, ""),
    appName: cfg.app_name || "そしじ庵 イベント",
  };
}

/** 参加費表示（「円」付き。null は無料扱いしない＝未設定） */
function formatFeeYen(feeYen) {
  if (feeYen == null || feeYen === "") return "";
  const n = Number(feeYen);
  if (Number.isNaN(n)) return String(feeYen);
  if (n === 0) return "0円";
  return `${n}円`;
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

/**
 * 14か月（既定）未利用メンバーを少量バッチ削除。
 * 確定: 記録メモ updated_at 基準。メモ未作成なら members.created_at。
 * 職員ロールは対象外。
 * @param {Env} env
 * @param {{ months?: number, limit?: number, dryRun?: boolean }} opts
 */
async function purgeInactiveMembers(env, opts = {}) {
  const cfg = await configMap(env, [
    "purge_inactive_months",
    "purge_batch_size",
    "inactivity_basis",
  ]);
  const months = Number(opts.months ?? cfg.purge_inactive_months ?? 14);
  const limit = Math.min(
    50,
    Math.max(1, Number(opts.limit ?? cfg.purge_batch_size ?? 20))
  );
  const dryRun = Boolean(opts.dryRun);
  const cutoffArg = `-${months} months`;
  // inactivity_basis=memo_updated_at（確定）: COALESCE(memos.updated_at, members.created_at)
  const candidates = await env.DB.prepare(
    `SELECT m.id, m.name, m.role, m.last_active_at, m.created_at,
            mem.updated_at AS memo_updated_at,
            COALESCE(mem.updated_at, m.created_at) AS inactivity_at
     FROM members m
     LEFT JOIN memos mem ON mem.member_id = m.id
     WHERE m.role = 'member'
       AND datetime(COALESCE(mem.updated_at, m.created_at)) < datetime('now', ?)
     ORDER BY COALESCE(mem.updated_at, m.created_at) ASC
     LIMIT ?`
  )
    .bind(cutoffArg, limit)
    .all();
  const list = candidates.results || [];
  let deletedMembers = 0;
  let deletedMemos = 0;
  let deletedAttendance = 0;
  const deletedIds = [];

  if (!dryRun) {
    for (const m of list) {
      const a = await env.DB.prepare(
        "DELETE FROM attendance WHERE member_id = ?"
      )
        .bind(m.id)
        .run();
      deletedAttendance += a.meta?.changes || 0;
      const mem = await env.DB.prepare("DELETE FROM memos WHERE member_id = ?")
        .bind(m.id)
        .run();
      deletedMemos += mem.meta?.changes || 0;
      const del = await env.DB.prepare("DELETE FROM members WHERE id = ?")
        .bind(m.id)
        .run();
      if (del.meta?.changes) {
        deletedMembers += 1;
        deletedIds.push(m.id);
      }
    }
  } else {
    deletedIds.push(...list.map((m) => m.id));
  }

  const result = {
    ran: true,
    stub: false,
    months,
    limit,
    dryRun,
    candidateCount: list.length,
    deleted_members: dryRun ? 0 : deletedMembers,
    deleted_memos: dryRun ? 0 : deletedMemos,
    deleted_attendance: dryRun ? 0 : deletedAttendance,
    candidates: list.map((m) => ({
      id: m.id,
      name: m.name,
      inactivity_at: m.inactivity_at,
      memo_updated_at: m.memo_updated_at || null,
      created_at: m.created_at,
      basis: "memo_updated_at_or_created_at",
    })),
  };

  const logId = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO purge_log (id, months, batch_size, deleted_members, deleted_memos, deleted_attendance, dry_run, detail)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      logId,
      months,
      limit,
      result.deleted_members,
      result.deleted_memos,
      result.deleted_attendance,
      dryRun ? 1 : 0,
      JSON.stringify({ deletedIds, candidateCount: list.length })
    )
    .run()
    .catch(() => null);

  console.log("[cron] purge", JSON.stringify(result));
  return { ...result, logId };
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
          proxyGoing: false,
          proxyCancel: false,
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
        proxyGoing: canProxyGoing(user.role),
        proxyCancel: canProxyCancel(user.role),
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
        note: "運用方針はユーザー確定済み（2026-12-06）",
        adminBootstrap: "maker_preregister_abc",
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

  // 確定ポリシー（公開・秘密なし）
  if (path === "/api/policy" && request.method === "GET") {
    const cfg = await configMap(env, [
      "provisional_policy_version",
      "admin_bootstrap_mode",
      "editor_can_publish",
      "editor_can_manage_memos",
      "editor_can_delete_members",
      "attendance_proxy_modes",
      "attendance_proxy_going_roles",
      "attendance_proxy_cancel_roles",
      "inactivity_basis",
      "inactivity_touch_on",
      "ig_mode",
      "ig_api_post_enabled",
      "ig_notice_reuses_event_photos",
      "ig_report_separate_upload",
      "line_connected",
      "line_channel_id",
      "line_official_account_name",
      "line_group_id",
      "maker_enabled",
      "purge_inactive_months",
      "purge_batch_size",
      "join_notice_years_label",
      "notice_weeks",
      "display_months_before",
      "input_months_before",
      "new_badge_days",
      "app_public_base_url",
    ]);
    return json({
      ok: true,
      provisional: false,
      confirmed: true,
      policy: {
        version: cfg.provisional_policy_version || "2026-12-06-confirmed-v1",
        confirmedAt: "2026-12-06",
        admins: {
          mode: cfg.admin_bootstrap_mode || "maker_preregister_abc",
          slots: 3,
          placeholderNames: ["A", "B", "C"],
          replaceableInSettings: true,
        },
        editor: {
          canDraftEdit: true,
          canPublish: cfg.editor_can_publish === "1",
          canManageMemos: cfg.editor_can_manage_memos === "1",
          canDeleteMembers: cfg.editor_can_delete_members === "1",
          canProxyCancel: true,
        },
        attendance: {
          primary: "self",
          note: "本人基本・職員代行可",
          selfModes: ["going", "canceled"],
        },
        attendanceProxy: {
          modes: String(cfg.attendance_proxy_modes || "going,canceled").split(
            ","
          ),
          goingRoles: String(
            cfg.attendance_proxy_going_roles || "admin,maker"
          ).split(","),
          cancelRoles: String(
            cfg.attendance_proxy_cancel_roles || "editor,admin,maker"
          ).split(","),
          note: "本人登録が基本。職員は代行可（入力者はキャンセル代行のみ）",
        },
        inactivity: {
          basis: cfg.inactivity_basis || "memo_updated_at",
          fallback: "members.created_at",
          note: "記録メモの updated_at。メモ未作成なら members.created_at",
          touchOn: String(cfg.inactivity_touch_on || "memo_update").split(","),
          months: Number(cfg.purge_inactive_months || 14),
          batchSize: Number(cfg.purge_batch_size || 20),
          pendingUserConfirm: false,
        },
        join: {
          headline: "ご参加ありがとうございます。",
          yearsLabel: cfg.join_notice_years_label || "1年以上",
          selfNameEntry: true,
          attendanceIsProxyOnly: false,
          selfAttendance: true,
        },
        noticeRules: {
          noticeWeeks: Number(cfg.notice_weeks || 4),
          displayMonthsBefore: Number(cfg.display_months_before || 3),
          inputMonthsBefore: Number(cfg.input_months_before || 15),
          newBadgeDays: Number(cfg.new_badge_days || 7),
          publicBaseUrl: cfg.app_public_base_url || "",
        },
        instagram: {
          mode: cfg.ig_mode || "semi",
          apiPostEnabled: cfg.ig_api_post_enabled === "1",
          captionCopy: true,
          noticeReusesEventPhotos: cfg.ig_notice_reuses_event_photos !== "0",
          reportSeparateUpload: cfg.ig_report_separate_upload !== "0",
        },
        line: {
          connected: cfg.line_connected === "1",
          channelId: cfg.line_channel_id || "",
          officialAccountName: cfg.line_official_account_name || "",
          groupIdSet: Boolean(cfg.line_group_id),
          stubOnly: true,
          note: "公式アカウント未取得のため本番 push なし（スタブ継続）",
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

  function eventFieldsFromBody(body, hostName) {
    const title = String(body.title || "").trim();
    const feeRaw = body.fee_yen;
    let fee_yen = null;
    if (feeRaw !== "" && feeRaw != null && !Number.isNaN(Number(feeRaw))) {
      fee_yen = Number(feeRaw);
    }
    return {
      title,
      subtitle: body.subtitle != null ? String(body.subtitle).trim() || null : null,
      instructor:
        body.instructor != null ? String(body.instructor).trim() || null : null,
      host_name: hostName || null,
      fee_yen,
      bring: body.bring != null ? String(body.bring) : null,
      body: body.body != null ? String(body.body) : null,
      emoji: body.emoji != null ? String(body.emoji).trim() || null : null,
      event_date: body.event_date || null,
      event_time: body.event_time || null,
      deadline: body.deadline || null,
      place: body.place != null ? String(body.place).trim() || null : null,
      capacity:
        body.capacity === "" || body.capacity == null
          ? null
          : Number(body.capacity),
    };
  }

  // 告知下書き作成（入力者可）— 開催日は1年3か月前から入力可
  if (path === "/api/events/draft" && request.method === "POST") {
    if (!canEditEvents(user.role)) return forbid();
    const body = await readBody(request);
    const f = eventFieldsFromBody(body, user.member.name);
    if (!f.title) return json({ ok: false, error: "title_required" }, 400);
    const rules = await noticeRuleConfig(env);
    const dateOk = canInputEventDate(f.event_date, rules.inputMonthsBefore);
    if (!dateOk.ok) return json(dateOk, 400);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO events (
         id, title, subtitle, instructor, host_name, fee_yen, bring, body, emoji,
         status, event_date, event_time, deadline, place, capacity, created_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        f.title,
        f.subtitle,
        f.instructor,
        f.host_name,
        f.fee_yen,
        f.bring,
        f.body,
        f.emoji,
        f.event_date,
        f.event_time,
        f.deadline,
        f.place,
        f.capacity,
        user.member.id,
        now,
        now
      )
      .run();
    await touchLastActive(env.DB, user.member.id);
    const event = await env.DB.prepare("SELECT * FROM events WHERE id = ?")
      .bind(id)
      .first();
    return json({ ok: true, event, rules: {
      inputMonthsBefore: rules.inputMonthsBefore,
      displayMonthsBefore: rules.displayMonthsBefore,
    } });
  }

  // 下書き／差し戻しの更新
  if (path === "/api/events/update" && request.method === "POST") {
    if (!canEditEvents(user.role)) return forbid();
    const body = await readBody(request);
    const id = String(body.event_id || body.id || "");
    const ev = await env.DB.prepare("SELECT * FROM events WHERE id = ?")
      .bind(id)
      .first();
    if (!ev) return json({ ok: false, error: "event_not_found" }, 404);
    const isOwner = ev.created_by === user.member.id;
    if (!canManageMemos(user.role) && !isOwner) return forbid();
    if (!canManageMemos(user.role) && !["draft", "returned"].includes(ev.status)) {
      return json(
        { ok: false, error: "not_editable", message: "公開中・承認待ちは入力者では直せません" },
        400
      );
    }
    const f = eventFieldsFromBody(body, ev.host_name || user.member.name);
    if (!f.title) return json({ ok: false, error: "title_required" }, 400);
    const rules = await noticeRuleConfig(env);
    const dateOk = canInputEventDate(f.event_date, rules.inputMonthsBefore);
    if (!dateOk.ok) return json(dateOk, 400);
    const now = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE events SET
         title=?, subtitle=?, instructor=?, fee_yen=?, bring=?, body=?, emoji=?,
         event_date=?, event_time=?, deadline=?, place=?, capacity=?, updated_at=?
       WHERE id=?`
    )
      .bind(
        f.title,
        f.subtitle,
        f.instructor,
        f.fee_yen,
        f.bring,
        f.body,
        f.emoji,
        f.event_date,
        f.event_time,
        f.deadline,
        f.place,
        f.capacity,
        now,
        id
      )
      .run();
    await touchLastActive(env.DB, user.member.id);
    const event = await env.DB.prepare("SELECT * FROM events WHERE id = ?")
      .bind(id)
      .first();
    return json({ ok: true, event });
  }

  if (path === "/api/events/submit" && request.method === "POST") {
    if (!canEditEvents(user.role)) return forbid();
    const body = await readBody(request);
    const id = String(body.event_id || "");
    const ev = await env.DB.prepare("SELECT * FROM events WHERE id = ?")
      .bind(id)
      .first();
    if (!ev) return json({ ok: false, error: "event_not_found" }, 404);
    const isOwner = ev.created_by === user.member.id;
    if (!canManageMemos(user.role) && !isOwner) return forbid();
    if (!["draft", "returned"].includes(ev.status) && !canManageMemos(user.role)) {
      return json({ ok: false, error: "bad_status" }, 400);
    }
    const rules = await noticeRuleConfig(env);
    const dateOk = canInputEventDate(ev.event_date, rules.inputMonthsBefore);
    if (!dateOk.ok) return json(dateOk, 400);
    const now = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE events SET status = 'pending', return_note = NULL, updated_at = ? WHERE id = ?"
    )
      .bind(now, id)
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
    if (ev.status !== "pending" && ev.status !== "draft") {
      return json(
        { ok: false, error: "bad_status", message: "承認待ち（または下書き）のみ公開できます" },
        400
      );
    }
    const now = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE events SET status = 'published', posted_at = ?, return_note = NULL, updated_at = ? WHERE id = ?"
    )
      .bind(now, now, id)
      .run();

    const lineCfg = await configMap(env, ["line_connected", "line_group_id"]);
    const text = `NEWイベントが追加されました☆\n「${ev.title}」`;
    const notify = await sendLinePushStub(env, {
      to: lineCfg.line_group_id || "(unset)",
      text,
    });
    const logId = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO line_notify_log (id, event_id, kind, to_target, text, stub, ok, detail, created_by, created_at)
       VALUES (?, ?, 'approve_push', ?, ?, 1, ?, ?, ?, ?)`
    )
      .bind(
        logId,
        id,
        lineCfg.line_group_id || "(unset)",
        text,
        notify.ok ? 1 : 0,
        JSON.stringify(notify),
        user.member.id,
        now
      )
      .run();
    console.log("[line-notify-stub]", JSON.stringify({ event_id: id, text, notify }));

    return json({
      ok: true,
      event: { id, status: "published", posted_at: now },
      lineNotify: {
        ...notify,
        text,
        logId,
        skippedBecauseStub: lineCfg.line_connected !== "1",
      },
    });
  }

  // 差し戻し
  if (path === "/api/events/return" && request.method === "POST") {
    if (!canManageMemos(user.role)) return forbid("差し戻しは管理者／制作代行のみ");
    const body = await readBody(request);
    const id = String(body.event_id || "");
    const note = String(body.return_note || body.note || "").trim();
    const ev = await env.DB.prepare("SELECT * FROM events WHERE id = ?")
      .bind(id)
      .first();
    if (!ev) return json({ ok: false, error: "event_not_found" }, 404);
    if (ev.status !== "pending") {
      return json({ ok: false, error: "bad_status", message: "承認待ちのみ差し戻せます" }, 400);
    }
    const now = new Date().toISOString();
    await env.DB.prepare(
      "UPDATE events SET status = 'returned', return_note = ?, updated_at = ? WHERE id = ?"
    )
      .bind(note || "内容を直してください", now, id)
      .run();
    return json({
      ok: true,
      event: { id, status: "returned", return_note: note || "内容を直してください" },
    });
  }

  if (path === "/api/line/notify-log" && request.method === "GET") {
    if (!canManageMemos(user.role)) return forbid();
    const rows = await env.DB.prepare(
      "SELECT * FROM line_notify_log ORDER BY created_at DESC LIMIT 50"
    ).all();
    return json({ ok: true, logs: rows.results || [] });
  }

  // イベント一覧
  // filter: notice|published|pending|mine|all
  // 一般: 公開＋開催日の3か月前から表示。お知らせは公開日直近 N 週間
  if (path === "/api/events" && request.method === "GET") {
    const filter = url.searchParams.get("filter"); // notice|published|pending|mine|all
    const rules = await noticeRuleConfig(env);
    const newDays = rules.newBadgeDays;
    const displayMonths = rules.displayMonthsBefore;
    const noticeWeeks = rules.noticeWeeks;
    let rows;
    if (filter === "pending") {
      if (!canManageMemos(user.role)) return forbid();
      rows = await env.DB.prepare(
        "SELECT * FROM events WHERE status = 'pending' ORDER BY updated_at DESC LIMIT 100"
      ).all();
    } else if (filter === "mine") {
      if (!canEditEvents(user.role)) return forbid();
      rows = await env.DB.prepare(
        "SELECT * FROM events WHERE created_by = ? ORDER BY updated_at DESC LIMIT 100"
      )
        .bind(user.member.id)
        .all();
    } else if (filter === "all" && isStaff(user.role)) {
      rows = await env.DB.prepare(
        "SELECT * FROM events ORDER BY COALESCE(event_date, created_at) DESC LIMIT 100"
      ).all();
    } else if (filter === "notice") {
      // お知らせ: 公開日基準で直近 notice_weeks 週間＋表示期間内
      // SQLite は weeks 修飾子非対応のため days に換算
      const noticeDays = Math.max(1, Math.round(noticeWeeks * 7));
      rows = await env.DB.prepare(
        `SELECT * FROM events
         WHERE status = 'published'
           AND posted_at IS NOT NULL
           AND datetime(posted_at) >= datetime('now', ?)
           AND (
             event_date IS NULL
             OR date(event_date, ?) <= date('now')
           )
         ORDER BY posted_at DESC, event_date DESC
         LIMIT 100`
      )
        .bind(`-${noticeDays} days`, `-${displayMonths} months`)
        .all();
    } else {
      // 既定＝公開一覧（今月カレンダー等）: 開催日の displayMonths 前から
      rows = await env.DB.prepare(
        `SELECT * FROM events
         WHERE status = 'published'
           AND (
             event_date IS NULL
             OR date(event_date, ?) <= date('now')
           )
         ORDER BY COALESCE(event_date, posted_at) ASC, posted_at DESC
         LIMIT 100`
      )
        .bind(`-${displayMonths} months`)
        .all();
    }
    const today = tokyoTodayYmd();
    const displayLimit = addMonthsYmd(today, displayMonths);
    const events = (rows.results || []).map((ev) => {
      let isNew = false;
      if (ev.status === "published" && ev.posted_at) {
        const t = Date.parse(ev.posted_at);
        if (!Number.isNaN(t)) {
          isNew = Date.now() - t < newDays * 86400000;
        }
      }
      // 開催日が displayLimit 以下なら表示期間内（開催日の N か月前〜）
      const displayOpen =
        !ev.event_date || String(ev.event_date).slice(0, 10) <= displayLimit;
      return {
        ...ev,
        is_new: isNew,
        fee_label: formatFeeYen(ev.fee_yen),
        display_open: displayOpen,
      };
    });
    return json({
      ok: true,
      events,
      role: user.role,
      new_badge_days: newDays,
      rules: {
        noticeWeeks,
        displayMonthsBefore: displayMonths,
        inputMonthsBefore: rules.inputMonthsBefore,
        today,
      },
    });
  }

  // 入力者／管理者向け: 表示開始（3か月前）到達リマインド（アプリ内）
  if (path === "/api/reminders" && request.method === "GET") {
    if (!canEditEvents(user.role) && !canManageMemos(user.role)) {
      return forbid();
    }
    const rules = await noticeRuleConfig(env);
    const lookback = rules.reminderLookbackDays;
    const displayMonths = rules.displayMonthsBefore;
    // 表示開始日 = event_date - displayMonths が直近 lookback 日以内、またはこれから7日以内
    const rows = await env.DB.prepare(
      `SELECT id, title, event_date, event_time, status, posted_at, host_name,
              date(event_date, ?) AS display_start
       FROM events
       WHERE status IN ('published', 'pending', 'draft')
         AND event_date IS NOT NULL
         AND (
           (date(event_date, ?) <= date('now')
            AND date(event_date, ?) >= date('now', ?))
           OR
           (date(event_date, ?) > date('now')
            AND date(event_date, ?) <= date('now', '+7 days'))
         )
       ORDER BY display_start ASC
       LIMIT 50`
    )
      .bind(
        `-${displayMonths} months`,
        `-${displayMonths} months`,
        `-${displayMonths} months`,
        `-${lookback} days`,
        `-${displayMonths} months`,
        `-${displayMonths} months`
      )
      .all();
    const items = (rows.results || []).map((r) => {
      const start = r.display_start;
      const today = tokyoTodayYmd();
      let kind = "display_soon";
      let message = `「${r.title}」の一般表示・申込開始（開催 ${displayMonths} か月前）が近づいています（開始目安: ${start}）。`;
      if (start && start <= today) {
        kind = "display_opened";
        message = `「${r.title}」が一般表示・申込開始になりました（開催日 ${r.event_date}／開始目安 ${start}）。`;
      }
      return {
        event_id: r.id,
        title: r.title,
        event_date: r.event_date,
        status: r.status,
        display_start: start,
        kind,
        message,
      };
    });
    return json({
      ok: true,
      reminders: items,
      rules: {
        displayMonthsBefore: displayMonths,
        reminderLookbackDays: lookback,
        today: tokyoTodayYmd(),
      },
    });
  }

  // QR印刷用の公開URL（秘密なし）
  if (path === "/api/qr/config" && request.method === "GET") {
    const rules = await noticeRuleConfig(env);
    let base = rules.publicBaseUrl;
    if (!base) {
      // 開発時フォールバック: フロントが自分の origin を使う前提
      base = "";
    }
    return json({
      ok: true,
      appName: rules.appName,
      publicBaseUrl: base,
      targets: [
        {
          id: "home",
          label: "一覧／トップ",
          path: "/index.html",
          url: base ? base + "/index.html" : "",
          steps: "カメラで読み取り → Safari／ブラウザで開く → イベント一覧",
        },
        {
          id: "join",
          label: "受付・初加入",
          path: "/join.html",
          url: base ? base + "/join.html" : "",
          steps: "カメラで読み取り → Safari／ブラウザで開く → お名前を入力",
        },
      ],
      note: "本番URLは config.app_public_base_url に設定。未設定時は印刷ページが現在のオリジンを使います。",
    });
  }

  // メンバー一覧（参加代行用）
  if (path === "/api/members" && request.method === "GET") {
    if (!canProxyAttendance(user.role)) return forbid();
    const rows = await env.DB.prepare(
      "SELECT id, name, role, last_active_at FROM members ORDER BY name LIMIT 500"
    ).all();
    return json({ ok: true, members: rows.results || [] });
  }

  // 公開: 初加入案内文（受付説明に「目安」括弧は書かない）
  if (path === "/api/join/copy" && request.method === "GET") {
    const cfg = await configMap(env, [
      "join_notice_years_label",
      "join_notice_detail",
      "purge_inactive_months",
    ]);
    const months = Number(cfg.purge_inactive_months || 14);
    const stripMeyasu = (s) =>
      String(s || "").replace(/（目安[^）]*）/g, "").replace(/\s+/g, " ").trim();
    const detailDefault =
      "しばらくアプリをご利用にならない場合、参加の記録やメモは自動で消えることがあります。";
    return json({
      ok: true,
      headline: "ご参加ありがとうございます。",
      notice: {
        years_label: cfg.join_notice_years_label || "1年以上",
        detail: stripMeyasu(cfg.join_notice_detail) || detailDefault,
        purge_months: months,
        small:
          "ご注意: " +
          (cfg.join_notice_years_label || "1年以上") +
          "ご利用がない場合、参加の記録やメモは自動で削除されることがあります。",
        name_hint:
          "お名前は平仮名・漢字どちらでも構いません。下の名前に限らず、苗字のみ・ニックネームも登録できます。",
      },
    });
  }

  // 公開: 初加入（名前自己入力。出席登録ではない）
  if (path === "/api/join" && request.method === "POST") {
    const body = await readBody(request);
    const nr = cleanName(body.name);
    if (!nr.ok) return json({ ok: false, error: "bad_name", message: nr.msg }, 400);
    const existing = await env.DB.prepare(
      "SELECT id, name, role FROM members WHERE name = ?"
    )
      .bind(nr.name)
      .first();
    const member = await upsertMember(env.DB, nr.name, "member");
    const cfg = await configMap(env, [
      "join_notice_years_label",
      "join_notice_detail",
      "purge_inactive_months",
    ]);
    const months = Number(cfg.purge_inactive_months || 14);
    const stripMeyasu = (s) =>
      String(s || "").replace(/（目安[^）]*）/g, "").replace(/\s+/g, " ").trim();
    return json({
      ok: true,
      is_new: !existing,
      member: {
        id: member.id,
        name: member.name,
        role: member.role,
        last_active_at: member.last_active_at,
      },
      message: {
        headline: "ご参加ありがとうございます。",
        notice_small:
          "ご注意: " +
          (cfg.join_notice_years_label || "1年以上") +
          "ご利用がない場合、参加の記録やメモは自動で削除されることがあります。",
        detail:
          stripMeyasu(cfg.join_notice_detail) ||
          "しばらくアプリをご利用にならない場合、参加の記録やメモは自動で消えることがあります。",
      },
      note: "参加／キャンセルは本人登録が基本です。管理者も変更できます。",
    });
  }

  // ログイン中: 最終利用を更新（開いたとき）
  if (path === "/api/me/ping" && request.method === "POST") {
    if (!user.member) return unauthorized();
    await touchLastActive(env.DB, user.member.id);
    return json({ ok: true, at: new Date().toISOString() });
  }

  // 名前だけの名簿登録（互換。参加表明の主経路ではない）
  if (path === "/api/members/register" && request.method === "POST") {
    const body = await readBody(request);
    const nr = cleanName(body.name);
    if (!nr.ok) return json({ ok: false, error: "bad_name", message: nr.msg }, 400);
    const member = await upsertMember(env.DB, nr.name, "member");
    return json({
      ok: true,
      member: { id: member.id, name: member.name, role: member.role },
      note: "参加／キャンセルは本人登録が基本です。管理者も変更できます。",
    });
  }

  // 管理者: 未利用削除の手動実行／ドライラン（短い閾値で試験可）
  // 既定は dry_run。本削除は execute:true のときのみ。
  if (path === "/api/admin/purge-inactive" && request.method === "POST") {
    if (!user.member || (user.role !== "admin" && user.role !== "maker")) {
      return forbid("未利用削除の手動実行は管理者／制作代行のみ");
    }
    const body = await readBody(request);
    const months =
      body.months != null && body.months !== ""
        ? Number(body.months)
        : undefined;
    const limit =
      body.limit != null && body.limit !== "" ? Number(body.limit) : undefined;
    const dryRun = body.execute !== true;
    const result = await purgeInactiveMembers(env, {
      months: Number.isFinite(months) ? months : undefined,
      limit: Number.isFinite(limit) ? limit : undefined,
      dryRun,
    });
    return json({ ok: true, ...result });
  }

  // 参加／キャンセル（本人基本＋職員代行可）
  if (path === "/api/attendance" && request.method === "POST") {
    const body = await readBody(request);
    const eventId = String(body.event_id || "");
    if (!eventId) return json({ ok: false, error: "event_id_required" }, 400);
    const ev = await env.DB.prepare("SELECT id, status FROM events WHERE id = ?")
      .bind(eventId)
      .first();
    if (!ev) return json({ ok: false, error: "event_not_found" }, 404);
    const nr = cleanName(body.member_name || body.name);
    if (!nr.ok) return json({ ok: false, error: "bad_name", message: nr.msg }, 400);
    const status = ["going", "canceled", "late_cancel"].includes(body.status)
      ? body.status
      : "going";
    const proxy = Boolean(body.proxy) || body.mode === "proxy";
    const isProxyStaff = canProxyAttendance(user.role);
    // 本人: ログイン不要で名前自己入力。職員代行は proxy フラグ＋権限
    if (proxy) {
      if (!isProxyStaff) {
        return forbid("職員代行の権限がありません（本人登録は proxy なしでどうぞ）");
      }
      if (status === "going" && !canProxyGoing(user.role)) {
        return forbid("参加の代行は管理者／制作代行のみ（入力者はキャンセル代行可）");
      }
      if (
        (status === "canceled" || status === "late_cancel") &&
        !canProxyCancel(user.role)
      ) {
        return forbid("キャンセル代行の権限がありません");
      }
    } else if (ev.status !== "published" && !isProxyStaff) {
      return json(
        {
          ok: false,
          error: "not_open",
          message: "公開中の行事のみ、ご本人が参加／キャンセルできます",
        },
        400
      );
    }
    const member = await upsertMember(env.DB, nr.name, "member");
    const now = new Date().toISOString();
    const registeredBy = proxy && user.member ? user.member.id : member.id;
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
        registeredBy,
        String(body.note || (proxy ? "staff_proxy" : "self")),
        now,
        now
      )
      .run();
    await touchLastActive(env.DB, member.id);
    if (proxy && user.member) await touchLastActive(env.DB, user.member.id);
    return json({
      ok: true,
      mode: proxy ? "proxy" : "self",
      attendance: {
        event_id: eventId,
        member_id: member.id,
        member_name: member.name,
        status,
        registered_by: registeredBy,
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

  // 記録メモ（管理者／制作代行のみ）＋参加履歴
  if (path === "/api/memos" && request.method === "GET") {
    if (!canManageMemos(user.role)) return forbid("記録メモは管理者／制作代行のみ");
    const memberId = url.searchParams.get("member_id");
    if (memberId) {
      const member = await env.DB.prepare(
        "SELECT id, name, role, last_active_at, created_at FROM members WHERE id = ?"
      )
        .bind(memberId)
        .first();
      if (!member) return json({ ok: false, error: "member_not_found" }, 404);
      const row = await env.DB.prepare(
        `SELECT memos.*, members.name AS member_name
         FROM memos JOIN members ON members.id = memos.member_id
         WHERE memos.member_id = ?`
      )
        .bind(memberId)
        .first();
      const history = await env.DB.prepare(
        `SELECT a.event_id, a.status, a.updated_at, e.title AS event_title,
                e.event_date, e.event_time, e.status AS event_status
         FROM attendance a
         LEFT JOIN events e ON e.id = a.event_id
         WHERE a.member_id = ?
         ORDER BY COALESCE(e.event_date, a.updated_at) DESC
         LIMIT 100`
      )
        .bind(memberId)
        .all();
      return json({
        ok: true,
        memo: row || {
          member_id: memberId,
          member_name: member.name,
          body: "",
          updated_at: null,
          updated_by: null,
        },
        member,
        attendance_history: history.results || [],
      });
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

  // IG 写真参照の保存（バイナリなし）。告知=既存写真欄可、報告=別枠
  if (path === "/api/instagram/media" && request.method === "PUT") {
    if (!canManageMemos(user.role)) return forbid();
    const body = await readBody(request);
    const eventId = String(body.event_id || "");
    if (!eventId) return json({ ok: false, error: "event_id_required" }, 400);
    const ev = await env.DB.prepare("SELECT id FROM events WHERE id = ?")
      .bind(eventId)
      .first();
    if (!ev) return json({ ok: false, error: "event_not_found" }, 404);
    const kind = body.kind === "report" ? "report" : "notice";
    const refs = Array.isArray(body.refs) ? body.refs : [];
    const payload = JSON.stringify({
      refs,
      updated_at: new Date().toISOString(),
      updated_by: user.member.id,
      note:
        kind === "notice"
          ? "告知写真はイベント既存写真欄を流用可"
          : "開催報告写真は告知と別枠",
    });
    if (kind === "report") {
      await env.DB.prepare(
        "UPDATE events SET ig_report_media_json = ?, updated_at = ? WHERE id = ?"
      )
        .bind(payload, new Date().toISOString(), eventId)
        .run();
    } else if (body.reuse_event_photos) {
      await env.DB.prepare(
        "UPDATE events SET event_photos_json = ?, ig_notice_media_json = ?, updated_at = ? WHERE id = ?"
      )
        .bind(payload, payload, new Date().toISOString(), eventId)
        .run();
    } else {
      await env.DB.prepare(
        "UPDATE events SET ig_notice_media_json = ?, updated_at = ? WHERE id = ?"
      )
        .bind(payload, new Date().toISOString(), eventId)
        .run();
    }
    return json({
      ok: true,
      stub: true,
      kind,
      event_id: eventId,
      stored: refs.length,
      apiPostEnabled: false,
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
      purgeInactiveMembers(env, { dryRun: false }).then((r) => {
        console.log("[cron] purgeInactive", JSON.stringify(r));
      })
    );
  },
};
