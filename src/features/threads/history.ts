import { workspaces } from "../../../shared/contracts.ts";
import {
  activeDraft,
  choose,
  draftAddress,
  rememberChat,
  type Model,
} from "../../app/model.ts";
import { openDraft } from "../drafts/sessions.ts";

type Direction = "back" | "forward";

export function historyTarget(m: Model, direction: Direction) {
  const current = activeDraft(m);

  return m.chatHistory[direction].find((key) => {
    if (key === current) return false;
    const address = draftAddress(key);

    if (!address)
      return m.data.runs.some((run) => run.id === key && !run.archived);
    const draft = m.drafts[key];

    return (
      !!(draft?.text.trim() || draft?.attachments?.length) &&
      workspaces(m.data).some((project) => project.id === address.project)
    );
  });
}

export function navigateHistory(m: Model, direction: Direction): Model {
  const key = historyTarget(m, direction);

  if (!key) return m;
  const stack = m.chatHistory[direction];
  const rest = stack.slice(stack.indexOf(key) + 1);
  const next = draftAddress(key) ? openDraft(m, key) : choose(m, key);
  const { back, forward } = m.chatHistory;

  return {
    ...next,
    filter: "Threads",
    projectFilter: m.projectFilter === next.project ? m.projectFilter : "",
    chatHistory:
      direction === "back"
        ? { back: rest, forward: rememberChat(m, forward) }
        : { back: rememberChat(m, back), forward: rest },
  };
}
