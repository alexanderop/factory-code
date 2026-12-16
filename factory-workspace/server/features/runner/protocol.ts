import { Schema as S } from "effect";
import { createHash } from "node:crypto";
import { Factory, type Run } from "../../../shared/contracts.ts";

export function fingerprint(factory: Factory | null | undefined) {
  if (!factory) return "";
  const { source, workers, steps } = S.decodeUnknownSync(Factory)(factory);

  return createHash("sha256")
    .update(
      JSON.stringify([
        source,
        [...workers].sort((a, b) => a.id.localeCompare(b.id)),
        steps,
      ]),
    )
    .digest("hex");
}

// Queue edits and question cancellations do not change a factory approval's
// version. Include both when comparing snapshots for a lightweight poll.
export function runnerStamp(run: Run) {
  return JSON.stringify([
    run.remote?.version ?? run.updated,
    run.entries.length,
    run.status,
    run.queue?.revision ?? 0,
    run.questions?.map((q) => q.key) ?? [],
  ]);
}

export function validAlias(value: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(value);
}
