import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Schema } from "effect";
import { Icon } from "./Icon.ts";

const Messages = UiSchema.TaggedEnum({ Toggle: {} });

function lineStyle(line: string) {
  if (line.startsWith("+")) return "tw:bg-[#173028] tw:text-[#94dbb4]";

  if (line.startsWith("-")) return "tw:bg-[#371e25] tw:text-[#ed9d9b]";

  if (line.startsWith("@@")) return "tw:bg-[#19263a] tw:text-[#81a6dd]";

  return "";
}

export const DiffStats = <M>(h: Html.H<M>, added: number, removed: number) => [
  h.span.class("tw:text-success").children("+" + added),
  h.span.class("tw:text-error").children("−" + removed),
];

export const Patch = Html.component({
  name: "Patch",
  props: Schema.Struct({
    file: Schema.String,
    lines: Schema.Array(Schema.String),
    added: Schema.Number,
    removed: Schema.Number,
  }),
  model: Schema.Boolean,
  message: Messages,
}).make({
  init: () => true,
  update: ($) => !$.model,
  view: (h, open) => {
    const { file, lines, added, removed } = h.props;

    return h.section
      .class(
        "tw:my-[22px] tw:overflow-hidden tw:rounded-[8px] tw:border tw:border-solid tw:border-edge",
      )
      .children(
        h.button
          .class(
            "tw:flex tw:w-full tw:justify-start tw:bg-[#212227] tw:px-[13px] tw:py-[10px] tw:hover:bg-[#292a30] tw:focus-visible:outline-offset-[-2px]",
          )
          .attrs({
            type: "button",
            "aria-label": (open ? "Collapse " : "Expand ") + file,
            "aria-expanded": String(open),
          })
          .on("click", Messages.Toggle())
          .children(
            Icon(h, open ? "ChevronDown" : "ChevronRight", 14),
            Icon(h, "FileCode2"),
            h.code.class("tw:truncate").attr("title", file).children(file),
            DiffStats(h, added, removed),
          ),
        open &&
          h.pre
            .class("tw:overflow-auto tw:bg-[#111215] tw:whitespace-pre")
            .children(
              lines.map((line) =>
                h.div
                  .class("tw:min-w-max tw:px-[12px] tw:py-px", lineStyle(line))
                  .children(line || " "),
              ),
            ),
      );
  },
});
