import type { H } from "../../app/ui.ts";
import type { SearchExcerpt } from "./search.ts";

export function excerptView(h: H, hit: SearchExcerpt) {
  return h.span
    .class("thread-excerpt truncate")
    .children(hit.source + " · ", hit.before, h.strong(hit.query), hit.after);
}
