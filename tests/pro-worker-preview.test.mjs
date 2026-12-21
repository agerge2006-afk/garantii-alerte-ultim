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

test("checkout rejects malformed references before contacting Stripe", async () => {
  const response = await worker.fetch(request("/create-checkout", {
    method: "POST",
    body: { ref: "not-a-reference", returnUrl: "https://garantii-alerte-ultim.agerge2006.workers.dev/" }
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
