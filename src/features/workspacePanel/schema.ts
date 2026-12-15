import { Schema as S } from "effect";

export const Surface = S.Literals([
  "Browser",
  "Terminal",
  "Files",
  "Diff",
  "Pull requests",
  "Linked items",
  "CloudWatch",
  "Design",
  "Side chat",
  "Subagents",
  "Factory",
]);

export type Surface = typeof Surface.Type;

export const Panel = S.Struct({
  tabs: S.Array(Surface).check(S.isMaxLength(Surface.literals.length)),
  closed: S.optionalKey(
    S.Array(
      S.Struct({
        tab: Surface,
        index: S.Int.check(
          S.isBetween({ minimum: 0, maximum: Surface.literals.length - 1 }),
        ),
      }),
    ).check(S.isMaxLength(Surface.literals.length)),
  ),
  active: S.NullOr(Surface),
  open: S.Boolean,
  maximized: S.Boolean,
  width: S.Int.check(S.isBetween({ minimum: 0, maximum: 10000 })),
});

export type Panel = typeof Panel.Type;

export const Panels = S.Record(S.String, Panel);
