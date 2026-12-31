import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { setTimeout } from "node:timers/promises";

export const AGENT_MARKERS = [
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SESSION_ID",
  "ANTIGRAVITY_AGENT",
  "ANTIGRAVITY_CONVERSATION_ID",
];

export const isPerson = ({ env, stdin, stdout }) =>
  Boolean(stdin.isTTY && stdout.isTTY) &&
  !AGENT_MARKERS.some((name) => env[name]);

const DRAIN_MS = 100;
const CTRL_C = "\x03";

async function dropTypedAhead(input) {
  let stopped = false;
  const drop = (typed) => {
    stopped ||= String(typed).includes(CTRL_C);
  };
  input.setRawMode?.(true);
  input.on("data", drop);
  input.resume();
  await setTimeout(DRAIN_MS);
  input.off("data", drop);
  input.setRawMode?.(false);
  input.pause();
  return !stopped && !input.readableEnded;
}

export function createAsk(input, output) {
  return async (question, { secret = false } = {}) => {
    if (!(await dropTypedAhead(input))) return null;
    return new Promise((resolve) => {
      let hidden = false;
      const echo = new Writable({
        write(chunk, encoding, next) {
          if (!hidden) output.write(chunk);
          next();
        },
      });
      const reader = createInterface({ input, output: echo, terminal: true });
      let answer = null;
      reader.once("SIGINT", () => reader.close());
      reader.once("close", () => {
        if (secret || answer === null) output.write("\n");
        resolve(answer);
      });
      reader.question(question, (typed) => {
        answer = typed;
        reader.close();
      });
      hidden = secret;
    });
  };
}
