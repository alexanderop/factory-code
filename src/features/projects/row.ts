import { scratchId } from "../../../shared/contracts.ts";
import { Msg, type Model } from "../../app/model.ts";
import { reveal } from "../../app/picker.ts";
import type { H } from "../../app/ui.ts";
import { ProjectMark } from "../../components/ThreadItem.ts";
import { Icon, type IconName } from "../../components/controls.ts";
import { formatKey } from "../shortcuts/shortcuts.ts";

export interface Row {
  label: string;
  detail: string;
  action: Msg;
  icon?: IconName;
  id?: string;
  current?: boolean;
  folder?: boolean;
  shortcut?: string;
}

function projectKey(mac: boolean, shortcut: string) {
  if (!mac) return formatKey(false, shortcut);

  return formatKey(true, shortcut.replace("mod+alt+", "alt+mod+")).replaceAll(
    " ",
    "",
  );
}

function projectMark(h: H, name: string) {
  return /^factory[- ]code$/i.test(name)
    ? h.img.attrs({ src: "/mark.svg", alt: "", width: "16", height: "16" })
    : ProjectMark(h, name);
}

export function pickerRow(
  h: H,
  m: Model,
  row: Row,
  index: number,
  selected: boolean,
  projects: boolean,
) {
  const id = row.id !== scratchId ? row.id : undefined;

  const profile = m.data.projects.find((p) => p.id === id)?.profile;
  const prefix = id ? (row.current ? "Current · Local · " : "Local · ") : "";

  const description = prefix + row.detail;
  const key = row.id ?? row.label + "-" + row.detail;

  const item = h.button
    .key(key)
    .class(
      "picker-row",
      selected && "selected",
      projects && m.pickerIndex < 0 && !m.path && "initial",
    )
    .attr("tabindex", projects ? "-1" : undefined)
    .attr("id", "project-option-" + index)
    .attr("aria-label", row.label)
    .attr("title", row.detail || row.label)
    .attr("aria-description", description || undefined)
    .attr("aria-current", selected ? "true" : undefined)
    .on("pointermove", () =>
      projects && (!selected || m.pickerIndex < 0)
        ? Msg.FocusPicker({ index })
        : undefined,
    )
    .on("mousedown", () => Msg.FocusPicker({ index }), {
      preventDefault: true,
    })
    .on("click", row.action)
    .children(
      row.icon
        ? Icon(h, row.icon, projects ? 16 : 17)
        : profile?.icon || profile?.color
          ? ProjectMark(h, row.label, profile)
          : projectMark(h, row.label),
      h.span
        .class("picker-text")
        .children(
          h.span.class("truncate").children(row.label),
          row.detail &&
            h.small
              .class("picker-detail")
              .children(
                prefix && h.span(prefix),
                h.span
                  .class("truncate", (row.folder || id) && "picker-path")
                  .children(h.span(row.detail)),
              ),
        ),
      row.shortcut && h.kbd(projectKey(m.mac, row.shortcut)),
      selected &&
        h.span
          .key("highlight-" + index)
          .class(projects && "palette-marker")
          .onMount(reveal({}))
          .children(!projects && Icon(h, "ChevronRight", 14)),
    );

  if (!id) return item;
  const pinned = !!m.layout.pinnedProjects?.includes(id);
  const label = (pinned ? "Unpin " : "Pin ") + row.label;

  return h.div
    .key("project-" + id)
    .class("project-option", !m.mac && "ctrl-keys")
    .attr("data-project-menu", id)
    .children(
      item,
      h.button
        .class("project-more")
        .attrs({
          type: "button",
          "aria-label": "Project menu for " + row.label,
          title: "Project menu",
        })
        .on("click", Msg.ManageProject({ id, page: "Project menu" }))
        .children(Icon(h, "MoreHorizontal", 16)),
      h.button
        .class("project-pin")
        .attrs({
          type: "button",
          "aria-label": label,
          title: label,
          "aria-pressed": String(pinned),
        })
        .on("mousedown", Msg.FocusPicker({ index }), { preventDefault: true })
        .on("click", Msg.PinProject({ id }))
        .children(Icon(h, "Pin", 14)),
    );
}
