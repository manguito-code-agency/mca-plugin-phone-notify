import {
  chmodSync,
  lstatSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { configFile, workspaceFolder, workspaceTransport } from "./kit.mjs";
import { isInside } from "./paths.mjs";

const MAX_BYTES = 65_536;

function chosen(env, path, saved) {
  const transport = workspaceTransport(env);
  const values = transport ? { ...saved, transport } : saved;
  return { ok: true, path, values, saved };
}

export function readSettings(env) {
  const path = configFile(env);
  if (path === null) return { ok: false, reason: "run this through mca" };
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat === undefined) {
    return { ok: false, reason: "no settings yet; add the plugin with mca" };
  }
  if (!stat.isFile() || stat.size > MAX_BYTES) {
    return { ok: false, reason: "the settings file is a link or too large" };
  }
  try {
    const values = JSON.parse(readFileSync(path, "utf8"));
    const plain = values !== null && typeof values === "object";
    if (plain && !Array.isArray(values)) return chosen(env, path, values);
  } catch {
    return { ok: false, reason: "the settings file cannot be read" };
  }
  return { ok: false, reason: "the settings file is not a JSON object" };
}

export function writeSettings(env, path, values) {
  const workspace = workspaceFolder(env);
  if (workspace && isInside(realpathSync(dirname(path)), workspace)) {
    return "the settings file is inside the workspace; nothing saved";
  }
  const temp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(values, null, 2)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
    chmodSync(temp, 0o600);
    renameSync(temp, path);
    return null;
  } catch {
    return "the settings file cannot be written; nothing saved";
  } finally {
    rmSync(temp, { force: true });
  }
}
