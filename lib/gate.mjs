import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { workspaceFolder } from "./kit.mjs";

const MAX_BYTES = 1_048_576;

export const GATE_OFF =
  "phone-notify: agent pings are off in this folder; to turn them on, run in your own terminal: mca plugin update phone-notify";

export function isGateOff(env) {
  const workspace = workspaceFolder(env);
  if (workspace === null) return false;
  const path = join(workspace, ".agents", "kit.json");
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > MAX_BYTES) return false;
    const kit = JSON.parse(readFileSync(path, "utf8"));
    return kit?.gates?.notify?.enabled !== true;
  } catch {
    return false;
  }
}
