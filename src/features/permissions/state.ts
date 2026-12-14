import type { Model } from "../../app/model.ts";
import { isAcpProvider } from "../../../shared/models.ts";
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
  const remote = m.data.runs.find((r) => r.id === m.thread)?.remote;
  const project = m.project || m.data.projects[0]?.id || "";

  const modes = remote
    ? remote.permissionModes
    : !m.thread && m.runner !== "local"
      ? m.data.environments.find((e) => e.id === m.runner)?.capabilities[
          project
        ]?.permissionModes
      : m.data.managedModes;

  if (isAcpProvider(m.provider))
    return (modes ?? ["standard", "supervised"]).filter(
      (mode) => mode === "standard" || mode === "supervised",
    );

  return modes;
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
