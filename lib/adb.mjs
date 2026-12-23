import { accessSync, constants, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import {
  done,
  refused,
  remaining,
  withDeadline,
  workspaceFolder,
} from "./kit.mjs";
import { isInside } from "./paths.mjs";
import { clean, shellSafe } from "./text.mjs";

const OUTPUT_LIMIT = 65_536;
const EXIT_GRACE_MS = 300;
const PASSED_ENV = [
  "HOME",
  "USER",
  "LOGNAME",
  "USERNAME",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "TEMP",
  "TMP",
  "TMPDIR",
  "ANDROID_USER_HOME",
  "ANDROID_ADB_SERVER_PORT",
];

function searchFolders(env) {
  const workspace = workspaceFolder(env);
  return (env.PATH ?? env.Path ?? "")
    .split(delimiter)
    .filter(
      (folder) =>
        isAbsolute(folder) && !(workspace && isInside(folder, workspace)),
    );
}

export function findAdb({ env, platform }) {
  const name = platform === "win32" ? "adb.exe" : "adb";
  const workspace = workspaceFolder(env);
  for (const folder of searchFolders(env)) {
    const file = join(folder, name);
    try {
      if (!statSync(file).isFile()) continue;
      accessSync(file, constants.X_OK);
    } catch {
      continue;
    }
    if (!(workspace && isInside(file, workspace))) return file;
  }
  return null;
}

function childEnv(env) {
  const passed = PASSED_ENV.filter((name) => env[name] !== undefined).map(
    (name) => [name, env[name]],
  );
  return {
    ...Object.fromEntries(passed),
    PATH: searchFolders(env).join(delimiter),
  };
}

function run(file, args, deps) {
  const { env, spawn } = deps;
  return new Promise((resolve) => {
    let child;
    let timer;
    let grace;
    let output = "";
    let settled = false;
    const finish = (status, failed = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(grace);
      child?.stdout.destroy();
      resolve({ status, failed, output });
    };
    try {
      child = spawn(file, args, {
        cwd: tmpdir(),
        env: childEnv(env),
        shell: false,
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
      });
    } catch {
      finish(null, true);
      return;
    }
    child.stdout.on("data", (chunk) => {
      output = `${output}${chunk}`.slice(0, OUTPUT_LIMIT);
    });
    child.on("error", () => finish(null, true));
    child.on("exit", (status) => {
      grace = setTimeout(() => finish(status), EXIT_GRACE_MS);
    });
    child.on("close", (status) => finish(status));
    timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(null);
    }, remaining(deps));
  });
}

function problemOf({ status, failed }) {
  if (failed) return "not sent, adb could not be started";
  if (status === null) return "not sent, adb did not answer";
  return status === 0 ? null : "not sent, adb refused";
}

export function parseDevices(output) {
  return output
    .split(/\r?\n/)
    .map((line) => line.split("\t"))
    .filter(([serial, state]) => state !== undefined && /^[^-]/.test(serial))
    .map(([serial, state]) => ({
      serial,
      state,
      emulator: serial.startsWith("emulator-"),
    }));
}

const READY = new Set(["device"]);
const LOCKED = new Set(["unauthorized", "authorizing"]);

export function pickDevice(devices) {
  for (const emulator of [false, true]) {
    const kind = devices.filter((device) => device.emulator === emulator);
    const ready = kind.find((device) => READY.has(device.state));
    if (ready) return { ok: true, serial: ready.serial, emulator };
    if (kind.some((device) => LOCKED.has(device.state))) {
      return {
        ok: false,
        reason: "not sent, allow this computer on the phone",
      };
    }
  }
  return { ok: false, reason: "not sent, no phone connected" };
}

export async function findPhone(given) {
  const deps = withDeadline(given);
  const file = findAdb(deps);
  if (file === null) return { ok: false, reason: "not sent, adb not found" };
  const listed = await run(file, ["devices"], deps);
  const problem = problemOf(listed);
  if (problem !== null) return { ok: false, reason: problem };
  const picked = pickDevice(parseDevices(listed.output));
  return picked.ok ? { ...picked, file, deps } : picked;
}

export const deviceName = ({ serial, emulator }) =>
  `${emulator ? "emulator " : ""}${clean(serial, 80)}`;

export function remoteLine({ title, message }, epochMs) {
  const tag = `mca-${Math.floor(epochMs / 1000)}`;
  return `cmd notification post -S bigtext -t '${shellSafe(title)}' ${tag} '${shellSafe(message)}'`;
}

export async function sendAdb(note, deps) {
  if (shellSafe(note.message) === "") return refused("no message to send");
  const phone = await findPhone(deps);
  if (!phone.ok) return refused(phone.reason);
  const { file, serial, emulator } = phone;
  const posted = await run(
    file,
    ["-s", serial, "shell", remoteLine(note, phone.deps.now())],
    phone.deps,
  );
  const problem = problemOf(posted);
  if (problem !== null) return refused(problem);
  const data = { sentTo: clean(serial, 80) };
  return done(emulator ? { ...data, emulator } : data);
}
