/** Minimal Telegram Bot API client (no dependencies). The token never appears in errors. */
export function createTelegram({ token, fetchImpl = fetch, base = "https://api.telegram.org" }) {
  async function call(method, body, signal) {
    const response = await fetchImpl(`${base}/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {})
    });
    const json = await response.json();
    if (!json.ok) {
      throw new Error(`telegram ${method} failed: ${json.description ?? response.status}`);
    }
    return json.result;
  }

  return {
    getUpdates: (offset, timeout = 50, signal) =>
      call("getUpdates", { offset, timeout, allowed_updates: ["message", "edited_message"] }, signal),
    sendMessage: (chatId, html) =>
      call("sendMessage", {
        chat_id: chatId,
        text: html,
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true }
      }),
    deleteMessage: (chatId, messageId) =>
      call("deleteMessage", { chat_id: chatId, message_id: messageId })
  };
}
