import { UiSchema } from "@effect/ui";
import { Schema as S } from "effect";
import { Props } from "../viewer/binary.ts";

export { Props };

export const command = S.Literals([
  "open",
  "jump",
  "zoom",
  "fit",
  "find",
  "dismiss",
  "match",
  "unlock",
  "download",
  "rotate",
]);

export const Control = S.Struct({
  serial: S.Int,
  kind: command,
  amount: S.Number,
  query: S.String,
});

export type Control = typeof Control.Type;

export const Args = S.Struct({ ...Props.fields, control: Control });

export type Args = typeof Args.Type;

const Status = S.Struct({
  phase: S.Literals(["loading", "password", "incorrect", "ready", "error"]),
  error: S.String,
  page: S.Int,
  pages: S.Int,
  percent: S.Int,
  fit: S.Boolean,
  progress: S.Int,
  count: S.Int,
  current: S.Int,
  limited: S.Boolean,
});

export type Status = typeof Status.Type;

export const Model = S.Struct({
  status: Status,
  pageDraft: S.NullOr(S.String),
  control: Control,
  attempt: S.Int,
  searching: S.Boolean,
});

export const initial = Model.make({
  pageDraft: null,
  status: {
    phase: "loading",
    error: "",
    page: 1,
    pages: 0,
    percent: 100,
    fit: true,
    progress: 0,
    count: 0,
    current: 0,
    limited: false,
  },
  control: { serial: 0, kind: "open", amount: 0, query: "" },
  attempt: 0,
  searching: false,
});

export const Events = UiSchema.TaggedEnum({
  Changed: { status: Status },
  EditPage: { value: S.NullOr(S.String) },
  Control: { kind: command, amount: S.Number },
  Find: { query: S.String },
  Retry: {},
  Search: { open: S.Boolean },
});

export type Events = typeof Events.Type;

export const act = (kind: Control["kind"], amount = 0) =>
  Events.Control({ kind, amount });
