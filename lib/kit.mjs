import { statSync } from "node:fs";
import { isAbsolute, join } from "node:path";

const CONFIG_NAME = "phone-notify.json";
const TRANSPORT_NAMES = ["ntfy", "webhook", "adb"];

export function workspaceTransport(env) {
  try {
    const { transport } = JSON.parse(env.MCA_PLUGIN_CHOICES);
    return TRANSPORT_NAMES.includes(transport) ? transport : undefined;
  } catch {
    return undefined;
  }
}

export function configFile(env) {
  const given = env.MCA_PLUGIN_CONFIG ?? "";
  if (!isAbsolute(given)) return null;
  const stat = statSync(given, { throwIfNoEntry: false });
  return stat?.isDirectory() ? join(given, CONFIG_NAME) : given;
}

export function workspaceFolder(env) {
  const given = env.MCA_WORKSPACE ?? "";
  return isAbsolute(given) ? given : null;
}

export const done = (data) => ({ status: "done", data });
export const refused = (reason) => ({ status: "refused", reason });
export function withDeadline(deps) {
  return { ...deps, deadline: deps.deadline ?? deps.now() + deps.timeoutMs };
}

export const remaining = (deps) => Math.max(deps.deadline - deps.now(), 0);

export const unsupported = () => ({ status: "unsupported" });
