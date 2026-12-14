import type { Run } from "../../../shared/contracts.ts";
import type { Execution } from "../../ports.ts";

export function capture(
  run: Run,
  snapshot: Execution["snapshot"],
  phase: "before" | "after",
): Run {
  if (!snapshot || run.folder || run.cloud || run.remote) return run;
  const index = run.entries.findLastIndex((e) => e.kind === "request");

  if (index < 0 || run.entries[index].compactRequest) return run;
  const rows = run.checkpoints ?? [];
  const last = rows.at(-1);
  const existing = last?.index === index;

  if ((!existing && phase === "after") || (existing && phase === "before"))
    return run;

  const point = existing
    ? last
    : { index, before: null, after: null, warning: "" };

  const prior = existing ? rows.slice(0, -1) : rows;

  try {
    const next = { ...point, [phase]: snapshot(run) };

    return {
      ...run,
      checkpoints: [
        ...prior,
        { ...next, warning: next.before ? "" : point.warning },
      ],
    };
  } catch {
    const warning =
      "The " +
      (phase === "before" ? "starting" : "ending") +
      " checkpoint was unavailable. Check the worktree and available disk space.";

    return {
      ...run,
      checkpoints: [...prior, { ...point, [phase]: null, warning }],
    };
  }
}
