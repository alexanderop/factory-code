import type { Run } from "../../../shared/contracts.ts";

export function diffFiles(run: Run) {
  return run.diff
    .split(/^diff --git /m)
    .slice(1)
    .map((block) => {
      const [header, ...lines] = block.trimEnd().split("\n");

      const body = lines.filter(
        (l) =>
          !l.startsWith("index ") &&
          !l.startsWith("--- ") &&
          !l.startsWith("+++ "),
      );

      return {
        file: header.split(" b/").at(-1) ?? header,
        body,
        added: body.filter((l) => l.startsWith("+")).length,
        removed: body.filter((l) => l.startsWith("-")).length,
      };
    });
}
