import { Component, Mount, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Effect, Schema } from "effect";
import {
  matches,
  numberLines,
  splitLines,
  type DiffLine,
} from "./diffLines.ts";
import { Icon } from "./Icon.ts";

const reveal = Mount.make("RevealMatch", {}, (node: HTMLElement) =>
  Effect.sync(() => {
    node.scrollIntoView({ block: "center", inline: "nearest" });

    return Component.noop;
  }),
);

const fields = {
  location: Schema.String,
  source: Schema.String,
  line: Schema.Int,
  side: Schema.Literals(["LEFT", "RIGHT"]),
};

const Comment = UiSchema.TaggedEnum({ Comment: fields, Open: {} });

const Messages = UiSchema.TaggedEnum({
  Toggle: { open: Schema.Boolean },
  Open: {},
  Comment: fields,
});

function lineStyle(line: string) {
  if (line.startsWith("+")) return "patch-add tw:bg-green-bg tw:text-green";

  if (line.startsWith("-")) return "patch-remove tw:bg-red-bg tw:text-red";

  if (line.startsWith("@@")) return "tw:bg-blue-bg tw:text-blue";

  return "";
}

export const DiffStats = <M>(h: Html.H<M>, added: number, removed: number) => [
  h.span.class("tw:text-success").children("+" + added),
  h.span.class("tw:text-error").children("−" + removed),
];

export function fileTotals<M>(
  h: Html.H<M>,
  files: readonly { readonly added: number; readonly removed: number }[],
) {
  return DiffStats(
    h,
    files.reduce((total, file) => total + file.added, 0),
    files.reduce((total, file) => total + file.removed, 0),
  );
}

export const Patch = Html.component({
  name: "Patch",
  props: Schema.Struct({
    file: Schema.String,
    split: Schema.optionalKey(Schema.Boolean),
    query: Schema.optionalKey(Schema.String),
    activeHit: Schema.optionalKey(Schema.Int),
    collapsed: Schema.optionalKey(Schema.Boolean),
    workspace: Schema.optionalKey(Schema.Boolean),
    review: Schema.optionalKey(Schema.Boolean),
    lines: Schema.Array(Schema.String),
    added: Schema.Number,
    removed: Schema.Number,
  }),
  model: Schema.NullOr(Schema.Boolean),
  message: Messages,
  events: Comment,
}).make({
  init: () => null,
  update: ($, msg) =>
    "location" in msg
      ? $.emit(
          Comment.Comment({
            location: msg.location,
            source: msg.source,
            line: msg.line,
            side: msg.side,
          }),
        )
      : "open" in msg
        ? msg.open
        : $.emit(Comment.Open()),
  view: (h, override) => {
    const { file, lines, added, removed, review, split } = h.props;
    const { query = "", activeHit = -1, collapsed } = h.props;
    const hits = new Map<DiffLine, { pos: number; index: number }[]>();
    let count = 0;

    const numbered =
      (override ?? !collapsed) || query ? numberLines(lines) : [];

    if (query)
      for (const line of numbered) {
        const offsets = matches(line.text, query);

        if (offsets.length)
          hits.set(
            line,
            offsets.map((pos) => ({ pos, index: count++ })),
          );
      }

    const open = hits.size > 0 || (override ?? !collapsed);

    function highlight(line: DiffLine, duplicate: boolean) {
      const found = hits.get(line);

      if (!found) return line.text || " ";
      let start = 0;

      const parts = found.flatMap(({ pos, index }) => {
        const prefix = line.text.slice(start, pos);
        start = pos + query.length;
        const span = h.span.class("diff-hit");
        const active = index === activeHit && !duplicate;

        return [
          prefix,
          (active
            ? span
                .class("diff-hit active")
                .key(query + ":" + index)
                .onMount(reveal({}))
            : span
          ).children(line.text.slice(pos, start)),
        ];
      });

      return [...parts, line.text.slice(start)];
    }

    function row(line: DiffLine | undefined, side: "left" | "right" | "both") {
      if (!line) return h.div.class("patch-row empty");
      const { before, after, text } = line;

      const location =
        file +
        ":" +
        (side === "left" ? before : after || before) +
        (after && side !== "left" ? "" : " (removed)");

      const numbers = {
        left: before,
        right: after,
        both: before.padStart(4) + " " + after.padStart(4),
      }[side];

      return h.div
        .class("patch-row", lineStyle(text))
        .attrs({
          "data-side": side,
          "data-before": before,
          "data-after": after,
        })
        .children(
          review && (before || after)
            ? h.button
                .class("patch-number")
                .attrs({
                  type: "button",
                  "aria-label": "Comment on " + location,
                  title: "Add review comment",
                })
                .on(
                  "click",
                  Messages.Comment({
                    location,
                    source: text,
                    line: Number(side === "left" ? before : after || before),
                    side: side === "left" || !after ? "LEFT" : "RIGHT",
                  }),
                )
                .children(numbers)
            : h.span.class("patch-number").children(numbers),
          h.span
            .class("line-text")
            .children(
              highlight(line, side === "right" && !text.startsWith("+")),
            ),
        );
    }

    return h.section
      .attr("data-review-file", review ? file : "")
      .class(
        "tw:my-[22px] tw:overflow-hidden tw:rounded-[8px] tw:border tw:border-solid tw:border-edge",
      )
      .children(
        h.div.class("patch-heading").children(
          h.button
            .class(
              "tw:flex tw:w-full tw:justify-start tw:bg-raised tw:px-[13px] tw:py-[10px] tw:hover:bg-hover tw:focus-visible:outline-offset-[-2px]",
            )
            .attrs({
              type: "button",
              "aria-label": (open ? "Collapse " : "Expand ") + file,
              "aria-expanded": String(open),
            })
            .on("click", Messages.Toggle({ open: !open }))
            .children(
              Icon(h, open ? "ChevronDown" : "ChevronRight", 14),
              Icon(h, "FileCode2"),
              h.code.class("tw:truncate").attr("title", file).children(file),
              DiffStats(h, added, removed),
            ),
          h.props.workspace &&
            h.button
              .class("icon-only")
              .attrs({
                type: "button",
                "aria-label": "Open working file " + file,
                title: "Open current worktree file",
              })
              .on("click", Messages.Open())
              .children(Icon(h, "ArrowUpRight")),
        ),
        open &&
          h.pre
            .class("tw:overflow-auto tw:bg-card tw:whitespace-pre")
            .children(
              split
                ? splitLines(numbered).map(({ left, right }) =>
                    h.div
                      .class("patch-pair")
                      .children(row(left, "left"), row(right, "right")),
                  )
                : numbered.map((line) => row(line, "both")),
            ),
      );
  },
});
