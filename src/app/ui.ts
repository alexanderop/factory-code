import { factoryQuestion } from "../../shared/questions.ts";
import type { Html } from "@effect/ui/html";
import { Component, Mount } from "@effect/ui";
import { Effect, Stream, Schema } from "effect";
import type { Run } from "../../shared/contracts.ts";
import { Button, inputStyle } from "../components/controls.ts";
import { Msg, set } from "./model.ts";
import type { IconName } from "../components/Icon.ts";

export type H = Html.H<Msg>;

export const focus = Mount.make("focus", {}, (node: HTMLElement) =>
  Effect.sync(() => {
    node.focus();

    return Component.noop;
  }),
);

const stageIcons = new Map<string, IconName>([
  ["reproduce", "Search"],
  ["fix", "CodeXml"],
  ["implement", "CodeXml"],
  ["review", "GitPullRequest"],
  ["verify", "ShieldCheck"],
  ["qa", "ShieldCheck"],
  ["chat", "MessageSquare"],
]);

export const stageIcon = (id: string) => stageIcons.get(id) ?? "Box";
export const active = (run: Run) => ["waiting", "running"].includes(run.status);

export const statusLabel = (run: Run) =>
  run.cloud
    ? run.cloud.phase
    : factoryQuestion(run)
      ? "Needs input"
      : run.status === "waiting"
        ? "Needs approval"
        : run.status.charAt(0).toUpperCase() + run.status.slice(1);

export const follow = Mount.make(
  "follow",
  {
    args: {
      entries: Schema.Number,
      preview: Schema.optionalKey(Schema.Number),
    },
  },
  (node: HTMLElement, _args, changes) =>
    Effect.gen(function* () {
      let bottom = true;

      const watch = () => {
        bottom = node.scrollHeight - node.clientHeight - node.scrollTop < 52;
      };

      const pin = () => {
        if (bottom) node.scrollTop = node.scrollHeight;
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const observer = new ResizeObserver(pin);
          observer.observe(node);
          node.addEventListener("scroll", watch);

          return observer;
        }),
        (observer) =>
          Effect.sync(() => {
            observer.disconnect();
            node.removeEventListener("scroll", watch);
          }),
      );
      yield* Stream.runForEach(changes, () => Effect.sync(pin));

      return Component.noop;
    }),
);

export const CloseButton = (h: H) =>
  Button(h, {
    label: "Close",
    onClick: Msg.Close(),
    icon: "X",
    variant: "icon",
  });

export function TextInput(
  h: H,
  key:
    | "path"
    | "panelLink"
    | "query"
    | "repoName"
    | "repoUrl"
    | "pullBase"
    | "group"
    | "title"
    | "modelId"
    | "modelLabel"
    | "model"
    | "note"
    | "envName"
    | "envToken"
    | "envUrl"
    | "envAlias",
  name: string,
  value: string,
  placeholder = name,
) {
  return h.input
    .class(inputStyle)
    .attrs({ placeholder, "aria-label": name })
    .value(value)
    .on("input", (e) => set(key, e.value));
}
