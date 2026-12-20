import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createState } from "../src/state.mjs";
import { sweepDeletes } from "../src/sweeper.mjs";
import { createTelegram } from "../src/telegram.mjs";

test("sendMessage disables link previews and uses HTML", async () => {
  let body;
  const tg = createTelegram({
    token: "T",
    fetchImpl: async (url, init) => {
      assert.ok(url.endsWith("/botT/sendMessage"));
      body = JSON.parse(init.body);
      return { json: async () => ({ ok: true, result: { message_id: 7 } }) };
    }
  });
  assert.equal((await tg.sendMessage(1, "<b>x</b>")).message_id, 7);
  assert.equal(body.link_preview_options.is_disabled, true);
  assert.equal(body.parse_mode, "HTML");
});

test("an API error never leaks the bot token", async () => {
  const tg = createTelegram({
    token: "SECRETTOKEN",
    fetchImpl: async () => ({ status: 401, json: async () => ({ ok: false, description: "Unauthorized" }) })
  });
  await assert.rejects(tg.sendMessage(1, "x"), (error) => !error.message.includes("SECRETTOKEN"));
});

test("sweeper deletes due messages and keeps future ones", async () => {
  const state = createState(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "keybot-sweep-")), "state.json"));
  state.pendingDeletes.push({ chatId: 1, messageId: 1, at: 100 }, { chatId: 1, messageId: 2, at: 10_000 });
  const deleted = [];
  const n = await sweepDeletes({ state, tg: { deleteMessage: async (c, m) => deleted.push(m) }, now: () => 500 });
  assert.equal(n, 1);
  assert.deepEqual(deleted, [1]);
  assert.equal(state.pendingDeletes.length, 1);
});
