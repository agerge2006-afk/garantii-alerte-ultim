const SESSION_COOKIE = "__Host-admin_session";
const SESSION_SECONDS = 8 * 60 * 60;
const ALLOWED_ORIGINS = new Set([
  "https://admin-ui-preview-clean-garantii-alerte.agerge2006.workers.dev"
]);
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const encoder = new TextEncoder();

function corsHeaders(request) {
  const origin = request.headers.get("Origin");
  const headers = {
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Credentials": "true",
    "Vary": "Origin"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function json(request, data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(request),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extra
    }
  });
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}

async function signSession(payload, secret) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const data = base64url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return data + "." + base64url(new Uint8Array(signature));
}

async function verifySession(value, secret) {
  if (!value || !secret) return false;
  const parts = value.split(".");
  if (parts.length !== 2) return false;
  try {
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("HMAC", key, fromBase64url(parts[1]), encoder.encode(parts[0]));
    if (!valid) return false;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64url(parts[0])));
    return Number.isFinite(payload.exp) && payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function cookieValue(request) {
  const cookie = request.headers.get("Cookie") || "";
  for (const part of cookie.split(";")) {
    const index = part.indexOf("=");
    if (index >= 0 && part.slice(0, index).trim() === SESSION_COOKIE) return part.slice(index + 1).trim();
  }
  return "";
}

function constantTimeEqual(left, right) {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a[i] || 0) ^ (b[i] || 0);
  return difference === 0;
}

async function authenticated(request, env) {
  return verifySession(cookieValue(request), env.ADMIN_TOKEN);
}

async function requireAdmin(request, env) {
  return await authenticated(request, env) ? null : json(request, { error: "Acces neautorizat." }, 401);
}

async function readJson(request) {
  const raw = await request.text();
  if (raw.length > 4096) throw new Error("PAYLOAD_TOO_LARGE");
  try { return JSON.parse(raw); } catch { throw new Error("INVALID_JSON"); }
}

function validCode(code) {
  const match = /^PRO-([A-Z0-9]{4})-([A-Z0-9]{4})$/.exec(String(code || "").trim().toUpperCase());
  if (!match) return false;
  const chars = match[1] + match[2];
  return [...chars].every(char => ALPHABET.includes(char)) &&
    [...chars].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 7 === 0;
}

function generateCode() {
  const random = new Uint8Array(7);
  crypto.getRandomValues(random);
  const firstSeven = [...random].map(byte => ALPHABET[byte % ALPHABET.length]).join("");
  const sum = [...firstSeven].reduce((total, char) => total + char.charCodeAt(0), 0);
  const finalChar = [...ALPHABET].find(char => (sum + char.charCodeAt(0)) % 7 === 0);
  if (!finalChar) throw new Error("CODE_GENERATION_FAILED");
  const all = firstSeven + finalChar;
  return "PRO-" + all.slice(0, 4) + "-" + all.slice(4);
}

async function hashCode(code) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(code));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function addEvent(db, licenseId, eventType, details = null) {
  return db.prepare(
    "INSERT INTO pro_license_events (license_id, event_type, actor, details) VALUES (?, ?, 'admin', ?)"
  ).bind(licenseId, eventType, details).run();
}

async function expireDueLicenses(db) {
  const due = await db.prepare(
    "SELECT id FROM pro_licenses WHERE status IN ('issued','active') AND expires_at IS NOT NULL AND expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')"
  ).all();
  const ids = due.results || [];
  if (!ids.length) return;
  const statements = [];
  for (const item of ids) {
    statements.push(db.prepare("UPDATE pro_licenses SET status='expired' WHERE id=? AND status IN ('issued','active')").bind(item.id));
    statements.push(db.prepare("INSERT INTO pro_license_events (license_id,event_type,actor,details) VALUES (?,'expired','system','Expiry date reached')").bind(item.id));
  }
  await db.batch(statements);
}

async function handleAdminRoute(request, env, url) {
  const db = env.PRO_DB;
  if (!db) return json(request, { error: "Baza PRO_DB nu este configurată." }, 503);

  if (url.pathname === "/admin/protected-check" && request.method === "GET") {
    return json(request, { authenticated: true, access: "admin-session", environment: "preview-test" });
  }

  if (url.pathname === "/admin/dashboard" && request.method === "GET") {
    await expireDueLicenses(db);
    const counts = await db.prepare(
      "SELECT status, COUNT(*) AS total FROM pro_licenses GROUP BY status"
    ).all();
    const events = await db.prepare("SELECT COUNT(*) AS total FROM pro_license_events").first();
    return json(request, { environment: "preview-test", licenseCounts: counts.results || [], eventCount: events?.total || 0 });
  }

  if (url.pathname === "/admin/pro/licenses" && request.method === "GET") {
    await expireDueLicenses(db);
    const result = await db.prepare(
      "SELECT id, code_hint, status, created_at, expires_at, activated_at, revoked_at, note, CASE WHEN device_hash IS NULL THEN 0 ELSE 1 END AS device_bound FROM pro_licenses ORDER BY created_at DESC LIMIT 200"
    ).all();
    return json(request, { licenses: result.results || [] });
  }

  if (url.pathname === "/admin/pro/licenses" && request.method === "POST") {
    let body;
    try { body = await readJson(request); }
    catch (error) {
      return json(request, { error: error.message === "PAYLOAD_TOO_LARGE" ? "Cerere prea mare." : "Date JSON invalide." }, error.message === "PAYLOAD_TOO_LARGE" ? 413 : 400);
    }
    const note = typeof body.note === "string" ? body.note.trim() : "";
    if (note.length > 500) return json(request, { error: "Nota poate avea maximum 500 de caractere." }, 400);
    let expiresAt = null;
    if (body.expiresAt !== undefined && body.expiresAt !== null && body.expiresAt !== "") {
      const parsed = Date.parse(body.expiresAt);
      if (!Number.isFinite(parsed) || parsed <= Date.now()) return json(request, { error: "Data expirării trebuie să fie în viitor." }, 400);
      expiresAt = new Date(parsed).toISOString();
    }
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateCode();
      const codeHash = await hashCode(code);
      const id = crypto.randomUUID();
      const codeHint = code.slice(0, 8) + "****";
      try {
        await db.batch([
          db.prepare("INSERT INTO pro_licenses (id, code_hash, code_hint, status, expires_at, note) VALUES (?, ?, ?, 'issued', ?, ?)")
            .bind(id, codeHash, codeHint, expiresAt, note || null),
          db.prepare("INSERT INTO pro_license_events (license_id, event_type, actor, details) VALUES (?, 'issued', 'admin', ?)")
            .bind(id, JSON.stringify({ code_hint: codeHint, expires_at: expiresAt }))
        ]);
        return json(request, { license: { id, code, codeHint, status: "issued", expiresAt, note: note || null } }, 201);
      } catch (error) {
        if (attempt === 4) return json(request, { error: "Licența nu a putut fi salvată în D1." }, 500);
      }
    }
  }

  const revokeMatch = /^\/admin\/pro\/licenses\/([0-9a-f-]{36})\/revoke$/i.exec(url.pathname);
  if (revokeMatch && request.method === "POST") {
    const id = revokeMatch[1];
    const existing = await db.prepare("SELECT id, status FROM pro_licenses WHERE id=?").bind(id).first();
    if (!existing) return json(request, { error: "Licența nu a fost găsită." }, 404);
    if (existing.status === "revoked") return json(request, { error: "Licența este deja revocată." }, 409);
    if (existing.status === "expired") return json(request, { error: "Licența expirată nu poate fi revocată." }, 409);
    await db.batch([
      db.prepare("UPDATE pro_licenses SET status='revoked', revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status IN ('issued','active')").bind(id),
      db.prepare("INSERT INTO pro_license_events (license_id,event_type,actor,details) VALUES (?,'revoked','admin',NULL)").bind(id)
    ]);
    return json(request, { revoked: true, id });
  }

  const resetDeviceMatch = /^\\/admin\\/pro\\/licenses\\/([0-9a-f-]{36})\\/reset-device$/i.exec(url.pathname);
  if (resetDeviceMatch && request.method === "POST") {
    const id = resetDeviceMatch[1];
    const existing = await db.prepare("SELECT id, status, device_hash FROM pro_licenses WHERE id=?").bind(id).first();
    if (!existing) return json(request, { error: "Licența nu a fost găsită." }, 404);
    if (existing.status === "revoked" || existing.status === "expired") {
      return json(request, { error: "Licența revocată sau expirată nu poate fi resetată." }, 409);
    }
    if (!existing.device_hash) return json(request, { error: "Licența nu este asociată unui dispozitiv." }, 409);
    await db.batch([
      db.prepare("UPDATE pro_licenses SET device_hash=NULL, last_checked_at=NULL WHERE id=? AND device_hash IS NOT NULL AND status='active'").bind(id),
      db.prepare("INSERT INTO pro_license_events (license_id,event_type,actor,details) VALUES (?,'checked','admin','Device binding reset; license can be activated on another phone')").bind(id)
    ]);
    return json(request, { reset: true, id, status: "active" });
  }

  if (url.pathname === "/admin/pro/events" && request.method === "GET") {
    const result = await db.prepare(
      "SELECT e.id, e.license_id, l.code_hint, e.event_type, e.event_at, e.actor, e.details FROM pro_license_events e LEFT JOIN pro_licenses l ON l.id=e.license_id ORDER BY e.event_at DESC LIMIT 200"
    ).all();
    return json(request, { events: result.results || [] });
  }

  return json(request, { error: "Rută inexistentă." }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }
    if (url.pathname === "/" && request.method === "GET") {
      return json(request, { service: "Admin API Preview Test", status: "online", environment: "preview-test" });
    }
    if (url.pathname === "/admin/login") {
      if (request.method !== "POST") return json(request, { error: "Metodă neacceptată." }, 405);
      if (!env.ADMIN_PASSWORD || !env.ADMIN_TOKEN) return json(request, { error: "Secretele de autentificare nu sunt configurate." }, 503);
      let body;
      try { body = await readJson(request); }
      catch (error) {
        return json(request, { error: error.message === "PAYLOAD_TOO_LARGE" ? "Cerere prea mare." : "Date de autentificare invalide." }, error.message === "PAYLOAD_TOO_LARGE" ? 413 : 400);
      }
      const password = typeof body.password === "string" ? body.password : "";
      if (!password || !constantTimeEqual(password, env.ADMIN_PASSWORD)) return json(request, { error: "Parolă incorectă." }, 401);
      const expiresAt = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
      const session = await signSession({ exp: expiresAt }, env.ADMIN_TOKEN);
      return json(request, { status: "authenticated", authenticated: true, expiresAt }, 200, {
        "Set-Cookie": SESSION_COOKIE + "=" + session + "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=" + SESSION_SECONDS
      });
    }
    if (url.pathname === "/admin/session" || url.pathname === "/admin/status") {
      if (request.method !== "GET") return json(request, { error: "Metodă neacceptată." }, 405);
      if (!await authenticated(request, env)) return json(request, { status: "unauthenticated", authenticated: false }, 401);
      return json(request, { status: "authenticated", authenticated: true, environment: "preview-test" });
    }
    if (url.pathname === "/admin/logout") {
      if (request.method !== "POST") return json(request, { error: "Metodă neacceptată." }, 405);
      return json(request, { status: "unauthenticated", authenticated: false }, 200, {
        "Set-Cookie": SESSION_COOKIE + "=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0"
      });
    }
    if (url.pathname.startsWith("/admin/")) {
      const failure = await requireAdmin(request, env);
      if (failure) return failure;
      if (request.method !== "GET" && request.method !== "POST") return json(request, { error: "Metodă neacceptată." }, 405);
      return handleAdminRoute(request, env, url);
    }
    return json(request, { error: "Rută inexistentă." }, 404);
  }
};
