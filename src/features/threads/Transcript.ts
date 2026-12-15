import { summary as awsSummary } from "../aws/view.ts";
import { factoryQuestion } from "../../../shared/questions.ts";
import { retryPanel } from "../studio/runView.ts";
import {
  stageArt,
  localStageName,
  localDescription,
} from "../studio/runPath.ts";
import { nextStep } from "../../../shared/factoryRun.ts";
import { ProviderMark } from "../../components/ProviderMark.ts";
import { compacted } from "../context/sessions.ts";
import { editableTurn } from "../../../shared/rewind.ts";
import { previewFor, liveReply, incomplete } from "../activity/replies.ts";
import { effortLabel } from "../../../shared/models.ts";
import { messageActions, rendered } from "../markdown/view.ts";
import { turnTotals } from "../usage/state.ts";
import { usageButton } from "../usage/view.ts";
import { timeline } from "../activity/state.ts";
import {
  activityGroup,
  findActivity,
  hit,
  highlight,
} from "../activity/view.ts";
import { canAsk } from "../../../shared/sideChats.ts";
import { parentLink } from "../sideChats/view.ts";
import { WorkspaceOffer } from "../../../shared/activity.ts";
import { target, SidebarChange } from "../../../shared/sidebar.ts";
import { canBranch, branchPoint } from "../../../shared/forks.ts";
import { related } from "./forks.ts";
import { recovery } from "./relocation.ts";
import { canWatch, watching } from "../../../shared/watches.ts";
import { hasPull, pullKey, pullUrl } from "../../../shared/linkedPulls.ts";
import { watchSummary } from "../pulls/watch.ts";
import { GitRequest } from "../../../shared/git.ts";
import { siblings } from "../models/view.ts";
import { handoffReceipt, sessionReceipt } from "../context/history.ts";
import { requestContent } from "../context/view.ts";
import { shelf } from "../attachments/view.ts";
import { pullLink } from "../git/publish.ts";
import { Approval } from "../../components/Approval.ts";
import { Button, Icon } from "../../components/controls.ts";
import { DiffStats, fileTotals } from "../../components/Patch.ts";
import { Msg, set, send, type Model } from "../../app/model.ts";
import type { diffFiles } from "./diff.ts";
import {
  Action,
  type Run,
  label,
  providerName,
} from "../../../shared/contracts.ts";
import { cloudCard } from "../cloud/view.ts";
import { preview as cardPreview } from "./preview.ts";
import { messageTime } from "./timestamps.ts";
import { scrollToEnd } from "./scroll.ts";
import { type H, stageIcon } from "../../app/ui.ts";

const eventIcons = {
  error: "CircleAlert",
  answer: "UserRound",
  log: "Terminal",
  gate: "GitBranch",
  proposal: "GitBranch",
  html: "GitBranch",
  route: "GitBranch",
} as const;

function changedFiles(h: H, files: ReturnType<typeof diffFiles>) {
  const title =
    files.length + (files.length === 1 ? " changed file" : " changed files");

  return h.div.class("patch-link").children(
    h.details.attr("open", "").children(
      h.summary
        .class("line")
        .attr("aria-label", title)
        .children(
          h.strong(title),
          fileTotals(h, files),
          Icon(h, "ChevronRight", 14),
        ),
      h.div.class("patch-files scroll").children(
        files.map((file) =>
          h.div
            .class("file-line")
            .attr("title", file.file)
            .children(
              Icon(h, "FileCode2", 14),
              h.span.class("tw:mr-auto tw:truncate").children(file.file),
              DiffStats(h, file.added, file.removed),
            ),
        ),
      ),
    ),
    Button(h, {
      label: "Open diff",
      icon: "FileDiff",
      variant: "plain",
      onClick: set("section", "Changes"),
    }),
  );
}

export function Transcript(
  h: H,
  m: Model,
  r: Run,
  files: ReturnType<typeof diffFiles>,
) {
  function timestamp(time: number) {
    const { text, ...attrs } = messageTime(time, m.sidebarNow);

    return h.time.attrs(attrs).children(text);
  }

  const preview = previewFor(m, r);
  const usage = turnTotals(r, m.prices);
  const activity = timeline(r, m.activity.tools, m.activityFind);
  const localRunner = !!r.factory.sketchcastRunner && !r.cloud;
  const compact = localRunner && !activity.query;

  const names = new Map(
    r.factory.steps.map((s) => [
      s.id,
      localRunner ? localStageName(r.factory, s) : s.label,
    ]),
  );

  const receipts = new Map<number, string[]>();
  const lastResult = r.entries.findLastIndex((e) => e.kind === "result");
  const currentStage = r.factory.steps.find((s) => s.id === r.stage);
  const lastGate = r.entries.findLastIndex((e) => e.kind === "gate");

  const latest = r.entries.findLastIndex(
    (e) => e.kind !== "log" && e.kind !== "steer",
  );

  const checkpoints = new Map(r.checkpoints?.map((c) => [c.index, c]));
  let turn = 0;
  let reply = 0;

  const events = r.entries.map((e, i) => {
    if (r.sideChat && i < r.sideChat.start) return false;

    if (e.compaction) return compacted(h, e.compaction, e.text);

    if (e.newSession)
      return h.div.class("session-divider").children("New session");

    if (e.tool) return activityGroup(h, m, r, activity, i);

    if (activity.hidden.has(i)) return false;

    if (compact && e.kind === "error" && r.entries[i + 1]?.factoryQuestions)
      return false;

    if (e.interrupted) return incomplete(h, e.text, i, activity.query);

    if (e.intermediate)
      return h.p
        .key("progress-" + i)
        .class("activity-progress")
        .children(highlight(h, e.text, activity.query));

    if (e.proposal) {
      const proposal = e.proposal;

      return h.article
        .key(String(i))
        .class("proposal")
        .children(
          h.div
            .class("line")
            .children(
              Icon(h, "Workflow"),
              h.strong(
                (proposal.scope === "global" ? "Global" : "Project") +
                  " factory proposal",
              ),
              h.small(proposal.revision === "new" ? "Create" : "Update"),
            ),
          h.p(proposal.summary),
          Button(h, {
            label: "Open proposal in Studio",
            onClick: Msg.OpenProposal({ proposal }),
            icon: "Pencil",
          }),
        );
    }

    if (e.investigation)
      return h.article
        .key(String(i))
        .class("aws-card")
        .children(
          h.div.class("aws-line").children(
            h.strong("CloudWatch Logs"),
            Button(h, {
              label: "Open CloudWatch",
              icon: "Cloud",
              variant: "plain",
              onClick: Msg.OpenSurface({ tab: "CloudWatch" }),
            }),
          ),
          awsSummary(h, e.investigation),
        );

    if (e.card) return cardPreview(h, m, r, i, e.card);

    if (e.factoryPlan)
      return h.button
        .key(String(i))
        .class("playbook-event")
        .on("click", set("section", "Blueprint"))
        .children(
          Icon(h, "GitBranch", 15),
          h.strong("Blueprint route · " + label(e.factoryPlan.playbook)),
          e.factoryPlan.size && h.span(label(e.factoryPlan.size)),
          Icon(h, "ChevronRight", 14),
        );

    if (
      compact &&
      e.kind === "log" &&
      !e.stage &&
      e.text.startsWith("Starting project runner · ")
    ) {
      return h.details
        .key(String(i))
        .class("hook-receipt")
        .children(
          h.summary(
            Icon(h, "Terminal", 14),
            "Local project runner",
            Icon(h, "ChevronRight", 13),
          ),
          h.p(e.text),
        );
    }

    if (e.hookStatus) {
      // Keep consecutive hook checks together, including their original search hits.
      const prior = r.entries[i - 1];

      if (
        !activity.query &&
        prior?.hookStatus === e.hookStatus &&
        prior.stage === e.stage
      )
        return false;
      const lines = [e.text];

      if (!activity.query) {
        for (let j = i + 1; j < r.entries.length; j++) {
          const item = r.entries[j];

          if (item.hookStatus !== e.hookStatus || item.stage !== e.stage) break;
          lines.push(item.text);
        }
      }

      // Keep the configuration with its completed station, never hide warnings.
      if (compact && e.hookStatus === "configured") {
        let index = i + lines.length;

        // Intake may announce its selection between configuration and result.
        while (r.entries[index]?.factoryPlan) index++;
        const next = r.entries[index];

        if (
          next?.stage === e.stage &&
          next.kind === "result" &&
          e.stage !== "ship"
        ) {
          receipts.set(index, lines);

          return false;
        }
      }

      const issue = e.hookStatus === "warning" || e.hookStatus === "denied";

      return h.details
        .key(String(i))
        .class("hook-receipt", "check-" + e.hookStatus)
        .attr("open", issue || activity.query ? "" : undefined)
        .children(
          h.summary(
            Icon(h, issue ? "CircleAlert" : "ShieldCheck", 14),
            h.strong(
              {
                passed:
                  lines.length +
                  (lines.length === 1 ? " hook passed" : " hooks passed"),
                configured: "Stage hooks",
                denied: "Edit blocked",
                warning: "Hook warning",
              }[e.hookStatus],
            ),
            h.span.class("truncate").children(names.get(e.stage) ?? e.stage),
            Icon(h, "ChevronRight", 13),
          ),
          lines.map((line) => h.p(highlight(h, line, activity.query))),
        );
    }

    if (e.kind === "route" && e.decision) {
      const choice = e.decision;

      if (
        compact &&
        (choice.when === "pass" ||
          (e.stage === "intake" &&
            choice.when.startsWith("pass, blueprint route ")))
      )
        return false;

      return h.button
        .key(String(i))
        .class("decision-event")
        .attr("title", "View blueprint")
        .on("click", set("section", "Blueprint"))
        .children(
          Icon(h, "GitBranch", 15),
          h.strong(names.get(e.stage) ?? (e.stage || "Start")),
          Icon(h, "ArrowRight", 13),
          h.strong(names.get(choice.to) ?? label(choice.to)),
          h.span("Route " + (choice.index + 1) + " · " + choice.when),
        );
    }

    if (e.kind === "request" || e.kind === "steer") {
      if (e.kind === "request") turn++;
      const point = checkpoints.get(i);
      const copyKey = "request/" + r.id + "/" + i;
      const copied = m.copiedText === copyKey;

      return h.div
        .key(String(i))
        .class("request")
        .attrs({ "data-prompt": String(i), tabindex: "-1" })
        .children(
          h.div
            .class("bubble")
            .children(
              e.kind === "steer" && h.small("Sent during turn"),
              e.compactRequest &&
                r.status === "running" &&
                i === latest &&
                h.small
                  .class("line")
                  .children(Icon(h, "LoaderCircle", 14), "Compacting context…"),
              h.div
                .class("request-content")
                .children(
                  activity.query &&
                    e.text.toLowerCase().includes(activity.query)
                    ? highlight(h, e.text, activity.query)
                    : requestContent(h, m, e.text),
                ),
              shelf(h, e.attachments ?? []),
              e.merged && h.small("Included context from " + e.merged.title),
            ),
          point?.warning && h.small(point.warning),
          h.div.class("request-actions").children(
            timestamp(e.time),
            !!e.text &&
              Button(h, {
                label: copied ? "Copied" : "Copy message",
                icon: copied ? "Check" : "Copy",
                variant: "icon",
                onClick: Msg.CopyText({ key: copyKey, text: e.text }),
              }),
            Button(h, {
              label: "Copy prompt link",
              icon: "Link2",
              variant: "icon",
              onClick: Msg.CopyLink({ kind: "prompt", text: e.text }),
            }),
            e.kind === "request" && usageButton(h, r.id, i, turn, usage.get(i)),
            editableTurn(r, i) &&
              Button(h, {
                label: "Edit from here",
                variant: "icon",
                icon: "Pencil",
                disabled: m.busy || !m.online,
                onClick: send(
                  Action.cases.CheckRewind.make({
                    id: r.id,
                    index: i,
                    version: r.updated,
                  }),
                ),
              }),
            !r.missing &&
              !r.folder &&
              !r.remote &&
              point?.after &&
              point.before &&
              Button(h, {
                label: "Review turn " + turn,
                variant: "icon",
                icon: "GitBranch",
                disabled: m.busy || !m.online,
                onClick: send(
                  Action.cases.Git.make({
                    id: r.id,
                    request: GitRequest.cases.InspectTurn.make({ index: i }),
                  }),
                ),
              }),
          ),
        );
    }

    const s = r.factory.steps.find((s) => s.id === e.stage);

    if (
      e.kind === "running" &&
      (preview || i !== latest || r.status !== "running")
    )
      return false;

    if (e.kind === "gate" && i === lastGate && r.status === "waiting")
      return false;

    if (e.kind === "result" || e.kind === "running") {
      if (e.kind === "result") reply++;
      const scope = r.id + "-" + i;

      const author =
        !r.factory.path && e.agent?.provider
          ? providerName(e.agent.provider)
          : label(s?.worker ?? "Agent");

      const detail = r.factory.path ? names.get(e.stage) : e.agent?.model;

      const description =
        s && localRunner ? localDescription(r.factory, s) : s?.description;

      // The offline verifier appends the raw test runner log after its verdict.
      const logStart =
        activity.query || m.markdownRaw === scope
          ? -1
          : compact && e.stage === "ship"
            ? e.text.indexOf("\n\nFactory output: ")
            : r.provider === "example" && e.stage === "verify"
              ? e.text.indexOf("\n\n")
              : -1;

      const direct = !r.factory.path && e.kind === "result";

      const meta = h.div.class("report-title line").children(
        direct &&
          (e.agent?.provider === "codex" || e.agent?.provider === "claude-code")
          ? ProviderMark(h, e.agent.provider, 14)
          : r.factory.path && s
            ? stageArt(h, s.id)
            : Icon(h, stageIcon(e.stage), 14),
        h.strong(author),
        detail &&
          detail !== author &&
          h.span.class("tag truncate").children(detail),
        e.agent?.speed === "priority" && h.span.class("tag").children("Fast"),
        e.agent?.effort &&
          h.span
            .class("tag")
            .attr("title", e.agent.model || "Provider default")
            .children(effortLabel(e.agent.effort) + " reasoning"),
        timestamp(e.time),
        e.kind === "result" &&
          messageActions(h, m, e.text, scope, activity.query),
        e.kind === "result" &&
          !r.cloud &&
          (!r.remote || r.remote.interactive) &&
          r.provider !== "example" &&
          Button(h, {
            label: m.selection?.index === i ? "Cite selection" : "Cite reply",
            variant: "icon",
            icon: "Quote",
            className: "cite-reply",
            onClick: Msg.Cite({ index: i }),
          }),
        e.kind === "result" &&
          canAsk(r) &&
          m.selection?.index === i &&
          Button(h, {
            label: "Ask in side chat",
            variant: "plain",
            icon: "MessageSquare",
            className: "cite-reply",
            disabled: m.busy || !m.online,
            onClick: Msg.NewSide({ quote: m.selection.text }),
          }),
        e.kind === "result" &&
          canBranch(r) &&
          Button(h, {
            label: "Fork",
            accessibleLabel: "Fork from reply " + reply,
            variant: "icon",
            icon: "GitBranch",
            className: "cite-reply",
            disabled: m.busy || !m.online,
            onClick: Msg.Branch({ id: r.id, reply: i }),
          }),
      );

      const report = h.article
        .key(String(i))
        .class(
          "report",
          e.stage,
          direct && "direct-reply",
          i === lastResult && "latest-reply",
        )
        .attr("id", "reply-" + r.id + "-" + i)
        .children(
          h.div.class("content").children(
            !direct && meta,
            e.kind === "running"
              ? h.p
                  .class("line")
                  .children(
                    Icon(h, "LoaderCircle"),
                    activity.thinking
                      ? "Thinking…"
                      : description && r.factory.path
                        ? label(description) + "…"
                        : "Working…",
                  )
              : h.div.attr("data-reply", String(i)).children(
                  rendered(
                    h,
                    m,
                    logStart > 0 ? e.text.slice(0, logStart) : e.text,
                    {
                      scope,
                      actionsInHeader: true,
                      root:
                        r.cloud || r.remote || r.missing ? undefined : r.cwd,
                    },
                    activity.query,
                  ),
                  logStart > 0 &&
                    h.details
                      .class("activity-group")
                      .children(
                        h.summary(
                          Icon(h, localRunner ? "Folder" : "Terminal", 14),
                          localRunner ? "Factory output" : "Test output",
                        ),
                        h.pre
                          .class("report-text scroll")
                          .children(
                            e.text.slice(
                              logStart +
                                (localRunner
                                  ? "\n\nFactory output: ".length
                                  : 2),
                            ),
                          ),
                      ),
                ),
            direct && meta,
            e.handoff && handoffReceipt(h, e.handoff),
            e.session && sessionReceipt(h, e.session),
            i === r.origin?.reply &&
              h.div
                .class("fork-boundary line")
                .children(Icon(h, "GitBranch", 14), "Fork starts here"),
            i === lastResult && files.length > 0 && changedFiles(h, files),
          ),
        );

      if (!compact || e.kind !== "result" || !s || s.id === "ship")
        return report;
      const note = e.text.split(" · ").slice(1).join(" · ");

      return h.details
        .key("station-" + i)
        .class("station-receipt")
        .children(
          h.summary(
            stageArt(h, s.id),
            h.strong(s.label),
            author !== s.label && h.span.class("truncate").children(author),
            h.small.class("truncate").children(note),
            Icon(h, "CircleCheck", 14),
            Icon(h, "ChevronRight", 13),
          ),
          receipts
            .get(i)
            ?.map((line) => h.p.class("station-hooks").children(line)),
          report,
        );
    }

    const offer = e.watchOffer && e.pull;

    return h.div
      .key(String(i))
      .class("event", e.kind === "error" && "error")
      .children(
        Icon(h, e.factoryQuestions ? "MessageSquare" : eventIcons[e.kind], 14),
        h.span(e.text),
        e.offer &&
          !r.archived &&
          (!r.remote || r.paired?.workspace) &&
          Button(
            h,
            WorkspaceOffer.guards.Project(e.offer)
              ? {
                  label: "Review project",
                  icon: "FolderPlus",
                  onClick: Msg.ReviewProject({ intent: e.offer.intent }),
                  disabled: m.busy || !m.online,
                }
              : WorkspaceOffer.guards.Group(e.offer)
                ? {
                    label: "Join " + e.offer.name,
                    onClick: send(
                      Action.cases.Sidebar.make({
                        targets: [target(r)],
                        change: SidebarChange.cases.Move.make({
                          name: e.offer.name,
                        }),
                      }),
                    ),
                    disabled:
                      !m.online ||
                      m.busy ||
                      r.organization?.group === e.offer.name,
                  }
                : {
                    label: "Approve isolated task",
                    disabled: m.busy || !m.online || r.folder || !canAsk(r),
                    onClick: send(
                      Action.cases.Delegate.make({
                        id: r.id,
                        expected: branchPoint(r, null),
                        provider: r.provider,
                        model: r.model,
                        prompt: e.offer.task,
                        isolated: true,
                      }),
                    ),
                  },
          ),
        e.pull && pullLink(h, m, e.pull),
        offer &&
          canWatch(r) &&
          hasPull(r, offer) &&
          !watching(r).some((w) => pullKey(w) === pullKey(offer)) &&
          Button(h, {
            label: "Review watch",
            icon: "Eye",
            variant: "plain",
            onClick: Msg.PullMenu({ url: pullUrl(offer), watch: true }),
          }),
      );
  });

  return h.div
    .class("feed scroll")
    .key(r.id)
    .children(
      findActivity(h, m, activity),
      h.div.class("stream").children(
        siblings(h, m, r),
        related(h, m, r),
        r.sideChat && parentLink(h, m, r),
        r.sideChat &&
          r.status === "ready" &&
          !r.rewindDraft &&
          h.p("Ask a separate question using the parent thread’s context."),
        r.origin?.reply === null &&
          r.status === "ready" &&
          !r.rewindDraft &&
          h.div
            .class("pr-card")
            .children(
              h.h3("New conversation"),
              h.p(
                "This thread starts without previous messages. Files are shared with other threads using this folder.",
              ),
              h.code(r.cwd),
            ),
        r.design &&
          h.div
            .class("design-note line")
            .children(
              Icon(h, "Workflow", 14),
              r.design === "global"
                ? "Designing the global factory"
                : "Designing a project factory",
              h.small("Review before saving"),
            ),
        r.remote &&
          h.div.class("remote-line line").children(
            Icon(h, "Server"),
            h.strong(r.remote.name),
            " · " + r.remote.project,
            r.remote.notice && h.span(r.remote.notice),
            Button(h, {
              label: "Refresh status",
              onClick: send(Action.cases.RefreshRunner.make({ id: r.id })),
              icon: "RefreshCw",
              variant: "plain",
              disabled: m.busy || !m.online,
            }),
          ),
        events.map((event, i) => hit(h, activity, i)?.children(event) || event),
        preview && liveReply(h, m, preview),
        watchSummary(h, r),
        recovery(h, m, r),
        r.status === "ready" &&
          !r.rewindDraft &&
          r.checkoutPull &&
          h.div.class("pr-card").children(
            h.h3("Pull request worktree ready"),
            h.p(
              "Review the checked-out files or open a shell. The agent starts when you send a request.",
            ),
            h.div.class("line pr-actions").children(
              Button(h, {
                label: "Explore files",
                icon: "Files",
                onClick: Msg.Shortcut({ command: "files" }),
              }),
              Button(h, {
                label: "Open shell",
                icon: "Terminal",
                onClick: Msg.Shortcut({ command: "terminal" }),
              }),
            ),
          ),
        r.cloud && cloudCard(h, m, r),
        !r.cloud &&
          r.status === "completed" &&
          h.div
            .class("endline line")
            .children(Icon(h, "CircleCheck", 15), "Run completed"),
        retryPanel(h, m, r),
        r.status === "waiting" &&
          !factoryQuestion(r) &&
          Approval(h, {
            key: r.id + ":" + r.updated,
            props: {
              question: r.entries[lastGate]?.text ?? "Continue?",
              transition:
                currentStage && r.factory.path
                  ? currentStage.label +
                    " → " +
                    nextStep(r.factory, currentStage)
                  : "",
              description:
                r.provider === "example"
                  ? "Run the three local tests in this worktree."
                  : (r.factory.steps.find((s) => s.id === r.stage)?.gate
                      ?.answers ?? ""),
              disabled: m.busy || !m.online,
            },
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
          }),
      ),
      scrollToEnd(h, r.id),
    );
}
