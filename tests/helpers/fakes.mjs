import { EventEmitter } from "node:events";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";

export const NOW = 1_700_000_000_000;

export function sandbox(t, settings) {
  const home = mkdtempSync(join(tmpdir(), "phone-notify-test-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, "tools");
  const workspace = join(home, "workspace");
  mkdirSync(bin);
  mkdirSync(workspace);
  writeFileSync(join(bin, "adb"), "");
  chmodSync(join(bin, "adb"), 0o755);
  const config = join(home, "phone-notify.json");
  if (settings !== undefined) {
    const text =
      typeof settings === "string" ? settings : JSON.stringify(settings);
    writeFileSync(config, text);
  }
  const env = {
    PATH: bin,
    HOME: home,
    MCA_PLUGIN_CONFIG: config,
    MCA_WORKSPACE: workspace,
    SECRET_VALUE: "must-not-pass",
  };
  const stored = () => JSON.parse(readFileSync(config, "utf8"));
  return { home, bin, workspace, config, env, stored };
}

export function fakeRequest({ status = 200, fail, hang = false } = {}) {
  const calls = [];
  const request = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    if (fail) throw new Error(`${fail} ${url}`);
    if (hang) await new Promise(() => {});
    return { status };
  };
  return { request, calls };
}

export function fakeSpawn(...replies) {
  const calls = [];
  const spawn = (file, args, options) => {
    const reply = replies[calls.length] ?? {};
    calls.push({ file, args, options });
    if (reply.throws) throw new Error("spawn failed");
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.kill = () => {
      child.killed = true;
    };
    calls.at(-1).child = child;
    if (reply.hang) return child;
    Promise.resolve().then(() => {
      if (reply.error) {
        child.emit("error", new Error("spawn failed"));
        return;
      }
      if (reply.exitOnly) {
        child.stdout.write(reply.output ?? "");
        child.emit("exit", reply.status ?? 0);
        return;
      }
      child.stdout.on("end", () =>
        child.emit("close", reply.status === undefined ? 0 : reply.status),
      );
      child.stdout.end(reply.output ?? "");
    });
    return child;
  };
  return { spawn, calls };
}

export function devices(...rows) {
  return `List of devices attached\n${rows.join("\n")}\n\n`;
}

export function fakeDeps(env, extra = {}) {
  const lines = [];
  const questions = [];
  const answers = [...(extra.answers ?? [])];
  return {
    env,
    platform: "darwin",
    request: fakeRequest().request,
    spawn: fakeSpawn().spawn,
    now: () => NOW,
    timeoutMs: 10_000,
    stdin: Readable.from([]),
    interactive: true,
    ask: async (question, options) => {
      questions.push({ question, ...options });
      return answers.length > 0 ? answers.shift() : "";
    },
    out: (line) => lines.push(line),
    lines,
    questions,
    ...extra,
  };
}
