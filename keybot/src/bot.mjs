import { escapeHtml } from "./html.mjs";
import { getPrompt, getReference, mcpPrompt, mcpReference } from "./info.mjs";
import { clampHours, mintToken, newSecret } from "./tokens.mjs";

const HOUR_MS = 3_600_000;
const LIMITS = { token: 20, rotate: 5 }; // per user per hour
const KEY_VISIBLE_SECONDS = 60;
export const ACTIONS = ["token_read", "token_write", "rotate_mcp", "panic"];

export { escapeHtml };

export function validateConfig(config) {
  const names = Object.keys(config.instances ?? {});
  if (names.length === 0) {
    throw new Error("config: no instances");
  }
  for (const user of config.users ?? []) {
    if (!user.username) {
      throw new Error("config: user without username");
    }
    for (const instance of user.instances ?? []) {
      if (!names.includes(instance)) {
        throw new Error(`config: ${user.username} references unknown instance ${instance}`);
      }
    }
    for (const action of user.actions ?? []) {
      if (!ACTIONS.includes(action)) {
        throw new Error(`config: ${user.username} has unknown action ${action}`);
      }
    }
  }
}

function parseCommand(text) {
  const match = /^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/iu.exec(text);
  if (!match) {
    return undefined;
  }
  return {
    cmd: match[1].toLowerCase(),
    args: (match[2] ?? "").trim().split(/\s+/u).filter(Boolean)
  };
}

const formatLeft = (seconds) => {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes >= 60 ? `${Math.floor(minutes / 60)} ч ${minutes % 60} мин` : `${minutes} мин`;
};

const formatExpiry = (exp) => `${new Date(exp * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/**
 * Deterministic command handler: no model, no free text. `handle(update)` returns
 * the replies to send: [{ chatId, html, deleteAfterSec? }].
 */
export function createBot({ config, state, secrets, audit, health, now = Date.now }) {
  validateConfig(config);
  const users = config.users.map((user) => ({
    ...user,
    key: user.username.replace(/^@/u, "").toLowerCase()
  }));
  const instanceNames = Object.keys(config.instances);
  const hits = new Map();

  const limited = (userId, kind) => {
    const key = `${userId}:${kind}`;
    const t = now();
    const recent = (hits.get(key) ?? []).filter((at) => t - at < HOUR_MS);
    const over = recent.length >= LIMITS[kind];
    if (!over) {
      recent.push(t);
    }
    hits.set(key, recent);
    return over;
  };

  const userByKey = (key) => users.find((user) => user.key === key);

  function identify(from, text) {
    const pinnedKey = Object.keys(state.pinned).find((key) => state.pinned[key] === from.id);
    if (pinnedKey) {
      return userByKey(pinnedKey);
    }
    const candidate = userByKey((from.username ?? "").toLowerCase());
    if (!candidate) {
      audit({ event: "ignored", reason: "unknown_user", userId: from.id });
      return undefined;
    }
    if (state.pinned[candidate.key] !== undefined) {
      audit({ event: "ignored", reason: "pin_mismatch", userId: from.id, user: candidate.key });
      return undefined;
    }
    if (!/^\/start(?:@\w+)?$/iu.test(text)) {
      audit({ event: "ignored", reason: "not_pinned", userId: from.id, user: candidate.key });
      return undefined;
    }
    state.pinned[candidate.key] = from.id;
    state.save();
    audit({ event: "pinned", userId: from.id, user: candidate.key });
    return candidate;
  }

  const reply = (chatId, html, extra = {}) => ({ chatId, html, ...extra });

  function allowedInstances(user) {
    return user.instances ?? [];
  }

  /** Split args into the instance name and the rest; error text when it is ambiguous or forbidden. */
  function pickInstance(user, args) {
    const named = args.filter((arg) => instanceNames.includes(arg.toLowerCase()));
    const rest = args.filter((arg) => !instanceNames.includes(arg.toLowerCase()));
    let instance = named[0]?.toLowerCase();
    if (!instance) {
      const mine = allowedInstances(user);
      if (mine.length === 1) {
        instance = mine[0];
      } else {
        return { error: `Укажите инстанс: ${mine.join(", ")}` };
      }
    }
    if (!allowedInstances(user).includes(instance)) {
      return { error: "Нет доступа к этому инстансу.", denied: instance };
    }
    return { instance, rest };
  }

  const help = (user) =>
    [
      "<b>Команды</b>",
      "/token [инстанс] — когда истекают ваши активные токены (без самих токенов)",
      "/token [инстанс] r|w|r w [часы] — выдать GET-токен(ы): r чтение, w запись, оба — два токена; 1–24 ч, по умолчанию 3. Инстанс можно не указывать, если он у вас один",
      "/mcpkey [инстанс] — сменить MCP-ключ (с подтверждением)",
      "/panic [инстанс] — отозвать все GET-токены (с подтверждением)",
      "/get [инстанс] — список GET-эндпоинтов, /getprompt — стартовый промпт для GPT",
      "/mcp [инстанс] — как подключить MCP и список инструментов, /mcpprompt — стартовый промпт",
      "/status — состояние инстансов",
      `Ваши инстансы: ${allowedInstances(user).join(", ")}`
    ].join("\n");

  function tokenStatus(user, chatId, instance) {
    const nowSec = Math.floor(now() / 1000);
    const live = state.issued.filter((item) => item.exp > nowSec);
    if (live.length !== state.issued.length) {
      state.issued.splice(0, state.issued.length, ...live);
      state.save();
    }
    const mine = live
      .filter((item) => item.user === user.key && item.instance === instance)
      .sort((a, b) => a.exp - b.exp);
    if (mine.length === 0) {
      return [reply(chatId, `<b>${escapeHtml(instance)}</b>: активных токенов нет.\nВыдать: /token ${escapeHtml(instance)} r, w или r w, затем часы (1–24).`)];
    }
    const lines = [`<b>${escapeHtml(instance)}</b>: активные токены (сами токены не показываю)`];
    for (const item of mine) {
      lines.push(`${item.scope === "write" ? "запись" : "чтение"}: до ${formatExpiry(item.exp)}, осталось ${formatLeft(item.exp - nowSec)}`);
    }
    return [reply(chatId, lines.join("\n"))];
  }

  async function token(user, chatId, args) {
    const scopes = new Set();
    let hoursRaw;
    const rest = [];
    for (const arg of args) {
      const lower = arg.toLowerCase();
      if (["r", "read"].includes(lower)) {
        scopes.add("read");
      } else if (["w", "write"].includes(lower)) {
        scopes.add("write");
      } else if (/^\d+$/u.test(lower)) {
        hoursRaw = lower;
      } else {
        rest.push(arg);
      }
    }
    const picked = pickInstance(user, rest);
    if (picked.error) {
      audit({ event: "token", ok: false, reason: picked.denied ? "denied" : "no_instance", userId: user.key });
      return [reply(chatId, escapeHtml(picked.error))];
    }
    if (picked.rest.length > 0) {
      return [reply(chatId, "Не понял аргументы. /help")];
    }
    const { instance } = picked;
    if (scopes.size === 0 && hoursRaw === undefined) {
      return tokenStatus(user, chatId, instance);
    }
    if (scopes.size === 0) {
      scopes.add("read");
    }
    for (const scope of scopes) {
      const action = scope === "write" ? "token_write" : "token_read";
      if (!(user.actions ?? []).includes(action)) {
        audit({ event: "token", ok: false, reason: "action_denied", user: user.key, instance, scope });
        return [reply(chatId, "Это действие вам недоступно.")];
      }
    }
    let hours;
    try {
      hours = clampHours(hoursRaw);
    } catch (error) {
      return [reply(chatId, escapeHtml(error.message))];
    }
    if (limited(user.key, "token")) {
      audit({ event: "token", ok: false, reason: "rate_limited", user: user.key, instance });
      return [reply(chatId, "Слишком много токенов за час, попробуйте позже.")];
    }
    let secret;
    try {
      secret = secrets.read(instance, "query");
    } catch {
      audit({ event: "token", ok: false, reason: "secret_unavailable", user: user.key, instance });
      return [reply(chatId, "Не удалось выпустить токен: секрет инстанса недоступен.")];
    }
    const base = config.instances[instance].publicUrl;
    const lines = [`Инстанс <b>${escapeHtml(instance)}</b>, ${hours} ч`];
    for (const scope of ["read", "write"].filter((item) => scopes.has(item))) {
      const { token: value, exp } = mintToken({ secret, scope, hours, now: now() });
      audit({ event: "token", ok: true, user: user.key, userId: user.id, instance, scope, hours, exp });
      state.issued.push({ user: user.key, instance, scope, exp });
      state.save();
      lines.push(`${scope === "write" ? "Запись" : "Чтение"}, до ${formatExpiry(exp)}`, `<code>${escapeHtml(value)}</code>`);
    }
    lines.push(`Адрес: <code>${escapeHtml(base)}</code>`);
    if (scopes.has("write")) {
      lines.push("Токен записи не вставляйте в чат ссылкой: предпросмотр ссылок может её открыть.");
    }
    return [reply(chatId, lines.join("\n"))];
  }

  async function rotate(user, chatId, args, spec) {
    const confirm = args.some((arg) => arg.toLowerCase() === "confirm");
    const picked = pickInstance(user, args.filter((arg) => arg.toLowerCase() !== "confirm"));
    if (picked.error) {
      return [reply(chatId, escapeHtml(picked.error))];
    }
    const { instance } = picked;
    if (!(user.actions ?? []).includes(spec.action)) {
      audit({ event: spec.event, ok: false, reason: "action_denied", user: user.key, instance });
      return [reply(chatId, "Это действие вам недоступно.")];
    }
    if (!secrets.canRotate(instance, spec.kind)) {
      audit({ event: spec.event, ok: false, reason: "rotation_disabled", user: user.key, instance });
      return [reply(chatId, `Для ${escapeHtml(instance)} эта операция отключена.`)];
    }
    if (!confirm) {
      return [reply(chatId, `${spec.warning}\nПодтвердить: /${spec.command} ${escapeHtml(instance)} confirm`)];
    }
    if (limited(user.key, "rotate")) {
      audit({ event: spec.event, ok: false, reason: "rate_limited", user: user.key, instance });
      return [reply(chatId, "Слишком много смен ключей за час.")];
    }
    const fresh = newSecret();
    secrets.write(instance, spec.kind, fresh);
    audit({ event: spec.event, ok: true, user: user.key, userId: user.id, instance });
    if (spec.kind === "query") {
      const keep = state.issued.filter((item) => item.instance !== instance);
      state.issued.splice(0, state.issued.length, ...keep);
      state.save();
    }
    return [spec.done(chatId, instance, fresh)];
  }

  const rotateMcp = (user, chatId, args) =>
    rotate(user, chatId, args, {
      action: "rotate_mcp",
      kind: "bearer",
      event: "rotate_mcp",
      command: "mcpkey",
      warning: "Старый MCP-ключ перестанет работать сразу, клиентов придётся обновить.",
      done: (id, instance, key) =>
        reply(
          id,
          [
            `Новый MCP-ключ для <b>${escapeHtml(instance)}</b> (сообщение удалится через ${KEY_VISIBLE_SECONDS} с, сохраните сейчас):`,
            `<code>${escapeHtml(key)}</code>`
          ].join("\n"),
          { deleteAfterSec: KEY_VISIBLE_SECONDS }
        )
    });

  const panic = (user, chatId, args) =>
    rotate(user, chatId, args, {
      action: "panic",
      kind: "query",
      event: "panic",
      command: "panic",
      warning: "Все выданные GET-токены этого инстанса перестанут работать сразу.",
      done: (id, instance) => reply(id, `Все GET-токены инстанса <b>${escapeHtml(instance)}</b> отозваны.`)
    });

  function info(user, chatId, args, render) {
    const picked = pickInstance(user, args);
    if (picked.error) {
      return [reply(chatId, escapeHtml(picked.error))];
    }
    const { instance } = picked;
    const { publicUrl, wing = "projects" } = config.instances[instance];
    return [reply(chatId, render(instance, publicUrl, wing))];
  }

  async function status(user, chatId) {
    const lines = [];
    for (const instance of allowedInstances(user)) {
      const ok = await health(config.instances[instance].healthUrl).catch(() => false);
      lines.push(`${escapeHtml(instance)}: ${ok ? "работает" : "нет ответа"}`);
    }
    lines.push(`Действия: ${(user.actions ?? []).join(", ") || "нет"}`);
    return [reply(chatId, lines.join("\n"))];
  }

  async function handle(update) {
    if (update.edited_message?.from) {
      // Edits are never executed (the original text may already have run): tell known users once.
      const edited = update.edited_message;
      const known = Object.keys(state.pinned).find((key) => state.pinned[key] === edited.from.id);
      return known && edited.chat?.type === "private"
        ? [reply(edited.chat.id, "Правки команд не обрабатываются, отправьте команду новым сообщением.")]
        : [];
    }
    const message = update.message;
    if (!message?.text || !message.from || message.chat?.type !== "private") {
      return [];
    }
    const text = message.text.trim();
    const user = identify(message.from, text);
    if (!user) {
      return [];
    }
    const chatId = message.chat.id;
    const command = parseCommand(text);
    if (!command) {
      return [reply(chatId, "Команды: /help")];
    }
    switch (command.cmd) {
      case "start":
        return [reply(chatId, `Привет, ${escapeHtml(user.username)}.\n${help(user)}`)];
      case "help":
        return [reply(chatId, help(user))];
      case "token":
        return token(user, chatId, command.args);
      case "mcpkey":
        return rotateMcp(user, chatId, command.args);
      case "panic":
        return panic(user, chatId, command.args);
      case "status":
        return status(user, chatId);
      case "get":
        return info(user, chatId, command.args, getReference);
      case "getprompt":
        return info(user, chatId, command.args, getPrompt);
      case "mcp":
        return info(user, chatId, command.args, (i, base) => mcpReference(i, base));
      case "mcpprompt":
        return info(user, chatId, command.args, (i, _base, wing) => mcpPrompt(i, wing));
      default:
        return [reply(chatId, "Неизвестная команда. /help")];
    }
  }

  return { handle };
}
