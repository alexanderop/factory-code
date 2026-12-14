import { Component, Mount } from "@effect/ui";
import type { Html } from "@effect/ui/html";
import { Effect } from "effect";
import { Icon, inputStyle } from "../../components/controls.ts";
import type { Table } from "./protocol.ts";
import { Events } from "./state.ts";

const label = ({ name, count }: Table) =>
  name + " (" + count + (count === 1 ? " row)" : " rows)");

const menu = Mount.make("TableOptions", {}, (node: HTMLElement) =>
  Effect.gen(function* () {
    const abort = yield* Effect.acquireRelease(
      Effect.sync(() => new AbortController()),
      (c) => Effect.sync(() => c.abort()),
    );

    const { signal } = abort;
    const parent = node.parentElement!;
    const trigger = parent.querySelector<HTMLButtonElement>(".db-trigger")!;

    const options = Array.from(
      node.querySelectorAll<HTMLButtonElement>("[role=option]"),
    );

    options
      .find((el) => el.getAttribute("aria-selected") === "true")
      ?.focus({ preventScroll: true });
    node
      .querySelector("[aria-selected=true]")
      ?.scrollIntoView({ block: "nearest" });

    function close() {
      if (trigger.getAttribute("aria-expanded") === "true") trigger.click();
    }

    let typed = "";
    let timestamp = 0;
    node.addEventListener(
      "keydown",
      (event) => {
        const i = options.findIndex((option) => option === event.target);

        if (event.key === "Escape" || event.key === "Tab") {
          if (event.key === "Escape") event.preventDefault();
          trigger.focus({ preventScroll: true });
          close();

          return;
        }

        const next = new Map([
          ["Home", 0],
          ["End", options.length - 1],
          ["ArrowDown", i + 1],
          ["ArrowUp", i - 1],
        ]).get(event.key);

        if (next !== undefined) {
          event.preventDefault();
          options[(next + options.length) % options.length]?.focus();
        } else if (
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey &&
          event.key.length === 1 &&
          event.key !== " "
        ) {
          event.preventDefault();
          typed =
            (event.timeStamp - timestamp < 700 ? typed : "") +
            event.key.toLowerCase();
          timestamp = event.timeStamp;
          options
            .find((option) =>
              option.textContent?.toLowerCase().startsWith(typed),
            )
            ?.focus();
        }
      },
      { signal },
    );

    function outside(e: Event) {
      if (e.target instanceof Node && !parent.contains(e.target)) close();
    }

    document.addEventListener("pointerdown", outside, {
      signal,
      capture: true,
    });
    document.addEventListener("focusin", outside, { signal });

    return Component.noop;
  }),
);

export function picker(
  h: Html.H<Events>,
  tables: readonly Table[],
  index: number,
  open: boolean,
) {
  return h.div
    .key("table-picker")
    .class("db-picker")
    .children(
      h.button
        .class(inputStyle, "db-trigger")
        .attrs({
          type: "button",
          "aria-label": "Table",
          "aria-haspopup": "listbox",
          "aria-expanded": String(open),
          title: label(tables[index]),
        })
        .on("click", Events.Picker({ open: !open }))
        .on("keydown", (e) =>
          e.key === "ArrowDown" || e.key === "ArrowUp"
            ? Events.Picker({ open: true })
            : undefined,
        )
        .children(
          h.span.class("truncate").children(label(tables[index])),
          Icon(h, "ChevronDown", 14),
        ),
      open &&
        h.div
          .class("db-options scroll")
          .attrs({ role: "listbox", "aria-label": "Database tables" })
          .onMount(menu({}))
          .children(
            tables.map((item, i) =>
              h.button
                .key(item.name)
                .attrs({
                  role: "option",
                  "aria-selected": String(index === i),
                  tabindex: "-1",
                  type: "button",
                  title: item.name,
                })
                .on("click", Events.Table({ table: i }))
                .children(
                  h.span.class("truncate").children(label(item)),
                  index === i && Icon(h, "Check", 14),
                ),
            ),
          ),
    );
}
