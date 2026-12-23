import { tokenState } from "./settings.mjs";
import { maskAddress, maskTopic } from "./text.mjs";

const TOKEN_TEXT = {
  none: "not set",
  set: "set",
  "other-server": "saved for another server, not sent",
};

const LINES = {
  ntfy: (settings) => [
    `server: ${maskAddress(settings.server)}`,
    `topic: ${maskTopic(settings.topic)}`,
    `access token: ${TOKEN_TEXT[tokenState(settings)]}`,
  ],
  webhook: (settings) => [`webhook: ${maskAddress(settings.url)}`],
  adb: () => ["first connected Android device"],
};

export function describe(settings) {
  return [
    `transport: ${settings.transport}`,
    ...LINES[settings.transport](settings),
  ];
}
