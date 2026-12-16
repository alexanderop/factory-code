import { Component, Mount } from "@effect/ui";
import { Effect, Schema as S, Stream } from "effect";
import { Action } from "../../shared/contracts.ts";
import { LocalProvider, validModelId } from "../../shared/models.ts";
import { Msg, send, set } from "../app/model.ts";
import { promptEvents } from "../features/composer/bridge.ts";
import { hostOrigin } from "./factoryHost.ts";

export const Panel = S.TaggedUnion({
  Studio: { tab: S.String, name: S.String, global: S.Boolean },
  Decision: {
    id: S.String,
    version: S.Number,
    question: S.String,
    report: S.String,
    transition: S.String,
    decisions: S.String,
    description: S.String,
    note: S.String,
    followUp: S.Boolean,
  },
  Models: {
    path: S.String,
    provider: S.String,
    model: S.String,
    providers: S.Array(LocalProvider),
    workers: S.Boolean,
  },
});

const Edit = S.TaggedUnion({
  StudioTab: { tab: S.Literals(["Stages", "Routes", "YAML"]) },
  Note: { note: S.String },
  Decide: { approve: S.Boolean, note: S.String },
  FollowUp: {},
  Advanced: {},
  Close: {},
  Workers: {},
  Pick: { provider: LocalProvider, model: S.NonEmptyString },
});

const isEdit = S.is(
  S.Struct({
    type: S.Literal("factory.edit"),
    key: S.String,
    edit: Edit,
  }),
);

export const hostControls = Mount.make(
  "HostControls",
  { args: { panel: Panel, disabled: S.Boolean } },
  (node: HTMLElement, initial, changes) =>
    Effect.gen(function* () {
      const parent = hostOrigin();

      if (!parent) return Component.noop;
      // A reopened picker or gate must not accept a queued edit from an earlier mount.
      const key = crypto.randomUUID();
      let current = initial;

      const publish = (next: typeof initial) => {
        current = next;
        window.parent.postMessage(
          { type: "factory.panel", key, ...next },
          parent,
        );
      };

      const receive = (event: MessageEvent<unknown>) => {
        if (
          event.source !== window.parent ||
          event.origin !== parent ||
          !node.isConnected ||
          node.closest("[inert]") ||
          !isEdit(event.data) ||
          event.data.key !== key
        )
          return;
        const emit = promptEvents.get(node.ownerDocument);

        if (!emit) return;
        const { panel, disabled } = current;
        const { edit } = event.data;

        if (Panel.guards.Studio(panel)) {
          if (!disabled && Edit.guards.StudioTab(edit))
            emit(set("studioTab", edit.tab));

          return;
        }

        if (Panel.guards.Decision(panel)) {
          if (disabled) return;

          if (Edit.guards.Note(edit)) emit(set("note", edit.note));

          if (Edit.guards.FollowUp(edit) && panel.followUp)
            emit(Msg.Toggle({ key: "followUp" }));

          if (Edit.guards.Decide(edit))
            emit(
              send(
                Action.cases.Answer.make({
                  id: panel.id,
                  version: panel.version,
                  approve: edit.approve,
                  note: edit.note,
                }),
              ),
            );

          return;
        }

        if (Edit.guards.Close(edit)) emit(Msg.Close());

        if (Edit.guards.Advanced(edit)) emit(set("modal", "Choose models"));

        if (disabled) return;

        if (Edit.guards.Workers(edit) && panel.workers)
          emit(Msg.Provider({ provider: "factory" }));

        if (
          Edit.guards.Pick(edit) &&
          panel.providers.includes(edit.provider) &&
          validModelId(edit.model)
        )
          emit(
            Msg.PickModel({
              choice: { provider: edit.provider, model: edit.model },
              multiple: false,
            }),
          );
      };

      window.addEventListener("message", receive);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          window.removeEventListener("message", receive);
          window.parent.postMessage(
            { type: "factory.panel.closed", key },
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
