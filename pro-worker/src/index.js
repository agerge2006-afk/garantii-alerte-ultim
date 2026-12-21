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


async function createPaymentLink(request, env) {
  const body = await request.json().catch(() => ({}));
  const { ref } = body;
  if (!validRef(ref)) return json(request, { error: "Referință de plată invalidă." }, 400);
  if (!env.STRIPE_PAYMENT_LINK_ID) {
    return json(request, { error: "STRIPE_PAYMENT_LINK_ID nu este configurat." }, 503);
  }

  await env.PRO_DB.prepare(
    `INSERT INTO pro_payment_orders (ref, created_at)
     VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     ON CONFLICT(ref) DO NOTHING`
  ).bind(ref).run();

  const order = await env.PRO_DB.prepare(
    "SELECT ref, license_id, stripe_session_id FROM pro_payment_orders WHERE ref = ?"
  ).bind(ref).first();
  if (!order) return json(request, { error: "Comanda nu a putut fi inițiată." }, 500);
  if (order.license_id) return json(request, { paid: true });
  if (order.stripe_session_id) {
    return json(request, { error: "Această referință este deja asociată unei plăți." }, 409);
  }

  const paymentUrl = new URL(env.STRIPE_PAYMENT_LINK_URL || "");
  if (paymentUrl.protocol !== "https:" || paymentUrl.hostname !== "buy.stripe.com") {
    return json(request, { error: "STRIPE_PAYMENT_LINK_URL nu este configurat corect." }, 503);
  }
  paymentUrl.searchParams.set("client_reference_id", ref);
  return json(request, { url: paymentUrl.toString() });
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function verifyStripeSignature(rawBody, signatureHeader, secret) {
  if (!secret || !signatureHeader) return false;
  const parts = signatureHeader.split(",").map(part => part.trim());
  const timestampPart = parts.find(part => part.startsWith("t="));
  const signatures = parts.filter(part => part.startsWith("v1=")).map(part => part.slice(3));
  if (!timestampPart || !signatures.length) return false;
  const timestamp = Number(timestampPart.slice(2));
  if (!Number.isInteger(timestamp) || Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 300) return false;

  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signedPayload = new TextEncoder().encode(`${timestamp}.${rawBody}`);
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, signedPayload));
  const expectedHex = [...expected].map(byte => byte.toString(16).padStart(2, "0")).join("");
  return signatures.some(value => {
    if (!/^[0-9a-f]{64}$/i.test(value)) return false;
    const supplied = new Uint8Array(value.match(/.{2}/g).map(byte => parseInt(byte, 16)));
    return constantTimeEqual(expected, supplied);
  });
}

async function handleStripeWebhook(request, env) {
  const rawBody = await request.text();
  const valid = await verifyStripeSignature(
    rawBody, request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET
  );
  if (!valid) return json(request, { error: "Semnătură Stripe invalidă." }, 400);

  let event;
  try { event = JSON.parse(rawBody); }
  catch { return json(request, { error: "Eveniment Stripe invalid." }, 400); }

  const supported = new Set([
    "checkout.session.completed",
    "checkout.session.async_payment_succeeded"
  ]);
  if (!supported.has(event.type)) return json(request, { received: true, ignored: true });

  const session = event.data?.object;
  if (!session || session.object !== "checkout.session" ||
      session.mode !== "payment" ||
      session.status !== "complete" ||
      session.payment_status !== "paid" ||
      session.amount_total !== PAYMENT_AMOUNT ||
      String(session.currency || "").toLowerCase() !== PAYMENT_CURRENCY ||
      !env.STRIPE_PAYMENT_LINK_ID ||
      session.payment_link !== env.STRIPE_PAYMENT_LINK_ID ||
      !validRef(session.client_reference_id)) {
    return json(request, { received: true, ignored: true });
  }

  if (!env.PRO_LICENSE_SECRET) {
    return json(request, { error: "PRO_LICENSE_SECRET nu este configurat." }, 503);
  }

  const ref = session.client_reference_id;
  const order = await env.PRO_DB.prepare(
    "SELECT ref, stripe_session_id, license_id FROM pro_payment_orders WHERE ref = ?"
  ).bind(ref).first();
  if (!order) return json(request, { received: true, ignored: true });
  if (order.license_id) return json(request, { received: true, duplicate: true });
  if (order.stripe_session_id && order.stripe_session_id !== session.id) {
    return json(request, { error: "Referința este deja asociată altei sesiuni." }, 409);
  }

  const code = generateProCode();
  const id = crypto.randomUUID();
  const codeHash = await sha256(code);
  const encryptedCode = await encryptCode(code, env.PRO_LICENSE_SECRET);
  const hint = `PRO-${code.slice(4, 6)}••-••••`;

  await env.PRO_DB.batch([
    env.PRO_DB.prepare(
      `INSERT OR IGNORE INTO pro_stripe_events (event_id, event_type)
       VALUES (?, ?)`
    ).bind(event.id, event.type),
    env.PRO_DB.prepare(
      `INSERT INTO pro_licenses (id, code_hash, code_hint, status, note)
       SELECT ?, ?, ?, 'issued', 'Emis automat după confirmarea plății Stripe'
       WHERE EXISTS (
         SELECT 1 FROM pro_stripe_events
         WHERE event_id = ? AND processed_at IS NULL
       )
       AND EXISTS (
         SELECT 1 FROM pro_payment_orders
         WHERE ref = ? AND license_id IS NULL
           AND (stripe_session_id IS NULL OR stripe_session_id = ?)
       )`
    ).bind(id, codeHash, hint, event.id, ref, session.id),
    env.PRO_DB.prepare(
      `UPDATE pro_payment_orders
       SET stripe_session_id = ?, license_id = ?, encrypted_code = ?,
           paid_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE ref = ? AND license_id IS NULL
         AND (stripe_session_id IS NULL OR stripe_session_id = ?)
         AND EXISTS (SELECT 1 FROM pro_licenses WHERE id = ?)`
    ).bind(session.id, id, encryptedCode, ref, session.id, id),
    env.PRO_DB.prepare(
      `INSERT INTO pro_license_events (license_id, event_type, actor, details)
       SELECT ?, 'issued', 'stripe', 'Plată Payment Link confirmată; 19,99 RON'
       WHERE EXISTS (
         SELECT 1 FROM pro_payment_orders
         WHERE ref = ? AND license_id = ? AND stripe_session_id = ?
       )`
    ).bind(id, ref, id, session.id),
    env.PRO_DB.prepare(
      `UPDATE pro_stripe_events
       SET processed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE event_id = ? AND processed_at IS NULL`
    ).bind(event.id)
  ]);

  const saved = await env.PRO_DB.prepare(
    "SELECT license_id FROM pro_payment_orders WHERE ref = ?"
  ).bind(ref).first();
  return json(request, { received: true, fulfilled: Boolean(saved?.license_id) });
}

async function checkPaidRef(request, env, ref) {
  if (!validRef(ref)) return json(request, { error: "Referință invalidă." }, 400);
  const order = await env.PRO_DB.prepare(
    "SELECT license_id, encrypted_code FROM pro_payment_orders WHERE ref = ?"
  ).bind(ref).first();
  if (!order?.license_id || !order.encrypted_code) {
    return json(request, { active: false, reason: "payment_pending" });
  }
  if (!env.PRO_LICENSE_SECRET) {
    return json(request, { error: "PRO_LICENSE_SECRET nu este configurat." }, 503);
  }
  const code = await decryptCode(order.encrypted_code, env.PRO_LICENSE_SECRET);
  return json(request, { active: true, code });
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
      if (request.method === "POST" && url.pathname === "/create-payment-link") {
        return await createPaymentLink(request, env);
      }
      if (request.method === "POST" && url.pathname === "/stripe/webhook") {
        return await handleStripeWebhook(request, env);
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
