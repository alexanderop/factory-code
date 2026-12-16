import { besideFiles } from "../viewer/state.ts";
import { sidebarWidth } from "../threads/width.ts";
import { scratchId } from "../../../shared/contracts.ts";
import { closedIssue } from "../issues/state.ts";
import { canAsk } from "../../../shared/sideChats.ts";
import { localThread } from "../../../shared/linkedPulls.ts";
import {
  projectOf,
  selected,
  usesDirect,
  type Model,
} from "../../app/model.ts";
import { canOpenTerminal } from "../terminal/layout.ts";
import type { Panel, Surface } from "./schema.ts";

export function panelKey(m: Model) {
  return JSON.stringify([
    m.data.database,
    m.thread,
    m.thread ? "" : m.project,
    m.thread ? "" : m.workflow,
  ]);
}

export function availability(m: Model): Record<Surface, boolean> {
  const r = selected(m);
  const p = projectOf(m);
  const workspace = !!r && !r.cloud && (!r.remote || !!r.paired?.workspace);
  const ask = !!r && canAsk(r);

  return {
    Browser: workspace,
    Design:
      !!p &&
      p.id !== scratchId &&
      !p.example &&
      (r ? localThread(r) && !r.design : m.runner === "local"),
    CloudWatch: !m.embedded && !!r && localThread(r) && !r.design,
    Terminal: canOpenTerminal(m),
    Files: workspace && !r.missing,
    Diff: !!r && !r.cloud && !r.missing && !r.folder,
    "Pull requests":
      !!p?.githubRepo && !p.folder && !r?.missing && !r?.remote && !r?.cloud,
    "Linked items": !!r && localThread(r),
    "Side chat": ask,
    Subagents: ask && !r.design,
    Factory: !!(r?.factory ?? p?.factory)?.path && !usesDirect(m),
  };
}

export function panelOf(m: Model): Panel {
  const enabled = availability(m);
  const saved = m.panels[panelKey(m)];

  const tabs: Surface[] = saved
    ? saved.tabs.filter((t) => enabled[t])
    : enabled.Factory
      ? ["Factory"]
      : [];

  const closed = saved?.closed?.filter(
    ({ tab }) => enabled[tab] && !tabs.includes(tab),
  );

  return {
    tabs,
    ...(closed?.length && { closed }),
    active:
      saved?.active && tabs.includes(saved.active)
        ? saved.active
        : (tabs.at(-1) ?? null),
    open: m.compact
      ? m.overlayOpen
      : (saved?.open ?? (enabled.Factory && !m.embedded)),
    maximized: saved?.maximized ?? false,
    width: saved?.width ?? 0,
  };
}

export function visibleIssue(m: Model) {
  if (!m.issue.open || m.section !== "Activity") return;
  const r = selected(m);

  if (!r || r.cloud || r.remote) return;
  const items = r.issueLinks?.items;

  return items?.find((i) => i.url === m.issue.url) ?? items?.[0];
}

export function currentSurface(m: Model) {
  if (visibleIssue(m)) return null;
  const panel = panelOf(m);

  return m.section === "Activity" && panel.open ? panel.active : null;
}

export function activate(panel: Panel, tab: Surface): Panel {
  return {
    ...panel,
    ...(panel.closed && {
      closed: panel.closed.filter((entry) => entry.tab !== tab),
    }),
    open: true,
    active: tab,
    tabs: panel.tabs.includes(tab) ? panel.tabs : [...panel.tabs, tab],
  };
}

// Docking a terminal elsewhere removes its tab without recording a close.
export function closeTab(panel: Panel, tab: Surface): Panel {
  const index = panel.tabs.indexOf(tab);

  if (index < 0) return panel;

  return {
    ...removeTab(panel, tab),
    closed: [{ tab, index }, ...(panel.closed ?? [])],
  };
}

export function canReopenTab(m: Model) {
  return !!m.panels[panelKey(m)]?.closed?.length && !!panelOf(m).closed?.length;
}

export function reopenTab(m: Model): Model {
  const panel = panelOf(m);
  const last = panel.closed?.[0];

  if (!last) return m;
  const tabs = [...panel.tabs];
  tabs.splice(last.index, 0, last.tab);

  return changePanel(m, { ...activate(panel, last.tab), tabs });
}

export function removeTab(panel: Panel, tab: Surface): Panel {
  const index = panel.tabs.indexOf(tab);
  const tabs = panel.tabs.filter((t) => t !== tab);

  return {
    ...panel,
    tabs,
    active:
      panel.active === tab
        ? (tabs[index] ?? tabs.at(-1) ?? null)
        : panel.active,
  };
}

export function reorder(panel: Panel, tab: Surface, to: Surface): Panel {
  if (!panel.tabs.includes(tab) || !panel.tabs.includes(to)) return panel;
  const tabs = panel.tabs.filter((t) => t !== tab);
  tabs.splice(panel.tabs.indexOf(to), 0, tab);

  return { ...panel, tabs };
}

// Reconnect views on selection. Closing a view never kills its underlying process.
export function syncSurface(m: Model): Model {
  const active = currentSurface(m);
  const dock = active === "Terminal";
  const browser = active === "Browser";

  return {
    ...m,
    shell: dock || (!m.shellRight && m.shell),
    shellRight: dock,
    shellLarge: dock || m.shellRight ? false : m.shellLarge,
    preview:
      browser === m.preview.open
        ? m.preview
        : {
            ...m.preview,
            open: browser,
            loading: false,
            large: false,
            recording: false,
            picking: false,
          },
  };
}

export function changePanel(m: Model, panel: Panel): Model {
  const key = panelKey(m);
  const previous = m.panels[key];

  const next = m.compact
    ? {
        ...panel,
        open: previous?.open ?? (availability(m).Factory && !m.embedded),
      }
    : panel;

  const panels = { ...m.panels, [key]: next };

  return syncSurface({
    ...m,
    panels,
    issue: closedIssue,
    overlayOpen: m.compact && panel.open,
    section: "Activity",
    reviewSelection: null,
  });
}

export function openSurface(m: Model, tab: Surface): Model {
  if (!availability(m)[tab]) return m;

  return changePanel(m, activate(panelOf(m), tab));
}

export function togglePanel(m: Model): Model {
  const panel = panelOf(m);

  return changePanel(m, {
    ...panel,
    open: m.section !== "Activity" || !!visibleIssue(m) || !panel.open,
  });
}

export function toggleSurface(m: Model, tab: Surface): Model {
  return currentSurface(m) === tab ? togglePanel(m) : openSurface(m, tab);
}

export function toDrawer(m: Model): Model {
  const panel = removeTab(panelOf(m), "Terminal");
  const next = changePanel(m, { ...panel, open: !!panel.active });

  return { ...next, shell: true, shellRight: false, shellLarge: false };
}

export function dockedIssue(m: Model) {
  return m.issue.pinned && !m.compact && m.viewport - sidebarWidth(m) >= 820;
}

export function coversChat(m: Model, panel: Panel) {
  return (
    panel.open &&
    (m.narrow ||
      panel.maximized ||
      (panel.active === "Browser" && m.preview.large))
  );
}

// Selection alone does not mean the user can see a new result.
export function conversationVisible(m: Model) {
  if (m.modal || m.mobileSidebar || (m.shell && m.shellLarge)) return false;

  if (besideFiles(m)) return true;

  if (m.section !== "Activity") return false;

  if (visibleIssue(m)) return dockedIssue(m);

  return !coversChat(m, panelOf(m));
}
