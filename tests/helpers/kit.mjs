import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { root } from "./genericity-patterns.mjs";

const NAME = "manguito-code-agency";

const folders = process.env.MCA_KIT_DIR
  ? [resolve(process.env.MCA_KIT_DIR)]
  : [join(root, "..", NAME), join(root, "..", "..", NAME)];

export function kitModule(file) {
  const found = folders
    .map((folder) => join(folder, "payload/core/lib", file))
    .find((path) => existsSync(path));
  return {
    options: { skip: found ? false : "set MCA_KIT_DIR to a kit checkout" },
    load: () => import(pathToFileURL(found).href),
  };
}
