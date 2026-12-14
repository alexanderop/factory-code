import type { Run } from "./contracts.ts";

export function clearCommand(text: string) {
  return text.trim().toLowerCase() === "/clear";
}

export function compactCommand(text: string) {
  return text.trim().toLowerCase() === "/compact";
}

export function contextCommand(text: string) {
  return text.trim().toLowerCase() === "/context";
}

export function sessionCommand(text: string) {
  return clearCommand(text) || compactCommand(text);
}

export function canClear(run: Run | undefined) {
  return (
    !!run &&
    !run.cloud &&
    (!run.remote || (run.remote.interactive && !!run.paired?.sessions)) &&
    !run.missing &&
    !run.archived &&
    (!run.id.startsWith("remote-") || !!run.paired) &&
    run.provider !== "example"
  );
}

export function canRestartSession(run: Run) {
  if (
    !canClear(run) ||
    run.status === "running" ||
    run.status === "waiting" ||
    run.design ||
    run.provider === "factory"
  )
    return false;

  if (run.remote) return !!run.paired?.restartable && !run.remote.notice;

  return (
    !!run.nativeSession &&
    run.nativeSession.request ===
      run.entries.findLastIndex((e) => e.kind === "request")
  );
}
