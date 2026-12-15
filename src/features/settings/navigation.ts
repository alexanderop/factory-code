import { scratchId } from "../../../shared/contracts.ts";
import { Msg, projectOf, set, type Model } from "../../app/model.ts";
import { type H } from "../../app/ui.ts";
import { Icon, type IconName } from "../../components/controls.ts";

const groups = [
  [
    "Preferences",
    [
      ["Settings", "Settings2", "general storage connection"],
      ["Appearance", "Sun", "theme color font motion"],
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
      ["Environments", "Server", "local remote"],
      ["Connected workspaces", "Globe", "access offline queue diagnostics"],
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

const title = (modal: string) => (modal === "Settings" ? "General" : modal);

export const providerDetail = (modal: string) =>
  modal === "Models" || modal === "Accounts and tools";

export const isSettingsPage = (modal: string) =>
  providerDetail(modal) ||
  groups.some(([, items]) => items.some(([id]) => id === modal));

export function settingsNav(h: H, m: Model) {
  const p = projectOf(m);
  const query = m.query.trim().toLowerCase();

  const sections = groups.flatMap(([group, items]) => {
    const links = items.filter(([id, , terms]) =>
      (title(id) + " " + terms).toLowerCase().includes(query),
    );

    return links.length ? [{ group, links }] : [];
  });

  const open = (id: string) =>
    id === "Projects"
      ? Msg.ManageProject({
          id:
            p.id === scratchId
              ? ((
                  m.data.projects.find((item) => !item.profile?.archived) ??
                  m.data.projects[0]
                )?.id ?? "")
              : p.id,
          page: "Projects",
        })
      : set("modal", id);

  const first = sections[0]?.links[0];

  return h.nav
    .class("settings-nav scroll")
    .attr("aria-label", "Settings sections")
    .children(
      h.form
        .key(m.modal)
        .class("settings-search")
        .on("submit", first ? open(first[0]) : set("query", m.query), {
          preventDefault: true,
        })
        .children(
          h.label
            .attr("for", "settings-search")
            .children(Icon(h, "Search", 16)),
          h.input
            .attrs({
              type: "text",
              placeholder: "Search",
              id: "settings-search",
              "aria-label": "Search settings",
            })
            .value(m.query)
            .on("input", (e) => set("query", e.value)),
          !!m.query &&
            h.button
              .attrs({ type: "button", "aria-label": "Clear settings search" })
              .on("click", set("query", ""))
              .children(Icon(h, "X", 14)),
        ),
      !first && h.small("No settings found"),
      sections.map(({ group, links }) =>
        h.div
          .key(group)
          .attrs({ role: "group", "aria-label": group })
          .children(
            h.h4(group),
            links.map(([id, icon]) =>
              h.button
                .key(id)
                .attrs({
                  type: "button",
                  title: title(id),
                  "aria-label": title(id),
                })
                .attr(
                  "aria-current",
                  m.modal === id
                    ? "page"
                    : id === "Providers" && providerDetail(m.modal)
                      ? "location"
                      : undefined,
                )
                .class("settings-link")
                .on("click", m.modal === id ? set("query", "") : open(id))
                .children(Icon(h, icon, 16), h.span(title(id))),
            ),
          ),
      ),
    );
}
