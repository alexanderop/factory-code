import type { H } from "../../app/ui.ts";
import type { ThreadMatch } from "./search.ts";

export function excerptView(h: H, hit: NonNullable<ThreadMatch["excerpt"]>) {
  return h.span
    .class("thread-excerpt truncate")
    .children(hit.source + " · ", hit.before, h.strong(hit.query), hit.after);
}
