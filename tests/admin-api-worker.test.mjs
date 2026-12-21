import test from "node:test";
import assert from "node:assert/strict";
import worker from "../admin-api-worker/src/index.js";

class FakeD1 {
  constructor() { this.batches = 0; }
  prepare(sql) {
    return {
      sql,
      args: [],
      bind(...args) { this.args = args; return this; },
      async all() {
        if (this.sql.startsWith("SELECT id FROM pro_licenses")) return { results: [] };
        if (this.sql.startsWith("SELECT id, code_hint")) return { results: [{ id: "123e4567-e89b-12d3-a456-426614174000", code_hint: "PRO-ABCD****", status: "issued", device_bound: 1 }] };
        return { results: [] };
      },
      async first() {
        if (this.sql.startsWith("SELECT id, status, device_hash")) return { id: "123e4567-e89b-12d3-a456-426614174000", status: "active", device_hash: "device-hash-preview" };
        if (this.sql.startsWith("SELECT id, status")) return { id: "123e4567-e89b-12d3-a456-426614174000", status: "issued" };
        if (this.sql.startsWith("SELECT COUNT(*)")) return { total: 0 };
        return null;
      },
      async run() { return { success: true }; }
    };
  }
  async batch(statements) { this.batches++; return statements.map(() => ({ success: true })); }
}

const env = { ADMIN_PASSWORD: "Test!Password1", ADMIN_TOKEN: "test-session-secret-long-enough", PRO_DB: new FakeD1() };
const request = (path, method = "GET", body, cookie) => new Request("https://admin-api-preview-test.example.workers.dev" + path, {
  method,
  headers: {
    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    ...(cookie ? { Cookie: cookie } : {})
  },
  ...(body === undefined ? {} : { body: JSON.stringify(body) })
});

test("root endpoint reports Preview service", async () => {
  const response = await worker.fetch(request("/"), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).environment, "preview-test");
});

test("admin routes reject requests without a session", async () => {
  const response = await worker.fetch(request("/admin/pro/licenses"), env);
  assert.equal(response.status, 401);
});

test("login issues a session accepted by status endpoint", async () => {
  const response = await worker.fetch(request("/admin/login", "POST", { password: env.ADMIN_PASSWORD }), env);
  assert.equal(response.status, 200);
  const cookie = response.headers.get("Set-Cookie");
  assert.ok(cookie?.startsWith("__Host-admin_session="));
  const cookiePair = cookie.split(";")[0];
  const status = await worker.fetch(request("/admin/status", "GET", undefined, cookiePair), env);
  assert.equal(status.status, 200);
  assert.equal((await status.json()).status, "authenticated");
});

test("license listing never returns plaintext codes or hashes", async () => {
  const login = await worker.fetch(request("/admin/login", "POST", { password: env.ADMIN_PASSWORD }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const response = await worker.fetch(request("/admin/pro/licenses", "GET", undefined, cookie), env);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.licenses[0].code_hint, "PRO-ABCD****");
  assert.equal("code" in payload.licenses[0], false);
  assert.equal("code_hash" in payload.licenses[0], false);
  assert.equal(payload.licenses[0].device_bound, 1);
});

test("license issuance returns a single valid code and persists through D1 batch", async () => {
  const login = await worker.fetch(request("/admin/login", "POST", { password: env.ADMIN_PASSWORD }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const response = await worker.fetch(request("/admin/pro/licenses", "POST", { note: "test preview" }, cookie), env);
  assert.equal(response.status, 201);
  const payload = await response.json();
  const code = payload.license.code;
  assert.match(code, /^PRO-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  const chars = code.replace(/^PRO-|-/g, "");
  const sum = [...chars].reduce((total, char) => total + char.charCodeAt(0), 0);
  assert.equal(sum % 7, 0);
  assert.equal(env.PRO_DB.batches, 1);
});

test("license revocation writes through D1 batch", async () => {
  const login = await worker.fetch(request("/admin/login", "POST", { password: env.ADMIN_PASSWORD }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const response = await worker.fetch(request("/admin/pro/licenses/123e4567-e89b-12d3-a456-426614174000/revoke", "POST", {}, cookie), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).revoked, true);
  assert.equal(env.PRO_DB.batches, 2);
});

test("administrator can reset a bound device without revoking the license", async () => {
  const login = await worker.fetch(request("/admin/login", "POST", { password: env.ADMIN_PASSWORD }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const response = await worker.fetch(request("/admin/pro/licenses/123e4567-e89b-12d3-a456-426614174000/reset-device", "POST", {}, cookie), env);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.reset, true);
  assert.equal(payload.status, "active");
  assert.equal(env.PRO_DB.batches, 3);
});
