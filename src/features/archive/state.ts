import { UiSchema } from "@effect/ui";
import { Schema as S } from "effect";
import { List } from "./protocol.ts";
import { Props } from "../viewer/binary.ts";

const action = S.Literals([
  "open",
  "read",
  "unlock",
  "back",
  "download",
  "save",
  "copy",
]);

const control = S.Struct({ id: S.Int, kind: action, path: S.String });

export const Args = S.Struct({
  ...Props.fields,
  control,
  folder: S.String,
  page: S.Int,
});

export type Args = typeof Args.Type;

const format = S.Literals(["text", "image", "binary"]);

export const Model = S.Struct({
  ...List.fields,
  attempt: S.Int,
  control,
  phase: S.Literals([
    "opening",
    "failed",
    "list",
    "reading",
    "locked",
    "incorrect",
    "file",
    "error",
  ]),
  folder: S.String,
  filter: S.String,
  page: S.Int,
  error: S.String,
  format,
  query: S.String,
  index: S.Int,
  wrap: S.Boolean,
  copied: S.Boolean,
});

export type Model = typeof Model.Type;

export const initial = Model.make({
  items: [],
  skipped: 0,
  attempt: 0,
  control: { id: 0, kind: "open", path: "" },
  phase: "opening",
  folder: "",
  filter: "",
  page: 0,
  error: "",
  format: "text",
  query: "",
  index: 0,
  wrap: false,
  copied: false,
});

export const Events = UiSchema.TaggedEnum({
  Listed: List.fields,
  Failed: { message: S.String },
  File: { format },
  Problem: { message: S.String },
  Locked: { incorrect: S.Boolean },
  Open: { path: S.String },
  Enter: { folder: S.String },
  Filter: { filter: S.String },
  Page: { page: S.Int },
  Find: { query: S.String },
  Step: { delta: S.Int },
  Do: { kind: action },
  Copied: { error: S.String },
  Retry: {},
  Wrap: {},
});

export type Events = typeof Events.Type;

export const act = (kind: typeof action.Type) => Events.Do({ kind });

export function update(m: Model, event: Events): Model {
  const command = (kind: typeof action.Type, path = m.control.path) => ({
    id: m.control.id + 1,
    kind,
    path,
  });

  const clean = { error: "", copied: false, query: "", index: 0 };

  return Events.match(event, {
    Listed: ({ items, skipped }): Model => ({
      ...m,
      items,
      skipped,
      phase: "list",
    }),
    Failed: ({ message }): Model => ({ ...m, phase: "failed", error: message }),
    File: ({ format }): Model => ({ ...m, phase: "file", format }),
    Problem: ({ message }): Model => ({ ...m, phase: "error", error: message }),
    Locked: ({ incorrect }): Model => ({
      ...m,
      phase: incorrect ? "incorrect" : "locked",
    }),
    Open: ({ path }): Model => ({
      ...m,
      ...clean,
      phase: "reading",
      control: command("read", path),
    }),
    Enter: ({ folder }): Model => ({ ...m, folder, filter: "", page: 0 }),
    Filter: ({ filter }): Model => ({ ...m, filter, page: 0 }),
    Page: ({ page }): Model => ({ ...m, page }),
    Find: ({ query }): Model => ({ ...m, query, index: 0 }),
    Step: ({ delta }): Model => ({ ...m, index: m.index + delta }),
    Do: ({ kind }): Model =>
      kind === "back"
        ? { ...m, ...clean, phase: "list", control: command(kind, "") }
        : { ...m, control: command(kind) },
    Copied: ({ error }): Model => ({ ...m, error, copied: !error }),
    Retry: (): Model => ({ ...initial, attempt: m.attempt + 1 }),
    Wrap: (): Model => ({ ...m, wrap: !m.wrap }),
  });
}
