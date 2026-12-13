import { Schema as S } from "effect";
import { Provider } from "./contracts.ts";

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
