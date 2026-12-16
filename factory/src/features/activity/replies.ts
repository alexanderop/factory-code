import type { Run } from "../../../shared/contracts.ts";
import type { ReplyPreview } from "../../../shared/streaming.ts";
import type { Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { markdown } from "../markdown/view.ts";
import { highlight } from "./view.ts";

export function previewFor(m: Model, run: Run) {
  const frame = m.streaming[run.id];

  return !frame?.text || (frame.commentary && m.activity.tools === "Zen")
    ? undefined
    : frame;
}

export function liveReply(h: H, m: Model, frame: ReplyPreview) {
  return h.article
    .key("partial-" + frame.index)
    .class("report", "live-reply")
    .attr("aria-busy", "true")
    .attr("aria-live", "off")
    .children(
      h.div
        .class("content")
        .children(
          h.div
            .class("line", "report-title")
            .children(
              h.strong(frame.commentary ? "Progress" : "Responding"),
              h.span.class("live-dot"),
            ),
          frame.commentary
            ? h.p.class("activity-progress").children(frame.text)
            : markdown(h, m, frame.text, {
                scope: frame.id + "-preview",
                streaming: true,
              }),
        ),
    );
}

export function incomplete(h: H, text: string, index: number, query: string) {
  return h.article
    .key("partial-" + index)
    .class("incomplete-reply")
    .children(
      h.strong("Incomplete reply"),
      h.pre.class("report-text").children(highlight(h, text, query)),
    );
}
