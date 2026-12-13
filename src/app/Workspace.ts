import { Subscription } from "@effect/ui";
import { HtmlSubscription } from "@effect/ui/html";
import type { Stream } from "effect";
import { Workspace } from "./definition.ts";
import { type Model, Msg } from "./model.ts";
import { update } from "./update.ts";
import { view } from "./view.ts";

export interface WorkspaceInputs {
  readonly snapshots: Stream.Stream<Msg>;
  readonly browserEvents: (
    state: Pick<Model, "keys" | "recording">,
  ) => Subscription.Subscription<Msg>;
}

export function workspace(initial: Model, inputs: WorkspaceInputs) {
  return Workspace.make({
    init: () => initial,
    subscriptions: ({ model }) => [
      Subscription.make("workspace", inputs.snapshots),
      inputs.browserEvents({ keys: model.keys, recording: model.recording }),
      HtmlSubscription.onMediaQuery("(max-width: 860px)", (matches) =>
        Msg.Viewport({ key: "narrow", matches }),
      ),
      HtmlSubscription.onMediaQuery("(max-width: 1060px)", (matches) =>
        Msg.Viewport({ key: "compact", matches }),
      ),
    ],
    update,
    view,
  });
}
