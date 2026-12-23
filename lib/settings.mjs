import { isIPv4 } from "node:net";

const TOPIC = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const TOKEN = /^[\x21-\x7e]{1,256}$/;
const PRIVATE_V4 = /^(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\./;
const PRIVATE_V6 = /^\[(::1|f[cd][0-9a-f]{2}:[0-9a-f:]*)\]$/;

const isLocalHost = (host) =>
  host === "localhost" ||
  (isIPv4(host) && PRIVATE_V4.test(host)) ||
  PRIVATE_V6.test(host);

function addressProblem(value, { query }) {
  if (typeof value !== "string" || !URL.canParse(value)) {
    return "is missing or not an address";
  }
  const url = new URL(value);
  if (url.username !== "" || url.password !== "") {
    return "may not hold a user name or password";
  }
  if (url.hash !== "" || (!query && url.search !== "")) {
    return "may not hold a query or a fragment";
  }
  if (url.protocol === "https:") return null;
  if (url.protocol === "http:" && isLocalHost(url.hostname)) return null;
  return "must use https (plain http only for localhost or a private network address)";
}

export const isToken = (value) =>
  typeof value === "string" && TOKEN.test(value);

export function tokenState({ token, tokenFor, server }) {
  if (!isToken(token)) return "none";
  return tokenFor === new URL(server).origin ? "set" : "other-server";
}

const TRANSPORTS = {
  ntfy({ server, topic }) {
    const problem = addressProblem(server, { query: false });
    if (problem !== null) return `the ntfy server ${problem}`;
    if (new URL(server).pathname !== "/") {
      return "the ntfy server must be the server only, without the topic";
    }
    const valid = typeof topic === "string" && TOPIC.test(topic);
    return valid
      ? null
      : "the ntfy topic must be 1 to 64 letters, digits, - and _";
  },
  webhook({ url }) {
    const problem = addressProblem(url, { query: true });
    return problem === null ? null : `the webhook address ${problem}`;
  },
  adb: () => null,
};

export function settingsProblem(values) {
  if (!Object.hasOwn(TRANSPORTS, values.transport ?? "")) {
    return "no transport is set (ntfy, webhook or adb)";
  }
  return TRANSPORTS[values.transport](values);
}
