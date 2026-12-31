import { deviceName, findPhone } from "./adb.mjs";
import { describe } from "./describe.mjs";
import { GATE_OFF, isGateOff } from "./gate.mjs";
import { isPublicServer, phoneSteps } from "./guide.mjs";
import { isSignInRefusal } from "./http.mjs";
import { refused, remaining, unsupported, withDeadline } from "./kit.mjs";
import { noteFrom, send } from "./send.mjs";
import { isToken, settingsProblem, tokenState } from "./settings.mjs";
import { readSettings, writeSettings } from "./store.mjs";

const INPUT_LIMIT = 262_144;
const YES = /^(y(es)?)?$/i;
const SEND_TEST =
  "node .agents/core/bin/mca.mjs plugin phone-notify test --send";
const TOKEN_HINT =
  "to type a new access token, run in your own terminal: node .agents/core/bin/mca.mjs plugin phone-notify setup --token";
const TOKEN_QUESTION =
  "phone-notify: access token (Enter skips or keeps the saved one, - removes it): ";
const TEST_NOTE = { title: "mca", message: "Test ping from phone-notify" };

async function readInput(stdin, timeoutMs) {
  if (!stdin || stdin.isTTY) return "";
  const timer = setTimeout(() => stdin.destroy(), timeoutMs);
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of stdin) {
      size += chunk.length;
      if (size > INPUT_LIMIT) return null;
      chunks.push(Buffer.from(chunk));
    }
  } finally {
    clearTimeout(timer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function request(args, deps) {
  if (args.length > 0) {
    const [title, message] = args.length > 1 ? args : [undefined, args[0]];
    return { title, message };
  }
  const text = await readInput(deps.stdin, remaining(deps));
  if (text === null) return null;
  if (text.trim() !== "") return JSON.parse(text) ?? {};
  return {
    title: deps.env.MCA_NOTIFY_TITLE,
    message: deps.env.MCA_NOTIFY_MESSAGE,
  };
}

const needsToken = (result, settings) =>
  settings.transport === "ntfy" && isSignInRefusal(result);

async function deliver(note, settings, deps) {
  const body = await send(note, settings, deps);
  if (!needsToken(body, settings)) return body;
  return refused(`${body.reason}; ${TOKEN_HINT}`);
}

async function reply(job, args, deps) {
  if (job !== "send") return { code: 2, body: unsupported() };
  const asked = await request(args, deps).catch(() => null);
  if (asked === null) {
    return { code: 2, body: refused("the request cannot be read") };
  }
  const note = noteFrom(asked);
  if (note.message === "") {
    return { code: 2, body: refused("no message to send") };
  }
  const stored = readSettings(deps.env);
  const body = stored.ok
    ? await deliver(note, stored.values, deps)
    : refused(`not sent, ${stored.reason}`);
  return { code: body.status === "done" ? 0 : 1, body };
}

export async function provide([job, ...args], deps) {
  const { code, body } = await reply(job, args, withDeadline(deps)).catch(
    () => ({
      code: 1,
      body: refused("not sent, something went wrong"),
    }),
  );
  deps.out(JSON.stringify(body));
  return code;
}

function load(deps) {
  const stored = readSettings(deps.env);
  if (!stored.ok) {
    deps.out(stored.reason);
    return null;
  }
  const problem = settingsProblem(stored.values);
  if (problem !== null) {
    deps.out(problem);
    return null;
  }
  return stored;
}

function show(settings, deps) {
  for (const line of describe(settings)) deps.out(line);
}

async function testPing(settings, deps) {
  const result = await send(noteFrom(TEST_NOTE), settings, deps);
  if (result.status !== "done") {
    deps.out(result.reason);
    return { code: 1, signIn: needsToken(result, settings) };
  }
  const { emulator, sentTo } = result.data;
  const where = emulator
    ? ` to the ${deviceName({ serial: sentTo, emulator })}`
    : "";
  deps.out(`test ping sent${where}`);
  return { code: 0, signIn: false };
}

function warnGate(deps) {
  if (isGateOff(deps.env)) deps.out(GATE_OFF);
}

function tokenChange(typed, values, deps) {
  if (typed === "") return null;
  const next = { ...values };
  delete next.token;
  delete next.tokenFor;
  if (typed === "-") return { values: next, said: "token removed" };
  if (!isToken(typed)) {
    deps.out("that is not a token; it will not be saved");
    return null;
  }
  const tokenFor = new URL(values.server).origin;
  return {
    values: { ...next, token: typed, tokenFor },
    said: "token saved",
  };
}

function wantsToken(values, args) {
  if (values.transport !== "ntfy") return false;
  if (args.includes("--token")) return true;
  return !isPublicServer(values.server) && tokenState(values) !== "set";
}

async function askAll(values, args, deps) {
  let typed = "";
  if (wantsToken(values, args)) {
    typed = await deps.ask(TOKEN_QUESTION, { secret: true });
    if (typed === null) return null;
  }
  const change = tokenChange(typed.trim(), values, deps);
  const first =
    values.transport === "ntfy" ? "Subscribe on your phone first. " : "";
  const wanted = await deps.ask(
    `phone-notify: ${first}Send a test ping now? [Y/n] `,
  );
  if (wanted === null) return null;
  return { change, ping: YES.test(wanted.trim()) };
}

function save(stored, change, deps) {
  const problem = writeSettings(deps.env, stored.path, {
    ...change.values,
    transport: stored.saved.transport,
  });
  deps.out(problem ?? change.said);
  return problem === null;
}

async function retryWithToken(stored, settings, deps) {
  const typed = await deps.ask(TOKEN_QUESTION, { secret: true });
  const change =
    typed === null ? null : tokenChange(typed.trim(), settings, deps);
  if (change === null || !save(stored, change, deps)) {
    deps.out(TOKEN_HINT);
    return { code: 1 };
  }
  const again = await testPing(change.values, deps);
  if (again.signIn) deps.out(TOKEN_HINT);
  return again;
}

async function finishPing(stored, settings, ping, deps) {
  if (!ping) {
    deps.out(`no test ping sent; to send one later: ${SEND_TEST}`);
    return 0;
  }
  const first = await testPing(settings, deps);
  const { code } = first.signIn
    ? await retryWithToken(stored, settings, deps)
    : first;
  if (code === 0 && settings.transport === "ntfy") {
    deps.out("nothing on the phone? check the topic in the app");
  }
  return code;
}

const prefixed = (deps) => ({
  ...deps,
  out: (line) => deps.out(`phone-notify: ${line}`),
});

async function runSetup(args, deps) {
  const named = prefixed(deps);
  if (args.some((arg) => arg !== "--token")) {
    named.out("usage: setup [--token]");
    return 2;
  }
  const stored = load(named);
  if (stored === null) return 1;
  if (!deps.interactive) {
    show(stored.values, named);
    named.out(
      "run setup in your own terminal to add a token or send a test ping",
    );
    warnGate(deps);
    return 0;
  }
  for (const line of phoneSteps(stored.values)) deps.out(line);
  const answers = await askAll(stored.values, args, named);
  if (answers === null) {
    named.out("stopped; nothing changed");
    return 1;
  }
  const { change, ping } = answers;
  if (change !== null && !save(stored, change, named)) return 1;
  const settings = change?.values ?? stored.values;
  const code = await finishPing(stored, settings, ping, named);
  warnGate(deps);
  return code;
}

async function runCheck(args, deps) {
  if (args.some((arg) => arg !== "--send")) {
    deps.out("usage: test [--send]");
    return 2;
  }
  const stored = load(deps);
  if (stored === null) return 1;
  show(stored.values, deps);
  if (args.includes("--send")) {
    const { code, signIn } = await testPing(stored.values, deps);
    if (signIn) deps.out(TOKEN_HINT);
    warnGate(deps);
    return code;
  }
  if (stored.values.transport === "adb") {
    const phone = await findPhone(deps);
    if (!phone.ok) {
      deps.out(phone.reason);
      return 1;
    }
    const label = phone.emulator ? "found: " : "phone found: ";
    deps.out(`${label}${deviceName(phone)}`);
  }
  deps.out("settings look right; nothing was sent (use --send to send)");
  return 0;
}

const guarded = (command, label) => async (args, deps) => {
  try {
    return await command(args, deps);
  } catch {
    deps.out(`${label}something went wrong; run test to check the settings`);
    return 1;
  }
};

export const setup = guarded(runSetup, "phone-notify: ");
export const check = guarded(runCheck, "");
