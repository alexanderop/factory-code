import type { Tokens } from "../../shared/usage.ts";

// Claude's named model counters and cost include earlier turns in a resumed
// session. An unnamed aggregate is already scoped to this request.
export function sessionUsage(
  models: readonly Tokens[],
  prior: readonly Tokens[] = [],
) {
  return models.flatMap((row) => {
    const before = row.model && prior.find((p) => p.model === row.model);

    if (
      !before ||
      row.input < before.input ||
      row.read < before.read ||
      row.write < before.write ||
      row.output < before.output
    )
      return [row];

    const delta = {
      ...row,
      input: row.input - before.input,
      read: row.read - before.read,
      write: row.write - before.write,
      output: row.output - before.output,
    };

    if (row.cost !== undefined && before.cost !== undefined)
      delta.cost = Math.max(0, row.cost - before.cost);

    if (row.reasoning !== undefined)
      delta.reasoning = Math.min(
        delta.output,
        Math.max(0, row.reasoning - (before.reasoning ?? 0)),
      );

    return delta.input ||
      delta.output ||
      delta.read ||
      delta.write ||
      delta.cost
      ? [delta]
      : [];
  });
}
