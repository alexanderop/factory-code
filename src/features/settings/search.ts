import { scratchId, workspaces } from "../../../shared/contracts.ts";
import { Msg, projectOf, set, type Model } from "../../app/model.ts";
import type { IconName } from "../../components/controls.ts";
import { options } from "../git/state.ts";

export const groups = [
  [
    "Preferences",
    [
      ["Settings", "Settings2", "general storage connection"],
      ["Appearance", "Sun", "theme colors fonts motion dark light system"],
      ["Chat", "MessageSquare", "rich text composer"],
      ["Threads", "Moon", "sidebar settle snooze"],
      ["Notifications", "Bell", "sounds alerts"],
      ["Keyboard shortcuts", "SlidersHorizontal", "keybindings commands"],
    ],
  ],
  [
    "Development",
    [
      [
        "Providers",
        "Terminal",
        "agents models accounts tools codex claude mcp",
      ],
      ["Environments", "Server", "local remote connections"],
      [
        "Connected workspaces",
        "Globe",
        "access offline queue diagnostics services connections outbox",
      ],
      [
        "Projects",
        "Folder",
        "rename edit archive remove delete icon setup scripts actions",
      ],
      ["Worktrees", "GitBranch", "branches folders previews"],
      ["Diffs & pull requests", "GitPullRequest", "split unified review"],
    ],
  ],
  [
    "Factory",
    [
      ["Global defaults", "Workflow", "blueprint instructions claude.md"],
      ["Automations", "History", "scheduled runs"],
      ["Maintenance", "Settings2", "context idle cleanup"],
    ],
  ],
] as const satisfies readonly (readonly [
  string,
  readonly (readonly [string, IconName, string])[],
])[];

export const sectionTitle = (modal: string) =>
  modal === "Settings" ? "General" : modal;

export const providerDetail = (modal: string) =>
  modal === "Models" || modal === "Accounts and tools";

export const isSettingsPage = (modal: string) =>
  providerDetail(modal) ||
  groups.some(([, items]) => items.some(([id]) => id === modal));

type Page =
  (typeof groups)[number][1][number][0] | "Models" | "Accounts and tools";

// Each label is the accessible name of a control on its destination page.
// Aliases also cover option values and the words people use to describe them.
const controls: Partial<
  Record<Page, ReadonlyArray<readonly [string, string]>>
> = {
  Appearance: [
    ["Project theme", "separate per project"],
    ["Import theme", "vs code json"],
    ["Conversation font", "chat typeface"],
    ["Chat size", "conversation font size"],
    ["Code and terminal font", "monospace typeface"],
    ["Code size", "font"],
    ["Terminal size", "font"],
    ["Panel animations", "motion speed"],
    ["Render math", "latex tex formulas"],
    ["Background image", "wallpaper picture"],
    ["Custom CSS", "styles rules"],
  ],
  Chat: [
    ["Follow-up behavior", "queue steer messages"],
    ["Show skills in slash menu", "commands"],
    ["Tool calls in chat", "zen hide progress messages"],
    ["Screen reader announcements", "accessibility speech status"],
    ["Screen reader window title", "accessibility private"],
    ["Open side chats in main view", "btw"],
    ["Rich text composer", "markdown plain formatting"],
  ],
  Threads: [
    [
      "Default permissions",
      "full access approvals sandbox new local thread chat",
    ],
    ["Group active threads by project", "sidebar folders"],
    ["Working section", "running sidebar"],
    ["Include tool details in follow-ups", "handoff conversation history"],
    [
      "Keep running after closing the last window on macOS",
      "background execution",
    ],
    ["Continue interrupted conversations", "restart recovery"],
    ["Resume local factories", "restart recovery"],
    ["Recover delegated tasks and side chats", "restart recovery"],
    ["Continue active goals", "restart recovery"],
    ["Continue queued messages after recovery", "restart"],
    ["Maximum recoveries per request", "restart recovery attempts"],
    ["Snooze options", "presets durations timer"],
    ["Inactive days", "auto settle automatic settlement"],
    ["Keep threads with a PR", "automatic settlement pull request"],
    ["Settle when a PR merges", "automatic settlement pull request"],
  ],
  Notifications: [
    ["In-app notifications", "alerts banner"],
    ["Test notification", "sound desktop"],
  ],
  Models: [
    ["Keep native sessions", "providers history"],
    ["Stream Codex replies", "providers streaming"],
    ["Steer Claude Code", "providers streaming"],
    ["Project model", "providers default"],
  ],
  Worktrees: [
    ["Starting local branch", "base git"],
    ["Sparse folders, comma separated", "checkout"],
    ["Group worktree folders by", "layout"],
    ["Initialize submodules", "git"],
    ["Wait for preview in seconds", "timeout"],
    ["Run setup after a workspace move", "scripts"],
  ],
  "Diffs & pull requests": Object.values(options).map((label) => [
    label,
    "git",
  ]),
  Maintenance: [
    ["Delete archived scratch history after days", "cleanup"],
    ["Compact idle chats after minutes", "compaction context"],
    ["Show idle terminals after minutes", "inactive"],
    ["Always show context usage", "tokens"],
    ["Prefer native compaction", "context"],
  ],
};

export function openSection(m: Model, page: Page) {
  if (m.modal === page) return set("query", "");

  if (page !== "Projects") return set("modal", page);
  const p = projectOf(m);

  return Msg.ManageProject({
    id:
      !p || p.id === scratchId
        ? ((
            m.data.projects.find((item) => !item.profile?.archived) ??
            m.data.projects[0]
          )?.id ?? "")
        : p.id,
    page,
  });
}

interface Result {
  label: string;
  detail: string;
  icon: IconName;
  message: Msg;
  score: number;
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[-/\s]+/g, " ")
    .trim();

export function searchSettings(m: Model, query: string) {
  const text = normalize(query);

  if (!text) return [];
  const words = text.split(" ");
  const results: Result[] = [];
  const projectId = projectOf(m)?.id;

  function add(page: Page, icon: IconName, aliases: string, target?: string) {
    const label = target ?? sectionTitle(page);
    const detail = target ? sectionTitle(page) : "";
    const title = normalize(label);
    const terms = normalize([detail, aliases].join(" "));

    if (!words.every((word) => title.includes(word) || terms.includes(word)))
      return;

    const score =
      title === text
        ? 0
        : title.startsWith(text)
          ? 1
          : title.includes(text)
            ? 2
            : words.every((word) => title.includes(word))
              ? 3
              : 4;

    const message = target
      ? Msg.Set({ key: "modal", value: page, settingTarget: target })
      : openSection(m, page);

    results.push({ label, detail, icon, message, score });
  }

  for (const [, pages] of groups) {
    for (const [page, icon, terms] of pages) {
      add(page, icon, terms);

      if (page === "Worktrees" && !workspaces(m.data).some((p) => !p.folder))
        continue;

      for (const [label, aliases] of controls[page] ?? [])
        add(page, icon, aliases, label);
    }
  }

  add("Models", "ListOrdered", "providers custom ids");
  add("Accounts and tools", "Settings2", "providers secrets login mcp");

  for (const [label, aliases] of controls.Models ?? [])
    add("Models", "ListOrdered", aliases, label);

  if (m.data.projects.some((project) => project.id === projectId))
    add("Threads", "Moon", "override full access", "Project permissions");

  return results.sort((a, b) => a.score - b.score);
}
