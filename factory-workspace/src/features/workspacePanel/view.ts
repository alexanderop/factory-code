import { formatKey } from "../shortcuts/shortcuts.ts";
import { Task } from "../../../shared/tasks.ts";
import { DesignPanel } from "../design/view.ts";
import { CloudWatch } from "../aws/view.ts";
import { Component, Mount } from "@effect/ui";
import { Effect, Stream } from "effect";
import { Msg, projectOf, selected, set, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon, type IconName } from "../../components/controls.ts";
import { browserPanel } from "../browser/view.ts";
import { fileBrowser } from "../files/view.ts";
import { Changes } from "../git/view.ts";
import { linkedItems } from "../pulls/linked.ts";
import { openPulls, pullPanel } from "../pulls/view.ts";
import { panelChat } from "../sideChats/update.ts";
import { sideList, sidePanel } from "../sideChats/view.ts";
import { pipeline } from "../studio/blueprint.ts";
import { terminalPanel } from "../terminal/view.ts";
import { delegationPanel } from "../threads/delegation.ts";
import type { diffFiles } from "../threads/diff.ts";
import { sidebarWidth } from "../threads/width.ts";
import { Surface, type Panel } from "./schema.ts";
import { availability } from "./state.ts";
import "./panel.css";

const revealTab = Mount.make("RevealWorkspaceTab", {}, (node: HTMLElement) =>
  Effect.sync(() => {
    node
      .closest(".surface-tab")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });

    return Component.noop;
  }),
);

const definitions: Record<
  Surface,
  { icon: IconName; key: string; reason: string }
> = {
  Design: { icon: "Palette", key: "G", reason: "Choose a local project" },
  Browser: {
    icon: "Globe",
    key: "B",
    reason: "Open a thread with browser access",
  },
  Terminal: {
    icon: "Terminal",
    key: "T",
    reason: "Open a thread with terminal access",
  },
  Files: {
    icon: "Files",
    key: "F",
    reason: "Open a thread with workspace access",
  },
  Diff: { icon: "FileDiff", key: "D", reason: "Open a Git thread" },
  "Pull requests": {
    icon: "GitPullRequest",
    key: "P",
    reason: "Choose a local GitHub project",
  },
  "Linked items": { icon: "Link2", key: "L", reason: "Open a local thread" },
  "Side chat": {
    icon: "MessageSquare",
    key: "S",
    reason: "Open an active agent thread",
  },
  CloudWatch: {
    icon: "Cloud",
    key: "C",
    reason: "Open an active local thread",
  },
  Subagents: {
    icon: "Users",
    key: "A",
    reason: "Open a writable agent thread",
  },
  Factory: { icon: "Workflow", key: "W", reason: "Choose a factory workflow" },
};

function launcher(h: H, m: Model, panel: Panel, menu: boolean) {
  const available = availability(m);
  const last = panel.closed?.[0];
  const shortcut = formatKey(m.mac, m.keys.reopenTab);

  return h.div
    .class(menu ? "surface-menu" : "surface-launcher")
    .attr("popover", menu ? "auto" : undefined)
    .attr("id", menu ? "surface-menu" : undefined)
    .attr("aria-label", "Open a surface")
    .children(
      !menu && h.h3("Open a surface"),
      last &&
        h.button
          .key("reopen")
          .class("surface-choice reopen-surface")
          .attrs({
            type: "button",
            "aria-label": "Reopen " + last.tab + " tab",
          })
          .disabled(m.busy)
          .on("click", Msg.Shortcut({ command: "reopenTab" }))
          .children(
            Icon(h, "RotateCcw", 17),
            h.span("Reopen " + last.tab),
            shortcut && h.kbd(shortcut),
          ),
      Surface.literals
        .filter((tab) => tab !== "CloudWatch" || !m.embedded)
        .map((tab) => {
          const { icon, key, reason } = definitions[tab];

          return h.button
            .key(tab)
            .class("surface-choice")
            .attrs({
              type: "button",
              "aria-label": tab,
              "data-surface-key": key,
              title: available[tab] ? tab : reason,
            })
            .disabled(!available[tab])
            .on("click", Msg.OpenSurface({ tab, add: true }))
            .children(Icon(h, icon, 17), h.span(tab), h.kbd(key));
        }),
    );
}

const loadPulls = Mount.makeStream("PanelPulls", {}, () =>
  Stream.make(openPulls()),
);

function content(
  h: H,
  m: Model,
  tab: Surface,
  files: ReturnType<typeof diffFiles>,
) {
  const r = selected(m);
  const p = projectOf(m);
  const factory = r?.factory ?? p.factory;

  function padded(body: ReturnType<typeof linkedItems>) {
    return h.div.class("scroll surface-form").children(h.h3(tab), body);
  }

  switch (tab) {
    case "Factory":
      return (
        factory &&
        h.div.class("right-panel scroll").children(pipeline(h, m, factory, r))
      );
    case "Design":
      return DesignPanel(h, {
        key: p.id,
        props: {
          tasks: (m.data.tasks ?? [])
            .filter(Task.guards.Design)
            .filter((t) => t.project === p.id),
          target: m.taskTarget,
          visit: m.taskVisit,
          project: p.id,
          name: p.name,
          codex: m.data.providers.includes("codex"),
          claude: m.data.providers.includes("claude-code"),
        },
        onEmit: {
          Dismiss: ({ id }) => Msg.DismissTask({ id }),
        },
      });
    case "Browser":
      return browserPanel(h, m);
    case "Terminal":
      return (
        r &&
        h.aside
          .class("terminal-dock")
          .attr("aria-label", "Terminal tabs")
          .children(
            terminalPanel(h, m, r.remote?.name || r.branch || p.name, true),
          )
      );
    case "Files":
      return r && fileBrowser(h, m, r, true);
    case "Diff":
      return r && Changes(h, m, r, files);
    case "Pull requests":
      return !m.pulls.project && !m.pulls.loading
        ? h.div.onMount(loadPulls({})).children("Loading pull requests…")
        : pullPanel(h, m);
    case "Linked items":
      return padded(linkedItems(h, m, "panelLink"));
    case "CloudWatch":
      return (
        r &&
        CloudWatch(h, {
          key:
            r.id +
            (r.questions?.find((q) => q.items[0]?.cloudWatch)?.key ?? ""),
          props: { id: r.id },
          onEmit: {
            Revoked: () => Msg.AwsRevoked(),
            Quote: ({ text }) => Msg.AwsQuote({ id: r.id, text }),
          },
        })
      );
    case "Subagents":
      return r && padded(delegationPanel(h, m, r));
    case "Side chat": {
      const chat = panelChat(m);

      return r && (chat ? sidePanel(h, m, r, chat) : padded(sideList(h, m, r)));
    }
  }
}

export function workspacePanel(
  h: H,
  m: Model,
  panel: Panel,
  files: ReturnType<typeof diffFiles>,
) {
  const { active, tabs } = panel;

  const maximized =
    panel.maximized || (active === "Browser" && m.preview.large);

  const max = Math.min(
    10000,
    Math.max(320, m.viewport - sidebarWidth(m) - 400),
  );

  const width = Math.min(
    max,
    Math.max(
      320,
      panel.width ||
        Math.round(
          (m.viewport - sidebarWidth(m)) *
            (tabs.length === 1 && active === "Factory" ? 0.33 : 0.48),
        ),
    ),
  );

  const waiting = selected(m)?.status === "waiting";

  return h.section
    .key("workspace-" + m.thread)
    .class("surface-panel", maximized && "maximized")
    .attr("aria-label", "Right panel")
    .style({ "--panel-width": width + "px" })
    .children(
      !m.compact &&
        !maximized &&
        h.div.class("panel-edge").attrs({
          role: "separator",
          tabindex: "0",
          "aria-label": "Resize right panel",
          "aria-orientation": "vertical",
          "aria-valuemin": "320",
          "aria-valuemax": String(max),
          "aria-valuenow": String(width),
          title: "Drag to resize · Double-click or press Enter to reset",
        }),
      h.div.class("surface-bar").children(
        h.div
          .class("surface-strip")
          .attrs({ role: "tablist", "aria-label": "Workspace tabs" })
          .children(
            tabs.map((tab) =>
              h.div
                .key(tab)
                .class("surface-tab", active === tab && "current")
                .attrs({ "data-surface-tab": tab, draggable: "true" })
                .children(
                  h.button
                    .attrs({
                      type: "button",
                      role: "tab",
                      "aria-selected": String(active === tab),
                      "aria-controls": "surface-content",
                      "aria-label": tab,
                      "data-surface-tab": tab,
                      tabindex: active === tab ? "0" : "-1",
                      title: tab,
                    })
                    .on("click", Msg.OpenSurface({ tab }))
                    .children(
                      Icon(h, definitions[tab].icon, 15),
                      active === tab
                        ? h.span
                            .key("active")
                            .onMount(revealTab({}))
                            .children(tab)
                        : h.span(tab),
                      tab === "Design" &&
                        m.data.tasks?.some(
                          (t) =>
                            t.project === projectOf(m).id &&
                            Task.guards.Design(t) &&
                            t.status === "running",
                        ) &&
                        h.i.class("gate-badge task-design-dot").attrs({
                          title: "Design agent working",
                          "aria-label": "Design agent working",
                        }),
                      tab === "Factory" &&
                        waiting &&
                        h.i.class("gate-badge").attrs({
                          title: "Needs approval",
                          "aria-label": "Needs approval",
                        }),
                    ),
                  Button(h, {
                    label: "Close " + tab + " tab",
                    variant: "icon",
                    icon: "X",
                    onClick: Msg.CloseSurface({ tab }),
                  }),
                ),
            ),
          ),
        h.button
          .class("icon-only add-surface")
          .attrs({
            type: "button",
            title: "Add surface",
            "aria-label": "Add surface",
            popovertarget: "surface-menu",
          })
          .children(Icon(h, "Plus", 17)),
        launcher(h, m, panel, true),
        h.div.class("surface-actions").children(
          (active === "Files" ||
            active === "Diff" ||
            active === "Pull requests") &&
            Button(h, {
              label: "Open " + active + " in main view",
              variant: "icon",
              icon: "ArrowUpRight",
              onClick: set("section", active === "Diff" ? "Changes" : active),
            }),
          !m.compact &&
            Button(h, {
              label: maximized ? "Restore right panel" : "Maximize right panel",
              variant: "icon",
              icon: maximized ? "Minimize2" : "Maximize2",
              onClick: Msg.MaximizePanel(),
            }),
          Button(h, {
            label: "Hide right panel",
            shortcut: formatKey(m.mac, m.keys.panel),
            variant: "icon",
            icon: "PanelRight",
            onClick: Msg.Toggle({ key: "panel" }),
          }),
        ),
      ),
      h.div
        .key(active ?? "launcher")
        .class("surface-content", !active && "empty")
        .attrs({
          id: "surface-content",
          role: active ? "tabpanel" : "group",
          "aria-label": active ?? "Surface launcher",
        })
        .children(
          active ? content(h, m, active, files) : launcher(h, m, panel, false),
        ),
    );
}
