import { sendAdb } from "./adb.mjs";
import { sendNtfy, sendWebhook } from "./http.mjs";
import { refused, withDeadline } from "./kit.mjs";
import { settingsProblem } from "./settings.mjs";
import { clean, MESSAGE_LIMIT, TITLE_LIMIT } from "./text.mjs";

const SENDERS = {
  ntfy: sendNtfy,
  webhook: sendWebhook,
  adb: (note, settings, deps) => sendAdb(note, deps),
};

export function noteFrom({ title, message } = {}) {
  const text = (value, max) =>
    typeof value === "string" ? clean(value, max) : "";
  return {
    title: text(title, TITLE_LIMIT) || "mca",
    message: text(message, MESSAGE_LIMIT),
  };
}

export async function send(note, settings, deps) {
  if (note.message === "") return refused("no message to send");
  const problem = settingsProblem(settings);
  if (problem !== null) return refused(`not sent, ${problem}`);
  return SENDERS[settings.transport](note, settings, withDeadline(deps));
}
