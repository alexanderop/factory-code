import { parsePull, pullUrl } from "../../shared/linkedPulls.ts";
import { Effect, Schema as S } from "effect";
import { PullAction, PullReply } from "../../shared/pulls.ts";
import { PullCommand, SavePulls } from "../app/ports.ts";
import { Msg } from "../app/model.ts";
import { emptyStorage, PullStorage } from "../features/pulls/state.ts";

const key = "factory-code.pull-reviews.v1";
const decode = S.decodeSync(S.fromJsonString(PullStorage));

export function pullStorage() {
  try {
    return decode(localStorage.getItem(key) ?? "");
  } catch {
    return emptyStorage;
  }
}

export const savePullsLayer = SavePulls.toLayer(
  Effect.succeed(({ storage }) =>
    Effect.sync(() => {
      try {
        localStorage.setItem(key, JSON.stringify(storage));

        return Msg.PullStored({ error: "" });
      } catch {
        return Msg.PullStored({
          error: "Review drafts and views could not be saved to this device.",
        });
      }
    }),
  ),
);

export const pullLayer = PullCommand.toLayer(
  Effect.succeed((request) =>
    Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch("/api/pulls", {
          method: "POST",
          headers: {
            "X-Factory-Code": "1",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(request),
          signal,
        });

        const payload: unknown = await response.json();

        if (!response.ok) throw Error(S.decodeUnknownSync(S.String)(payload));
        const reply = S.decodeUnknownSync(PullReply)(payload);

        return Msg.PullDone({ request, reply, error: "" });
      },
      catch: (cause) =>
        Msg.PullDone({
          request,
          reply: null,
          error: cause instanceof Error ? cause.message : "GitHub unavailable.",
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);

export function pullLinks(emit: (message: Msg) => void) {
  function open(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.button !== 0 ||
      !(event.target instanceof Element)
    )
      return;

    const link = event.target.closest<HTMLElement>(
      "a[data-pull][data-repository]",
    );

    const repo = link?.dataset.repository;
    const number = Number(link?.dataset.pull);

    if (!repo || !number) return;
    event.preventDefault();
    emit(Msg.Pulls({ repo, action: PullAction.cases.Load.make({ number }) }));
  }

  function menu(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.shiftKey ||
      !(event.target instanceof Element)
    )
      return;

    const link = event.target.closest<HTMLElement>(
      "a[data-repository],button.context-chip",
    );

    const text = link?.getAttribute("href") ?? link?.title ?? "";

    if (!text.startsWith("https://github.com/")) return;
    const pull = parsePull(text);

    if (!pull || !link?.closest("main[data-local-thread]:not([inert])")) return;
    event.preventDefault();
    emit(Msg.PullMenu({ url: pullUrl(pull) }));
  }

  window.addEventListener("click", open);
  window.addEventListener("contextmenu", menu);

  return () => {
    window.removeEventListener("click", open);
    window.removeEventListener("contextmenu", menu);
  };
}
