import { spawn } from "node:child_process";
import { directRequest } from "./request.mjs";
import { createAsk } from "./terminal.mjs";

const TIMEOUT_MS = 10_000;

export async function run(command) {
  const code = await command(process.argv.slice(2), {
    env: process.env,
    platform: process.platform,
    request: directRequest,
    spawn,
    now: Date.now,
    timeoutMs: TIMEOUT_MS,
    stdin: process.stdin,
    interactive: Boolean(process.stdin.isTTY),
    ask: createAsk(process.stdin, process.stdout),
    out: (line) => process.stdout.write(`${line}\n`),
  });
  process.stdout.write("", () => process.exit(code));
}
