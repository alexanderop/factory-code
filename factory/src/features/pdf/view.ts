import { focus } from "../../app/ui.ts";
import { Mount } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Effect, Queue, Stream } from "effect";
import {
  Button,
  inputStyle,
  type IconName,
} from "../../components/controls.ts";
import {
  act,
  Args,
  Events,
  initial,
  Model,
  Props,
  type Status,
} from "./state.ts";

const mount = Mount.makeStream(
  "PDFReader",
  { args: Args },
  (node: HTMLElement, args, changes) =>
    Stream.callback<Events>(
      Effect.fnUntraced(function* (queue) {
        const publish = (status: Status) =>
          Queue.offerUnsafe(queue, Events.Changed({ status }));

        const runtime = yield* Effect.promise(() =>
          import("./runtime.ts").catch(() => null),
        );

        if (!runtime) {
          publish({
            ...initial.status,
            phase: "error",
            error: "Could not load the PDF reader.",
          });

          return;
        }

        const reader = yield* Effect.acquireRelease(
          Effect.sync(() => runtime.start(node, args, publish)),
          (reader) => Effect.sync(() => reader.destroy()),
        );

        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => reader.control(next.control)),
        ).pipe(Effect.forkScoped);
      }),
    ),
);

function results(s: Status) {
  if (s.progress < s.pages && !s.limited)
    return "Searching " + s.progress + "/" + s.pages;

  if (!s.count) return s.limited ? "Search incomplete" : "No matches";

  return s.current + " of " + s.count + (s.limited ? "+" : "");
}

export const Pdf = Html.component({
  name: "Pdf",
  props: Props,
  model: Model,
  message: Events,
}).make({
  init: () => initial,
  update: ($, msg) => {
    const { control, attempt } = $.model;
    const serial = control.serial + 1;

    return Events.match(msg, {
      Changed: ({ status }) => ({ ...$.model, status }),
      EditPage: ({ value }) => ({ ...$.model, pageDraft: value }),
      Search: ({ open }) => ({
        ...$.model,
        searching: open,
        control: open
          ? control
          : { ...control, kind: "dismiss" as const, query: "", serial },
      }),
      Retry: () => ({ ...initial, attempt: attempt + 1 }),
      Control: ({ kind, amount }) => ({
        ...$.model,
        pageDraft: kind === "jump" ? null : $.model.pageDraft,
        control: { ...control, kind, amount, serial },
      }),
      Find: ({ query }) => ({
        ...$.model,
        control: { ...control, kind: "find" as const, query, serial },
      }),
    });
  },
  view: (h, { status: s, pageDraft, control, attempt, searching }) => {
    const button = (
      label: string,
      icon: IconName,
      onClick: Events,
      disabled = false,
    ) => Button(h, { label, icon, onClick, variant: "icon", disabled });

    return h.section
      .key(String(attempt))
      .class("pdf-reader")
      .children(
        s.phase === "ready" &&
          h.div.class("pdf-bar").children(
            h.div.class("pdf-tools").children(
              button(
                "Previous page",
                "ChevronLeft",
                act("jump", s.page - 1),
                s.page === 1,
              ),
              h.input
                .class(inputStyle)
                .attrs({
                  type: "number",
                  min: "1",
                  max: String(s.pages),
                  "aria-label": "Page number",
                })
                .value(pageDraft ?? String(s.page))
                .on("input", (e) => Events.EditPage({ value: e.value }))
                .on("blur", () => Events.EditPage({ value: null }))
                .on("change", (e) => act("jump", Number(e.value))),
              h.small("/ " + s.pages),
              button(
                "Next page",
                "ChevronRight",
                act("jump", s.page + 1),
                s.page === s.pages,
              ),
            ),
            h.div.class("pdf-tools").children(
              button("Zoom out", "Minus", act("zoom", 0.8), s.percent <= 10),
              h.output.attr("aria-label", "Zoom").children(s.percent + "%"),
              button("Zoom in", "Plus", act("zoom", 1.25), s.percent >= 600),
              Button(h, {
                label: "Fit width",
                icon: "Maximize2",
                onClick: act("fit"),
                variant: "icon",
                selected: s.fit,
              }),
              button("Rotate clockwise", "RotateCw", act("rotate")),
              button("Reload PDF", "RefreshCw", Events.Retry()),
              !("upload" in h.props.source) &&
                button("Download PDF", "Download", act("download")),
            ),
            !searching
              ? Button(h, {
                  label: "Find in PDF",
                  variant: "icon",
                  className: "pdf-open-find",
                  icon: "Search",
                  onClick: Events.Search({ open: true }),
                })
              : h.div.class("pdf-tools pdf-find").children(
                  h.input
                    .class(inputStyle)
                    .attrs({
                      type: "search",
                      "aria-label": "Find in PDF",
                      "data-preview-find": "",
                      placeholder: "Find in PDF",
                      maxlength: "256",
                    })
                    .onMount(focus({}))
                    .value(control.query)
                    .on("input", (e) => Events.Find({ query: e.value }))
                    .on("keydown", (e) =>
                      e.key === "Enter"
                        ? act("match", e.shift ? -1 : 1)
                        : undefined,
                    ),
                  h.output
                    .attr("aria-live", "polite")
                    .children(control.query.trim() ? results(s) : ""),
                  button(
                    "Previous match",
                    "ArrowUp",
                    act("match", -1),
                    !s.count,
                  ),
                  button("Next match", "ArrowDown", act("match", 1), !s.count),
                  Button(h, {
                    label: "Close PDF search",
                    variant: "icon",
                    className: "pdf-close-find",
                    icon: "X",
                    onClick: Events.Search({ open: false }),
                  }),
                ),
          ),
        s.phase === "loading" &&
          h.p.attr("role", "status").children("Opening PDF…"),
        s.phase === "error" &&
          h.div
            .class("pdf-notice")
            .children(
              h.p.attr("role", "alert").children(s.error),
              Button(h, { label: "Try again", onClick: Events.Retry() }),
            ),
        (s.phase === "password" || s.phase === "incorrect") &&
          h.div.class("pdf-notice").children(
            h.strong("This PDF is password protected"),
            h.small("Your password stays on this device."),
            h.input
              .class(inputStyle)
              .attrs({
                type: "password",
                "aria-label": "PDF password",
                placeholder: "PDF password",
                autocomplete: "off",
              })
              .on("keydown", (e) =>
                e.key === "Enter" ? act("unlock") : undefined,
              ),
            s.phase === "incorrect" &&
              h.p
                .attr("role", "alert")
                .children("Incorrect password. Try again."),
            Button(h, {
              label: "Unlock",
              variant: "primary",
              onClick: act("unlock"),
            }),
          ),
        h.div
          .key("viewport")
          .class("pdf-scroll")
          .attrs({ tabindex: "0", role: "region", "aria-label": h.props.name })
          .onMount(mount({ ...h.props, control })),
      );
  },
});
