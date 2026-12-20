import { escapeHtml } from "./html.mjs";

const pre = (text) => `<pre>${escapeHtml(text)}</pre>`;

const anyWing = (wing) => (wing === "*" ? "<wing>" : wing);

function getReference(instance, base, wing) {
  return [
    `<b>GET API — ${escapeHtml(instance)}</b>`,
    `Адрес: <code>${escapeHtml(base)}</code>`,
    "Все запросы — GET, токен в параметре token. Пустой ответ 200 = токен неверный или истёк.",
    "",
    pre(
      [
        "Чтение (токен r):",
        "/api/status?token=T",
        "/api/wings?token=T",
        `/api/search?token=T&q=текст&wing=${anyWing(wing)}&room=&limit=5`,
        `/api/drawers?token=T&wing=${anyWing(wing)}&room=&limit=20&offset=0`,
        "/api/drawers/{id}?token=T",
        "",
        "Запись (токен w):",
        `/api/write/add?token=T&wing=${anyWing(wing)}&room=...&content=...&hall=`,
        "/api/write/update/{id}?token=T&content=...",
        "",
        "Значения кодировать в URL. content до 20000 символов. Удаления нет."
      ].join("\n")
    ),
    "Токены: /token (сроки), /token r w 8 (выдать). Ниже стартовый промпт для GPT."
  ].join("\n");
}

function getPrompt(instance, base, wing) {
  return [
    `<b>Стартовый промпт для GET (${escapeHtml(instance)})</b>`,
    "Вставьте в инструкции GPT и подставьте токен вместо &lt;TOKEN&gt;:",
    pre(
      [
        "You have access to a MemPalace memory service over HTTP GET.",
        `Base URL: ${base}`,
        "Token: <TOKEN>  (it expires; when a request returns an empty body, stop and ask me for a new token, do not retry)",
        "",
        "Rules:",
        "- Every call is GET <base>/api/...?token=<TOKEN>&... and all values must be URL-encoded.",
        wing === "*" ? "- Any wing name is allowed; pick a short, stable wing per topic and call /api/wings to see existing ones." : `- Work only in wing "${wing}".`,
        `- Start with /api/status, then /api/search?q=<query>${wing === "*" ? "" : `&wing=${wing}`}. Read a full entry with /api/drawers/{id}.`,
        "- Search before answering questions about earlier work and cite the drawer ids you used.",
        `- Only if I give you a write token: /api/write/add?wing=${anyWing(wing)}&room=<room>&content=<text> for a new entry, /api/write/update/{id}?content=<text> to replace text. There is no delete.`,
        "- Before adding, search for a duplicate. Store exact durable facts and decisions in the language I use, never secrets or guesses.",
        "- Never print the token back to me."
      ].join("\n")
    )
  ].join("\n");
}

function mcpReference(instance, base) {
  return [
    `<b>MCP — ${escapeHtml(instance)}</b>`,
    `Сервер: <code>${escapeHtml(`${base}/mcp`)}</code> (Streamable HTTP, POST)`,
    "Авторизация: заголовок <code>Authorization: Bearer &lt;MCP-ключ&gt;</code>. Ключ выдаётся один раз командой /mcpkey, повторно показать его нельзя.",
    "",
    pre(
      [
        "Основные инструменты:",
        "mempalace_get_operating_guide — правила работы (читать первым)",
        "mempalace_status / list_wings / list_rooms / get_taxonomy — обзор",
        "mempalace_search — поиск",
        "mempalace_list_drawers / get_drawer — просмотр записей",
        "mempalace_check_duplicate — проверка дубликата перед записью",
        "mempalace_add_drawer / update_drawer — запись и правка",
        "mempalace_delete_drawer — удаление",
        "mempalace_diary_write / diary_read — дневник",
        "mempalace_kg_* — граф знаний",
        "",
        "Полный список клиент получает сам (tools/list)."
      ].join("\n")
    ),
    "Ниже стартовый промпт для MCP-клиента."
  ].join("\n");
}

function mcpPrompt(instance, wing) {
  return [
    `<b>Стартовый промпт для MCP (${escapeHtml(instance)})</b>`,
    pre(
      [
        "You are connected to a MemPalace memory server through MCP.",
        "At the start of a session call mempalace_get_operating_guide and follow it (it explains wings, rooms and drawers).",
        wing === "*" ? "Any wing is allowed. Pass wing explicitly on writes; choose a short, stable wing per topic and a short room name." : `Work only in wing "${wing}". Always pass wing explicitly; choose a short, stable room name.`,
        "Before answering about earlier work, call mempalace_search and use what it returns.",
        "Before writing, call mempalace_check_duplicate. Store exact, durable facts and decisions in the language I use.",
        "Never store secrets, tokens or unsupported guesses. Do not delete entries unless I ask."
      ].join("\n")
    )
  ].join("\n");
}

export const getInfo = (instance, base, wing) => `${getReference(instance, base, wing)}\n\n${getPrompt(instance, base, wing)}`;
export const mcpInfo = (instance, base, wing) => `${mcpReference(instance, base)}\n\n${mcpPrompt(instance, wing)}`;
