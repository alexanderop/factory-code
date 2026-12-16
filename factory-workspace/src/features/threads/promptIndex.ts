import { Component, Mount } from "@effect/ui";
import { Effect } from "effect";
import type { Run } from "../../../shared/contracts.ts";
import type { H } from "../../app/ui.ts";
import { Icon } from "../../components/controls.ts";

const navigate = Mount.make("NavigatePrompts", {}, (menu: HTMLElement) =>
  Effect.gen(function* () {
    const controller = new AbortController();
    const { signal } = controller;

    yield* Effect.addFinalizer(() => Effect.sync(() => controller.abort()));

    // Embedded workspaces cannot autofocus across origins.
    menu.addEventListener(
      "toggle",
      () => {
        if (menu.matches(":popover-open"))
          menu.querySelector("button")?.focus();
      },
      { signal },
    );

    menu.addEventListener(
      "click",
      (event) => {
        if (!(event.target instanceof Element)) return;
        const index = event.target.closest("button")?.dataset.prompt;

        if (!index) return;

        const prompt = menu
          .closest("main")
          ?.querySelector<HTMLElement>(
            `.feed .request[data-prompt="${index}"]`,
          );

        menu.hidePopover();
        prompt?.focus({ preventScroll: true });
        prompt?.scrollIntoView({ block: "start" });
      },
      { signal },
    );

    menu.addEventListener(
      "keydown",
      (event) => {
        if (
          event.isComposing ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey
        )
          return;
        const row = event.target;

        if (!(row instanceof HTMLButtonElement)) return;
        const first = menu.querySelector("button");
        const last = menu.querySelector("button:last-child");
        let target: Element | null;

        switch (event.key) {
          case "ArrowUp":
            target = row.previousElementSibling ?? last;
            break;
          case "ArrowDown":
            target = row.nextElementSibling ?? first;
            break;
          case "Home":
            target = first;
            break;
          case "End":
            target = last;
            break;
          default:
            return;
        }

        event.preventDefault();

        if (target instanceof HTMLElement) target.focus();
      },
      { signal },
    );

    return Component.noop;
  }),
);

const preview = (text: string) =>
  text.slice(0, 180).replace(/\s+/g, " ").trim();

export function promptIndex(h: H, run: Run) {
  const turns: { index: number; prompt: string; reply: string }[] = [];

  for (let i = run.sideChat?.start ?? 0; i < run.entries.length; i++) {
    const e = run.entries[i];

    if (e.kind === "request" || e.kind === "steer")
      turns.push({
        index: i,
        prompt: preview(e.text) || e.attachments?.[0]?.name || "Attachment",
        reply: "",
      });
    else if (e.kind === "result" && turns.length)
      turns[turns.length - 1].reply = preview(e.text);
  }

  if (turns.length < 2) return false;

  return [
    h.button
      .class("icon-only prompt-index-trigger")
      .attrs({
        type: "button",
        title: "Jump to prompt",
        "aria-label": "Jump to prompt",
        popovertarget: "prompt-index",
      })
      .children(Icon(h, "ListOrdered")),
    h.div
      .class("prompt-index scroll")
      .attrs({
        id: "prompt-index",
        popover: "auto",
        role: "navigation",
        "aria-label": "Prompts in this thread",
      })
      .onMount(navigate({}))
      .children(
        h.strong("Jump to prompt"),
        h.div.children(
          turns.map(({ index, prompt, reply }, i) =>
            h.button
              .key(String(index))
              .attrs({ type: "button", "data-prompt": String(index) })
              .children(
                h.span.class("truncate").children(i + 1 + ". " + prompt),
                reply && h.small.class("truncate").children("↳ " + reply),
              ),
          ),
        ),
      ),
  ];
}
