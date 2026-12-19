import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const MIN_HOURS = 1;
export const MAX_HOURS = 24;
export const DEFAULT_HOURS = 3;

export function clampHours(value) {
  if (value === undefined || value === "") {
    return DEFAULT_HOURS;
  }
  const hours = Number(value);
  if (!Number.isInteger(hours) || hours < MIN_HOURS || hours > MAX_HOURS) {
    throw new RangeError(`hours must be an integer from ${MIN_HOURS} to ${MAX_HOURS}`);
  }
  return hours;
}

const sign = (secret, payload) => createHmac("sha256", secret).update(payload).digest("hex");

/** Same formats as ops/scripts/gen-query-token.sh and mempalace/http_mcp.py. */
export function mintToken({ secret, scope, hours, now = Date.now() }) {
  const exp = Math.floor(now / 1000) + hours * 3600;
  if (scope === "write") {
    return { token: `w.${exp}.${sign(secret, `w.${exp}`)}`, exp };
  }
  return { token: `${exp}.${sign(secret, String(exp))}`, exp };
}

export function verifyToken({ secret, token, scope, now = Date.now() }) {
  const parts = token.split(".");
  let exp;
  let signature;
  let payload;
  if (scope === "write" && parts.length === 3 && parts[0] === "w") {
    [, exp, signature] = parts;
    payload = `w.${exp}`;
  } else if (scope === "read" && parts.length === 2) {
    [exp, signature] = parts;
    payload = exp;
  } else {
    return false;
  }
  if (!/^\d+$/u.test(exp)) {
    return false;
  }
  const expected = Buffer.from(sign(secret, payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return false;
  }
  return Number(exp) > now / 1000;
}

export function newSecret() {
  return randomBytes(32).toString("hex");
}
