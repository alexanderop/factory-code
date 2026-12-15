import { Schema as S } from "effect";
import {
  literalLine,
  ContextRequest,
  ContextResult,
  Reference,
} from "../../../shared/context.ts";

export const Trigger = S.Struct({
  owner: S.String,
  from: S.Int,
  raw: S.String,
});

export type Trigger = typeof Trigger.Type;

export const ContextState = S.Struct({
  trigger: S.NullOr(Trigger),
  index: S.NullOr(S.Int),
  query: S.NullOr(ContextRequest),
  result: S.NullOr(ContextResult),
  error: S.String,
  inspected: S.NullOr(Reference),
  returnModal: S.String,
});

export const initialContext: typeof ContextState.Type = {
  trigger: null,
  index: null,
  query: null,
  result: null,
  error: "",
  inspected: null,
  returnModal: "",
};

export function triggerAt(
  owner: string,
  text: string,
  pos: number,
): Trigger | null {
  const raw =
    /(?:^|[\s([{])([@#][\w.\-/\p{L}\p{N}:]{0,100}|[$/][\w.:-]{0,100})$/u.exec(
      text.slice(Math.max(0, pos - 103), pos),
    )?.[1];

  if (!raw) return null;
  const prefix = text.slice(0, pos - raw.length);
  const line = prefix.slice(prefix.lastIndexOf("\n") + 1);

  if (
    literalLine.test(line) ||
    line.split("`").length % 2 === 0 ||
    (prefix.match(/^ {0,3}(?:`{3,}|~{3,})/gm)?.length ?? 0) % 2
  )
    return null;

  return { owner, from: pos - raw.length, raw };
}
