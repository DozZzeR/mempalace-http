import fs from "node:fs";

/** Append-only JSON lines. Never pass secrets or tokens here. */
export function createAudit(path, now = () => new Date()) {
  return (entry) => {
    fs.appendFileSync(path, `${JSON.stringify({ at: now().toISOString(), ...entry })}\n`, {
      mode: 0o600
    });
  };
}
