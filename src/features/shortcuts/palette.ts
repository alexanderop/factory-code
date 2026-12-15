import { availability } from "../workspacePanel/state.ts";
import { matchingProjects } from "../projects/state.ts";
import { available, launchRequest } from "../actions/state.ts";
import { canAsk } from "../../../shared/sideChats.ts";
import { canBranch } from "../../../shared/forks.ts";
import { freshLabel } from "../threads/forks.ts";
import { movable } from "../../../shared/relocation.ts";
import { canRestartSession } from "../../../shared/sessions.ts";
import { Action, workspaces } from "../../../shared/contracts.ts";
import { linkedPulls, localThread } from "../../../shared/linkedPulls.ts";
import {
  findThreads,
  selectMatch,
  type ThreadMatch,
} from "../threads/search.ts";
import { type IconName } from "../../components/controls.ts";
import {
  Msg,
  send,
  set,
  projectOf,
  selected,
  type Model,
} from "../../app/model.ts";
import { matchRank, ProjectIntent } from "../../../shared/projectPicker.ts";
import { availableCommands, type CommandId } from "./shortcuts.ts";

export interface PaletteItem {
  label: string;
  icon: IconName;
  message: Msg;
  detail?: string;
  project?: string;
  profile?: import("../../../shared/contracts.ts").Project["profile"];
  shortcut?: string;
  submenu?: boolean;
  aliases?: string;
  emphasis?: string;
  excerpt?: ThreadMatch["excerpt"];
}

export interface PaletteGroup {
  label: string;
  items: PaletteItem[];
}

function extraActions(m: Model): PaletteItem[] {
  const run = selected(m);

  const lastReply =
    run?.entries.findLastIndex((e) => e.kind === "result") ?? -1;

  const actions =
    run && available(run) ? (m.data.scripts?.[run.project]?.items ?? []) : [];

  const project =
    m.data.projects.find((p) => p.id === projectOf(m)?.id) ??
    m.data.projects[0];

  const links = [
    {
      icon: "Settings2",
      label: "Project settings",
      aliases: "rename edit archive remove delete",
      message: Msg.ManageProject({ id: project?.id ?? "", page: "Projects" }),
      available: !!project,
    },
    {
      icon: "Palette",
      label: "Project design",
      aliases: "design system tokens prototypes",
      message: Msg.OpenSurface({ tab: "Design" }),
      available: availability(m).Design,
    },
    {
      icon: "Cloud",
      label: "AWS CloudWatch Logs",
      message: Msg.OpenSurface({ tab: "CloudWatch" }),
      available: !!run && localThread(run) && !run.design,
    },
    {
      icon: "FolderGit2",
      label: "Project actions",
      message: Msg.OpenActions({ project: project?.id ?? "" }),
      available: !!project,
    },
    ...actions.map((script): PaletteItem & { available: boolean } => ({
      icon: "Play",
      label: "Run " + script.name,
      message: Msg.ScriptRequest({ request: launchRequest(m, run!, script) }),
      available: true,
    })),
    {
      icon: "SquarePen",
      label: "New blank draft",
      message: Msg.BlankDraft(),
      available: !!projectOf(m),
    },
    {
      icon: "MessageSquare",
      label: "New side chat",
      message: Msg.NewSide({ quote: "" }),
      available: !!run && canAsk(run),
    },
    {
      icon: "MessageSquare",
      label: "Side chats",
      message: set("modal", "Side chats"),
      available: !!run && canAsk(run),
    },
    {
      icon: "RotateCcw",
      label: "Restart agent session",
      available: !!run && canRestartSession(run) && m.online && !m.busy,
      message: send(
        Action.cases.RestartSession.make({
          id: m.thread,
          entries: run?.entries.length ?? 0,
        }),
      ),
    },
    {
      icon: "GitBranch",
      label: "Fork this thread",
      message: Msg.Branch({ id: m.thread, reply: lastReply }),
      available: !!run && canBranch(run) && lastReply >= 0,
    },
    {
      icon: "GitBranch",
      label: run ? freshLabel(run) : "",
      message: Msg.Branch({ id: m.thread, reply: null }),
      available: !!run && canBranch(run),
    },
    {
      icon: "Folder",
      label: "Move to project",
      message: Msg.OpenMove({ id: m.thread }),
      available: !!run && movable(run),
    },
    {
      icon: "Link2",
      label: "Linked items",
      message: set("modal", "Linked items"),
      available: !!run && localThread(run),
    },
    {
      icon: "Link2",
      label: "Copy PR prompt link",
      message: Msg.CopyLink({ kind: "pull", text: m.draft }),
      available: !!m.draft.trim() && !!run && linkedPulls(run).length > 0,
    },
    {
      icon: "Link2",
      label: "Open prompt link",
      message: set("modal", "Open prompt link"),
      available: true,
    },
    {
      icon: "Link2",
      label: "Copy prompt link",
      message: Msg.CopyLink({ kind: "prompt", text: m.draft }),
      available: !!m.draft.trim(),
    },
    {
      icon: "Link2",
      label: "Copy prompt link with repo and model",
      message: Msg.CopyLink({ kind: "project", text: m.draft }),
      available: !!m.draft.trim() && !!projectOf(m)?.githubRepo,
    },
    {
      icon: "Link2",
      label: "Copy thread link",
      message: Msg.CopyLink({ kind: "thread", text: "" }),
      available: !!m.thread,
    },
    {
      icon: "Link2",
      label: "Copy thread link with draft",
      message: Msg.CopyLink({ kind: "threadDraft", text: m.draft }),
      available:
        !!m.thread &&
        !!m.draft.trim() &&
        selected(m)?.provider !== "example" &&
        !selected(m)?.remote &&
        !selected(m)?.cloud,
    },
  ] satisfies Array<PaletteItem & { available: boolean }>;

  return links.filter((item) => item.available);
}

const icons: Record<CommandId, IconName> = {
  palette: "Search",
  reference: "Link2",
  number: "GitPullRequest",
  new: "SquarePen",
  newHere: "SquarePen",
  sendQueued: "Play",
  permissions: "ShieldCheck",
  models: "Box",
  reasoning: "SlidersHorizontal",
  effortUp: "ArrowUp",
  effortDown: "ArrowDown",
  scratch: "MessageSquareDashed",
  add: "FolderPlus",
  search: "Search",
  findThread: "Search",
  sidebar: "PanelLeft",
  panel: "PanelRight",
  files: "Files",
  browser: "Globe",
  terminal: "Terminal",
  changes: "FileDiff",
  preview: "Eye",
  blueprint: "Workflow",
  studio: "Pencil",
  design: "Workflow",
  defaults: "SlidersHorizontal",
  nextUnread: "Mail",
  previous: "ArrowUp",
  next: "ArrowDown",
  undoSidebar: "RotateCcw",
  snooze: "Moon",
  history: "History",
  theme: "Palette",
  appearance: "Sun",
  usage: "ChartColumn",
  settings: "Settings2",
  keys: "Keyboard",
};

const aliases: Partial<Record<CommandId, string>> = {
  newHere: "chat create draft current project",
  new: "choose pick select project",
  scratch: "no project scratch chat",
  add: "open import folder repository clone directory url browse",
  theme: "color colours theme",
  files: "go to file explorer",
  settings: "open preferences",
  keys: "keybindings hotkeys",
  terminal: "shell console",
  studio: "workflow yaml editor",
  changes: "git diff",
};

const leading: CommandId[] = [
  "newHere",
  "new",
  "scratch",
  "findThread",
  "files",
  "add",
  "search",
  "terminal",
  "changes",
  "theme",
  "settings",
];

function actions(m: Model) {
  const name = projectOf(m)?.name;
  const items: PaletteItem[] = [];
  const commands = availableCommands(m).filter(([id]) => id !== "palette");

  const order = (id: CommandId) =>
    leading.includes(id) ? leading.indexOf(id) : leading.length;

  for (const [id, title] of commands.sort(([a], [b]) => order(a) - order(b))) {
    if (id === "add") {
      items.push({
        label: "New project",
        icon: "FolderGit2",
        aliases: "create empty repository git init",
        submenu: true,
        message: Msg.ReviewProject({
          intent: ProjectIntent.cases.Create.make({ name: "" }),
        }),
      });
    }

    const current = id === "newHere" && name;
    let message: Msg = Msg.Shortcut({ command: id });

    if (id === "new") message = set("modal", "New thread in");

    if (id === "add") message = set("modal", "Add project");
    items.push({
      label: current
        ? "New thread in " + name
        : id === "new"
          ? "New thread in…"
          : title,
      emphasis: current ? name : "",
      icon: icons[id],
      shortcut: m.keys[id],
      aliases: aliases[id] ?? "",
      submenu:
        id === "new" ||
        id === "add" ||
        id === "theme" ||
        id === "models" ||
        id === "reasoning",
      message,
    });
  }

  return items.concat(extraActions(m));
}

const settings = [
  ["Appearance", "Sun", "theme fonts motion"],
  ["Notifications", "Bell", "sound alerts"],
  ["Providers", "Terminal", "agents models accounts"],
  ["Chat", "MessageSquare", "composer markdown"],
  ["Connected workspaces", "Globe", "access diagnostics"],
  ["Automations", "Workflow", "scheduled runs"],
  ["Worktrees", "GitBranch", "branches setup previews"],
  ["Maintenance", "Settings2", "cleanup"],
  ["Threads", "Moon", "sidebar settlement"],
  ["Diffs & pull requests", "GitPullRequest", "git review"],
  ["Environments", "Server", "connections remote"],
] as const;

export function paletteRank(label: string, query: string, aliases = "") {
  const text = label.toLowerCase();

  if (!query || text === query) return 0;

  if (text.startsWith(query)) return 1;

  if (text.includes(query)) return 2;
  const words = query.split(/\s+/);

  if (words.every((word) => text.includes(word))) return 3;

  if (aliases && words.every((word) => (text + " " + aliases).includes(word)))
    return 4;

  if (words.every((word) => Number.isFinite(matchRank(text, word)))) return 5;

  return Infinity;
}

export function paletteGroups(m: Model): PaletteGroup[] {
  const input = m.query.trim();
  const onlyActions = input.startsWith(">");
  const query = (onlyActions ? input.slice(1) : input).trim().toLowerCase();
  const groups: Array<PaletteGroup & { score: number }> = [];

  function group(label: string, items: PaletteItem[], fallback = Infinity) {
    const ranked = items
      .flatMap((item) => {
        const score = Math.min(
          fallback,
          paletteRank(item.label, query, item.aliases),
        );

        return Number.isFinite(score) ? [{ item, score }] : [];
      })
      .sort((a, b) => a.score - b.score);

    if (ranked.length)
      groups.push({
        label,
        score: ranked[0].score,
        items: ranked.map(({ item }) => item),
      });
  }

  group("Actions", actions(m));

  if (onlyActions) return groups;
  const projects = new Map(workspaces(m.data).map((p) => [p.id, p]));
  const visits = new Map(m.recentThreads.map(({ id, at }) => [id, at]));

  const matches = findThreads(m).toSorted(
    ({ run: a }, { run: b }) =>
      Math.max(b.updated, visits.get(b.id) ?? 0) -
      Math.max(a.updated, visits.get(a.id) ?? 0),
  );

  const threads = query
    ? matches
    : matches.filter(({ run }) => run.id !== m.thread).slice(0, 12);

  if (query) {
    group("Suggestions", [
      {
        label: "Local folder",
        aliases: "browse directory open",
        icon: "FolderPlus",
        message: Msg.ReviewProject({
          intent: ProjectIntent.cases.Open.make({ path: "~/" }),
        }),
      },
      {
        label: "Git URL",
        aliases: "clone repository",
        icon: "Link2",
        message: Msg.ReviewProject({
          intent: ProjectIntent.cases.Clone.make({ name: "", source: "" }),
        }),
      },
    ]);
  }

  group(
    query ? "Threads" : "Recent Threads",
    threads.map((match) => {
      const { run, excerpt } = match;

      return {
        excerpt,
        label: run.issueLinks?.items[0]
          ? run.issueLinks.items[0].key + " · " + run.title
          : run.title,
        icon: "MessageSquare",
        project: projects.get(run.project)?.name ?? "",
        profile: projects.get(run.project)?.profile,
        detail: run.branch,
        message: selectMatch(match),
      };
    }),
    6,
  );

  if (query) {
    group(
      "Projects",
      matchingProjects(m.data.projects, m.project, query).map((p) => ({
        label: p.name,
        detail: p.path,
        icon: "Folder",
        message: Msg.PickProject({ id: p.id }),
      })),
      6,
    );
    group(
      "Settings",
      settings.map(([label, icon, aliases]) => ({
        label,
        icon,
        aliases,
        message: set("modal", label),
      })),
    );
  }

  return groups.sort((a, b) => a.score - b.score);
}
