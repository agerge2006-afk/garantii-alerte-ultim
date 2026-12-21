const ALLOWED_ORIGINS = new Set([
  "null",
  "https://automation-test-garantii-alerte-ultim.agerge2006.workers.dev",
  "https://garantii-alerte-ultim.agerge2006.workers.dev"
]);
const PAYMENT_AMOUNT = 1999;
const PAYMENT_CURRENCY = "ron";
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function json(request, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(request) }
  });
}

function validOrigin(request) {
  const origin = request.headers.get("Origin");
  return !origin || ALLOWED_ORIGINS.has(origin);
}

function validRef(ref) {
  return typeof ref === "string" && /^ref_[a-z0-9_]{8,80}$/.test(ref);
}

function validReturnUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      ["automation-test-garantii-alerte-ultim.agerge2006.workers.dev", "garantii-alerte-ultim.agerge2006.workers.dev"].includes(url.hostname);
  } catch {
    return false;
  }
}

async function sha256(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function encryptionKey(secret) {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encryptCode(code, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey(secret);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(code));
  const bytes = new Uint8Array(iv.length + encrypted.byteLength);
  bytes.set(iv, 0);
  bytes.set(new Uint8Array(encrypted), iv.length);
  return btoa(String.fromCharCode(...bytes));
}

async function decryptCode(value, secret) {
  const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  const iv = bytes.slice(0, 12);
  const ciphertext = bytes.slice(12);
  const key = await encryptionKey(secret);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  return new TextDecoder().decode(plain);
}

function generateProCode() {
  const firstSeven = [];
  let sum = 0;
  const random = new Uint32Array(7);
  crypto.getRandomValues(random);
  for (const n of random) {
    const ch = CODE_CHARS[n % CODE_CHARS.length];
    firstSeven.push(ch);
    sum += ch.charCodeAt(0);
  }
  const last = [...CODE_CHARS].find((ch) => (sum + ch.charCodeAt(0)) % 7 === 0);
  if (!last) throw new Error("Nu s-a putut genera codul PRO.");
  const all = firstSeven.join("") + last;
  return `PRO-${all.slice(0, 4)}-${all.slice(4)}`;
}

async function stripeRequest(env, path, init = {}) {
  if (!env.STRIPE_SECRET_KEY) throw new Error("STRIPE_SECRET_KEY nu este configurată.");
  const response = await fetch(`https://api.stripe.com/v1${path}`, {
    ...init,
    headers: {
      "Authorization": `Bearer ${env.STRIPE_SECRET_KEY}`,
      ...(init.headers || {})
    }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error?.message || "Eroare Stripe.");
  return data;
}

async function createCheckout(request, env) {
  const body = await request.json().catch(() => ({}));
  const { ref, returnUrl } = body;
  if (!validRef(ref) || !validReturnUrl(returnUrl)) return json(request, { error: "Date de plată invalide." }, 400);

  const existing = await env.PRO_DB.prepare(
    "SELECT stripe_session_id FROM pro_payment_orders WHERE ref = ?"
  ).bind(ref).first();

  if (existing?.stripe_session_id) {
    try {
      const session = await stripeRequest(env, `/checkout/sessions/${encodeURIComponent(existing.stripe_session_id)}`);
      if (session.status === "open" && session.url) return json(request, { url: session.url });
      if (session.payment_status === "paid") return json(request, { paid: true });
    } catch {}
  }

  const success = new URL(returnUrl);
  success.searchParams.set("paid_ref", ref);
  const cancel = new URL(returnUrl);
  cancel.searchParams.set("payment_cancelled", "1");

  const form = new URLSearchParams();
  form.set("mode", "payment");
  form.set("success_url", success.toString());
  form.set("cancel_url", cancel.toString());
  form.set("client_reference_id", ref);
  form.set("line_items[0][price_data][currency]", PAYMENT_CURRENCY);
  form.set("line_items[0][price_data][unit_amount]", String(PAYMENT_AMOUNT));
  form.set("line_items[0][price_data][product_data][name]", "Garanții & Alerte PRO");
  form.set("line_items[0][price_data][product_data][description]", "Licență PRO — plată unică");
  form.set("line_items[0][quantity]", "1");
  form.set("metadata[pro_ref]", ref);

  const session = await stripeRequest(env, "/checkout/sessions", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": `pro-${ref}-${Date.now()}`
    },
    body: form.toString()
  });

  await env.PRO_DB.prepare(
    `INSERT INTO pro_payment_orders (ref, stripe_session_id, created_at)
     VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     ON CONFLICT(ref) DO UPDATE SET stripe_session_id=excluded.stripe_session_id`
  ).bind(ref, session.id).run();

  return json(request, { url: session.url });
}

async function checkPaidRef(request, env, ref) {
  if (!validRef(ref)) return json(request, { error: "Referință invalidă." }, 400);
  const order = await env.PRO_DB.prepare(
    "SELECT ref, stripe_session_id, license_id, encrypted_code FROM pro_payment_orders WHERE ref = ?"
  ).bind(ref).first();
  if (!order?.stripe_session_id) return json(request, { active: false, reason: "payment_not_found" }, 404);

  const session = await stripeRequest(env, `/checkout/sessions/${encodeURIComponent(order.stripe_session_id)}`);
  if (session.payment_status !== "paid" ||
      session.status !== "complete" ||
      session.amount_total !== PAYMENT_AMOUNT ||
      String(session.currency).toLowerCase() !== PAYMENT_CURRENCY ||
      session.client_reference_id !== ref ||
      session.metadata?.pro_ref !== ref) {
    return json(request, { active: false, reason: "payment_not_confirmed" });
  }

  if (order.license_id && order.encrypted_code) {
    const code = await decryptCode(order.encrypted_code, env.PRO_LICENSE_SECRET);
    return json(request, { active: true, code });
  }

  if (!env.PRO_LICENSE_SECRET) return json(request, { error: "PRO_LICENSE_SECRET nu este configurat." }, 503);
  const code = generateProCode();
  const id = crypto.randomUUID();
  const codeHash = await sha256(code);
  const encryptedCode = await encryptCode(code, env.PRO_LICENSE_SECRET);
  const hint = `PRO-${code.slice(4, 6)}••-••••`;

  await env.PRO_DB.batch([
    env.PRO_DB.prepare(
      `INSERT INTO pro_licenses (id, code_hash, code_hint, status, note)
       SELECT ?, ?, ?, 'issued', 'Emis automat după confirmarea plății Stripe'
       WHERE EXISTS (
         SELECT 1 FROM pro_payment_orders WHERE ref = ? AND license_id IS NULL
       )`
    ).bind(id, codeHash, hint, ref),
    env.PRO_DB.prepare(
      `UPDATE pro_payment_orders
       SET license_id = ?, encrypted_code = ?, paid_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE ref = ? AND license_id IS NULL`
    ).bind(id, encryptedCode, ref),
    env.PRO_DB.prepare(
      `INSERT INTO pro_license_events (license_id, event_type, actor, details)
       SELECT ?, 'issued', 'stripe', 'Plată Stripe confirmată; 19,99 RON'
       WHERE EXISTS (
         SELECT 1 FROM pro_payment_orders WHERE ref = ? AND license_id = ?
       )`
    ).bind(id, ref, id)
  ]);

  const saved = await env.PRO_DB.prepare(
    "SELECT encrypted_code FROM pro_payment_orders WHERE ref = ?"
  ).bind(ref).first();
  const finalCode = await decryptCode(saved.encrypted_code, env.PRO_LICENSE_SECRET);
  return json(request, { active: true, code: finalCode });
}


function validProCode(code) {
  const match = /^PRO-([A-Z0-9]{4})-([A-Z0-9]{4})$/.exec(String(code || "").trim().toUpperCase());
  if (!match) return false;
  const chars = match[1] + match[2];
  return [...chars].every(ch => CODE_CHARS.includes(ch)) &&
    [...chars].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 7 === 0;
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).split("+").join("-").split("/").join("_").replace(/=+$/g, "");
}

async function signActivation(payload, secret) {
  const data = base64url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return data + "." + base64url(new Uint8Array(signature));
}

async function verifyActivation(token, secret) {
  if (!token || !secret || typeof token !== "string" || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  try {
    const decode = value => {
      const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
      return Uint8Array.from(atob(base64 + "=".repeat((4 - base64.length % 4) % 4)), c => c.charCodeAt(0));
    };
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    if (!await crypto.subtle.verify("HMAC", key, decode(parts[1]), new TextEncoder().encode(parts[0]))) return null;
    const payload = JSON.parse(new TextDecoder().decode(decode(parts[0])));
    if (!payload.id || !payload.device || !Number.isFinite(payload.exp) || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

async function activateLicense(request, env) {
  if (!env.PRO_LICENSE_SECRET) return json(request, { error: "Activarea nu este configurată." }, 503);
  const body = await request.json().catch(() => ({}));
  const code = String(body.code || "").trim().toUpperCase();
  const installationId = String(body.installationId || "");
  if (!validProCode(code)) return json(request, { active: false, reason: "invalid_code" }, 400);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(installationId)) {
    return json(request, { active: false, reason: "invalid_installation" }, 400);
  }
  const codeHash = await sha256(code);
  const deviceHash = await sha256(installationId);
  const existing = await env.PRO_DB.prepare(
    "SELECT id, status, device_hash, expires_at FROM pro_licenses WHERE code_hash = ?"
  ).bind(codeHash).first();
  if (!existing) return json(request, { active: false, reason: "license_not_found" }, 404);
  if (existing.status === "revoked") return json(request, { active: false, reason: "revoked" }, 403);
  if (existing.status === "expired" || (existing.expires_at && Date.parse(existing.expires_at) <= Date.now())) {
    return json(request, { active: false, reason: "expired" }, 403);
  }
  if (existing.device_hash && existing.device_hash !== deviceHash) {
    return json(request, { active: false, reason: "device_already_bound" }, 409);
  }
  await env.PRO_DB.prepare(
    `UPDATE pro_licenses
     SET status='active',
         activated_at=COALESCE(activated_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
         device_hash=COALESCE(device_hash, ?),
         last_checked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id=? AND status IN ('issued','active')
       AND (expires_at IS NULL OR expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       AND (device_hash IS NULL OR device_hash=?)`
  ).bind(deviceHash, existing.id, deviceHash).run();
  const confirmed = await env.PRO_DB.prepare(
    "SELECT id, status, device_hash FROM pro_licenses WHERE id=?"
  ).bind(existing.id).first();
  if (!confirmed || confirmed.status !== "active" || confirmed.device_hash !== deviceHash) {
    return json(request, { active: false, reason: "device_already_bound" }, 409);
  }
  if (!existing.device_hash) {
    await env.PRO_DB.prepare(
      "INSERT INTO pro_license_events (license_id,event_type,actor,details) VALUES (?,'activated','user','First device activation')"
    ).bind(existing.id).run();
  }
  const token = await signActivation({
    id: existing.id,
    device: deviceHash,
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365
  }, env.PRO_LICENSE_SECRET);
  return json(request, { active: true, activationToken: token });
}

async function checkActivation(request, env) {
  if (!env.PRO_LICENSE_SECRET) return json(request, { error: "Verificarea activării nu este configurată." }, 503);
  const body = await request.json().catch(() => ({}));
  const installationId = String(body.installationId || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(installationId)) {
    return json(request, { active: false, reason: "invalid_installation" }, 400);
  }
  const payload = await verifyActivation(body.activationToken, env.PRO_LICENSE_SECRET);
  if (!payload) return json(request, { active: false, reason: "invalid_activation" }, 401);
  const deviceHash = await sha256(installationId);
  if (payload.device !== deviceHash) return json(request, { active: false, reason: "device_mismatch" }, 403);
  const license = await env.PRO_DB.prepare(
    "SELECT status, device_hash, expires_at FROM pro_licenses WHERE id=?"
  ).bind(payload.id).first();
  if (!license || license.status !== "active" || license.device_hash !== deviceHash) {
    return json(request, { active: false, reason: license?.status === "revoked" ? "revoked" : "inactive" }, 403);
  }
  if (license.expires_at && Date.parse(license.expires_at) <= Date.now()) {
    await env.PRO_DB.prepare("UPDATE pro_licenses SET status='expired' WHERE id=? AND status='active'").bind(payload.id).run();
    await env.PRO_DB.prepare(
      "INSERT INTO pro_license_events (license_id,event_type,actor,details) VALUES (?,'expired','system','Expiry detected during activation check')"
    ).bind(payload.id).run();
    return json(request, { active: false, reason: "expired" }, 403);
  }
  await env.PRO_DB.prepare(
    "UPDATE pro_licenses SET last_checked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='active' AND device_hash=?"
  ).bind(payload.id, deviceHash).run();
  return json(request, { active: true });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }
    if (!validOrigin(request)) return json(request, { error: "Origin nepermis." }, 403);

    const url = new URL(request.url);
    try {
      if (request.method === "GET" && url.pathname === "/") {
        return json(request, { service: "Garanții & Alerte PRO Worker Preview", status: "online", environment: "preview" });
      }
      if (request.method === "POST" && url.pathname === "/create-checkout") {
        return await createCheckout(request, env);
      }
      if (request.method === "GET" && url.pathname === "/check-pro") {
        return await checkPaidRef(request, env, url.searchParams.get("ref"));
      }
      if (request.method === "POST" && url.pathname === "/public/pro/activate") {
        return await activateLicense(request, env);
      }
      if (request.method === "POST" && url.pathname === "/public/pro/check") {
        return await checkActivation(request, env);
      }
      return json(request, { error: "Rută inexistentă." }, 404);
    } catch (error) {
      return json(request, { error: error?.message || "Eroare internă." }, 500);
    }
  }
};
