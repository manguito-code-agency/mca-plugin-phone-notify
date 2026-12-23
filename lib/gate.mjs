import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { workspaceFolder } from "./kit.mjs";

const MAX_BYTES = 1_048_576;

export const GATE_OFF =
  'agent pings are off here: set gates.notify.enabled to true in .agents/kit.json yourself, then in your workspace folder run node ~/Documents/Projects/.manguito-code-agency/current/bin/mca.mjs init (or your engine\'s folder) and answer yes to "Apply this plan?" and "Use these settings from this folder?"';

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
