import { canChooseModels, modelDialog } from "../models/catalog.ts";
import { emptyPicker } from "../projects/state.ts";
import { canGoal } from "../../../shared/goals.ts";
import { matchRank } from "../../../shared/projectPicker.ts";
import { canClear, contextCommand } from "../../../shared/sessions.ts";
import { canAsk } from "../../../shared/sideChats.ts";
import { type SkillTarget } from "../../../shared/skills.ts";
import {
  selected,
  projectOf,
  type Model,
  usesDirect,
} from "../../app/model.ts";
import { initialUsage, usageCommand } from "../usage/state.ts";
import { designForm } from "../studio/setup.ts";
import { uploading } from "../attachments/update.ts";
import { initialContext, type Trigger } from "./state.ts";

export function skillTarget(
  m: Model,
  trigger: Trigger,
): SkillTarget | undefined {
  const run = selected(m);
  const slash = trigger.raw.startsWith("/");

  if (
    slash &&
    (m.activity.slashSkills === false ||
      /^\/(?:add-project|context|compact|clear|usage-limits|goal|side|btw|model|stash)$/i.test(
        trigger.raw,
      ))
  )
    return;

  const provider = trigger.owner.startsWith("queue/")
    ? run?.queue?.items.find((turn) => turn.id === m.queueItem)?.provider
    : m.provider;

  if (
    (provider !== "codex" && provider !== "claude-code") ||
    (!run && !usesDirect(m))
  )
    return;
  const environment = run?.remote?.environment ?? m.runner;

  if (environment === "github") return;

  return { provider, environment };
}

export type MenuItem = {
  value: string;
  label: string;
  detail: string;
  kind: "skill" | "command";
  open: boolean;
};

function rank(name: string, description: string, word: string) {
  const score = matchRank(name, word);

  if (score < 3) return score;

  if (description.toLowerCase().includes(word)) return 3;

  return score === 3 ? 4 : Infinity;
}

export function commands(m: Model, trigger: Trigger, queue: boolean) {
  const run = selected(m);
  const slash = trigger.raw.startsWith("/");
  const word = trigger.raw.slice(1).toLowerCase();
  const rows: (MenuItem & { score: number })[] = [];
  const text = queue ? m.queueText : m.draft;
  const standalone = text.trim() === trigger.raw;

  function add(value: string, detail: string, open = true) {
    const score = rank(value.slice(1), detail, word);

    if (Number.isFinite(score))
      rows.push({ value, label: value, detail, open, kind: "command", score });
  }

  if (slash) {
    if (!queue) {
      if (canChooseModels(m)) add("/model", "Choose models and reasoning");

      if (run) add("/context", "See conversation context");
      add("/usage-limits", "View provider limits");
      add(
        "/add-project",
        "Open a local folder, create a project or clone a Git repository",
      );
      add("/stash", "Browse saved prompts");

      if (
        standalone &&
        (run ? canGoal(run) : usesDirect(m)) &&
        (m.provider === "codex" || m.provider === "claude-code")
      )
        add("/goal", "Set or inspect a multi-turn goal", false);
    }

    if (
      standalone &&
      canClear(run) &&
      !run?.pendingMerge &&
      !(queue ? m.queueAttachments : m.attachments).length
    ) {
      add("/compact", "Review a summary request", false);
      add("/clear", "Start a new session in this thread", false);
    }

    if (!queue && standalone && run && canAsk(run)) {
      add("/side", "Ask a separate question", false);
      add("/btw", "Ask a separate question", false);
    }
  }

  if (
    !queue &&
    !run &&
    standalone &&
    m.runner === "local" &&
    !projectOf(m)?.folder &&
    !m.comparisons.length &&
    !m.attachments.length &&
    !uploading(m) &&
    (!slash || m.activity.slashSkills !== false)
  )
    add(
      trigger.raw[0] + "setup-factory",
      "Design a local factory for this project",
    );

  const target = skillTarget(m, trigger);
  const active = m.context.query?.target;

  const skills =
    target &&
    target.provider === active?.provider &&
    target.environment === active.environment
      ? m.context.result?.skills
      : undefined;

  const query = slash ? word.replace(/^skill(?::|$)/, "") : word;

  for (const skill of skills ?? []) {
    const value = "$" + skill.name;
    const score = rank(skill.name, skill.description, query);

    if (!Number.isFinite(score)) continue;

    if (
      skill.name === "setup-factory" &&
      !run &&
      m.runner === "local" &&
      !projectOf(m)?.folder
    )
      continue;
    rows.push({
      score,
      kind: "skill",
      label: value,
      value,
      detail: [
        skill.scope,
        skill.manual ? "manual only" : "",
        skill.description,
      ]
        .filter(Boolean)
        .join(" · "),
      open: false,
    });
  }

  return rows.sort(
    (a, b) =>
      a.score - b.score ||
      a.kind.localeCompare(b.kind) ||
      (a.kind === "skill" ? a.label.localeCompare(b.label) : 0),
  );
}

export function openCommand(m: Model, value: string, draft = ""): Model {
  const next = {
    ...m,
    context: initialContext,
    draft,
    query: "",
    modelFilter: "",
    effortTarget: "",
    error: "",
    recall: -1,
  };

  switch (value) {
    case "/add-project":
      return {
        ...next,
        modal: "Add project",
        path: "",
        ...emptyPicker,
      };
    case "/model":
      return { ...next, modal: modelDialog(m) };
    case "/stash":
      return { ...next, modal: "Prompt stash" };
    case "/context":
      return { ...next, modal: "Conversation context" };
    case "/usage-limits":
      return {
        ...next,
        modal: "Usage",
        usage: {
          ...initialUsage,
          tab: "Limits",
          environment: selected(m)?.remote?.environment ?? m.runner,
        },
      };
    case "$setup-factory":
    case "/setup-factory":
      return { ...next, ...designForm(m, "project") };
    default:
      return m;
  }
}

export function submitCommand(m: Model) {
  const value = m.draft.trim();

  if (!m.attachments.length && contextCommand(value))
    return selected(m)
      ? openCommand(m, "/context")
      : { ...m, error: "Open a conversation to view its context." };

  if (usageCommand(value)) return openCommand(m, "/usage-limits");

  if (
    value === "/add-project" ||
    value === "/stash" ||
    (value === "/model" && m.runner === "local" && !selected(m)?.remote)
  )
    return openCommand(m, value);
}
