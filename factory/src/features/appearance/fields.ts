import type { Html } from "@effect/ui/html";
import type { Theme } from "./state.ts";
import { inputStyle } from "../../components/controls.ts";
import { Icon } from "../../components/Icon.ts";
import { exportTheme } from "./exchange.ts";

export function selector<M, T extends string>(
  h: Html.H<M>,
  title: string,
  value: T,
  values: readonly T[],
  select: (key: T) => M,
  caption: (value: T) => string = (value) => value,
) {
  return h.label.class("theme-field").children(
    title,
    h.select
      .class(inputStyle)
      .attr("aria-label", title)
      .value(value)
      .on("change", (e) => select(values.find((v) => v === e.value) ?? value))
      .children(
        values.map((v) =>
          h.option
            .attr("value", v)
            .selected(v === value)
            .children(caption(v)),
        ),
      ),
  );
}

export function download<M>(h: Html.H<M>, t: Theme) {
  return h.a
    .class("icon-only")
    .attrs({
      download:
        (t.name.replace(/[^a-z0-9_-]+/gi, "-") || "palette") +
        "-" +
        t.appearance +
        ".json",
      href:
        "data:application/json;charset=utf-8," +
        encodeURIComponent(exportTheme(t)),
      title: "Export JSON",
      "aria-label": "Export " + t.name + " " + t.appearance,
    })
    .children(Icon(h, "Download", 14));
}
