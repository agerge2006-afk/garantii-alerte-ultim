import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync("index.html", "utf8");

test("Admin UI points only to the isolated Admin API Preview Worker", () => {
  assert.ok(html.includes('https://admin-api-preview-test.agerge2006.workers.dev'));
  assert.ok(html.includes('credentials: "include"'));
  assert.ok(!html.includes("Preview izolat: interfața Admin este afișată fără conectare la API."));
});

test("D1 license management controls are present", () => {
  for (const id of [
    "pro-license-admin", "pro-issue-form", "pro-license-list",
    "pro-event-list", "pro-refresh-button", "pro-count-issued",
    "pro-count-active", "pro-count-revoked"
  ]) assert.ok(html.includes('id="' + id + '"'), "Missing UI element: " + id);
});

test("all inline JavaScript blocks parse", () => {
  const blocks = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  const inline = blocks.filter(match => !/\bsrc\s*=/.test(match[1]));
  assert.ok(inline.length > 0);
  inline.forEach((match, index) => {
    new vm.Script(match[2], { filename: "inline-script-" + index + ".js" });
  });
});

test("license list exposes administrator device reset control", () => {
  assert.ok(html.includes("data-reset-device-id"));
  assert.ok(html.includes("/reset-device"));
  assert.ok(html.includes("Resetează telefonul"));
});
