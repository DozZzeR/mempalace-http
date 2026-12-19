import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createBot } from "../src/bot.mjs";
import { createSecrets } from "../src/secrets.mjs";
import { createState } from "../src/state.mjs";

export function makeWorld({ now = () => 1_800_000_000_000, users } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keybot-"));
  const env = path.join(dir, "main.env");
  fs.writeFileSync(env, "MEMPALACE_HTTP_QUERY_SECRET=mainsecret\nMEMPALACE_HTTP_BEARER_TOKEN=mainbearer\n");
  const guestQuery = path.join(dir, "guest.query");
  const guestBearer = path.join(dir, "guest.bearer");
  fs.writeFileSync(guestQuery, "guestsecret\n");
  fs.writeFileSync(guestBearer, "guestbearer\n");
  const config = {
    instances: {
      main: {
        publicUrl: "https://main.example",
        healthUrl: "http://x/main",
        secrets: { query: { type: "envfile", path: env, key: "MEMPALACE_HTTP_QUERY_SECRET" } }
      },
      guest: {
        publicUrl: "https://guest.example",
        healthUrl: "http://x/guest",
        secrets: { query: { type: "file", path: guestQuery }, bearer: { type: "file", path: guestBearer } },
        rotatable: { query: true, bearer: true }
      }
    },
    users: users ?? [
      { username: "@owner", instances: ["main", "guest"], actions: ["token_read", "token_write", "rotate_mcp", "panic"] },
      { username: "@friend", instances: ["guest"], actions: ["token_read"] }
    ]
  };
  const state = createState(path.join(dir, "state.json"));
  const log = [];
  const secrets = createSecrets(config.instances);
  const bot = createBot({ config, state, secrets, audit: (e) => log.push(e), health: async () => true, now });
  const msg = (from, text, extra = {}) => ({
    update_id: 1,
    message: { text, from, chat: { id: from.id, type: "private" }, ...extra }
  });
  return { dir, config, state, log, secrets, bot, msg, guestQuery, guestBearer };
}

export const owner = { id: 111, username: "Owner" };
export const friend = { id: 222, username: "friend" };
export const stranger = { id: 333, username: "stranger" };
