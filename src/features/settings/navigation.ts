import { Component, Mount } from "@effect/ui";
import { Effect, Schema } from "effect";
import { Msg, set, type Model } from "../../app/model.ts";
import { movePicker, reveal } from "../../app/picker.ts";
import { focus, type H } from "../../app/ui.ts";
import { Icon } from "../../components/controls.ts";
import {
  groups,
  openSection,
  providerDetail,
  searchSettings,
  sectionTitle,
} from "./search.ts";

export { isSettingsPage, providerDetail } from "./search.ts";

const findSettings = Mount.make("FindSettings", {}, (nav: HTMLElement) =>
  Effect.gen(function* () {
    const doc = nav.ownerDocument;

    function find(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.shiftKey
      )
        return;
      const modifier = event.ctrlKey || event.metaKey;

      if (modifier ? event.key.toLowerCase() !== "f" : event.key !== "/")
        return;
      const dialog = nav.closest(".settings-dialog");

      if (!dialog || dialog.querySelector('[data-recording="true"]')) return;

      if (modifier && dialog.querySelector(".key-search")) return;

      if (
        !modifier &&
        event.target instanceof HTMLElement &&
        event.target.closest("input,textarea,select,[contenteditable=true]")
      )
        return;

      event.preventDefault();
      const input = nav.querySelector("input");
      input?.focus();
      input?.select();
    }

    doc.addEventListener("keydown", find);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => doc.removeEventListener("keydown", find)),
    );

    return Component.noop;
  }),
);

const showSetting = Mount.make(
  "ShowSetting",
  { args: { target: Schema.String } },
  (node: HTMLElement, { target }) =>
    Effect.sync(() => {
      // Let the page finish mounting its controls and any initial focus first.
      requestAnimationFrame(() => {
        const body = node
          .closest(".settings-layout")
          ?.querySelector(".dialog-body");

        const control = Array.from(
          body?.querySelectorAll<HTMLElement>("[aria-label]") ?? [],
        ).find((el) => el.getAttribute("aria-label") === target);

        if (!control) return;
        const details = control.closest("details");

        if (details) details.open = true;
        control.focus({ preventScroll: true });
        control.scrollIntoView({ block: "center" });
      });

      return Component.noop;
    }),
);

export function settingsNav(h: H, m: Model) {
  const searching = !!m.query.trim();
  const results = searchSettings(m, m.query);
  const active = Math.min(Math.max(m.pickerIndex, 0), results.length - 1);
  const clear = set("query", "");

  const input = h.input
    .attrs({
      type: "text",
      placeholder: "Search settings",
      id: "settings-search",
      "aria-label": "Search settings",
      autocomplete: "off",
      spellcheck: "false",
    })
    .attr("aria-controls", searching ? "settings-results" : undefined)
    .attr(
      "aria-activedescendant",
      active >= 0 ? "settings-match-" + active : undefined,
    )
    .value(m.query)
    .on("input", (e) => set("query", e.value))
    .on(
      "keydown",
      (e) => {
        if (e.composing || e.ctrl || e.meta || e.alt || e.shift) return;

        if (e.key === "Escape" && m.query) return clear;

        if (active < 0) return;

        if (e.key === "Enter") return results[active].message;

        if (e.key === "ArrowUp" || e.key === "ArrowDown")
          return Msg.FocusPicker({
            index: movePicker(active, results.length, e.key === "ArrowUp"),
          });
      },
      { preventDefault: true },
    );

  return h.nav
    .class("settings-nav scroll")
    .attr("aria-label", "Settings sections")
    .onMount(findSettings({}))
    .children(
      h.div
        .key(m.modal)
        .class("settings-search")
        .children(
          h.label
            .attr("for", "settings-search")
            .children(Icon(h, "Search", 16)),
          m.modal === "Settings" && !m.narrow
            ? input.onMount(focus({}))
            : input,
          !!m.query &&
            h.button
              .attrs({ type: "button", "aria-label": "Clear settings search" })
              .on("mousedown", () => clear, { preventDefault: true })
              .on("click", clear)
              .children(Icon(h, "X", 14)),
        ),
      !!m.settingTarget &&
        h.span
          .key(m.settingTarget)
          .attr("hidden", "")
          .onMount(showSetting({ target: m.settingTarget })),
      searching
        ? h.div
            .attrs({
              id: "settings-results",
              role: "listbox",
              "aria-label": "Matching settings",
            })
            .children(
              !results.length &&
                h.small.attr("role", "status").children("No settings found"),
              results.map(({ label, detail, icon, message }, index) => {
                const item = h.button
                  .key(detail + "/" + label)
                  .class("settings-link settings-match")
                  .attrs({
                    type: "button",
                    role: "option",
                    id: "settings-match-" + index,
                    "aria-selected": String(active === index),
                    tabindex: "-1",
                  })
                  .on("click", message)
                  .children(
                    Icon(h, icon, 16),
                    h.span(label, detail && h.small(detail)),
                  );

                return index === active ? item.onMount(reveal({})) : item;
              }),
            )
        : groups.map(([group, links]) =>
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
                      title: sectionTitle(id),
                      "aria-label": sectionTitle(id),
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
                    .on("click", openSection(m, id))
                    .children(Icon(h, icon, 16), h.span(sectionTitle(id))),
                ),
              ),
          ),
    );
}
