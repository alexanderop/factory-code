import { hostControls, Panel } from "../../adapters/hostControls.ts";
import { Approval } from "../../components/Approval.ts";
import { currentTurn, nextStep } from "../../../shared/factoryRun.ts";
import { factoryQuestion, primaryQuestion } from "../../../shared/questions.ts";
import { completion, contextUsage } from "../composer/tools.ts";
import { goalBanner } from "./goals.ts";
import { goalCommand } from "../../../shared/goals.ts";
import {
  clearCommand,
  compactCommand,
  contextCommand,
} from "../../../shared/sessions.ts";
import { approvalCards, permissionButton } from "../permissions/view.ts";
import { questionPanel } from "../questions/view.ts";
import { draftControl } from "./steering.ts";
import { usageCommand } from "../usage/state.ts";
import { discardButton } from "../drafts/view.ts";
import { pendingFindings } from "./forks.ts";
import { sideCommand } from "../../../shared/sideChats.ts";
import { occupant } from "../../../shared/forks.ts";
import { modelTrigger } from "../models/picker.ts";
import { comparisonDraft } from "../models/view.ts";
import { menu, accessNote, titles } from "../context/view.ts";
import { promptEditor } from "../composer/mount.ts";
import { shelf, picker, uploadAttributes } from "../attachments/view.ts";
import { uploading, owner } from "../attachments/update.ts";
import { queuePanel } from "./Prompts.ts";
import { Button, Icon } from "../../components/controls.ts";
import {
  Msg,
  set,
  send,
  type Model,
  projectOf,
  environmentOf,
  usesDirect,
  githubAvailable,
} from "../../app/model.ts";
import {
  Action,
  projectFactory,
  providerName,
  type Run,
} from "../../../shared/contracts.ts";
import { type H, focus, statusLabel } from "../../app/ui.ts";

import { runPicker } from "../environments/view.ts";

function approvalPanel(h: H, m: Model, r: Run, hosted?: { followUp: boolean }) {
  const currentStage = r.factory.steps.find((s) => s.id === r.stage);
  const lastGate = r.entries.findLast((e) => e.kind === "gate");

  const turn = currentTurn(r);

  const props = {
    decisions: turn
      .filter((e) => e.stageAnswer)
      .map((e) => e.text)
      .join("\n\n"),
    question: lastGate?.text ?? "Continue?",
    transition:
      currentStage && r.factory.path
        ? currentStage.label + " → " + nextStep(r.factory, currentStage)
        : "",
    description:
      r.provider === "example"
        ? "Run the three local tests in this worktree."
        : (currentStage?.gate?.answers ?? ""),
    disabled: m.busy || !m.online,
  };

  const key = r.id + ":" + r.updated;

  if (hosted) {
    if (m.modal) return false;
    const { disabled, ...details } = props;

    return h.div.key(key).onMount(
      hostControls({
        disabled,
        panel: Panel.cases.Decision.make({
          id: r.id,
          version: r.updated,
          report:
            turn.findLast((e) => e.kind === "result" && e.stage === r.stage)
              ?.text ?? "",
          ...details,
          note: m.note,
          followUp: hosted.followUp,
        }),
      }),
    );
  }

  return Approval(h, {
    key,
    props,
    onEmit: {
      Decided: ({ approve }) =>
        send(
          Action.cases.Answer.make({
            id: r.id,
            approve,
            note: m.note,
            version: r.updated,
          }),
        ),
    },
  });
}

export function Composer(h: H, m: Model, r: Run | undefined) {
  const p = projectOf(m);

  const waiting = r?.status === "waiting",
    running = r?.status === "running";

  const paired = !!r?.remote?.interactive && r.remote.version > 0;

  const locked =
    (r?.provider === "example" || (!!r?.remote && !paired)) &&
    !waiting &&
    !running;

  const local =
    !!r && !r.remote && !r.cloud && r.provider !== "example" && !r.archived;

  const interactive = local || (paired && !r?.archived);

  const stopping =
    !!r &&
    m.stopping[r.id] === r.entries.findLastIndex((e) => e.kind === "request");

  const pendingQuestion = r && primaryQuestion(r);

  const focused =
    pendingQuestion &&
    (pendingQuestion.blocking || pendingQuestion.stageInput === "required");

  const input = !!r && !!factoryQuestion(r);
  const gate = waiting && !input;
  const hasDraft = !!(m.draft || m.attachments.length);

  const writing =
    pendingQuestion &&
    (m.questionChat === pendingQuestion.key ||
      (hasDraft && m.questionChat !== "hide/" + pendingQuestion.key));

  if (
    r &&
    interactive &&
    pendingQuestion &&
    (pendingQuestion.factoryStage || ((local || input) && focused && !writing))
  )
    return h.div.class("bottom").children(
      h.div.class("stream").children(
        approvalCards(h, m, r),
        queuePanel(h, m, r),
        questionPanel(h, m, r),
        (running || pendingQuestion.stageInput) &&
          h.div.class("line question-tools").children(
            pendingQuestion.blocking &&
              Button(h, {
                label: stopping ? "Stopping…" : "Stop",
                disabled: stopping || !m.online,
                variant: "plain",
                icon: "Square",
                onClick: send(
                  Action.cases.Stop.make({
                    id: r.id,
                    turn: r.entries.findLastIndex((e) => e.kind === "request"),
                  }),
                ),
              }),
            Button(h, {
              label: hasDraft ? "Resume follow-up draft" : "Write a follow-up",
              variant: "plain",
              onClick: set("questionChat", pendingQuestion.key),
            }),
          ),
      ),
    );

  const hostedGate = !!(
    gate &&
    m.embedded &&
    !r.remote &&
    !r.cloud &&
    r.id === m.thread &&
    !pendingQuestion
  );

  const note = gate && (!interactive || !m.followUp);

  if (hostedGate && note && r) {
    return h.div
      .class("bottom")
      .children(
        h.div
          .class("stream")
          .children(
            local && pendingFindings(h, m, r),
            interactive && approvalCards(h, m, r),
            interactive && !r.missing && queuePanel(h, m, r),
            approvalPanel(h, m, r, { followUp: interactive }),
          ),
      );
  }

  const queueing = interactive && (running || (waiting && !note));
  const live = r && queueing ? draftControl(m, r) : undefined;
  const steering = live?.preferred;

  const pending =
    !!r &&
    (m.queuePending[r.id] ||
      m.steeringPending[r.id] ||
      m.data.steering?.[r.id]?.busy);

  const submit = queueing
    ? Msg.Enqueue({ mode: steering ? "Steer" : "Queue" })
    : Msg.Submit({ background: false });

  const fixed =
    (running && !queueing) ||
    note ||
    (!!r?.remote && !paired) ||
    r?.provider === "example";

  const provider = fixed && r ? r.provider : m.provider;

  if (r && (r.cloud || locked)) {
    const source = r.cloud
      ? "GitHub Actions"
      : (r.remote?.name ?? "Local demo");

    return h.div.class("bottom").children(
      h.div.class("stream").children(
        h.div.class("demo-end apart").children(
          h.span(source + " · " + statusLabel(r)),
          Button(h, {
            label: "New thread",
            onClick: Msg.New({ id: p.id }),
            icon: "Plus",
          }),
        ),
      ),
    );
  }

  const github = !r && m.runner === "github",
    env = !r ? environmentOf(m) : undefined;

  const cloud = !r && m.runner !== "local";

  const remoteEnv = r?.remote
    ? m.data.environments.find((e) => e.id === r.remote?.environment)
    : env;

  const linked = remoteEnv?.projects[p.id] === r?.remote?.project;

  const projectRunner =
    !cloud &&
    (r || !usesDirect(m)) &&
    !!(r ? r.factory : p.factory)?.sketchcastRunner;

  const attachable =
    !projectRunner &&
    !note &&
    (r
      ? interactive
      : !cloud || (!!env && env.capabilities[p.id]?.interactive !== false));

  const localContext = attachable && !r?.remote && !cloud;

  const other = r && occupant(m.data.runs, r, undefined, true);

  const blocked =
    !!r?.missing ||
    (paired && !linked) ||
    (!r &&
      (github
        ? !githubAvailable(p)
        : cloud
          ? !env
          : !!p.problem && !p.factoryProblem));

  const workflow = r?.factory ?? p.factory;

  const promptHint = localContext
    ? "Ask anything. @ files, $ skills, / commands"
    : "Describe a task…";

  const hint = r?.missing
    ? "Restore or choose a workspace to continue"
    : queueing
      ? steering
        ? "Steer the current turn…"
        : "Queue a follow-up for the next turn…"
      : github
        ? projectFactory(p)?.dispatch
          ? "Describe a task for the workflow…"
          : "Describe a new GitHub issue or enter #123…"
        : note
          ? "Add an optional note to your decision…"
          : running
            ? "Agent is working…"
            : r
              ? r.status === "ready" && !r.origin
                ? "Describe a task for this worktree…"
                : localContext
                  ? promptHint
                  : "Send a follow-up…"
              : p.folder
                ? "Describe a task for this folder…"
                : !cloud && p.factory?.builtIn
                  ? "Describe a task or ask a question…"
                  : promptHint;

  const lockedInput =
    (running && !queueing) ||
    blocked ||
    (cloud && m.busy) ||
    m.sendingDraft === owner(m);

  const quotes = Array.from(
    m.draft.matchAll(/^> \[Reply (\d+)\]\(#reply-([\w-]+)-(\d+)\)$/gm),
  );

  return h.div.class("bottom").children(
    h.div.class("stream").children(
      other &&
        h.div.class("demo-end apart").children(
          h.span("Sending paused while another thread uses this folder."),
          Button(h, {
            label: "Open " + other.title,
            onClick: Msg.Select({ id: other.id }),
            icon: "ArrowUpRight",
          }),
        ),
      r && local && pendingFindings(h, m, r),
      r && interactive && approvalCards(h, m, r),
      r && interactive && questionPanel(h, m, r),
      r && interactive && !r.missing && queuePanel(h, m, r),
      r && interactive && goalBanner(h, r),
      pendingQuestion &&
        writing &&
        focused &&
        local &&
        h.div.class("line question-tools").children(
          h.small.class("question-reminder").children("Questions pending"),
          Button(h, {
            label: "Hide follow-up",
            variant: "plain",
            onClick: set("questionChat", "hide/" + pendingQuestion.key),
          }),
        ),
      r && gate && !hostedGate && approvalPanel(h, m, r),
      r &&
        gate &&
        !hostedGate &&
        h.div.class("compact-note").children(
          Button(h, {
            label:
              m.expandedGate === r.id
                ? "Hide composer"
                : m.note
                  ? "Edit decision note"
                  : "Add note or follow-up",
            variant: "plain",
            onClick: set("expandedGate", m.expandedGate === r.id ? "" : r.id),
          }),
        ),
      h.div
        .key("composer")
        .class(
          "composer",
          gate && !hostedGate && m.expandedGate !== r?.id && "compact-gate",
        )
        .attrs(uploadAttributes(m, attachable && !m.modal))
        .children(
          gate &&
            interactive &&
            h.div.class("line prompt-mode").children(
              Button(h, {
                label: hostedGate ? "Review decision" : "Decision note",
                variant: "plain",
                selected: note,
                disabled: note,
                onClick: Msg.Toggle({ key: "followUp" }),
              }),
              Button(h, {
                label: "Follow-up",
                variant: "plain",
                selected: !note,
                disabled: !note,
                onClick: Msg.Toggle({ key: "followUp" }),
              }),
            ),
          !!m.comparisons.length && comparisonDraft(h, m),
          paired &&
            !linked &&
            h.p("Reconnect this runner checkout to send a follow-up."),
          !note &&
            r?.rewindDraft &&
            !m.draft &&
            !m.attachments.length &&
            Button(h, {
              label: "Recover prompt",
              icon: "Pencil",
              variant: "plain",
              disabled: m.busy || uploading(m),
              onClick: Msg.RecoverPrompt(),
            }),
          !note && r && m.data.daily?.context && contextUsage(h, m, r),
          !note &&
            m.removedFile?.owner === owner(m) &&
            Button(h, {
              label: "Undo remove " + m.removedFile.file.name,
              variant: "plain",
              onClick: Msg.UndoAttachment(),
            }),
          !note && shelf(h, m.attachments, m),
          !note &&
            !attachable &&
            !!m.attachments.length &&
            h.p("Choose a local or updated paired runner to send files."),
          !note &&
            r &&
            quotes.length > 0 &&
            h.div
              .class("reply-links line")
              .children(
                quotes
                  .filter(
                    (match) =>
                      match[2] === r.id &&
                      r.entries[Number(match[3])]?.kind === "result",
                  )
                  .map((match) =>
                    h.a
                      .attr("href", "#reply-" + r.id + "-" + match[3])
                      .children(Icon(h, "Quote", 13), "Reply " + match[1]),
                  ),
              ),
          pending &&
            h.small
              .class("line")
              .attr("role", "status")
              .children(
                Icon(h, "LoaderCircle", 14),
                r && m.queuePending[r.id]
                  ? "Updating queue…"
                  : "Waiting for the agent to accept your message…",
              ),
          !note && accessNote(h, m, m.draft),
          h.div
            .key("input/" + m.draftEpoch)
            .class("context-host")
            .attr(
              "data-context-owner",
              attachable && !lockedInput ? owner(m) : undefined,
            )
            .attr("data-context-remote", localContext ? undefined : "true")
            .children(
              attachable && menu(h, m),
              !note && m.richText
                ? promptEditor(h, {
                    id: owner(m),
                    text: m.draft,
                    suggestion: completion(m.draft, r),
                    titles: titles(m, m.draft),
                    hint,
                    queueing,
                    queue: false,
                    locked: lockedInput,
                    recalling: m.recall >= 0,
                  })
                : h.textarea
                    .key(owner(m) + (note ? "/note" : "/prompt"))
                    .class(!note && "message-input")
                    .onMount(focus({}))
                    .attrs({
                      rows: "2",
                      placeholder: hint,
                      "aria-label": note ? "Approval note" : "Message",
                    })
                    .disabled(lockedInput)
                    .value(note ? m.note : m.draft)
                    .on("input", (e) => set(note ? "note" : "draft", e.value))
                    .on(
                      "keydown",
                      (e) =>
                        e.key === "Enter" &&
                        !e.shift &&
                        !e.alt &&
                        !e.repeat &&
                        !e.composing &&
                        !note
                          ? queueing && (e.meta || e.ctrl)
                            ? Msg.Enqueue({ mode: "opposite" })
                            : !queueing && (e.meta || e.ctrl)
                              ? Msg.Submit({ background: true })
                              : submit
                          : undefined,
                      { preventDefault: true },
                    ),
            ),
          h.div
            .key("toolbar")
            .class("toolbar")
            .children(
              attachable && picker(h, m),
              !note &&
                Button(h, {
                  label: "Prompt tools",
                  variant: "icon",
                  icon: "ListChecks",
                  disabled: lockedInput,
                  onClick: set("modal", "Prompt tools"),
                }),
              !note &&
                !!(m.draft || m.attachments.length || uploading(m)) &&
                discardButton(h, m, owner(m)),
              !note &&
                (!running || queueing) &&
                h.button
                  .class("icon-only stash-trigger")
                  .attrs({
                    type: "button",
                    "aria-label": "Prompt stash",
                    "aria-description": m.stash.length + " saved",
                    title: "Prompt stash · " + m.stash.length + " saved",
                  })
                  .on("click", set("modal", "Prompt stash"))
                  .children(
                    Icon(h, "Bookmark"),
                    !!m.stash.length && h.span(String(m.stash.length)),
                  ),
              r &&
                interactive &&
                !note &&
                Button(h, {
                  label: "Conversation context",
                  icon: "ChartColumn",
                  variant: "icon",
                  onClick: set("modal", "Conversation context"),
                }),
              !!r &&
                workflow?.path &&
                Button(h, {
                  label: workflow.name,
                  onClick: set("section", "Blueprint"),
                  icon: "Workflow",
                  variant: "plain",
                  className: "factory-link",
                }),
              github &&
                h.span
                  .class("line")
                  .children(
                    Icon(h, "GitBranch", 14),
                    m.busy
                      ? "Checking GitHub…"
                      : (projectFactory(p)?.dispatch?.workflow ??
                          "factory:go") + " · Default branch",
                  ),
              h.span.class("tool-spacer"),
              !github &&
                (projectRunner
                  ? h.span("Project runner · Claude Code")
                  : fixed
                    ? h.span(providerName(provider))
                    : modelTrigger(h, m)),
              !projectRunner && permissionButton(h, m),
              !note &&
                h.div
                  .key("turn-actions")
                  .class("turn-actions", queueing && "queueing")
                  .children(
                    h.span
                      .key("secondary")
                      .class("secondary-action")
                      .children(
                        live &&
                          !usageCommand(m.draft) &&
                          sideCommand(r, m.draft) === undefined &&
                          Button(h, {
                            label: steering ? "Queue follow-up" : "Steer",
                            icon: steering ? "ListOrdered" : "ArrowUpRight",
                            variant: "plain",
                            disabled:
                              !!pending ||
                              m.busy ||
                              !m.online ||
                              uploading(m) ||
                              (!m.draft.trim() && !m.attachments.length),
                            onClick: Msg.Enqueue({
                              mode: steering ? "Queue" : "Steer",
                            }),
                          }),
                      ),
                    h.span.key("cancel").children(
                      running &&
                        r &&
                        Button(h, {
                          label: stopping ? "Stopping…" : "Stop",
                          disabled: stopping || !m.online,
                          onClick: send(
                            Action.cases.Stop.make({
                              id: r.id,
                              turn: r.entries.findLastIndex(
                                (e) => e.kind === "request",
                              ),
                            }),
                          ),
                          icon: "Square",
                          className: "stop",
                        }),
                    ),
                    h.span.key("submit").children(
                      !(running && !queueing) &&
                        !note &&
                        Button(h, {
                          label: goalCommand(m.draft)
                            ? goalCommand(m.draft)?.kind === "set"
                              ? "Review goal"
                              : "Goal command"
                            : !m.attachments.length && contextCommand(m.draft)
                              ? "Show conversation context"
                              : !m.attachments.length && compactCommand(m.draft)
                                ? "Review compaction"
                                : interactive &&
                                    clearCommand(m.draft) &&
                                    !m.attachments.length
                                  ? queueing
                                    ? "Queue new session"
                                    : "Start new session"
                                  : usageCommand(m.draft)
                                    ? "Show usage limits"
                                    : sideCommand(r, m.draft) !== undefined
                                      ? "Ask in side chat"
                                      : queueing
                                        ? steering
                                          ? "Steer"
                                          : "Queue follow-up"
                                        : github
                                          ? "Review cloud run"
                                          : env
                                            ? "Review remote run"
                                            : "Send request",
                          onClick: submit,
                          icon: queueing
                            ? steering
                              ? "ArrowUpRight"
                              : "ListOrdered"
                            : cloud
                              ? "ArrowUpRight"
                              : "ArrowUp",
                          variant: cloud ? "primary" : "icon",
                          className: cloud ? "" : "send",
                          disabled:
                            !!pending ||
                            !!other ||
                            blocked ||
                            !m.online ||
                            m.busy ||
                            uploading(m) ||
                            (m.attachments.length
                              ? !attachable
                              : !m.draft.trim()),
                        }),
                    ),
                  ),
            ),
        ),
      !r && !p.folder
        ? runPicker(h, m)
        : h.div.class("under").children(
            Button(h, {
              label: p.folder
                ? r
                  ? "Workspace folder"
                  : "Local folder"
                : github
                  ? (p.actionsRepo ?? p.name)
                  : (r?.branch ?? p.branch),
              onClick: set("modal", "Workspace"),
              icon: p.folder ? "Folder" : "GitBranch",
              variant: "plain",
            }),
            h.span
              .class("line")
              .children(
                Icon(h, cloud || r?.remote ? "Cloud" : "Monitor", 13),
                github
                  ? "GitHub Actions"
                  : (r?.remote?.name ??
                      env?.name ??
                      (r && !r.inPlace ? "Local worktree" : "Local")),
              ),
          ),
    ),
  );
}
