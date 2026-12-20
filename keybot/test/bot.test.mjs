import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { friend, makeWorld, owner, stranger } from "./helpers.mjs";
import { verifyToken } from "../src/tokens.mjs";

const text = (replies) => replies.map((r) => r.html).join("\n");
const tokenIn = (html) => /<code>([^<]+)<\/code>/u.exec(html)?.[1];

test("strangers get no reply at all and nothing is pinned", async () => {
  const w = makeWorld();
  assert.deepEqual(await w.bot.handle(w.msg(stranger, "/start")), []);
  assert.deepEqual(await w.bot.handle(w.msg(stranger, "/token")), []);
  assert.deepEqual(w.state.pinned, {});
});

test("an allowlisted name must say /start first, then its numeric id is pinned", async () => {
  const w = makeWorld();
  assert.deepEqual(await w.bot.handle(w.msg(owner, "/token main")), []);
  assert.equal((await w.bot.handle(w.msg(owner, "/start"))).length, 1);
  assert.equal(w.state.pinned.owner, 111);
  assert.ok(text(await w.bot.handle(w.msg(owner, "/token main r"))).includes("<code>"));
});

test("someone taking over a pinned username gets nothing (pin by id, not by name)", async () => {
  const w = makeWorld();
  await w.bot.handle(w.msg(owner, "/start"));
  const thief = { id: 999, username: "owner" };
  assert.deepEqual(await w.bot.handle(w.msg(thief, "/start")), []);
  assert.deepEqual(await w.bot.handle(w.msg(thief, "/mcpkey guest confirm")), []);
  assert.ok(w.log.some((e) => e.reason === "pin_mismatch"));
  // the real owner keeps working even after renaming
  const renamed = { id: 111, username: "newname" };
  assert.ok(text(await w.bot.handle(w.msg(renamed, "/help"))).includes("Команды"));
});

test("group chats are ignored", async () => {
  const w = makeWorld();
  const update = w.msg(owner, "/start");
  update.message.chat.type = "group";
  assert.deepEqual(await w.bot.handle(update), []);
});

test("read token default 3h verifies; write token needs the write action", async () => {
  const w = makeWorld({ now: () => 1_800_000_000_000 });
  await w.bot.handle(w.msg(owner, "/start"));
  const read = tokenIn(text(await w.bot.handle(w.msg(owner, "/token main r"))));
  assert.ok(verifyToken({ secret: "mainsecret", token: read, scope: "read", now: 1_800_000_000_000 }));
  assert.ok(Number(read.split(".")[0]) === 1_800_000_000 + 3 * 3600);
  const write = tokenIn(text(await w.bot.handle(w.msg(owner, "/token main w 5"))));
  assert.ok(verifyToken({ secret: "mainsecret", token: write, scope: "write", now: 1_800_000_000_000 }));
  assert.ok(!verifyToken({ secret: "mainsecret", token: write, scope: "read" }));

  await w.bot.handle(w.msg(friend, "/start"));
  assert.ok(text(await w.bot.handle(w.msg(friend, "/token w"))).includes("недоступно"));
  assert.ok(text(await w.bot.handle(w.msg(friend, "/token main r"))).includes("Нет доступа"));
  const own = tokenIn(text(await w.bot.handle(w.msg(friend, "/token r"))));
  assert.ok(verifyToken({ secret: "guestsecret", token: own, scope: "read", now: 1_800_000_000_000 }));
});

test("bad hours are rejected and nothing is issued", async () => {
  const w = makeWorld();
  await w.bot.handle(w.msg(owner, "/start"));
  for (const bad of ["0", "25"]) {
    const out = text(await w.bot.handle(w.msg(owner, `/token main ${bad}`)));
    assert.ok(out.includes("hours must be"));
    assert.ok(!out.includes("<code>"));
  }
});

test("token issuing is rate limited per user", async () => {
  const w = makeWorld();
  await w.bot.handle(w.msg(owner, "/start"));
  let blocked = 0;
  for (let i = 0; i < 25; i += 1) {
    if (text(await w.bot.handle(w.msg(owner, "/token main r"))).includes("Слишком много")) {
      blocked += 1;
    }
  }
  assert.equal(blocked, 5);
});

test("MCP key rotation: confirm required, key shown once and scheduled for deletion, file replaced", async () => {
  const w = makeWorld();
  await w.bot.handle(w.msg(owner, "/start"));
  const ask = text(await w.bot.handle(w.msg(owner, "/mcpkey guest")));
  assert.ok(ask.includes("confirm"));
  assert.equal(fs.readFileSync(w.guestBearer, "utf8").trim(), "guestbearer");
  const [done] = await w.bot.handle(w.msg(owner, "/mcpkey guest confirm"));
  const fresh = tokenIn(done.html);
  assert.equal(fresh.length, 64);
  assert.equal(fs.readFileSync(w.guestBearer, "utf8").trim(), fresh);
  assert.ok(done.deleteAfterSec > 0);
  assert.equal(fs.statSync(w.guestBearer).mode & 0o777, 0o600);
});

test("the main instance MCP key cannot be rotated by the bot (rotation disabled)", async () => {
  const w = makeWorld();
  await w.bot.handle(w.msg(owner, "/start"));
  assert.ok(text(await w.bot.handle(w.msg(owner, "/mcpkey main confirm"))).includes("отключена"));
  assert.ok(fs.readFileSync(`${w.dir}/main.env`, "utf8").includes("mainbearer"));
});

test("/panic replaces the GET secret so old tokens die", async () => {
  const w = makeWorld({ now: () => 1_800_000_000_000 });
  await w.bot.handle(w.msg(owner, "/start"));
  const old = tokenIn(text(await w.bot.handle(w.msg(owner, "/token guest r"))));
  await w.bot.handle(w.msg(owner, "/panic guest confirm"));
  const secret = fs.readFileSync(w.guestQuery, "utf8").trim();
  assert.ok(!verifyToken({ secret, token: old, scope: "read", now: 1_800_000_000_000 }));
  const fresh = tokenIn(text(await w.bot.handle(w.msg(owner, "/token guest r"))));
  assert.ok(verifyToken({ secret, token: fresh, scope: "read", now: 1_800_000_000_000 }));
});

test("friend cannot rotate or panic", async () => {
  const w = makeWorld();
  await w.bot.handle(w.msg(friend, "/start"));
  assert.ok(text(await w.bot.handle(w.msg(friend, "/mcpkey guest confirm"))).includes("недоступно"));
  assert.ok(text(await w.bot.handle(w.msg(friend, "/panic guest confirm"))).includes("недоступно"));
});

test("audit log never contains tokens or keys", async () => {
  const w = makeWorld();
  await w.bot.handle(w.msg(owner, "/start"));
  const t = tokenIn(text(await w.bot.handle(w.msg(owner, "/token main w"))));
  const [k] = await w.bot.handle(w.msg(owner, "/mcpkey guest confirm"));
  const dump = JSON.stringify(w.log);
  assert.ok(!dump.includes(t) && !dump.includes(tokenIn(k.html)) && !dump.includes("mainsecret"));
  assert.ok(w.log.some((e) => e.event === "token" && e.ok && e.scope === "write"));
});

test("config validation rejects unknown instances and actions", async () => {
  assert.throws(() => makeWorld({ users: [{ username: "@a", instances: ["nope"], actions: [] }] }), /unknown instance/u);
  assert.throws(() => makeWorld({ users: [{ username: "@a", instances: ["main"], actions: ["fly"] }] }), /unknown action/u);
});

test("edited messages are not executed; a pinned user gets a hint, others nothing", async () => {
  const w = makeWorld();
  await w.bot.handle(w.msg(owner, "/start"));
  const edit = (from, text) => ({ update_id: 2, edited_message: { text, from, chat: { id: from.id, type: "private" } } });
  const out = await w.bot.handle(edit(owner, "/mcpkey guest confirm"));
  assert.ok(out[0].html.includes("не обрабатываются"));
  assert.ok(fs.readFileSync(w.guestBearer, "utf8").includes("guestbearer"));
  assert.deepEqual(await w.bot.handle(edit(stranger, "/token")), []);
});

test("/token main r w 8 returns two tokens, one per scope, both for 8 hours", async () => {
  const w = makeWorld({ now: () => 1_800_000_000_000 });
  await w.bot.handle(w.msg(owner, "/start"));
  const [out] = await w.bot.handle(w.msg(owner, "/token main r w 8"));
  const codes = [...out.html.matchAll(/<code>([^<]+)<\/code>/gu)].map((m) => m[1]);
  assert.equal(codes.length, 3); // read, write, address
  const [read, write] = codes;
  assert.ok(verifyToken({ secret: "mainsecret", token: read, scope: "read", now: 1_800_000_000_000 }));
  assert.ok(verifyToken({ secret: "mainsecret", token: write, scope: "write", now: 1_800_000_000_000 }));
  assert.equal(Number(read.split(".")[0]), 1_800_000_000 + 8 * 3600);
  assert.equal(w.log.filter((e) => e.event === "token" && e.ok).length, 2);
  await w.bot.handle(w.msg(friend, "/start"));
  assert.ok(text(await w.bot.handle(w.msg(friend, "/token r w"))).includes("недоступно"));
});

test("bare /token lists expiry of own active tokens without the tokens; says so when none", async () => {
  let t = 1_800_000_000_000;
  const w = makeWorld({ now: () => t });
  await w.bot.handle(w.msg(owner, "/start"));
  assert.ok(text(await w.bot.handle(w.msg(owner, "/token main"))).includes("активных токенов нет"));
  const issued = text(await w.bot.handle(w.msg(owner, "/token main r w 2")));
  const [read, write] = [...issued.matchAll(/<code>([^<]+)<\/code>/gu)].map((m) => m[1]);
  const listing = text(await w.bot.handle(w.msg(owner, "/token main")));
  assert.ok(listing.includes("чтение") && listing.includes("запись") && listing.includes("осталось 2 ч 0 мин"));
  assert.ok(!listing.includes(read) && !listing.includes(write));
  assert.ok(!listing.includes("<code>"));
  t += 3 * 3600 * 1000;
  assert.ok(text(await w.bot.handle(w.msg(owner, "/token main"))).includes("активных токенов нет"));
});

test("/panic clears the active list of that instance", async () => {
  const w = makeWorld();
  await w.bot.handle(w.msg(owner, "/start"));
  await w.bot.handle(w.msg(owner, "/token guest r 5"));
  assert.ok(text(await w.bot.handle(w.msg(owner, "/token guest"))).includes("чтение"));
  await w.bot.handle(w.msg(owner, "/panic guest confirm"));
  assert.ok(text(await w.bot.handle(w.msg(owner, "/token guest"))).includes("активных токенов нет"));
});

test("a user with a single instance may omit it everywhere; @taffycat style full rights on guest", async () => {
  const w = makeWorld({ users: [{ username: "@solo", instances: ["guest"], actions: ["token_read", "token_write", "rotate_mcp", "panic"] }] });
  const solo = { id: 5, username: "solo" };
  await w.bot.handle(w.msg(solo, "/start"));
  assert.equal([...text(await w.bot.handle(w.msg(solo, "/token r w 1"))).matchAll(/<code>/gu)].length, 3);
  assert.ok(text(await w.bot.handle(w.msg(solo, "/token"))).includes("guest"));
  assert.ok(text(await w.bot.handle(w.msg(solo, "/mcpkey"))).includes("confirm"));
  assert.ok(text(await w.bot.handle(w.msg(solo, "/panic confirm"))).includes("отозваны"));
});

test("info commands show endpoints, prompts and MCP setup, never any secret", async () => {
  const w = makeWorld();
  await w.bot.handle(w.msg(friend, "/start"));
  const all = [];
  for (const cmd of ["/get", "/mcp"]) {
    const out = await w.bot.handle(w.msg(friend, cmd));
    assert.equal(out.length, 1);
    assert.ok(out[0].html.length < 4000, `${cmd} fits one Telegram message`);
    all.push(out[0].html);
  }
  const joined = all.join("\n");
  assert.ok(joined.includes("https://guest.example") && joined.includes("/api/write/add") && joined.includes("mempalace_search"));
  assert.ok(joined.includes("&lt;TOKEN&gt;") && joined.includes("Bearer") && joined.includes("You have access") && joined.includes("get_operating_guide"));
  assert.ok((await w.bot.handle(w.msg(friend, "/getprompt")))[0].html.includes("Неизвестная команда"));
  for (const secret of ["guestsecret", "guestbearer", "mainsecret"]) {
    assert.ok(!joined.includes(secret));
  }
  const owner2 = makeWorld();
  await owner2.bot.handle(owner2.msg(owner, "/start"));
  assert.ok((await owner2.bot.handle(owner2.msg(owner, "/get")))[0].html.includes("Укажите инстанс"));
  assert.ok((await owner2.bot.handle(owner2.msg(owner, "/get main")))[0].html.includes("https://main.example"));
});

test("an instance with wing '*' is described as any-wing, without a fixed wing in the prompts", async () => {
  const w = makeWorld();
  w.config.instances.guest.wing = "*";
  await w.bot.handle(w.msg(friend, "/start"));
  const joined = [(await w.bot.handle(w.msg(friend, "/get")))[0].html, (await w.bot.handle(w.msg(friend, "/mcp")))[0].html].join("\n");
  assert.ok(joined.includes("Any wing"));
  assert.ok(!joined.includes('wing "*"') && !joined.includes("wing=*"));
});
