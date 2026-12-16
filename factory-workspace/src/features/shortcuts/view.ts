import { Icon } from "../../components/controls.ts";
import { Msg, type Model } from "../../app/model.ts";
import { type H } from "../../app/ui.ts";
import {
  pickerInput,
  pickerFrame,
  pickerFooter,
  reveal,
} from "../../app/picker.ts";
import { ProjectMark } from "../../components/ThreadItem.ts";
import { excerptView } from "../threads/excerptView.ts";
import { formatKey } from "./shortcuts.ts";
import { paletteGroups, type PaletteItem } from "./palette.ts";

function commandRow(
  h: H,
  m: Model,
  item: PaletteItem,
  index: number,
  active: number,
) {
  const selected = index === active;
  const keys = item.shortcut?.split("+") ?? [];

  return h.button
    .key("command-" + index)
    .class("command-item", "palette-item", selected && "highlighted")
    .attrs({
      id: "command-" + index,
      "aria-label": item.label,
      tabindex: "-1",
      type: "button",
    })
    .attr("aria-current", selected ? "true" : undefined)
    .attr(
      "aria-description",
      item.excerpt
        ? [
            item.project,
            item.excerpt.source,
            item.excerpt.before + item.excerpt.query + item.excerpt.after,
          ].join(" · ")
        : item.project || item.detail,
    )
    .attr("title", item.detail || item.label)
    .on("pointermove", () =>
      selected ? undefined : Msg.FocusPicker({ index }),
    )
    .on("mousedown", () => Msg.FocusPicker({ index }), { preventDefault: true })
    .on("click", item.message)
    .children(
      Icon(h, item.icon, 16),
      h.span
        .class("palette-name truncate")
        .children(
          item.emphasis
            ? item.label.slice(0, -item.emphasis.length)
            : item.label,
          item.emphasis && h.strong(item.emphasis),
          item.excerpt && excerptView(h, item.excerpt),
        ),
      item.project
        ? h.span
            .class("palette-project truncate")
            .children(
              ProjectMark(h, item.project, item.profile, item.image),
              h.span.class("truncate").children(item.project),
            )
        : item.detail &&
            h.small.class("truncate picker-path").children(h.span(item.detail)),
      keys.length > 0 &&
        h.span
          .class("palette-keys")
          .children(keys.map((key) => h.kbd(formatKey(m.mac, key)))),
      item.submenu && Icon(h, "ChevronRight", 14),
      selected &&
        h.span.key(m.query).class("palette-marker").onMount(reveal({})),
    );
}

export function palette(h: H, m: Model) {
  const groups = paletteGroups(m);
  const items = groups.flatMap((group) => group.items);

  const active = items.length
    ? Math.max(0, Math.min(m.pickerIndex, items.length - 1))
    : -1;

  let index = 0;

  return pickerFrame(h, "palette").children(
    h.div.class("picker-search line").children(
      Icon(h, "Search", 17),
      pickerInput(h, m, {
        id: "command",
        label: "Search commands and threads",
        placeholder: m.narrow
          ? "Search commands and threads…"
          : "Search commands, projects, and threads...",
        count: items.length,
        active,
        select: (index) => items[index].message,
      }),
    ),
    h.div
      .class("palette-results scroll")
      .attr("id", "command-results")
      .children(
        groups.map((group) =>
          h.div
            .key(group.label)
            .class("palette-group")
            .attrs({ role: "group", "aria-label": group.label })
            .children(
              h.div.class("picker-caption").children(group.label),
              group.items.map((item) =>
                commandRow(h, m, item, index++, active),
              ),
            ),
        ),
        !items.length &&
          h.div
            .class("palette-empty")
            .attr("role", "status")
            .children("No results found."),
      ),
    pickerFooter(h),
  );
}
