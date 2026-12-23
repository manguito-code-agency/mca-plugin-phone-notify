import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deviceName, findAdb, parseDevices, pickDevice } from "../lib/adb.mjs";
import { noteFrom, send } from "../lib/send.mjs";
import { devices, fakeDeps, fakeSpawn, sandbox } from "./helpers/fakes.mjs";

const settings = { transport: "adb" };
const line = (title, message) =>
  `cmd notification post -S bigtext -t '${title}' mca-1700000000 '${message}'`;

const hostile = [
  ["plain", "Build", "All done", line("Build", "All done")],
  ["quotes", 'it\'s "x"', "'; rm -rf / #", line("its x", "; rm -rf / #")],
  ["substitution", "$(id)", "`reboot` ${HOME}", line("(id)", "reboot {HOME}")],
  ["backslashes", "a\\b", "c\\'d", line("ab", "cd")],
  ["newlines", "a\nb", "c\r\nd\u2028e\tf", line("a b", "c  d e f")],
  [
    "control and direction characters",
    "a\u0000b\u001b[31m",
    "x\u202ey\ud800z",
    line("ab[31m", "xyz"),
  ],
  ["500 characters", "t", "m".repeat(500), line("t", "m".repeat(240))],
  [
    "emoji at the cut",
    "t",
    `${"m".repeat(239)}\u{1f600}tail`,
    line("t", `${"m".repeat(239)}\u{1f600}`),
  ],
  ["empty title", "'$'", "go", line("", "go")],
  ["leading dash", "-t x", "--help", line("-t x", "--help")],
];

for (const [name, title, message, expected] of hostile) {
  test(`adb remote line: ${name}`, async (t) => {
    const box = sandbox(t);
    const fake = fakeSpawn({ output: devices("ABC123\tdevice") }, {});
    const deps = fakeDeps(box.env, { spawn: fake.spawn });
    const result = await send(noteFrom({ title, message }), settings, deps);
    assert.deepEqual(result, { status: "done", data: { sentTo: "ABC123" } });
    assert.deepEqual(fake.calls[1].args, ["-s", "ABC123", "shell", expected]);
  });
}

test("adb runs without a shell, from PATH, with a trimmed environment", async (t) => {
  const box = sandbox(t);
  const fake = fakeSpawn({ output: devices("ABC\tdevice") }, {});
  const deps = fakeDeps(box.env, { spawn: fake.spawn });
  await send(noteFrom({ message: "hi" }), settings, deps);
  for (const { file, options } of fake.calls) {
    assert.equal(file, join(box.bin, "adb"));
    assert.equal(options.shell, false);
    assert.deepEqual(Object.keys(options.env).sort(), ["HOME", "PATH"]);
    assert.notEqual(options.cwd, box.workspace);
  }
});

const none = "not sent, no phone connected";
const allow = "not sent, allow this computer on the phone";

const listings = [
  ["two devices", ["ONE\tdevice", "TWO\tdevice"], "ONE"],
  ["unauthorized first", ["ONE\tunauthorized", "TWO\tdevice"], "TWO"],
  ["only unauthorized", ["ONE\tunauthorized"], allow],
  ["still authorizing", ["ONE\tauthorizing"], allow],
  ["offline and daemon lines", ["* daemon started", "X\toffline"], none],
  ["option-like serial", ["-e\tdevice"], none],
  ["serial with spaces", ["adb-A (2)._tcp\tdevice"], "adb-A (2)._tcp"],
  [
    "a phone after an emulator",
    ["emulator-5554\tdevice", "PHONE\tdevice"],
    "PHONE",
  ],
  ["only an emulator", ["emulator-5554\tdevice"], "emulator emulator-5554"],
  [
    "an emulator beside an offline phone",
    ["X\toffline", "emulator-5554\tdevice"],
    "emulator emulator-5554",
  ],
  [
    "an emulator beside a phone not yet allowed",
    ["emulator-5554\tdevice", "PHONE\tunauthorized"],
    allow,
  ],
];

for (const [name, rows, expected] of listings) {
  test(`device choice: ${name}`, () => {
    const picked = pickDevice(parseDevices(devices(...rows)));
    assert.equal(picked.ok ? deviceName(picked) : picked.reason, expected);
  });
}

test("the reply names an emulator", async (t) => {
  const box = sandbox(t);
  const fake = fakeSpawn({ output: devices("emulator-5554\tdevice") }, {});
  const deps = fakeDeps(box.env, { spawn: fake.spawn });
  const result = await send(noteFrom({ message: "hi" }), settings, deps);
  assert.deepEqual(result.data, { sentTo: "emulator-5554", emulator: true });
});

const refusedByAdb = "not sent, adb refused";
const silent = "not sent, adb did not answer";
const unstarted = "not sent, adb could not be started";
const ready = { output: devices("A\tdevice") };

const failures = [
  ["no device", [{ output: devices() }], none],
  ["unauthorized device", [{ output: devices("A\tunauthorized") }], allow],
  ["listing fails", [{ status: 1 }], refusedByAdb],
  ["adb cannot start", [{ error: true }], unstarted],
  ["spawn throws", [{ throws: true }], unstarted],
  ["post refused", [ready, { status: 255 }], refusedByAdb],
  ["post killed by a signal", [ready, { status: null }], silent],
  ["listing hangs", [{ hang: true }], silent],
  ["post hangs", [ready, { hang: true }], silent],
];

for (const [name, replies, reason] of failures) {
  test(`adb failure: ${name}`, async (t) => {
    const box = sandbox(t);
    const fake = fakeSpawn(...replies);
    const deps = fakeDeps(box.env, { spawn: fake.spawn, timeoutMs: 40 });
    const result = await send(noteFrom({ message: "hi" }), settings, deps);
    assert.deepEqual(result, { status: "refused", reason });
    for (const [index, reply] of replies.entries()) {
      if (reply.hang) assert.equal(fake.calls[index].child.killed, true);
    }
  });
}

test("adb that exits but keeps its pipe open still answers", async (t) => {
  const box = sandbox(t);
  const fake = fakeSpawn({ ...ready, exitOnly: true }, { exitOnly: true });
  const deps = fakeDeps(box.env, { spawn: fake.spawn });
  const result = await send(noteFrom({ message: "hi" }), settings, deps);
  assert.equal(result.status, "done");
});

test("adb that is a link into the workspace is not run", (t) => {
  const box = sandbox(t);
  const planted = join(box.workspace, "planted");
  writeFileSync(planted, "");
  chmodSync(planted, 0o755);
  rmSync(join(box.bin, "adb"));
  symlinkSync(planted, join(box.bin, "adb"));
  assert.equal(findAdb({ env: box.env, platform: "darwin" }), null);
});

test("a message with nothing left after cleaning starts no program", async (t) => {
  const box = sandbox(t);
  const fake = fakeSpawn();
  const deps = fakeDeps(box.env, { spawn: fake.spawn });
  const result = await send(noteFrom({ message: "'$`" }), settings, deps);
  assert.equal(result.reason, "no message to send");
  assert.equal(fake.calls.length, 0);
});

test("adb is taken only from absolute PATH folders outside the workspace", (t) => {
  const box = sandbox(t);
  writeFileSync(join(box.workspace, "adb"), "");
  chmodSync(join(box.workspace, "adb"), 0o755);
  const find = (PATH) =>
    findAdb({ env: { ...box.env, PATH }, platform: "darwin" });
  assert.equal(find(`.:tools:${box.workspace}`), null);
  assert.equal(find(`${box.workspace}:${box.bin}`), join(box.bin, "adb"));
});
