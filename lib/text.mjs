import { isIPv4 } from "node:net";

const HIDDEN = /[\p{Cc}\p{Cs}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;
const BREAKS = /[\t\n\v\f\r\u0085\u2028\u2029]/g;
const SHELL_UNSAFE = /['"\\`$]/g;

export const ADB_LIMIT = 240;
export const TITLE_LIMIT = 120;
export const MESSAGE_LIMIT = 1000;

export function clean(value, max) {
  const flat = String(value).replace(BREAKS, " ").replace(HIDDEN, "");
  return [...flat].slice(0, max).join("").trim();
}

export function shellSafe(value) {
  return clean(String(value).replace(SHELL_UNSAFE, ""), ADB_LIMIT);
}

export function maskTopic(topic) {
  return topic.length < 8 ? "****" : `${topic.slice(0, 2)}****`;
}

function maskHost(hostname) {
  const name = hostname.replace(/\.$/, "");
  const labels = name.split(".");
  const whole = labels.length <= 2 || isIPv4(name) || name.startsWith("[");
  return whole ? name : `****.${labels.slice(-2).join(".")}`;
}

export function maskAddress(address) {
  const { protocol, hostname, port } = new URL(address);
  const suffix = port === "" ? "" : `:${port}`;
  return `${protocol}//${maskHost(hostname)}${suffix}/****`;
}
