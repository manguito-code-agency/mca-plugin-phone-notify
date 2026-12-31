import { done, refused, remaining } from "./kit.mjs";
import { tokenState } from "./settings.mjs";

const SIGN_IN = [401, 403];

const signInReason = (status) =>
  `not sent, the server refused the sign-in (${status})`;

export const isSignInRefusal = ({ reason }) =>
  SIGN_IN.some((status) => reason === signInReason(status));

function answer(status, via) {
  if (status >= 200 && status < 300) return done({ via });
  if (status >= 300 && status < 400) {
    return refused(
      "not sent, the server redirected; set the final address instead",
    );
  }
  if (SIGN_IN.includes(status)) return refused(signInReason(status));
  return refused(`not sent, the server answered ${status}`);
}

async function post(via, address, headers, body, deps) {
  const abort = new AbortController();
  let timer;
  const limit = new Promise((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve(null);
    }, remaining(deps));
  });
  const late = () =>
    refused(`not sent, no answer within ${deps.timeoutMs / 1000} s`);
  try {
    const sent = deps.request(address, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: abort.signal,
    });
    const response = await Promise.race([sent, limit]);
    if (response === null) return late();
    return answer(response.status, via);
  } catch {
    return abort.signal.aborted
      ? late()
      : refused("not sent, the server could not be reached");
  } finally {
    clearTimeout(timer);
  }
}

export function sendNtfy({ title, message }, settings, deps) {
  const headers =
    tokenState(settings) === "set"
      ? { authorization: `Bearer ${settings.token}` }
      : {};
  const body = { topic: settings.topic, title, message };
  return post("ntfy", settings.server, headers, body, deps);
}

export function sendWebhook({ title, message }, settings, deps) {
  return post("webhook", settings.url, {}, { title, message }, deps);
}
