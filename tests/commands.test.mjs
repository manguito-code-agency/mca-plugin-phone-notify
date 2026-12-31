import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { check, provide, setup } from "../lib/commands.mjs";
import { GATE_OFF } from "../lib/gate.mjs";
import { AGENT_MARKERS, createAsk, isPerson } from "../lib/terminal.mjs";
import { root } from "./helpers/genericity-patterns.mjs";
import {
  devices,
  fakeDeps,
  fakeRequest,
  fakeSpawn,
  sandbox,
} from "./helpers/fakes.mjs";

const ntfy = {
  transport: "ntfy",
  server: "https://ntfy.example.com",
  topic: "secret-topic-42",
};
const webhook = {
  transport: "webhook",
  url: "https://hooks.example.com/T000/secret-part",
};
const stdin = (text) => Readable.from([Buffer.from(text)]);
const noSecrets = (lines) =>
  assert.doesNotMatch(lines.join("\n"), /secret|T000|tk_value/);

const requests = [
  ["stdin", [], { stdin: stdin('{"title":"T","message":"M"}') }, "T", "M"],
  ["two arguments", ["T", "M"], {}, "T", "M"],
  ["one argument", ["M"], {}, "mca", "M"],
  ["environment", [], { env: true }, "ET", "EM"],
];

for (const [name, args, extra, title, message] of requests) {
  test(`send takes the request from ${name}`, async (t) => {
    const box = sandbox(t, webhook);
    const fake = fakeRequest();
    const env = extra.env
      ? { ...box.env, MCA_NOTIFY_TITLE: "ET", MCA_NOTIFY_MESSAGE: "EM" }
      : box.env;
    const deps = fakeDeps(env, {
      request: fake.request,
      ...(extra.stdin ? { stdin: extra.stdin } : {}),
    });
    assert.equal(await provide(["send", ...args], deps), 0);
    assert.deepEqual(fake.calls[0].body, { title, message });
    assert.deepEqual(JSON.parse(deps.lines[0]), {
      status: "done",
      data: { via: "webhook" },
    });
  });
}

const rejected = [
  ["another job", "list", "", webhook, 2, "unsupported"],
  ["no message", "send", "", webhook, 2, "refused"],
  ["a message of the wrong type", "send", '{"message":7}', webhook, 2],
  ["a null request", "send", "null", webhook, 2],
  ["broken JSON", "send", "{", webhook, 2],
  ["an oversized request", "send", "x".repeat(300_000), webhook, 2],
  ["no settings", "send", '{"message":"m"}', undefined, 1],
  ["broken settings", "send", '{"message":"m"}', "{secret", 1],
  ["settings that are a list", "send", '{"message":"m"}', "[1]", 1],
  ["huge settings", "send", '{"message":"m"}', " ".repeat(70_000), 1],
];

for (const [name, job, input, stored, code, status] of rejected) {
  test(`provide with ${name} answers one line`, async (t) => {
    const box = sandbox(t, stored);
    const fake = fakeRequest();
    const deps = fakeDeps(box.env, {
      request: fake.request,
      stdin: stdin(input),
    });
    assert.equal(await provide([job], deps), code);
    assert.equal(deps.lines.length, 1);
    assert.equal(JSON.parse(deps.lines[0]).status, status ?? "refused");
    assert.equal(fake.calls.length, 0);
    noSecrets(deps.lines);
  });
}

test("a settings file that is a link is not read", async (t) => {
  const box = sandbox(t);
  const target = join(box.home, "other.json");
  writeFileSync(target, JSON.stringify(webhook));
  symlinkSync(target, box.config);
  const deps = fakeDeps(box.env);
  assert.equal(await provide(["send", "m"], deps), 1);
  assert.match(deps.lines[0], /a link or too large/);
});

test("MCA_PLUGIN_CONFIG may name the folder", async (t) => {
  const box = sandbox(t, webhook);
  const env = { ...box.env, MCA_PLUGIN_CONFIG: box.home };
  assert.equal(await provide(["send", "m"], fakeDeps(env)), 0);
});

const masked = [
  [ntfy, ["topic: se****", "server: https://****.example.com/****"]],
  [{ ...ntfy, topic: "abc" }, ["topic: ****"]],
  [webhook, ["webhook: https://****.example.com/****"]],
  [{ transport: "adb" }, ["first connected Android device"]],
];

for (const [settings, expected] of masked) {
  test(`test command masks ${settings.transport} ${settings.topic ?? ""} and sends nothing`, async (t) => {
    const box = sandbox(t, settings);
    const fake = fakeRequest();
    const phone = fakeSpawn({ output: devices("ABC\tdevice") });
    const deps = fakeDeps(box.env, {
      request: fake.request,
      spawn: phone.spawn,
    });
    assert.equal(await check([], deps), 0);
    for (const line of expected) assert.ok(deps.lines.includes(line), line);
    assert.equal(fake.calls.length, 0);
    assert.ok(phone.calls.every(({ args }) => args.join() === "devices"));
    noSecrets(deps.lines);
  });
}

const checks = [
  ["sends with --send", ["--send"], webhook, {}, 0, 1],
  ["reports a failed send", ["--send"], webhook, { status: 500 }, 1, 1],
  ["refuses an unknown argument", ["--now"], webhook, {}, 2, 0],
  ["reports bad settings", [], { transport: "ntfy" }, {}, 1, 0],
  ["reports no phone", [], { transport: "adb" }, {}, 1, 0],
];

for (const [name, args, settings, behaviour, code, calls] of checks) {
  test(`test command ${name}`, async (t) => {
    const box = sandbox(t, settings);
    const fake = fakeRequest(behaviour);
    const deps = fakeDeps(box.env, {
      request: fake.request,
      spawn: fakeSpawn({ output: devices() }).spawn,
    });
    assert.equal(await check(args, deps), code);
    assert.equal(fake.calls.length, calls);
    noSecrets(deps.lines);
  });
}

const setups = [
  ["pings on Enter and keeps everything", ["", ""], {}, undefined, 1],
  ["stores a token", ["tk_value", "n"], {}, "tk_value", 0],
  ["stores a token and pings on yes", ["tk_value", "y"], {}, "tk_value", 1],
  ["removes a token", ["-", "no"], { token: "tk_value" }, undefined, 0],
  ["refuses a token with spaces", ["two words", "n"], {}, undefined, 0],
];

for (const [name, answers, before, token, pings] of setups) {
  test(`setup ${name}`, async (t) => {
    const box = sandbox(t, { ...ntfy, ...before, keep: "me" });
    const fake = fakeRequest();
    const deps = fakeDeps(box.env, { request: fake.request, answers });
    assert.equal(await setup(["--token"], deps), 0);
    const stored = box.stored();
    assert.equal(stored.token, token);
    assert.equal(stored.keep, "me");
    assert.equal(deps.questions[0].secret, true);
    assert.equal(fake.calls.length, pings);
    if (token) {
      assert.equal(stored.tokenFor, "https://ntfy.example.com");
      assert.equal(statSync(box.config).mode & 0o777, 0o600);
    }
    if (pings && token) {
      const { headers } = fake.calls[0].options;
      assert.equal(headers.authorization, "Bearer tk_value");
    }
    noSecrets(deps.lines.filter((line) => !line.includes(ntfy.topic)));
  });
}

const publicNtfy = { ...ntfy, server: "https://ntfy.sh" };
const savedToken = { ...ntfy, token: "tk_value", tokenFor: ntfy.server };
const tokenAsks = [
  ["the public server", publicNtfy, [], false],
  ["the public server with --token", publicNtfy, ["--token"], true],
  ["your own server", ntfy, [], true],
  ["your own server with a saved token", savedToken, [], false],
  ["a webhook with --token", webhook, ["--token"], false],
];

for (const [name, settings, args, asked] of tokenAsks) {
  test(`setup on ${name} ${asked ? "asks" : "does not ask"} for a token`, async (t) => {
    const box = sandbox(t, settings);
    const deps = fakeDeps(box.env, { answers: asked ? ["", "n"] : ["n"] });
    assert.equal(await setup(args, deps), 0);
    assert.equal(deps.questions.filter(({ secret }) => secret).length, +asked);
    assert.equal(deps.questions.length, asked ? 2 : 1);
    assert.deepEqual(box.stored(), settings);
  });
}

const guides = [
  ["for ntfy", publicNtfy, [/Type this topic: secret-topic-42$/m]],
  ["with your own server", ntfy, [/Use another server.*\*{4}\.example\.com/]],
  ["for a webhook", webhook, [/your webhook \(https:\/\/\*{4}\./]],
  ["for adb", { transport: "adb" }, [/USB debugging/]],
];

for (const [name, settings, expected] of guides) {
  test(`setup explains the phone steps ${name}`, async (t) => {
    const box = sandbox(t, settings);
    const deps = fakeDeps(box.env, { answers: ["n", "n"] });
    assert.equal(await setup([], deps), 0);
    const said = deps.lines.join("\n");
    for (const pattern of expected) assert.match(said, pattern);
    assert.equal(said.includes(ntfy.topic), "topic" in settings);
    assert.match(said, /no test ping sent/);
    assert.doesNotMatch(said, /T000|ntfy\.example\.com|secret-part/);
  });
}

const hint = /to type a new access token, run in your own terminal: .*--token/;
const answering = (...statuses) => {
  const sent = [];
  const request = async (url, options) => {
    sent.push(options.headers.authorization);
    return { status: statuses[sent.length - 1] };
  };
  return { request, sent };
};
const old = "Bearer tk_value";
const fresh = "Bearer tk_fresh";
const retries = [
  ["a new token", 401, ["tk_fresh", 200], 0, "tk_fresh", [old, fresh]],
  ["Enter", 403, [""], 1, "tk_value", [old]],
  ["Ctrl-C", 401, [null], 1, "tk_value", [old]],
  ["a bad token", 401, ["two words"], 1, "tk_value", [old]],
  ["-", 401, ["-", 200], 0, undefined, [old, undefined]],
  ["another bad one", 401, ["tk_fresh", 401], 1, "tk_fresh", [old, fresh]],
];

for (const [name, status, [typed, next], code, token, sent] of retries) {
  test(`setup after a refused sign-in takes ${name}`, async (t) => {
    const box = sandbox(t, savedToken);
    const fake = answering(status, next);
    const deps = fakeDeps(box.env, {
      request: fake.request,
      answers: ["y", typed],
    });
    assert.equal(await setup([], deps), code);
    assert.deepEqual(
      deps.questions.map(({ secret }) => secret),
      [undefined, true],
    );
    assert.deepEqual(fake.sent, sent);
    assert.equal(box.stored().token, token);
    const said = deps.lines.join("\n");
    assert.equal(hint.test(said), code === 1);
    assert.doesNotMatch(said, /tk_value|tk_fresh|two words/);
  });
}

const refusals = [
  ["test --send", check, ["--send"], ntfy, true],
  ["send", provide, ["send", "m"], ntfy, true],
  ["test --send to a webhook", check, ["--send"], webhook, false],
  ["send to a webhook", provide, ["send", "m"], webhook, false],
];

for (const [name, command, args, settings, named] of refusals) {
  test(`${name} with a refused sign-in asks nothing`, async (t) => {
    const box = sandbox(t, settings);
    const fake = fakeRequest({ status: 401 });
    const deps = fakeDeps(box.env, { request: fake.request });
    assert.equal(await command(args, deps), 1);
    assert.equal(deps.questions.length, 0);
    assert.equal(hint.test(deps.lines.join("\n")), named);
  });
}

const terminals = [
  ["a person's terminal", {}, true, true, true],
  ["input from a pipe", {}, false, true, false],
  ["output into a file", {}, true, undefined, false],
  ...AGENT_MARKERS.map((name) => [name, { [name]: "1" }, true, true, false]),
];

for (const [name, env, input, output, person] of terminals) {
  test(`${name} ${person ? "is" : "is not"} a person`, () => {
    const streams = { stdin: { isTTY: input }, stdout: { isTTY: output } };
    assert.equal(isPerson({ env, ...streams }), person);
  });
}

const early = [
  ["an unknown argument", ["--now"], ntfy, {}],
  ["no settings", [], undefined, {}],
  ["bad settings", [], { transport: "ntfy" }, {}],
  ["no person", [], ntfy, { interactive: false }],
  ["a crash", [], ntfy, { ask: async () => Promise.reject(new Error("x")) }],
];

for (const [name, between, answer] of [
  ["an Enter", "\n", "b"],
  ["Ctrl-C", "\u0003", null],
]) {
  test(`${name} between two questions is not an answer to the second`, async () => {
    const { input, output, asked } = terminal();
    const ask = createAsk(input, output);
    const first = ask("One: ");
    await asked("One: ");
    input.write("a\n");
    assert.equal(await first, "a");
    input.write(between);
    const second = ask("Two: ");
    if (answer !== null) {
      await asked("Two: ");
      input.write(`${answer}\n`);
    }
    assert.equal(await second, answer);
  });
}

for (const [name, args, settings, extra] of early) {
  test(`setup with ${name} names the plugin on its last line`, async (t) => {
    const box = sandbox(t, settings);
    const deps = fakeDeps(box.env, extra);
    await setup(args, deps);
    assert.match(deps.lines.at(-1), /^phone-notify: /);
  });
}

test("setup refuses an unknown argument and asks nothing", async (t) => {
  const box = sandbox(t, ntfy);
  const deps = fakeDeps(box.env);
  assert.equal(await setup(["--now"], deps), 2);
  assert.equal(deps.questions.length, 0);
});

test("a second setup changes nothing", async (t) => {
  const box = sandbox(t, publicNtfy);
  const fake = fakeRequest();
  for (const answer of ["", ""]) {
    const deps = fakeDeps(box.env, {
      request: fake.request,
      answers: [answer],
    });
    assert.equal(await setup([], deps), 0);
  }
  assert.deepEqual(box.stored(), publicNtfy);
  assert.equal(fake.calls.length, 2);
});

test("setup asks no token for a webhook and pings only on yes", async (t) => {
  const box = sandbox(t, webhook);
  const fake = fakeRequest();
  const deps = fakeDeps(box.env, { request: fake.request, answers: ["yes"] });
  assert.equal(await setup([], deps), 0);
  assert.equal(deps.questions.length, 1);
  assert.equal(fake.calls.length, 1);
});

test("setup without a terminal asks nothing and sends nothing", async (t) => {
  const box = sandbox(t, ntfy);
  const fake = fakeRequest();
  const deps = fakeDeps(box.env, { request: fake.request, interactive: false });
  assert.equal(await setup([], deps), 0);
  assert.equal(deps.questions.length + fake.calls.length, 0);
});

function terminal() {
  const input = new PassThrough();
  const output = new PassThrough();
  let shown = "";
  output.on("data", (chunk) => (shown += chunk));
  const asked = async (question) => {
    while (!shown.includes(question)) await once(output, "data");
  };
  return { input, output, asked, shown: () => shown };
}

test("Ctrl-C at a real prompt answers nothing", async () => {
  const { input, output, asked } = terminal();
  const answer = createAsk(input, output)("Value: ");
  await asked("Value: ");
  input.write("half\u0003");
  assert.equal(await answer, null);
});

test("setup never saves a token inside the workspace", async (t) => {
  const box = sandbox(t);
  const config = join(box.workspace, "phone-notify.json");
  writeFileSync(config, JSON.stringify(ntfy));
  const env = { ...box.env, MCA_PLUGIN_CONFIG: config };
  const deps = fakeDeps(env, { answers: ["tk_value", ""] });
  await setup([], deps);
  assert.match(deps.lines.join("\n"), /inside the workspace/);
});

const typed = [
  [true, false],
  [false, true],
];

for (const [secret, echoed] of typed) {
  test(`a ${secret ? "secret" : "plain"} answer is ${echoed ? "" : "not "}shown`, async () => {
    const { input, output, asked, shown } = terminal();
    const answer = createAsk(input, output)("Value: ", { secret });
    await asked("Value: ");
    input.write("tk_value\n");
    assert.equal(await answer, "tk_value");
    assert.equal(shown().includes("tk_value"), echoed);
  });
}

const enters = [
  ["alone sends no ping", (input) => input.end(), 1, 0],
  ["then a later one sends it", (input) => input.write("\n"), 0, 1],
];

for (const [name, after, code, pings] of enters) {
  test(`an early Enter ${name}`, async (t) => {
    const box = sandbox(t, webhook);
    const fake = fakeRequest();
    const { input, output, asked } = terminal();
    input.write("\n");
    const ask = createAsk(input, output);
    const deps = fakeDeps(box.env, { request: fake.request, ask });
    const running = setup([], deps);
    await asked("Send a test ping now?");
    after(input);
    assert.equal(await running, code);
    assert.equal(fake.calls.length, pings);
  });
}

const gate = (enabled) => JSON.stringify({ gates: { notify: { enabled } } });
const gates = [
  ["off", gate(false), true],
  ["not set", "{}", true],
  ["on", gate(true), false],
  ["unreadable", "{", false],
  ["absent", undefined, false],
];
const runs = [
  ["setup", setup, [], { answers: ["yes"] }],
  ["setup without a terminal", setup, [], { interactive: false }],
  ["test --send", check, ["--send"], {}],
  [
    "a failed test --send",
    check,
    ["--send"],
    { request: fakeRequest({ status: 500 }).request },
  ],
];

for (const [state, text, warned] of gates) {
  for (const [name, command, args, extra] of runs) {
    test(`${name} with the notify gate ${state}`, async (t) => {
      const box = sandbox(t, webhook);
      if (text !== undefined) {
        mkdirSync(join(box.workspace, ".agents"));
        writeFileSync(join(box.workspace, ".agents", "kit.json"), text);
      }
      const deps = fakeDeps(box.env, extra);
      await command(args, deps);
      assert.equal(
        deps.lines.filter((line) => line === GATE_OFF).length,
        +warned,
      );
      assert.equal(deps.lines.at(-1) === GATE_OFF, warned);
    });
  }
}

test("test without --send says nothing about the gate", async (t) => {
  const box = sandbox(t, webhook);
  mkdirSync(join(box.workspace, ".agents"));
  writeFileSync(join(box.workspace, ".agents", "kit.json"), gate(false));
  const deps = fakeDeps(box.env);
  assert.equal(await check([], deps), 0);
  assert.ok(!deps.lines.includes(GATE_OFF));
});

const scripts = [
  ["provide.mjs", ["send", "m"], 1, /"status":"refused"/],
  ["setup.mjs", [], 1, /no settings yet/],
  ["check.mjs", [], 1, /no settings yet/],
];

for (const [script, args, status, output] of scripts) {
  test(`bin/${script} runs and fails in one line`, (t) => {
    const box = sandbox(t);
    const ran = spawnSync(
      process.execPath,
      [join(root, "bin", script), ...args],
      { env: box.env, input: "", encoding: "utf8", timeout: 20_000 },
    );
    assert.equal(ran.status, status);
    assert.match(ran.stdout, output);
    assert.equal(ran.stdout.trim().split("\n").length, 1);
    assert.equal(ran.stderr, "");
  });
}
