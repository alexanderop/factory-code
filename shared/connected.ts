import { Schema as S } from "effect";
import { PullDetails } from "./pulls.ts";
import { Action } from "./contracts.ts";
import { SidebarChange, SidebarTarget } from "./sidebar.ts";

export const Pending = S.Struct({
  id: S.optionalKey(S.String),
  title: S.String,
  version: S.Number,
  action: S.Union([
    Action.cases.Start,
    S.Struct({
      _tag: S.Literal("Sidebar"),
      targets: S.Array(SidebarTarget),
      change: SidebarChange.cases.Move,
    }),
  ]),
});

export const Outbox = S.Array(Pending).check(S.isMaxLength(100));

export const Connected = S.TaggedUnion({
  Diagnostics: {},
  Models: { project: S.String },
  Search: { project: S.String, query: S.String.check(S.isMaxLength(200)) },
  Quota: {},
  Redeem: { token: S.String.check(S.isUUID()) },
  Share: { id: S.String },
  ShareReview: { repo: S.String, item: PullDetails },
  Pair: {},
  Revoke: {},
  Tunnel: { id: S.String, port: S.Int },
  CloseTunnel: { id: S.String },
});

export type Connected = typeof Connected.Type;

export const Row = S.Struct({
  token: S.optionalKey(S.String),
  title: S.String,
  detail: S.String,
  link: S.optionalKey(S.String),
  repo: S.optionalKey(S.String),
  pull: S.optionalKey(S.Int),
});

export type Row = typeof Row.Type;

export const Report = S.Array(Row);
