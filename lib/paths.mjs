import { realpathSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";

function real(path) {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

export function isInside(path, folder) {
  const step = relative(real(folder), real(path));
  return step !== ".." && !step.startsWith(`..${sep}`) && !isAbsolute(step);
}
