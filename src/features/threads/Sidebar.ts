import { Button, Icon } from "../../components/controls.ts";
import { ThreadList } from "./ThreadList.ts";
import { Msg, set, projectOf, type Model } from "../../app/model.ts";
import { visibleRuns, formatKey } from "../shortcuts/shortcuts.ts";
import type { H } from "../../app/ui.ts";

export function Sidebar(h: H, m: Model) {
  const p = projectOf(m);
  const runs = visibleRuns(m);
  const waiting = m.data.runs.filter((r) => r.status === "waiting").length;
  const filter = m.data.projects.find((p) => p.id === m.projectFilter);
  const filtered = m.filter !== "Threads" || !!filter;

  return h.aside
    .class("sidebar")
    .attr("inert", m.modal ? "" : undefined)
    .children(
      h.div.class("brand").children(
        Button(h, {
          label: "Hide sidebar",
          onClick: Msg.Toggle({ key: "side" }),
          icon: "PanelLeft",
          variant: "icon",
        }),
        h.img.attrs({ src: "/mark.svg", alt: "" }),
        h.span(h.strong("Factory"), " Code"),
      ),
      h.div.class("tools").children(
        Button(h, {
          label: "Search",
          onClick: set("modal", "Search"),
          icon: "Search",
          variant: "plain",
          className: "rail-search",
        }),
        h.button
          .class("key-hint")
          .attrs({ "aria-label": "Command palette", title: "Command palette" })
          .on("click", Msg.Shortcut({ command: "palette" }))
          .children(h.kbd(formatKey(m.mac, m.keys.palette))),
        Button(h, {
          label: "Filter threads",
          onClick: set("modal", "Filter threads"),
          icon: "SlidersHorizontal",
          selected: filtered,
          variant: "icon",
        }),
        Button(h, {
          label: "Add project",
          onClick: set("modal", "Add project"),
          icon: "FolderPlus",
          variant: "icon",
        }),
        Button(h, {
          label: "New thread",
          onClick: Msg.New({ id: filter?.id ?? p.id }),
          icon: "SquarePen",
          variant: "icon",
        }),
      ),
      filtered &&
        h.div.class("filter-row apart").children(
          h.span
            .class("truncate")
            .children(
              [filter?.name, m.filter !== "Threads" ? m.filter : ""]
                .filter(Boolean)
                .join(" · "),
            ),
          Button(h, {
            label: "Clear filters",
            onClick: Msg.Filter({ project: "", filter: "Threads" }),
            icon: "X",
            variant: "icon",
          }),
        ),
      h.div.class("groups scroll").children(
        ThreadList(h, m, runs, "sidebar"),
        !runs.length &&
          h.div.class("empty-rail").children(
            h.small(filtered ? "No matching threads" : "No threads yet"),
            Button(h, {
              label: "Start a thread",
              onClick: Msg.New({ id: filter?.id ?? p.id }),
              icon: "Plus",
              variant: "plain",
            }),
          ),
      ),
      h.div.class("side-bottom").children(
        h.button
          .class("archive-toggle")
          .on(
            "click",
            Msg.Filter({
              project: m.projectFilter,
              filter: m.filter === "Archived" ? "Threads" : "Archived",
            }),
          )
          .children(
            m.filter === "Archived" ? "Active threads" : "Archived",
            h.span(
              String(
                m.data.runs.filter((r) =>
                  m.filter === "Archived" ? !r.archived : r.archived,
                ).length,
              ),
            ),
            Icon(h, "ChevronRight", 13),
          ),
        h.div.class("line").children(
          Button(h, {
            label: "Settings",
            onClick: set("modal", "Settings"),
            icon: "Settings2",
            variant: "icon",
          }),
          Button(h, {
            label: "Run history",
            onClick: set("modal", "Run history"),
            icon: "History",
            variant: "icon",
          }),
          h.button
            .class("plain inbox", m.filter === "Inbox" && "highlight")
            .attr("aria-label", "Inbox")
            .attr("title", "Waiting for approval")
            .on(
              "click",
              Msg.Filter({
                project: "",
                filter: m.filter === "Inbox" ? "Threads" : "Inbox",
              }),
            )
            .children(Icon(h, "Inbox", 15), waiting > 0 && String(waiting)),
          h.span
            .class("connection line")
            .children(
              h.i.class("tiny-dot", m.online && "online"),
              m.online ? "Local" : "Offline",
            ),
        ),
      ),
    );
}
