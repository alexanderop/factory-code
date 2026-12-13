import { Schema as S } from "effect";
import { createHash } from "node:crypto";
import { Provider, Factory } from "../src/contracts.ts";

export const RunnerRequest = S.TaggedUnion({
  Inspect: { project: S.String },
  Start: {
    project: S.String,
    id: S.String,
    revision: S.String,
    head: S.String,
    provider: Provider,
    model: S.String,
    prompt: S.String,
    direct: S.Boolean,
  },
  Status: { project: S.String, id: S.String },
  Stop: { project: S.String, id: S.String },
  Answer: {
    project: S.String,
    id: S.String,
    version: S.Number,
    approve: S.Boolean,
    note: S.String,
  },
});
export type RunnerRequest = typeof RunnerRequest.Type;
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
export function validAlias(value: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(value);
}
