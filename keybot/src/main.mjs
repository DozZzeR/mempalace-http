import fs from "node:fs";
import path from "node:path";

import { createAudit } from "./audit.mjs";
import { createBot } from "./bot.mjs";
import { createSecrets } from "./secrets.mjs";
import { createState } from "./state.mjs";
import { sweepDeletes } from "./sweeper.mjs";
import { createTelegram } from "./telegram.mjs";

const dataDir = process.env.KEYBOT_DATA_DIR ?? "/opt/services/mem-palace/keybot-data";
const token = process.env.KEYBOT_TELEGRAM_TOKEN;
if (!token) {
  console.error("KEYBOT_TELEGRAM_TOKEN is not set");
  process.exit(1);
}

const config = JSON.parse(fs.readFileSync(path.join(dataDir, "config.json"), "utf8"));
const state = createState(path.join(dataDir, "state.json"));
const audit = createAudit(path.join(dataDir, "audit.log"));
const tg = createTelegram({ token });
const secrets = createSecrets(config.instances);
const health = async (url) => (await fetch(url, { signal: AbortSignal.timeout(3000) })).ok;
const bot = createBot({ config, state, secrets, audit, health });

let running = true;
const stop = () => {
  running = false;
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

const sweeper = setInterval(() => {
  sweepDeletes({ state, tg }).catch((error) => console.error("sweep failed:", error.message));
}, 5000);

console.log(`keybot started (${config.users.length} users, ${Object.keys(config.instances).length} instances)`);

while (running) {
  try {
    const updates = await tg.getUpdates(state.offset, 50);
    for (const update of updates) {
      // at-most-once: remember the offset before acting so a crash never repeats a key rotation
      state.offset = update.update_id + 1;
      state.save();
      const replies = await bot.handle(update).catch((error) => {
        console.error("handler failed:", error.message);
        return [];
      });
      for (const item of replies) {
        const sent = await tg.sendMessage(item.chatId, item.html);
        if (item.deleteAfterSec) {
          state.pendingDeletes.push({
            chatId: item.chatId,
            messageId: sent.message_id,
            at: Date.now() + item.deleteAfterSec * 1000
          });
          state.save();
        }
      }
    }
  } catch (error) {
    console.error("poll failed:", error.message);
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}

clearInterval(sweeper);
state.save();
console.log("keybot stopped");
