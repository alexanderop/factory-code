import type { Model } from "../../app/model.ts";
import {
  defaultPermission,
  localPermissions,
} from "../../../shared/permissions.ts";

export function canChooseMode(m: Model) {
  if (!m.thread && m.runner !== "local") return !!runnerModes(m)?.length;
  const run = m.data.runs.find((r) => r.id === m.thread);

  return run
    ? (localPermissions(run) || !!run.remote?.permissionModes?.length) &&
        !run.archived
    : !m.thread && !!(m.project || m.data.projects.length);
}

export function runnerModes(m: Model) {
  if (m.thread)
    return m.data.runs.find((r) => r.id === m.thread)?.remote?.permissionModes;
  const project = m.project || m.data.projects[0]?.id || "";

  return m.data.environments.find((e) => e.id === m.runner)?.capabilities[
    project
  ]?.permissionModes;
}

export function threadMode(m: Model) {
  if (m.thread)
    return m.data.runs.find((r) => r.id === m.thread)?.permission ?? "standard";

  if (m.runner !== "local") return m.runnerPermission;

  return (
    m.draftPermission ??
    defaultPermission(
      m.data.threadSettings,
      m.project || m.data.projects[0]?.id || "",
    )
  );
}
