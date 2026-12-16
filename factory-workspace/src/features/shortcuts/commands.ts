import { navigateHistory } from "../threads/history.ts";
import {
  togglePanel,
  reopenTab,
  toggleSurface,
  syncSurface,
  toDrawer,
} from "../workspacePanel/state.ts";
import { emptyPicker, enterPicker } from "../projects/state.ts";
import { savedLayout } from "../terminal/update.ts";
import {
  modelDialog,
  activeChoices,
  optionsFor,
  setEffort,
  metadata,
} from "../models/catalog.ts";
import { initialUsage } from "../usage/state.ts";
import { visibleDrafts, openDraft, newThread } from "../drafts/sessions.ts";
import { activeDraft } from "../../app/model.ts";
import { scratchId } from "../../../shared/contracts.ts";
import { toggleSidebar } from "../threads/width.ts";
import { groups } from "../threads/organization.ts";
import { resetReview } from "../git/state.ts";
import { edit } from "../studio/edit.ts";
import { designForm } from "../studio/setup.ts";
import {
  choose,
  fresh,
  projectOf,
  selected,
  defaultsForm,
  type Model,
} from "../../app/model.ts";
import { availableCommands, visibleRuns, type CommandId } from "./shortcuts.ts";

export function execute(m: Model, command: string): Model {
  if (!m.loaded || m.busy) return m;

  const r = selected(m),
    runs = visibleRuns(m);

  const drafts = visibleDrafts(m);
  const keys = [...drafts.map((d) => d.key), ...runs.map((r) => r.id)];

  const base = {
    ...m,
    modal: "",
    query: "",
    recording: "",
    shortcutFilter: "",
    error: "",
    detail: "",
    expanded: "",
  };

  const jump = (index: number) =>
    drafts[index]
      ? openDraft(base, drafts[index].key)
      : keys[index]
        ? choose(base, keys[index])
        : base;

  if (/^mod\+[1-9]$/.test(command)) return jump(Number(command.at(-1)) - 1);
  const spec = availableCommands(m).find(([id]) => id === command);

  if (!spec) return m;
  const id: CommandId = spec[0];

  switch (id) {
    case "palette":
      return {
        ...base,
        ...emptyPicker,
        path: "",
        modal: m.modal === "Command palette" ? "" : "Command palette",
      };
    case "permissions":
      return { ...base, modal: "Permissions" };
    case "models":
      return {
        ...base,
        modelFilter: "",
        effortTarget: "",
        modal: modelDialog(m),
      };
    case "effortUp":
    case "effortDown": {
      const [choice] = activeChoices(base);

      if (!choice) return base;
      const options = optionsFor(base, choice);

      if (!options.length) return base;
      const current = base.effort || metadata(m, choice)?.preferred || "medium";
      const index = options.indexOf(current);

      const next =
        index < 0
          ? id === "effortUp"
            ? options.length - 1
            : 0
          : Math.max(
              0,
              Math.min(
                options.length - 1,
                index + (id === "effortUp" ? 1 : -1),
              ),
            );

      return setEffort(base, choice, options[next]);
    }

    case "scratch":
      return fresh(base, scratchId);
    case "new":
      return {
        ...base,
        modal: "New thread in",
        path: "",
        ...emptyPicker,
      };
    case "newHere":
      return newThread(base, m.projectFilter || projectOf(m).id);
    case "nextUnread": {
      const unread = groups({ ...m, filter: "Unread" }).flatMap((g) => g.rows);
      const current = unread.findIndex((t) => t.id === m.thread);
      const next = unread[(current + 1) % unread.length];

      return next ? choose({ ...base, filter: "Threads" }, next.id) : base;
    }

    case "back":
    case "forward":
      return navigateHistory(base, id);
    case "previous":
    case "next": {
      if (!keys.length) return base;
      const i = keys.indexOf(activeDraft(m));

      return jump(
        i < 0 ? 0 : (i + (id === "next" ? 1 : -1) + keys.length) % keys.length,
      );
    }

    case "design":
      return {
        ...base,
        ...designForm(m, m.section === "Global Studio" ? "global" : "project"),
      };
    case "studio":
      return edit(base);
    case "sidebar":
      return toggleSidebar(base);
    case "browser":
      return toggleSurface(base, "Browser");
    case "panel":
      return togglePanel(base);
    case "reopenTab":
      return reopenTab(base);
    case "files":
      return syncSurface({
        ...base,
        ...resetReview,
        section: m.section === "Files" ? "Activity" : "Files",
      });
    case "terminal":
      if (m.shellRight) return toDrawer(base);

      return {
        ...base,
        shell: !m.shell,
        terminals: { ...m.terminals, [m.thread]: savedLayout(m) },
        panes: {},
        shellPreview: null,
        shellLarge: false,
      };
    case "changes":
    case "blueprint": {
      if (id === "changes" && r?.cloud) return m;
      const target = id === "changes" ? "Changes" : "Blueprint";

      return syncSurface({
        ...base,
        ...resetReview,
        section: m.section === target ? "Activity" : target,
      });
    }

    case "preview": {
      const index = r?.entries.findLastIndex((e) => !!e.card) ?? -1;

      if (index < 0) return { ...base, modal: "Add HTML", title: "" };

      return {
        ...base,
        section: "Activity",
        expanded: m.expanded ? "" : String(index),
      };
    }

    case "defaults":
      return {
        ...base,
        ...defaultsForm(m.data.defaults),
        modal: "Global defaults",
      };
    case "snooze":
      return { ...base, modal: "Snooze", sleepDuration: "", sleepTime: "" };
    case "findThread": {
      const find = m.activityFind;
      const selection = m.selection?.text ?? "";

      const query =
        selection.length <= 256 && !/[\r\n]/.test(selection) ? selection : "";

      return {
        ...base,
        section: "Activity",
        activityFind: find.open
          ? { ...find, refocus: !find.refocus }
          : { open: true, query, index: 0 },
      };
    }

    case "theme":
      return { ...base, modal: "Appearance" };
    case "usage":
      return {
        ...base,
        modal: "Usage",
        usage: { ...initialUsage, days: m.usage.days },
      };
    case "history":
      return { ...base, ...emptyPicker, modal: "Run history" };
    case "search":
      return { ...base, ...emptyPicker, modal: "Search" };
    case "add":
      return {
        ...base,
        modal: "Add project",
        path: "",
        ...enterPicker(m),
      };
    default:
      return { ...base, modal: spec[1] };
  }
}
