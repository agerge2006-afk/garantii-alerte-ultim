import test from "node:test";
import assert from "node:assert/strict";
import worker from "../pro-worker/src/index.js";

function request(path, { method = "GET", origin = "null", body } = {}) {
  return new Request(`https://preview.example${path}`, {
    method,
    headers: {
      Origin: origin,
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
}

test("root reports Preview service status", async () => {
  const response = await worker.fetch(request("/"), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "null");
  const data = await response.json();
  assert.equal(data.status, "online");
  assert.equal(data.environment, "preview");
});

test("rejects origins outside the explicit allowlist", async () => {
  const response = await worker.fetch(request("/", { origin: "https://evil.example" }), {});
  assert.equal(response.status, 403);
});

test("Payment Link creation rejects malformed references before accessing D1", async () => {
  const response = await worker.fetch(request("/create-payment-link", {
    method: "POST",
    body: { ref: "not-a-reference" }
  }), {});
  assert.equal(response.status, 400);
});

test("payment check rejects malformed references", async () => {
  const response = await worker.fetch(request("/check-pro?ref=bad"), {});
  assert.equal(response.status, 400);
});

test("unknown routes return 404", async () => {
  const response = await worker.fetch(request("/unknown"), {});
  assert.equal(response.status, 404);
});

test("OPTIONS preflight is handled without touching services", async () => {
  const response = await worker.fetch(request("/create-checkout", { method: "OPTIONS" }), {});
  assert.equal(response.status, 204);
});

test("activation rejects malformed PRO code before accessing D1", async () => {
  const response = await worker.fetch(request("/public/pro/activate", {
    method: "POST",
    body: { code: "PRO-NOT-VALID", installationId: "123e4567-e89b-42d3-a456-426614174000" }
  }), { PRO_LICENSE_SECRET: "test-secret" });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).reason, "invalid_code");
});

test("activation check rejects an invalid signed token", async () => {
  const response = await worker.fetch(request("/public/pro/check", {
    method: "POST",
    body: {
      activationToken: "not-a-valid-token",
      installationId: "123e4567-e89b-42d3-a456-426614174000"
    }
  }), { PRO_LICENSE_SECRET: "test-secret" });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).reason, "invalid_activation");
});

test("activation check rejects a malformed installation identifier", async () => {
  const response = await worker.fetch(request("/public/pro/check", {
    method: "POST",
    body: { activationToken: "anything", installationId: "imei-123" }
  }), { PRO_LICENSE_SECRET: "test-secret" });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).reason, "invalid_installation");
});

function makeValidCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const first = "ABCDEFG";
  const sum = [...first].reduce((n, ch) => n + ch.charCodeAt(0), 0);
  const last = [...alphabet].find(ch => (sum + ch.charCodeAt(0)) % 7 === 0);
  const all = first + last;
  return "PRO-" + all.slice(0, 4) + "-" + all.slice(4);
}

class LicenseD1 {
  constructor(codeHash) {
    this.license = {
      id: "123e4567-e89b-42d3-a456-426614174000",
      code_hash: codeHash,
      status: "issued",
      device_hash: null,
      expires_at: null
    };
  }
  prepare(sql) {
    const db = this;
    return {
      args: [],
      bind(...args) { this.args = args; return this; },
      async first() {
        if (sql.includes("WHERE code_hash = ?")) return db.license.code_hash === this.args[0] ? { ...db.license } : null;
        if (sql.includes("WHERE id=?")) return db.license.id === this.args[0] ? { ...db.license } : null;
        return null;
      },
      async run() {
        if (sql.startsWith("UPDATE pro_licenses") && sql.includes("SET status='active'")) {
          const [deviceHash, id, allowedHash] = this.args;
          if (db.license.id === id && db.license.status === "issued" &&
              (!db.license.device_hash || db.license.device_hash === allowedHash)) {
            db.license.status = "active";
            db.license.device_hash = deviceHash;
          } else if (db.license.id === id && db.license.status === "active" &&
              (!db.license.device_hash || db.license.device_hash === allowedHash)) {
            db.license.device_hash = deviceHash;
          }
        }
        if (sql.startsWith("UPDATE pro_licenses SET status='expired'")) db.license.status = "expired";
        return { success: true };
      }
    };
  }
}

test("a paid PRO license binds to one installation and rejects another", async () => {
  const code = makeValidCode();
  const codeHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)))]
    .map(b => b.toString(16).padStart(2, "0")).join("");
  const db = new LicenseD1(codeHash);
  const env = { PRO_DB: db, PRO_LICENSE_SECRET: "test-license-secret-long-enough" };
  const firstDevice = "123e4567-e89b-42d3-a456-426614174000";
  const secondDevice = "123e4567-e89b-42d3-a456-426614174001";

  const activated = await worker.fetch(request("/public/pro/activate", {
    method: "POST", body: { code, installationId: firstDevice }
  }), env);
  assert.equal(activated.status, 200, JSON.stringify(await activated.clone().json()));
  const activation = await activated.json();
  assert.equal(activation.active, true);
  assert.ok(activation.activationToken);
  assert.equal(db.license.status, "active");
  assert.ok(db.license.device_hash);

  const otherPhone = await worker.fetch(request("/public/pro/activate", {
    method: "POST", body: { code, installationId: secondDevice }
  }), env);
  assert.equal(otherPhone.status, 409);
  assert.equal((await otherPhone.json()).reason, "device_already_bound");

  const check = await worker.fetch(request("/public/pro/check", {
    method: "POST", body: { activationToken: activation.activationToken, installationId: firstDevice }
  }), env);
  assert.equal(check.status, 200);
  assert.equal((await check.json()).active, true);
});


test("Stripe webhook rejects requests without a valid signature", async () => {
  const response = await worker.fetch(new Request("https://preview.example/stripe/webhook", {
    method: "POST",
    headers: { "Stripe-Signature": "t=1,v1=deadbeef" },
    body: "{}"
  }), { STRIPE_WEBHOOK_SECRET: "test-webhook-secret" });
  assert.equal(response.status, 400);
});

async function stripeSignedRequest(event, secret) {
  const body = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`)
  ));
  const hex = [...signature].map(byte => byte.toString(16).padStart(2, "0")).join("");
  return new Request("https://preview.example/stripe/webhook", {
    method: "POST",
    headers: { "Stripe-Signature": `t=${timestamp},v1=${hex}` },
    body
  });
}

class PaymentD1 {
  constructor() {
    this.order = null;
    this.license = null;
    this.events = new Map();
  }
  prepare(sql) {
    const db = this;
    return {
      sql, args: [],
      bind(...args) { this.args = args; return this; },
      async first() {
        if (sql.includes("FROM pro_payment_orders")) {
          if (!db.order || db.order.ref !== this.args[0]) return null;
          return { ...db.order };
        }
        return null;
      },
      async run() {
        if (sql.includes("INSERT INTO pro_payment_orders")) {
          const [ref] = this.args;
          if (!db.order) db.order = { ref, stripe_session_id: null, license_id: null, encrypted_code: null };
        }
        return { success: true };
      }
    };
  }
  async batch(statements) {
    for (const statement of statements) {
      const { sql, args } = statement;
      if (sql.includes("INSERT OR IGNORE INTO pro_stripe_events")) {
        if (!this.events.has(args[0])) this.events.set(args[0], { processed_at: null });
      } else if (sql.includes("INSERT INTO pro_licenses")) {
        const [id, code_hash, code_hint, eventId, ref, sessionId] = args;
        const event = this.events.get(eventId);
        if (event && !event.processed_at && this.order?.ref === ref &&
            !this.order.license_id &&
            (!this.order.stripe_session_id || this.order.stripe_session_id === sessionId)) {
          this.license = { id, code_hash, code_hint, status: "issued" };
        }
      } else if (sql.includes("UPDATE pro_payment_orders")) {
        const [sessionId, licenseId, encryptedCode, ref, allowedSession, expectedLicense] = args;
        if (this.order?.ref === ref && this.license?.id === expectedLicense &&
            this.license.id === licenseId &&
            (!this.order.stripe_session_id || this.order.stripe_session_id === allowedSession)) {
          Object.assign(this.order, {
            stripe_session_id: sessionId, license_id: licenseId,
            encrypted_code: encryptedCode
          });
        }
      } else if (sql.includes("UPDATE pro_stripe_events")) {
        const event = this.events.get(args[0]);
        if (event && !event.processed_at) event.processed_at = "done";
      }
    }
    return [];
  }
}

test("verified paid Payment Link webhook issues one code and ignores duplicate delivery", async () => {
  const secret = "test-webhook-secret";
  const ref = "ref_testorder_123456";
  const db = new PaymentD1();
  const env = {
    PRO_DB: db,
    PRO_LICENSE_SECRET: "test-license-secret-long-enough",
    STRIPE_WEBHOOK_SECRET: secret,
    STRIPE_PAYMENT_LINK_ID: "plink_test123",
    STRIPE_PAYMENT_LINK_URL: "https://buy.stripe.com/testlink"
  };

  const prepared = await worker.fetch(request("/create-payment-link", {
    method: "POST", body: { ref }
  }), env);
  assert.equal(prepared.status, 200);
  assert.match((await prepared.json()).url, /client_reference_id=ref_testorder_123456/);

  const event = {
    id: "evt_test_paid_001",
    type: "checkout.session.completed",
    data: { object: {
      id: "cs_test_paid_001",
      object: "checkout.session",
      mode: "payment",
      status: "complete",
      payment_status: "paid",
      amount_total: 1999,
      currency: "ron",
      payment_link: "plink_test123",
      client_reference_id: ref
    } }
  };

  const first = await worker.fetch(await stripeSignedRequest(event, secret), env);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).fulfilled, true);
  assert.ok(db.order.license_id);
  assert.ok(db.order.encrypted_code);

  const duplicate = await worker.fetch(await stripeSignedRequest(event, secret), env);
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).duplicate, true);

  const checked = await worker.fetch(request(`/check-pro?ref=${ref}`), env);
  assert.equal(checked.status, 200);
  const result = await checked.json();
  assert.equal(result.active, true);
  assert.match(result.code, /^PRO-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
});
