import type { Model } from "../../app/model.ts";
import { LocalProvider } from "../../../shared/models.ts";

export function setupSuggestion(draft: string) {
  const token = draft.trimStart().toLowerCase();

  if (!token.startsWith("$") && !token.startsWith("/")) return;
  const command = token[0] + "setup-factory";

  return command.startsWith(token) ? command : undefined;
}

// Only route unambiguous setup requests before a workflow can run. Other
// phrasing still has the skill description available to the direct agent.
export function setupBrief(draft: string) {
  if (setupSuggestion(draft)) return "";
  const text = draft.trim();
  const command = /^[$/]setup-factory(?:\s+|$)/i.exec(text);

  if (command) return text.slice(command[0].length);

  if (
    /^(?:(?:can|could|would) you )?(?:please )?(?:set ?up|create|build|configure|make) (?:a |an |my |the )?(?:new )?(?:local|project) factory(?=$|[.,!?:\n]| (?:that|which|for|to|with|in|here)\b)/i.test(
      text,
    )
  )
    return text;
}

export function designForm(m: Model, scope: "project" | "global", idea = "") {
  const designers = LocalProvider.literals.filter((id) =>
    m.data.providers.includes(id),
  );

  return {
    modal: "Design with agent",
    scope,
    idea,
    error: "",
    designer:
      designers.find((id) => id === m.provider) ?? designers[0] ?? "codex",
  };
}
