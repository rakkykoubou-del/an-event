/**
 * 簡易認証（パスフレーズ＋HMAC セッション）
 * ロール: viewer(未ログイン) / member / editor / admin / maker
 */

const enc = new TextEncoder();

/** @param {ArrayBuffer|Uint8Array} buf */
function b64url(buf) {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlJson(obj) {
  return b64url(enc.encode(JSON.stringify(obj)));
}

function fromB64url(str) {
  const pad = "=".repeat((4 - (str.length % 4)) % 4);
  const b64 = (str + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * @param {string} secret
 * @param {string} message
 */
async function hmacSign(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return b64url(sig);
}

/**
 * @param {import('./index.js').Env | Record<string, string>} env
 */
export function sessionSecret(env) {
  return (
    env.SESSION_SECRET ||
    (env.APP_ENV === "development" ? "dev-session-secret-change-me" : "")
  );
}

/**
 * @param {Record<string, string|undefined>} env
 * @param {'editor'|'admin'|'maker'} role
 */
export function passcodeFor(env, role) {
  if (role === "editor") {
    return (
      env.EDITOR_PASSCODE ||
      (env.APP_ENV === "development" ? "editor-demo" : "")
    );
  }
  if (role === "admin") {
    return (
      env.ADMIN_PASSCODE ||
      (env.APP_ENV === "development" ? "admin-demo" : "")
    );
  }
  if (role === "maker") {
    return (
      env.MAKER_PASSCODE ||
      (env.APP_ENV === "development" ? "maker-demo" : "")
    );
  }
  return "";
}

/** 名前は本人の判断で自由（平仮名・漢字・カタカナ・記号・英字。苗字のみ／ニックネーム可。漢字フルネーム必須にしない） */
export function cleanName(raw) {
  const name = String(raw || "")
    .replace(/[\s\u3000]+/g, " ")
    .trim()
    .slice(0, 20);
  if (!name) return { ok: false, msg: "名前を入力してください" };
  return { ok: true, name };
}

export function isStaff(role) {
  return role === "editor" || role === "admin" || role === "maker";
}

export function canManageMemos(role) {
  return role === "admin" || role === "maker";
}

/** 参加（going）代行: 管理者／制作代行 */
export function canProxyGoing(role) {
  return role === "admin" || role === "maker";
}

/** キャンセル代行: 入力者／管理者／制作代行（確定） */
export function canProxyCancel(role) {
  return role === "editor" || role === "admin" || role === "maker";
}

/** いずれかの代行 UI を出せるか */
export function canProxyAttendance(role) {
  return canProxyGoing(role) || canProxyCancel(role);
}

export function canEditEvents(role) {
  return role === "editor" || role === "admin" || role === "maker";
}

/**
 * @param {object} payload
 * @param {string} secret
 * @param {number} ttlHours
 */
export async function mintToken(payload, secret, ttlHours = 168) {
  if (!secret) throw new Error("SESSION_SECRET unset");
  const body = {
    ...payload,
    exp: Date.now() + ttlHours * 3600 * 1000,
  };
  const data = b64urlJson(body);
  const sig = await hmacSign(secret, data);
  return `${data}.${sig}`;
}

/**
 * @param {string|null} token
 * @param {string} secret
 */
export async function verifyToken(token, secret) {
  if (!token || !secret) return null;
  const parts = String(token).split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expect = await hmacSign(secret, data);
  if (sig !== expect) return null;
  try {
    const json = JSON.parse(new TextDecoder().decode(fromB64url(data)));
    if (!json || !json.exp || Date.now() > Number(json.exp)) return null;
    return json;
  } catch {
    return null;
  }
}

/**
 * @param {Request} request
 */
export function bearerToken(request) {
  const h = request.headers.get("Authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : null;
}

/**
 * @param {D1Database} db
 * @param {string} name
 * @param {string} role
 */
export async function upsertMember(db, name, role) {
  const existing = await db
    .prepare("SELECT * FROM members WHERE name = ?")
    .bind(name)
    .first();
  const now = new Date().toISOString();
  if (existing) {
    // ロール昇格のみ（member→editor 等）。admin 枠は別途。
    const nextRole =
      roleRank(role) >= roleRank(existing.role) ? role : existing.role;
    await db
      .prepare(
        "UPDATE members SET role = ?, last_active_at = ?, updated_at = ? WHERE id = ?"
      )
      .bind(nextRole, now, now, existing.id)
      .run();
    return { ...existing, role: nextRole, last_active_at: now };
  }
  const id = crypto.randomUUID();
  await db
    .prepare(
      "INSERT INTO members (id, name, role, last_active_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
    )
    .bind(id, name, role, now, now, now)
    .run();
  return { id, name, role, last_active_at: now, created_at: now, updated_at: now };
}

function roleRank(role) {
  return { member: 0, editor: 1, admin: 2, maker: 3 }[role] ?? -1;
}

function isPlaceholderId(id) {
  return String(id || "").startsWith("admin-slot-") && String(id).endsWith("-placeholder");
}

/**
 * 管理者ちょうど3枠。
 * 仮決め: 制作側がプレースホルダを仮登録し、ログインまたは設定画面で差し替え可。
 * @param {D1Database} db
 * @param {string} memberId
 */
export async function claimAdminSlot(db, memberId) {
  const mine = await db
    .prepare("SELECT slot FROM admin_slots WHERE member_id = ?")
    .bind(memberId)
    .first();
  if (mine) {
    await db
      .prepare(
        "UPDATE admin_slots SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE slot = ?"
      )
      .bind(mine.slot)
      .run();
    return { ok: true, slot: mine.slot, reused: true };
  }
  const empty = await db
    .prepare(
      "SELECT slot FROM admin_slots WHERE member_id IS NULL ORDER BY slot LIMIT 1"
    )
    .first();
  if (empty) {
    await db
      .prepare(
        "UPDATE admin_slots SET member_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE slot = ?"
      )
      .bind(memberId, empty.slot)
      .run();
    return { ok: true, slot: empty.slot, reused: false, replacedPlaceholder: false };
  }
  // プレースホルダ枠を差し替え（仮登録→本番名）
  const ph = await db
    .prepare(
      `SELECT s.slot, s.member_id FROM admin_slots s
       WHERE s.member_id LIKE 'admin-slot-%-placeholder'
       ORDER BY s.slot LIMIT 1`
    )
    .first();
  if (ph) {
    await db
      .prepare(
        "UPDATE admin_slots SET member_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE slot = ?"
      )
      .bind(memberId, ph.slot)
      .run();
    if (isPlaceholderId(ph.member_id)) {
      await db.prepare("DELETE FROM members WHERE id = ?").bind(ph.member_id).run();
    }
    return {
      ok: true,
      slot: ph.slot,
      reused: false,
      replacedPlaceholder: true,
    };
  }
  return {
    ok: false,
    error: "admin_slots_full",
    message:
      "管理者枠（3名）が埋まっています。設定画面で枠を差し替えるか空けてください。",
  };
}

/**
 * 設定画面からの枠差し替え（制作代行／管理者）。
 * @param {D1Database} db
 * @param {number} slot
 * @param {string} name
 */
export async function assignAdminSlot(db, slot, name) {
  const s = Number(slot);
  if (![1, 2, 3].includes(s)) return { ok: false, error: "bad_slot" };
  const nr = cleanName(name);
  if (!nr.ok) return { ok: false, error: "bad_name", message: nr.msg };
  const member = await upsertMember(db, nr.name, "admin");
  await db
    .prepare("UPDATE members SET role = 'admin' WHERE id = ?")
    .bind(member.id)
    .run();
  const prev = await db
    .prepare("SELECT member_id FROM admin_slots WHERE slot = ?")
    .bind(s)
    .first();
  // 他枠に同じ人がいたら外す
  await db
    .prepare("UPDATE admin_slots SET member_id = NULL WHERE member_id = ? AND slot != ?")
    .bind(member.id, s)
    .run();
  await db
    .prepare(
      "UPDATE admin_slots SET member_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE slot = ?"
    )
    .bind(member.id, s)
    .run();
  if (prev?.member_id && isPlaceholderId(prev.member_id) && prev.member_id !== member.id) {
    await db.prepare("DELETE FROM members WHERE id = ?").bind(prev.member_id).run();
  }
  return { ok: true, slot: s, member: { id: member.id, name: member.name, role: "admin" } };
}

/**
 * @param {D1Database} db
 * @param {number} slot
 * @param {{ restorePlaceholder?: boolean }} opts
 */
export async function clearAdminSlot(db, slot, opts = {}) {
  const s = Number(slot);
  if (![1, 2, 3].includes(s)) return { ok: false, error: "bad_slot" };
  const prev = await db
    .prepare("SELECT member_id FROM admin_slots WHERE slot = ?")
    .bind(s)
    .first();
  if (opts.restorePlaceholder) {
    const pid = `admin-slot-${s}-placeholder`;
    await db
      .prepare(
        `INSERT OR IGNORE INTO members (id, name, role, created_at, updated_at)
         VALUES (?, ?, 'admin', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
      )
      .bind(pid, s === 1 ? "A" : s === 2 ? "B" : "C")
      .run();
    await db
      .prepare(
        "UPDATE admin_slots SET member_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE slot = ?"
      )
      .bind(pid, s)
      .run();
  } else {
    await db
      .prepare(
        "UPDATE admin_slots SET member_id = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE slot = ?"
      )
      .bind(s)
      .run();
  }
  return { ok: true, slot: s, previous: prev?.member_id || null };
}

/** @param {D1Database} db @param {string} memberId */
export async function touchLastActive(db, memberId) {
  if (!memberId) return;
  const now = new Date().toISOString();
  await db
    .prepare(
      "UPDATE members SET last_active_at = ?, updated_at = ? WHERE id = ?"
    )
    .bind(now, now, memberId)
    .run();
}

/**
 * @param {D1Database} db
 */
export async function listAdminSlots(db) {
  const rows = await db
    .prepare(
      `SELECT s.slot, s.member_id, s.updated_at, m.name
       FROM admin_slots s
       LEFT JOIN members m ON m.id = s.member_id
       ORDER BY s.slot`
    )
    .all();
  return rows.results || [];
}
