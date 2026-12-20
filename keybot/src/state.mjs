import fs from "node:fs";

/** Persistent bot state: update offset, pinned Telegram ids, messages to delete. */
export function createState(path) {
  let data = { offset: 0, pinned: {}, pendingDeletes: [], issued: [] };
  if (fs.existsSync(path)) {
    data = { ...data, ...JSON.parse(fs.readFileSync(path, "utf8")) };
  }
  return {
    get offset() {
      return data.offset;
    },
    set offset(value) {
      data.offset = value;
    },
    get pinned() {
      return data.pinned;
    },
    get pendingDeletes() {
      return data.pendingDeletes;
    },
    /** Expiry records of issued GET tokens (never the tokens themselves). */
    get issued() {
      return data.issued;
    },
    save() {
      const tmp = `${path}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, path);
    }
  };
}
