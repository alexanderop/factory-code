import { Schema as S } from "effect";
import type { Run } from "./contracts.ts";

export const SideChat = S.Struct({
  parent: S.String,
  start: S.Int,
  withParent: S.Boolean,
});

export function children(runs: readonly Run[], id: string) {
  return runs.filter((r) => r.sideChat?.parent === id && !r.archived);
}

export function canAsk(run: Run) {
  return (
    !run.sideChat &&
    !run.cloud &&
    (!run.remote || !!run.paired?.workspace) &&
    !run.archived &&
    !run.missing &&
    run.provider !== "example"
  );
}

export function sideCommand(run: Run | undefined, text: string) {
  if (!run || !canAsk(run)) return;
  const match = /^\s*\/(?:side|btw)(?:\s+|$)/i.exec(text);

  return match ? text.slice(match[0].length) : undefined;
}

export function unused(run: Run) {
  return (
    !!run.sideChat &&
    !run.rewindDraft &&
    run.status === "ready" &&
    !run.entries.slice(run.sideChat.start).some((e) => e.kind === "request")
  );
}

export function sideAgent(
  parent: Run,
  provider: Run["provider"],
  model: string,
) {
  if (provider !== "factory") return { provider, model };

  const worker = parent.factory.steps.find(
    (s) => s.id === parent.stage,
  )?.worker;

  const agent =
    parent.factory.workers.find((w) => w.id === worker) ??
    parent.factory.workers[0];

  return {
    provider:
      agent?.provider === "claude-code"
        ? ("claude-code" as const)
        : ("codex" as const),
    model: agent?.model ?? "",
  };
}
