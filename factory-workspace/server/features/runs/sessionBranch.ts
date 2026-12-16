import type { Run } from "../../../shared/contracts.ts";

// A rollback is a provider fork at the retained boundary. The original
// session stays intact for sibling threads and recovery.
export function branchSession(
  source: Run,
  target: Run,
  entries: Run["entries"],
) {
  const saved = source.nativeSession;
  const request = entries.findLastIndex((e) => e.kind === "request");
  const point = saved?.points?.find((p) => p.request === request);

  if (
    !saved ||
    !point ||
    saved.owner !== source.id ||
    saved.provider !== target.provider ||
    saved.goalToken ||
    saved.project !== target.project ||
    saved.permission !== (target.permission ?? "standard") ||
    saved.workspace !== (source.workspaceVersion ?? "") ||
    !entries.slice(request + 1).some((e) => e.kind === "result" && e.session) ||
    entries.slice(request + 1).some((e) => e.newSession || e.compaction)
  )
    return null;

  return {
    ...saved,
    owner: target.id,
    workspace: target.workspaceVersion ?? "",
    request,
    points: saved.points?.filter((p) => p.request <= request) ?? [],
    forkAt: point.turn,
    interrupted: false,
  };
}
