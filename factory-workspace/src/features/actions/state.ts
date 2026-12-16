import { Schema as S } from "effect";
import {
  Script,
  ScriptSettings,
  emptyScripts,
  scripts,
  scriptDefaults,
  ProjectRequest,
} from "../../../shared/projectActions.ts";
import type { Model } from "../../app/model.ts";
import type { Run } from "../../../shared/contracts.ts";

export const ActionEditor = S.Struct({
  project: S.String,
  settings: ScriptSettings,
  form: Script,
  imported: scripts,
  pending: S.Boolean,
});

export const emptyEditor: typeof ActionEditor.Type = {
  project: "",
  settings: emptyScripts,
  form: scriptDefaults,
  imported: [],
  pending: false,
};

export function available(run: Run | undefined) {
  return (
    !!run &&
    !run.sideChat &&
    !run.missing &&
    !run.archived &&
    (run.remote
      ? !!run.paired?.actions
      : !run.paired && !run.id.startsWith("remote-")) &&
    !run.cloud
  );
}

export function launchRequest(m: Model, run: Run, script: Script) {
  return ProjectRequest.cases.Run.make({
    project: run.project,
    revision: m.data.scripts?.[run.project]?.revision ?? 0,
    thread: run.id,
    workspace: run.workspaceVersion ?? "",
    script: script.id,
  });
}

export function actionShortcuts(m: Model) {
  const run = m.data.runs.find((r) => r.id === m.thread);
  const commands: Record<string, ProjectRequest> = {};

  if (
    !run ||
    run.remote ||
    !available(run) ||
    m.modal ||
    m.busy ||
    m.actionEditor.pending ||
    !m.online
  )
    return commands;

  for (const script of m.data.scripts?.[run.project]?.items ?? []) {
    if (script.shortcut && !Object.values(m.keys).includes(script.shortcut))
      commands[script.shortcut] = launchRequest(m, run, script);
  }

  return commands;
}

// A later import explicitly replaces matching names. Keep the local shortcut and identity.
export function mergeScripts(
  previous: readonly Script[],
  imported: readonly Script[],
) {
  const next = [...previous];

  for (const item of imported) {
    const index = next.findIndex(
      (old) => old.name.trim().toLowerCase() === item.name.trim().toLowerCase(),
    );

    if (index === -1) next.push(item);
    else
      next[index] = {
        ...item,
        id: next[index].id,
        shortcut: next[index].shortcut,
      };
  }

  return next;
}
