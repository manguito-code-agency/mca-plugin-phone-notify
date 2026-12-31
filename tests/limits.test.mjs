import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { check, provide, setup } from "../lib/commands.mjs";
import { maskAddress } from "../lib/text.mjs";
import { root } from "./helpers/genericity-patterns.mjs";
import {
  devices,
  fakeDeps,
  fakeRequest,
  fakeSpawn,
  NOW,
  sandbox,
} from "./helpers/fakes.mjs";

const ntfy = {
  transport: "ntfy",
  server: "https://ntfy.example.com",
  topic: "secret-topic-42",
};

const addresses = [
  ["https://abc123.webhook.site/x", "https://****.webhook.site/****"],
  ["https://abc.m.pipedream.net", "https://****.pipedream.net/****"],
  ["https://abc.m.pipedream.net./x", "https://****.pipedream.net/****"],
  ["https://example.com:8443/x", "https://example.com:8443/****"],
  ["http://192.168.1.20/x", "http://192.168.1.20/****"],
  ["http://[fd00::1]:80/x", "http://[fd00::1]/****"],
  ["http://localhost:2586", "http://localhost:2586/****"],
];

for (const [address, shown] of addresses) {
  test(`${address} is shown as ${shown}`, () => {
    assert.equal(maskAddress(address), shown);
  });
}

const stops = [
  ["at the token question", [null, "y"]],
  ["at the ping question, after a token", ["tk_value", null]],
  ["at the ping question, after removing", ["-", null]],
];

for (const [name, answers] of stops) {
  test(`Ctrl-C ${name} changes nothing`, async (t) => {
    const settings = { ...ntfy, token: "tk_old", tokenFor: ntfy.server };
    const box = sandbox(t, settings);
    const fake = fakeRequest();
    const deps = fakeDeps(box.env, { request: fake.request, answers });
    assert.equal(await setup(["--token"], deps), 1);
    assert.deepEqual(box.stored(), settings);
    assert.equal(fake.calls.length, 0);
    assert.equal(deps.lines.at(-1), "phone-notify: stopped; nothing changed");
  });
}

test("a settings folder that cannot be written gives one line", async (t) => {
  const box = sandbox(t, ntfy);
  const deps = fakeDeps(box.env, { answers: ["tk_value", "y"] });
  chmodSync(box.home, 0o500);
  try {
    assert.equal(await setup([], deps), 1);
  } finally {
    chmodSync(box.home, 0o700);
  }
  assert.match(deps.lines.at(-1), /cannot be written/);
});

const crashed = "something went wrong; run test to check the settings";
const crashes = [
  ["setup", setup, `phone-notify: ${crashed}`],
  ["check", check, crashed],
];

for (const [name, command, line] of crashes) {
  test(`${name} turns an unexpected error into one line`, async (t) => {
    const box = sandbox(t, ntfy);
    const out = [];
    const deps = fakeDeps(box.env, {
      out: (line) => {
        if (out.push(line) === 1) throw new Error("boom");
      },
    });
    assert.equal(await command([], deps), 1);
    assert.equal(out.at(-1), line);
  });
}

test("the test ping names an emulator", async (t) => {
  const box = sandbox(t, { transport: "adb" });
  const listing = { output: devices("emulator-5554\tdevice") };
  const fake = fakeSpawn(listing, listing, {});
  const deps = fakeDeps(box.env, { spawn: fake.spawn });
  assert.equal(await check([], deps), 0);
  assert.equal(await check(["--send"], deps), 0);
  assert.ok(deps.lines.includes("found: emulator emulator-5554"));
  assert.equal(
    deps.lines.at(-1),
    "test ping sent to the emulator emulator-5554",
  );
});

test("a request that never ends is given up", { timeout: 3000 }, async (t) => {
  const box = sandbox(t, ntfy);
  const deps = fakeDeps(box.env, { stdin: new PassThrough(), timeoutMs: 30 });
  assert.equal(await provide(["send"], deps), 2);
  assert.match(deps.lines[0], /cannot be read/);
});

test("reading and sending share one deadline", { timeout: 3000 }, async (t) => {
  const box = sandbox(t, ntfy);
  let clock = NOW;
  const stdin = new PassThrough();
  setTimeout(() => {
    clock += 9_990;
    stdin.end('{"message":"m"}');
  }, 5);
  const deps = fakeDeps(box.env, {
    stdin,
    now: () => clock,
    request: fakeRequest({ hang: true }).request,
  });
  assert.equal(await provide(["send"], deps), 1);
  assert.match(deps.lines[0], /no answer within 10 s/);
});

async function loopback(t, handler) {
  const hits = [];
  const server = createServer((request, response) => {
    hits.push(request.url);
    handler(request, response);
  });
  server.on("connect", (request, socket) => {
    hits.push(request.url);
    socket.destroy();
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { hits, address: `http://127.0.0.1:${server.address().port}` };
}

function runProvider(env) {
  const script = join(root, "bin", "provide.mjs");
  const child = spawn(process.execPath, [script, "send", "m"], { env });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  const killer = setTimeout(() => child.kill("SIGKILL"), 8_000);
  return new Promise((done) =>
    child.on("close", (status) => {
      clearTimeout(killer);
      done({ status, output });
    }),
  );
}

const elsewhere = "/elsewhere";

const servers = [
  ["answers", (request, response) => response.end("ok"), /"done"/],
  [
    "never stops replying",
    (request, response) => response.writeHead(200).write("x".repeat(100_000)),
    /"done"/,
  ],
  [
    "redirects",
    (request, response) =>
      response.writeHead(302, { location: elsewhere }).end(),
    /redirected/,
  ],
];

for (const [name, handler, expected] of servers) {
  test(`the real script, with a server that ${name}, uses no proxy`, async (t) => {
    const target = await loopback(t, handler);
    const proxy = await loopback(t, (request, response) => response.end());
    const box = sandbox(t, {
      transport: "webhook",
      url: `${target.address}/hook`,
    });
    const { output } = await runProvider({
      ...box.env,
      NODE_USE_ENV_PROXY: "1",
      HTTP_PROXY: proxy.address,
      HTTPS_PROXY: proxy.address,
    });
    assert.match(output, expected);
    assert.deepEqual(proxy.hits, []);
    assert.deepEqual(target.hits, ["/hook"]);
  });
}
