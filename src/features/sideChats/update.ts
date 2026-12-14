import { currentSurface, openSurface } from "../workspacePanel/state.ts";
import { modelOptions } from "../../../shared/models.ts";
import { Action, type Run } from "../../../shared/contracts.ts";
import { canAsk, sideCommand } from "../../../shared/sideChats.ts";
import { branchPoint } from "../../../shared/forks.ts";
import { referenceText, threadIds } from "../../../shared/context.ts";
import { Workspace } from "../../app/definition.ts";
import { type Model, choose, selected } from "../../app/model.ts";
import { Request } from "../../app/ports.ts";

export function panelChat(m: Model) {
  return m.data.runs.find(
    (r) => r.id === m.sideId && r.sideChat?.parent === m.thread && !r.archived,
  );
}

export function visiblePanel(m: Model) {
  return currentSurface(m) === "Side chat" && !selected(m)?.archived
    ? panelChat(m)
    : undefined;
}

function show(m: Model, id: string, main: boolean) {
  const base = { ...m, modal: "", error: "", selection: null, sideSeed: "" };

  if (main || m.narrow || m.layout.sideMain) return choose(base, id);

  return openSurface({ ...base, sideId: id }, "Side chat");
}

export function opened(
  m: Model,
  id: string,
  action: Extract<Action, { _tag: "SideChat" }>,
): Model {
  const draft = m.sideSeed;

  const drafts = draft
    ? { ...m.drafts, [id]: { text: draft, note: "", commit: "" } }
    : m.drafts;

  if (m.thread !== action.id) return { ...m, drafts, sideSeed: "" };

  const slash =
    m.modal === "New side question" &&
    sideCommand(selected(m), m.draft) === action.prompt;

  const current = slash
    ? { ...m, draft: "", draftEpoch: m.draftEpoch + 1, attachments: [] }
    : m;

  return show({ ...current, drafts }, id, false);
}

export function sentSide(m: Model, id: string, prompt: string) {
  const drafts = { ...m.drafts };

  if (drafts[id]?.text === prompt) delete drafts[id];

  return { ...m, drafts, modal: "" };
}

export function deleted(m: Model, id: string): Model {
  const chat = m.data.runs.find((r) => r.id === id);
  const parent = chat?.sideChat?.parent;

  const base =
    parent && m.thread === id
      ? choose({ ...m, draft: "", attachments: [] }, parent)
      : m;

  const drafts = { ...base.drafts };
  delete drafts[id];

  return {
    ...base,
    drafts,
    sideId: base.sideId === id ? "" : base.sideId,
    documents: base.documents.filter((d) => d.id !== id),
  };
}

export function sideRequest(m: Model, run: Run, prompt = "") {
  return Action.cases.SideChat.make({
    id: run.id,
    expected: branchPoint(run, null),
    prompt,
    provider: m.provider,
    model: m.model.trim(),
    ...modelOptions(m.effort, m.speed),
  });
}

export const sideUpdates = {
  NewSide: Workspace.update("NewSide", ($, { quote }) => {
    const m = $.model;
    const run = selected(m);

    if (!run || !canAsk(run) || !m.online || m.busy) return m;

    const sideSeed = quote
      ? quote
          .split("\n")
          .map((line) => "> " + line)
          .join("\n") + "\n\n"
      : "";

    return $.evolve({ busy: true, sideSeed, error: "" }).run(
      Request.make({ action: sideRequest(m, run) }),
    );
  }),
  ShowSide: Workspace.update("ShowSide", ($, { id, main }) => {
    const m = $.model;

    if (
      !m.data.runs.some(
        (r) => r.id === id && r.sideChat?.parent === m.thread && !r.archived,
      )
    )
      return m;

    return show(m, id, main);
  }),
  SideText: Workspace.update("SideText", ($, { id, text }) => {
    if (panelChat($.model)?.id !== id) return $.model;
    const drafts = { ...$.model.drafts };
    drafts[id] = { ...(drafts[id] ?? { note: "", commit: "" }), text };

    return $.evolve({ drafts });
  }),
  AddSide: Workspace.update("AddSide", ($, { id }) => {
    const m = $.model;
    const run = m.data.runs.find((r) => r.id === id);
    const parent = run?.sideChat?.parent;

    if (!parent || run?.archived || !(m.thread === id || m.thread === parent))
      return m;
    const next = m.thread === parent ? m : choose(m, parent);

    const draft = threadIds(next.draft).includes(id)
      ? next.draft
      : [next.draft, referenceText({ kind: "thread", value: id })]
          .filter(Boolean)
          .join(" ") + " ";

    return {
      ...next,
      draft,
      recall: -1,
      modal: "",
      followUp: selected(next)?.status === "waiting",
      sideId: m.narrow ? "" : next.sideId,
    };
  }),
};
