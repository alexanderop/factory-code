import type { Run, Entry } from "../../../shared/contracts.ts";

export function entry(
  stage: string,
  kind: Entry["kind"],
  text: string,
  duration = 0,
): Entry {
  return { stage, kind, text, time: Date.now(), duration };
}

export function append(run: Run, event: Entry, patch: Partial<Run> = {}): Run {
  return {
    ...run,
    ...patch,
    updated: Math.max(run.updated + 1, Date.now()),
    entries: [...run.entries, event],
  };
}
