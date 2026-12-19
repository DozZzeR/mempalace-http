const MAX_TRIES = 5;

/** Delete messages (one-time keys) whose time has come; survives restarts via state. */
export async function sweepDeletes({ state, tg, now = Date.now }) {
  const t = now();
  const due = state.pendingDeletes.filter((item) => item.at <= t);
  for (const item of due) {
    try {
      await tg.deleteMessage(item.chatId, item.messageId);
      item.done = true;
    } catch {
      item.tries = (item.tries ?? 0) + 1;
      if (item.tries >= MAX_TRIES) {
        item.done = true;
      }
    }
  }
  if (due.length > 0) {
    const keep = state.pendingDeletes.filter((item) => !item.done);
    state.pendingDeletes.splice(0, state.pendingDeletes.length, ...keep);
    state.save();
  }
  return due.length;
}
