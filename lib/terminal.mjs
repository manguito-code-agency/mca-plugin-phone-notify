import { createInterface } from "node:readline";
import { Writable } from "node:stream";

export function createAsk(input, output) {
  return (question, { secret = false } = {}) =>
    new Promise((resolve) => {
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
        if (secret) output.write("\n");
        resolve(answer);
      });
      reader.question(question, (typed) => {
        answer = typed;
        reader.close();
      });
      hidden = secret;
    });
}
