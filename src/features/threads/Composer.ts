import { factoryQuestion } from "../../../shared/questions.ts";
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
import { composerReasoning } from "../models/reasoning.ts";
import { comparisonDraft } from "../models/view.ts";
import { menu, accessNote, titles } from "../context/view.ts";
import { promptEditor } from "../composer/mount.ts";
import { shelf, picker, uploadAttributes } from "../attachments/view.ts";
import { uploading, owner } from "../attachments/update.ts";
import { queuePanel } from "./Prompts.ts";
import { Schema } from "effect";
import { Button, Icon } from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import {
  Msg,
  set,
  send,
  type Model,
  projectOf,
  usesDirect,
  environmentOf,
  githubAvailable,
} from "../../app/model.ts";
import {
  Action,
  projectFactory,
  Provider,
  providerName,
  type Run,
} from "../../../shared/contracts.ts";
import { TextInput, type H, focus, statusLabel } from "../../app/ui.ts";

import { runPicker } from "../environments/view.ts";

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

  if (r && interactive && factoryQuestion(r))
    return h.div
      .class("bottom")
      .children(
        h.div
          .class("stream")
          .children(queuePanel(h, m, r), questionPanel(h, m, r)),
      );

  const note = waiting && (!interactive || !m.followUp);
  const queueing = interactive && (running || (waiting && !note));
  const live = r && queueing ? draftControl(m, r) : undefined;
  const steering = live?.preferred;

  const pending =
    !!r && (m.steeringPending[r.id] || m.data.steering?.[r.id]?.busy);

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
                  ? "Describe a task or ask a question. PStack will choose a playbook."
                  : !cloud && !(p.inherited ? p.localFactory : p.factory)
                    ? "Describe a task or try “Set up a local factory that runs tests before review”"
                    : promptHint;

  const lockedInput = (running && !queueing) || blocked || (cloud && m.busy);

  const quotes = Array.from(
    m.draft.matchAll(/^> \[Reply (\d+)\]\(#reply-([\w-]+)-(\d+)\)$/gm),
  );

  const modelControls = [
    !m.comparisons.length &&
      !github &&
      Icon(h, provider === "example" ? "Box" : "Terminal", 15),
    github || !!m.comparisons.length
      ? false
      : fixed
        ? h.span(providerName(provider))
        : Select(h, {
            key: "provider",
            props: {
              label: "Provider",
              disabled: m.busy,
              value: m.provider,
              options: ((r ? !r.factory.path : usesDirect(m))
                ? [
                    "codex",
                    "claude-code",
                    ...["acp", "opencode", "gemini"].filter((id) =>
                      (remoteEnv
                        ? remoteEnv.capabilities[p.id]?.agents
                        : m.data.providers
                      )?.includes(id),
                    ),
                  ]
                : ["factory", "codex", "claude-code"]
              ).map((value) => ({
                value,
                label: providerName(value),
                disabled:
                  !!remoteEnv &&
                  value !== "factory" &&
                  !remoteEnv.capabilities[p.id]?.agents.includes(value),
              })),
            },
            onEmit: {
              Changed: ({ value }) =>
                Msg.Provider({
                  provider: Schema.decodeUnknownSync(Provider)(value),
                }),
            },
          }),
    !m.comparisons.length &&
      !github &&
      !fixed &&
      provider !== "factory" &&
      TextInput(h, "model", "Default model", m.model),
    !fixed && !cloud && !m.comparisons.length && composerReasoning(h, m),
    !github &&
      !fixed &&
      (m.runner === "local" || !!remoteEnv) &&
      Button(h, {
        label: "Choose models",
        icon: "ChevronDown",
        variant: m.comparisons.length || m.narrow ? "plain" : "icon",
        disabled: m.busy,
        onClick: set("modal", "Choose models"),
      }),
  ] as const;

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
      !r && !p.folder && runPicker(h, m),
      h.div
        .key("composer")
        .class("composer")
        .attrs(uploadAttributes(m, attachable && !m.modal))
        .children(
          waiting &&
            interactive &&
            h.div.class("line prompt-mode").children(
              Button(h, {
                label: "Decision note",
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
                "Waiting for the agent to accept your message…",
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
                        e.key === "Enter" && !e.shift && !e.composing && !note
                          ? queueing && (e.meta || e.ctrl)
                            ? Msg.Enqueue({ mode: "opposite" })
                            : !queueing && (e.meta || e.ctrl)
                              ? Msg.Submit({ background: true })
                              : submit
                          : undefined,
                      { preventDefault: true },
                    ),
            ),
          h.div.class("toolbar").children(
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
              Button(h, {
                label: "Prompt stash",
                icon: "Bookmark",
                variant: "icon",
                onClick: set("modal", "Prompt stash"),
              }),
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
                    : (projectFactory(p)?.dispatch?.workflow ?? "factory:go") +
                        " · Default branch",
                ),
            h.span.class("tool-spacer"),
            !projectRunner && permissionButton(h, m),
            projectRunner
              ? h.span("Project runner · Claude Code")
              : m.narrow && !fixed && !github && !m.comparisons.length
                ? h.details.class("model-controls").children(
                    h.summary
                      .class("line")
                      .attr("aria-label", "Model controls")
                      .children(
                        h.span
                          .class("truncate")
                          .children(m.model || providerName(provider)),
                        Icon(h, "ChevronDown", 14),
                      ),
                    h.div.class("line").children(modelControls),
                  )
                : modelControls,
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
                onClick: Msg.Enqueue({ mode: steering ? "Queue" : "Steer" }),
              }),
            running &&
              r &&
              Button(h, {
                label: "Stop",
                onClick: send(
                  Action.cases.Stop.make({
                    id: r.id,
                    turn: r.entries.findLastIndex((e) => e.kind === "request"),
                  }),
                ),
                icon: "Square",
                className: "stop",
              }),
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
                  (m.attachments.length ? !attachable : !m.draft.trim()),
              }),
          ),
        ),
      h.div.class("under").children(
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
