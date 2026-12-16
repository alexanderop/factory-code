import { Component, Mount } from "@effect/ui";
import { Effect, Schema as S, Stream } from "effect";
import { QuestionSet } from "../../../shared/questions.ts";
import { hostOrigin } from "../../adapters/factoryHost.ts";
import { Msg } from "../../app/model.ts";
import { promptEvents } from "../composer/bridge.ts";
import { keyFor } from "./state.ts";

const isEdit = S.is(
  S.Struct({
    type: S.Literal("factory.answer"),
    key: S.String,
    index: S.Int,
    action: S.Literals([
      "select",
      "text",
      "next",
      "previous",
      "submit",
      "dismiss",
      "keep",
    ]),
    confirming: S.Boolean,
    choice: S.optionalKey(S.Int),
    text: S.optionalKey(S.String),
  }),
);

// Only the mounted request can accept edits. The host never receives a runner
// token or constructs a command that can start work.
export const hostQuestions = Mount.make(
  "HostQuestions",
  {
    args: {
      set: QuestionSet,
      submit: Msg,
      dismiss: Msg,
      input: S.Struct({
        index: S.Int,
        selected: S.Array(S.Int),
        text: S.String,
        header: S.String,
        disabled: S.Boolean,
        canAdvance: S.Boolean,
        submitLabel: S.String,
        dismissLabel: S.String,
        confirming: S.Boolean,
        notice: S.String,
      }),
    },
  },
  (node: HTMLElement, initial, changes) =>
    Effect.gen(function* () {
      const parent = hostOrigin();

      if (!parent) return Component.noop;
      let current = initial;

      const publish = (next: typeof initial) => {
        current = next;
        const { set, input } = next;
        window.parent.postMessage(
          {
            type: "factory.questions",
            key: set.key,
            items: set.items,
            ...input,
          },
          parent,
        );
      };

      const receive = (event: MessageEvent<unknown>) => {
        if (
          event.source !== window.parent ||
          event.origin !== parent ||
          !node.isConnected ||
          node.closest("[inert]") ||
          !isEdit(event.data)
        )
          return;
        const { set, input } = current;
        const edit = event.data;

        if (
          edit.key !== set.key ||
          edit.index !== input.index ||
          input.disabled
        )
          return;
        const item = set.items[input.index];
        const key = keyFor(set, input.index);
        const emit = promptEvents.get(node.ownerDocument);

        if (!emit) return;

        switch (edit.action) {
          case "text":
            if (item.custom && edit.text !== undefined)
              emit(Msg.QuestionText({ key, text: edit.text }));
            break;
          case "select":
            if (edit.choice !== undefined && item.options[edit.choice])
              emit(
                Msg.QuestionChoice({
                  key,
                  index: edit.choice,
                  multiple: item.multiple,
                }),
              );
            break;
          case "previous":
            if (input.index > 0)
              emit(Msg.QuestionPage({ key: set.key, index: input.index - 1 }));
            break;
          case "next":
            if (input.canAdvance && input.index + 1 < set.items.length)
              emit(Msg.QuestionPage({ key: set.key, index: input.index + 1 }));
            break;
          case "submit":
            if (
              !input.confirming &&
              input.canAdvance &&
              input.index + 1 === set.items.length
            )
              emit(current.submit);
            break;
          case "dismiss":
            if (edit.confirming === input.confirming) emit(current.dismiss);
            break;
          case "keep":
            emit(Msg.Set({ key: "discardQuestions", value: "" }));
            break;
        }
      };

      window.addEventListener("message", receive);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          window.removeEventListener("message", receive);
          window.parent.postMessage(
            { type: "factory.questions.closed", key: initial.set.key },
            parent,
          );
        }),
      );
      publish(initial);
      yield* Stream.runForEach(changes, (next) =>
        Effect.sync(() => publish(next)),
      );

      return Component.noop;
    }),
);
