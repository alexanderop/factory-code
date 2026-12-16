import { Mount, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Effect, Queue, Schema as S, Stream } from "effect";
import { Button, inputStyle } from "../../components/controls.ts";
import { customRules, example } from "./custom.ts";
import { Background } from "./state.ts";

const Changes = UiSchema.TaggedEnum({
  Picture: { source: S.NullOr(Background) },
  Opacity: { value: S.Int },
  Styles: { css: S.String },
});

const Local = UiSchema.TaggedEnum({
  Picture: { source: S.NullOr(Background) },
  Opacity: { value: S.Int },
  Edit: { css: S.String },
  Apply: {},
  Problem: { message: S.String },
});

const picture = Mount.makeStream(
  "BackgroundFile",
  {},
  (input: HTMLInputElement) =>
    Stream.callback<typeof Local.Type>(
      Effect.fnUntraced(function* (queue) {
        let reader: FileReader | undefined;

        function change() {
          const file = input.files?.[0];

          if (!file) return;
          input.value = "";
          reader?.abort();

          const fail = () =>
            Queue.offerUnsafe(
              queue,
              Local.Problem({
                message: "Choose a PNG, JPEG or WebP under 300 KB.",
              }),
            );

          if (
            file.size > 299900 ||
            !/^image\/(png|jpeg|webp)$/.test(file.type)
          ) {
            fail();

            return;
          }

          const next = new FileReader();
          reader = next;
          next.onerror = fail;
          next.onload = () => {
            if (S.is(Background)(next.result))
              Queue.offerUnsafe(queue, Local.Picture({ source: next.result }));
            else fail();
          };

          next.readAsDataURL(file);
        }

        yield* Effect.acquireRelease(
          Effect.sync(() => input.addEventListener("change", change)),
          () =>
            Effect.sync(() => {
              input.removeEventListener("change", change);
              reader?.abort();
            }),
        );
      }),
    ),
);

export const Decorations = Html.component({
  name: "WorkspaceDecorations",
  restore: false,
  props: S.Struct({ css: S.String, hasImage: S.Boolean, opacity: S.Int }),
  model: S.Struct({ draft: S.NullOr(S.String), problem: S.String }),
  message: Local,
  events: Changes,
}).make({
  init: () => ({ draft: null, problem: "" }),
  update: ($, event) => {
    return Local.match(event, {
      Edit: (event) => {
        return { draft: event.css, problem: "" };
      },
      Problem: (event) => {
        return { ...$.model, problem: event.message };
      },
      Picture: (event) => {
        return $.evolve({ problem: "" }).emit(
          Changes.Picture({ source: event.source }),
        );
      },
      Opacity: (event) => {
        return $.emit(Changes.Opacity({ value: event.value }));
      },
      Apply: () => {
        const css = $.model.draft ?? $.props.css;

        try {
          customRules(css);
        } catch (e) {
          return {
            ...$.model,
            problem: e instanceof Error ? e.message : "Invalid CSS.",
          };
        }

        return $.evolve({ draft: null, problem: "" }).emit(
          Changes.Styles({ css }),
        );
      },
    });
  },
  view: (h, m) =>
    h.details.class("theme-details decorations").children(
      h.summary("Background and custom CSS"),
      h.p(
        "These settings stay on this device and are excluded from theme exports.",
      ),
      h.label.class("theme-field").children(
        "Conversation background · up to 300 KB",
        h.input
          .attrs({
            type: "file",
            accept: "image/png,image/jpeg,image/webp",
            "aria-label": "Background image",
          })
          .onMount(picture({})),
      ),
      h.props.hasImage &&
        h.div.class("theme-line").children(
          h.label.class("theme-field").children(
            "Opacity · " + h.props.opacity + "%",
            h.input
              .attrs({
                type: "range",
                "aria-label": "Background opacity",
                min: "0",
                max: "50",
              })
              .value(String(h.props.opacity))
              .on("input", (e) => Local.Opacity({ value: Number(e.value) })),
          ),
          Button(h, {
            label: "Remove image",
            variant: "plain",
            onClick: Local.Picture({ source: null }),
          }),
        ),
      h.p(
        "Style .sidebar, .composer, .bubble, .feed, .report, .topbar, .right-panel, .shell-panel, .markdown or .stream. Clear the rules and apply to reset.",
      ),
      h.textarea
        .class(inputStyle)
        .attrs({
          "aria-label": "Custom CSS",
          maxlength: "10000",
          placeholder: example,
        })
        .value(m.draft ?? h.props.css)
        .on("input", (e) => Local.Edit({ css: e.value })),
      m.problem && h.p.class("error").attr("role", "alert").children(m.problem),
      Button(h, {
        label: "Apply CSS",
        onClick: Local.Apply(),
        disabled: m.draft === null,
      }),
    ),
});
