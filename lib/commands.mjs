import { deviceName, findPhone } from "./adb.mjs";
import { describe } from "./describe.mjs";
import { GATE_OFF, isGateOff } from "./gate.mjs";
import { refused, remaining, unsupported, withDeadline } from "./kit.mjs";
import { noteFrom, send } from "./send.mjs";
import { isToken, settingsProblem } from "./settings.mjs";
import { readSettings, writeSettings } from "./store.mjs";

const INPUT_LIMIT = 262_144;
const YES = /^y(es)?$/i;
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
    ? await send(note, stored.values, deps)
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
  for (const line of describe(stored.values)) deps.out(line);
  return stored;
}

async function testPing(settings, deps) {
  const result = await send(noteFrom(TEST_NOTE), settings, deps);
  if (result.status !== "done") {
    deps.out(result.reason);
    return 1;
  }
  const { emulator, sentTo } = result.data;
  const where = emulator
    ? ` to the ${deviceName({ serial: sentTo, emulator })}`
    : "";
  deps.out(`test ping sent${where}`);
  return 0;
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

async function askAll(values, deps) {
  let typed = "";
  if (values.transport === "ntfy") {
    typed = await deps.ask(
      "Access token (Enter keeps it as it is, - removes it): ",
      { secret: true },
    );
    if (typed === null) return null;
  }
  const change = tokenChange(typed.trim(), values, deps);
  const wanted = await deps.ask("Send one test ping now? [y/N] ");
  if (wanted === null) return null;
  return { change, ping: YES.test(wanted.trim()) };
}

async function runSetup(args, deps) {
  const stored = load(deps);
  if (stored === null) return 1;
  if (!deps.interactive) {
    deps.out("run setup in a terminal to add a token or send a test ping");
    warnGate(deps);
    return 0;
  }
  const answers = await askAll(stored.values, deps);
  if (answers === null) {
    deps.out("stopped; nothing changed");
    return 1;
  }
  const { change, ping } = answers;
  if (change !== null) {
    const problem = writeSettings(deps.env, stored.path, {
      ...change.values,
      transport: stored.saved.transport,
    });
    deps.out(problem ?? change.said);
    if (problem !== null) return 1;
  }
  const code = ping ? await testPing(change?.values ?? stored.values, deps) : 0;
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
  if (args.includes("--send")) {
    const code = await testPing(stored.values, deps);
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

const guarded = (command) => async (args, deps) => {
  try {
    return await command(args, deps);
  } catch {
    deps.out("something went wrong; run test to check the settings");
    return 1;
  }
};

export const setup = guarded(runSetup);
export const check = guarded(runCheck);
