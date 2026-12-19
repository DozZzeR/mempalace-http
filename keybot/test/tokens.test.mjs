import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { clampHours, mintToken, verifyToken } from "../src/tokens.mjs";

const now = 1_800_000_000_000;

test("hours default to 3 and are limited to 1..24", () => {
  assert.equal(clampHours(undefined), 3);
  assert.equal(clampHours("24"), 24);
  for (const bad of ["0", "25", "1.5", "-1", "abc"]) {
    assert.throws(() => clampHours(bad), RangeError);
  }
});

test("read and write tokens verify only in their own scope", () => {
  const read = mintToken({ secret: "s", scope: "read", hours: 3, now }).token;
  const write = mintToken({ secret: "s", scope: "write", hours: 3, now }).token;
  assert.ok(verifyToken({ secret: "s", token: read, scope: "read", now }));
  assert.ok(verifyToken({ secret: "s", token: write, scope: "write", now }));
  assert.ok(!verifyToken({ secret: "s", token: read, scope: "write", now }));
  assert.ok(!verifyToken({ secret: "s", token: write, scope: "read", now }));
});

test("expired, tampered and other-secret tokens fail", () => {
  const read = mintToken({ secret: "s", scope: "read", hours: 1, now }).token;
  assert.ok(!verifyToken({ secret: "s", token: read, scope: "read", now: now + 3_601_000 }));
  assert.ok(!verifyToken({ secret: "other", token: read, scope: "read", now }));
  const flipped = read.slice(0, -1) + (read.endsWith("0") ? "1" : "0");
  assert.ok(!verifyToken({ secret: "s", token: flipped, scope: "read", now }));
});

test("tokens match what the server-side shell utility issues", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keybot-sh-"));
  const env = path.join(dir, "e.env");
  fs.writeFileSync(env, "MEMPALACE_HTTP_QUERY_SECRET=shellsecret\n");
  const script = path.resolve(import.meta.dirname, "../../scripts/gen-query-token.sh");
  for (const scope of ["read", "write"]) {
    const out = execFileSync(script, scope === "write" ? ["-w", "2"] : ["2"], {
      env: { ...process.env, MEMPALACE_ENV_FILE: env }
    }).toString();
    const token = out.split(/\s+/u).find((part) => (scope === "write" ? /^w\.\d+\.[0-9a-f]{64}$/u : /^\d+\.[0-9a-f]{64}$/u).test(part));
    assert.ok(token, `${scope} token found in script output`);
    assert.ok(verifyToken({ secret: "shellsecret", token, scope }), `${scope} token verifies in JS`);
  }
});
