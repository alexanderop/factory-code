import { isAcpProvider } from "../../shared/models.ts";
import { modelTarget, pickerProviders } from "../features/models/catalog.ts";
import { actionShortcuts } from "../features/actions/state.ts";
import { firstQueued } from "../features/threads/steering.ts";
import { canReopenTab } from "../features/workspacePanel/state.ts";
import { Subscription } from "@effect/ui";
import { HtmlSubscription } from "@effect/ui/html";
import type { Stream } from "effect";
import { Workspace } from "./definition.ts";
import { type Model, Msg, selected } from "./model.ts";
import { update } from "./update.ts";
import { view } from "./view.ts";

export type BrowserState = Pick<
  Model,
  | "keys"
  | "provider"
  | "model"
  | "effort"
  | "speed"
  | "comparisons"
  | "runner"
  | "workflow"
  | "questionPages"
  | "recording"
  | "recall"
  | "attachments"
  | "documents"
  | "questionDrafts"
  | "drafts"
  | "draftGroup"
  | "draftSlot"
  | "draftCreated"
  | "draftPermission"
  | "draft"
  | "note"
  | "commitMessage"
  | "thread"
  | "project"
> & {
  projectKeys: ReturnType<typeof actionShortcuts>;
  database: string;
  canSendQueued: boolean;
  canReopenTab: boolean;
  mac: boolean;
};

export interface WorkspaceInputs {
  readonly folderSearch?: (
    model: Model,
  ) => Subscription.Subscription<Msg> | undefined;
  readonly panelSync?: (
    model: Model,
  ) => Subscription.Subscription<Msg> | undefined;
  readonly draftSync?: (model: Model) => Subscription.Subscription<Msg>;
  readonly alerts?: (model: Model) => Subscription.Subscription<Msg>;
  readonly snapshots: Stream.Stream<Msg>;
  readonly browserEvents: (
    state: BrowserState,
  ) => Subscription.Subscription<Msg>;
}

function serverDiscovery(model: Model) {
  const run = selected(model);

  if (
    !run ||
    run.remote ||
    run.cloud ||
    run.missing ||
    !model.online ||
    !model.detailsOpen
  )
    return;

  return Subscription.direct<string, Msg>(
    "workspace-servers-" + run.id,
    undefined,
    run.id,
    (_, controls) => {
      const id = run.id;

      const refresh = () => {
        if (!document.hidden)
          controls.enter(() =>
            controls.emit(Msg.Servers({ id, slot: null, stop: null })),
          );
      };

      const initial = setTimeout(refresh, 0);
      const timer = setInterval(refresh, 3500);
      document.addEventListener("visibilitychange", refresh);

      return () => {
        clearTimeout(initial);
        clearInterval(timer);
        document.removeEventListener("visibilitychange", refresh);
      };
    },
  );
}

export function workspace(initial: Model, inputs: WorkspaceInputs) {
  return Workspace.make({
    init: () => initial,
    subscriptions: ({ model }) => [
      Subscription.make("workspace", inputs.snapshots),
      inputs.alerts?.(model),
      inputs.panelSync?.(model),
      serverDiscovery(model),
      model.taskNotice
        ? Subscription.direct<string, Msg>(
            "task-notice-" + model.taskNotice,
            undefined,
            model.taskNotice,
            (_, controls) => {
              const timer = setTimeout(
                () =>
                  controls.enter(() =>
                    controls.emit(Msg.HideTaskNotice({ id: model.taskNotice })),
                  ),
                7000,
              );

              return () => clearTimeout(timer);
            },
          )
        : undefined,
      model.copiedText
        ? Subscription.direct<string, Msg>(
            "copied-" + model.copiedText,
            undefined,
            model.copiedText,
            (_, controls) => {
              const timer = setTimeout(
                () =>
                  controls.enter(() =>
                    controls.emit(Msg.CopiedText({ key: "", error: "" })),
                  ),
                1800,
              );

              return () => clearTimeout(timer);
            },
          )
        : undefined,
      (model.modal === "Choose models" || model.modal === "Models") &&
      model.online
        ? Subscription.direct<undefined, Msg>(
            "picker-models-" + modelTarget(model).environment,
            undefined,
            undefined,
            (_, controls) => {
              const task = setTimeout(
                () =>
                  controls.enter(() =>
                    controls.emit(Msg.Discover({ refresh: true })),
                  ),
                0,
              );

              return () => clearTimeout(task);
            },
          )
        : undefined,
      ...(model.online && model.modal === "Choose models"
        ? pickerProviders(model)
            .filter(isAcpProvider)
            .flatMap((provider) => {
              const tab = model.modelFilter || model.provider;

              if (
                !model.query.trim() &&
                tab !== provider &&
                tab !== "favorites" &&
                model.provider !== provider
              )
                return [];
              const { environment, project } = modelTarget(model);

              const acp = {
                provider,
                model: model.provider === provider ? model.model : "",
              };

              return [
                Subscription.direct<undefined, Msg>(
                  JSON.stringify([
                    "picker-acp",
                    environment,
                    project,
                    provider,
                    acp.model,
                  ]),
                  undefined,
                  undefined,
                  (_, controls) => {
                    const task = setTimeout(
                      () =>
                        controls.enter(() =>
                          controls.emit(Msg.Discover({ refresh: false, acp })),
                        ),
                      0,
                    );

                    return () => clearTimeout(task);
                  },
                ),
              ];
            })
        : []),
      inputs.folderSearch?.(model),
      inputs.draftSync?.(model),
      ...model.alerts.notices.map(({ key }) =>
        Subscription.direct<string, Msg>(
          "notice-" + key,
          undefined,
          key,
          (_, controls) => {
            const timer = setTimeout(
              () =>
                controls.enter(() => controls.emit(Msg.DismissNotice({ key }))),
              8000,
            );

            return () => clearTimeout(timer);
          },
        ),
      ),
      ...[...model.receipts, ...model.discards].map(({ token, expires }) =>
        Subscription.direct<string, Msg>(
          "undo-" + token,
          undefined,
          token,
          (_, controls) => {
            const timer = setTimeout(
              () =>
                controls.enter(() => controls.emit(Msg.UndoExpired({ token }))),
              Math.max(0, expires - Date.now()),
            );

            return () => clearTimeout(timer);
          },
        ),
      ),
      inputs.browserEvents({
        mac: model.mac,
        canSendQueued: !model.modal && !!firstQueued(model),
        canReopenTab: !model.modal && !model.busy && canReopenTab(model),
        keys: model.keys,
        projectKeys: actionShortcuts(model),
        provider: model.provider,
        model: model.model,
        effort: model.effort,
        speed: model.speed,
        comparisons: model.comparisons,
        runner: model.runner,
        workflow: model.workflow,
        questionPages: model.questionPages,
        recording: model.recording,
        recall: model.recall,
        attachments: model.attachments,
        drafts: model.drafts,
        documents: model.documents,
        questionDrafts: model.questionDrafts,
        draftGroup: model.draftGroup,
        draftSlot: model.draftSlot,
        draftCreated: model.draftCreated,
        draftPermission: model.draftPermission,
        draft: model.draft,
        note: model.note,
        commitMessage: model.commitMessage,
        thread: model.thread,
        project: model.project,
        database: model.data.database,
      }),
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
