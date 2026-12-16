import { Schema as S } from "effect";
import type { Run } from "./contracts.ts";

export const PermissionMode = S.Literals([
  "standard",
  "supervised",
  "edits",
  "auto",
  "full",
]);

export type PermissionMode = typeof PermissionMode.Type;

export const permissionNames: Record<PermissionMode, string> = {
  standard: "Factory default",
  supervised: "Supervised",
  edits: "Auto-accept edits",
  auto: "Auto",
  full: "Full access",
};

export const PermissionDefaults = S.Struct({
  mode: PermissionMode,
  projects: S.Record(S.String, PermissionMode),
});

export type PermissionDefaults = typeof PermissionDefaults.Type;

export function defaultPermission(
  settings: { readonly permissions?: PermissionDefaults },
  project: string,
): PermissionMode {
  return (
    settings.permissions?.projects[project] ??
    settings.permissions?.mode ??
    "standard"
  );
}

export function localPermissions(run: Run) {
  return (
    !run.remote &&
    !run.cloud &&
    !run.paired &&
    !run.id.startsWith("remote-") &&
    !run.design &&
    run.provider !== "example"
  );
}

export function hostsPermissions(run: Run) {
  return (
    localPermissions(run) ||
    (!!run.paired?.permissions &&
      run.id.startsWith("remote-") &&
      !run.remote &&
      !run.cloud &&
      !run.design &&
      run.provider !== "example")
  );
}

export const RequestPolicy = S.Literals(["rules", "ask", "deny"]);
export const PermissionChoice = S.Literals(["allow", "session", "deny"]);

export type PermissionChoice = typeof PermissionChoice.Type;

export const PermissionDetail = S.Struct({
  form: S.optionalKey(S.Boolean),
  title: S.String,
  commandScope: S.optionalKey(S.String),
  details: S.String,
  reason: S.String,
  scope: S.String,
  session: S.Boolean,
});

export type PermissionDetail = typeof PermissionDetail.Type;

export const Approval = S.Struct({
  ...PermissionDetail.fields,
  id: S.String,
  key: S.String,
  worker: S.String,
  provider: S.String,
  created: S.Int,
});

export type Approval = typeof Approval.Type;
