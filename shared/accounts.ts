import { Schema as S } from "effect";

export const AccountProvider = S.Literals(["codex", "claude-code"]);

export const Integration = S.Struct({
  name: S.String,
  command: S.String,
  args: S.Array(S.String),
  secrets: S.Array(S.String),
  enabled: S.Boolean,
});

export type Integration = typeof Integration.Type;

const target = { id: S.String };

export const AccountChange = S.TaggedUnion({
  List: {},
  Add: { provider: AccountProvider, name: S.String },
  Activate: { provider: AccountProvider, ...target },
  Remove: target,
  Secret: { ...target, name: S.String, value: S.String },
  Forget: { ...target, name: S.String },
  Server: { ...target, server: Integration },
  Disconnect: { ...target, name: S.String },
  Login: target,
  Cancel: target,
  Logout: target,
});

export type AccountChange = typeof AccountChange.Type;

export const AccountView = S.Array(
  S.Struct({
    id: S.String,
    name: S.String,
    provider: AccountProvider,
    active: S.Boolean,
    secrets: S.Array(S.String),
    servers: S.Array(Integration),
    status: S.String,
    busy: S.Boolean,
  }),
);

export type AccountView = typeof AccountView.Type;
