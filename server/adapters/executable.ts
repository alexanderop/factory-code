import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";

export function available(name: string) {
  return (process.env.PATH ?? "").split(delimiter).some((dir) => {
    try {
      accessSync(join(dir, name), constants.X_OK);

      return true;
    } catch {
      return false;
    }
  });
}
