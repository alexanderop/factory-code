import { Component, Mount } from "@effect/ui";
import { Effect, Schema } from "effect";
import type { H } from "../../app/ui.ts";
import { Icon } from "../../components/controls.ts";

// Reading positions belong to this tab. A missing offset means follow live output.
const positions = new Map<string, number>();

const follow = Mount.make(
  "FollowMessages",
  { args: { id: Schema.String } },
  (button: HTMLElement, { id }) =>
    Effect.gen(function* () {
      const feed = button.closest<HTMLElement>(".feed, .side-feed");
      const content = feed?.querySelector(".stream, .side-stream");

      if (!feed || !content) return Component.noop;

      const saved = positions.get(id);
      let following = saved === undefined;
      let pinnedTop = 0;
      const searching = () => !!feed.querySelector(".activity-search");

      const track = () => {
        if (!feed.clientHeight) return;
        const top = feed.scrollTop;

        // A scroll event from our last jump can arrive after more text has
        // rendered. Only upward movement should break live follow in that case.
        following =
          (following && top >= pinnedTop && !searching()) ||
          feed.scrollHeight - feed.clientHeight - top < 52;

        if (following) pinnedTop = top;
        button.hidden = following;
        positions.delete(id);

        if (!following) {
          positions.set(id, top);

          if (positions.size > 50)
            positions.delete(positions.keys().next().value ?? "");
        }
      };

      const preserveFocus = (event: MouseEvent) => event.preventDefault();

      const jump = () => {
        feed.scrollTop = feed.scrollHeight;
        track();
      };

      const resize = () => {
        if (searching()) return;

        if (following) jump();
        else track();
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => {
          if (saved !== undefined && !searching()) feed.scrollTop = saved;
          resize();
          const observer = new ResizeObserver(resize);
          observer.observe(feed);
          observer.observe(content);
          feed.addEventListener("scroll", track);
          button.addEventListener("mousedown", preserveFocus);
          button.addEventListener("click", jump);

          return observer;
        }),
        (observer) =>
          Effect.sync(() => {
            observer.disconnect();
            feed.removeEventListener("scroll", track);
            button.removeEventListener("mousedown", preserveFocus);
            button.removeEventListener("click", jump);
          }),
      );

      return Component.noop;
    }),
);

export function scrollToEnd(h: H, id: string) {
  return h.div.class("scroll-end").children(
    h.button
      .attrs({ type: "button", "aria-label": "Scroll to end" })
      .onMount(follow({ id }))
      .children(Icon(h, "ChevronDown", 14), "Scroll to end"),
  );
}
