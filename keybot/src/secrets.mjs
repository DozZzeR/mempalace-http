import fs from "node:fs";

function parseEnvValue(text, key) {
  for (const line of text.split("\n")) {
    const match = /^([A-Z0-9_]+)=(.*)$/u.exec(line);
    if (match && match[1] === key) {
      return match[2].trim();
    }
  }
  return undefined;
}

/**
 * Secrets per instance. A source is either {type:"envfile", path, key} (read only)
 * or {type:"file", path} (one secret per file; can be rotated when rotatable.<kind> is true).
 */
export function createSecrets(instances) {
  const source = (instance, kind) => {
    const found = instances[instance]?.secrets?.[kind];
    if (!found) {
      throw new Error(`no ${kind} secret configured for ${instance}`);
    }
    return found;
  };

  const canRotate = (instance, kind) =>
    instances[instance]?.secrets?.[kind]?.type === "file" &&
    instances[instance]?.rotatable?.[kind] === true;

  return {
    read(instance, kind) {
      const src = source(instance, kind);
      const raw = fs.readFileSync(src.path, "utf8");
      const value = src.type === "envfile" ? parseEnvValue(raw, src.key) : raw.trim();
      if (!value) {
        throw new Error(`empty ${kind} secret for ${instance}`);
      }
      return value;
    },
    canRotate,
    write(instance, kind, value) {
      if (!canRotate(instance, kind)) {
        throw new Error(`${kind} of ${instance} is not rotatable`);
      }
      const { path } = source(instance, kind);
      const tmp = `${path}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, `${value}\n`, { mode: 0o600 });
      fs.renameSync(tmp, path);
    }
  };
}
