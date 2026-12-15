import { needsAnswer, primaryQuestion } from "../../../shared/questions.ts";
import {
  Action,
  label,
  type Factory,
  type Run,
} from "../../../shared/contracts.ts";
import {
  factoryProgress,
  blocked,
  visibleStatus,
  nextStep,
  retryTarget,
} from "../../../shared/factoryRun.ts";
import type { Model } from "../../app/model.ts";
import { send, set } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";
import {
  elapsed,
  selection,
  hookCount,
  localStageName,
  localDescription,
} from "./runPath.ts";

type Progress = ReturnType<typeof factoryProgress>;

function headline(run: Run, p: Progress) {
  const name = p.stage ? localStageName(run.factory, p.stage) : "Start";

  if (p.turn[0]?.compactRequest) return "Conversation summary";

  if (needsAnswer(run)) return "Needs input · " + name;

  switch (run.status) {
    case "waiting":
      return "Your approval · " + name;
    case "running":
      return p.routing
        ? "Foreman · Choosing a route"
        : p.stage
          ? "Running · " + name
          : "Preparing workspace";
    case "failed":
      return p.routing
        ? "Route failed · " + name
        : "Failed · " + (p.stage ? name : "Setup");
    case "interrupted":
      return "Interrupted · " + (p.routing ? "Routing" : name);
    case "cancelled":
      return p.trail.at(-1)?.answer?.text.startsWith("Rejected")
        ? "Rejected · " + name
        : "Stopped";
    case "ready":
      return "Ready";
    case "completed":
      return blocked(run) ? "Blocked · See report" : "Workflow complete";
  }
}

function overviewHint(f: Factory, p: Progress, run?: Run) {
  const stage = p.stage;

  if (!run) {
    const hooks = hookCount(f);

    return [
      f.steps.length + " stages",
      hooks && hooks + (hooks === 1 ? " hook" : " hooks"),
      p.gates &&
        p.gates + (p.gates === 1 ? " approval gate" : " approval gates"),
    ]
      .filter(Boolean)
      .join(" · ");
  }

  if (run.status === "ready") return "Waiting for a request";

  const pending = needsAnswer(run) && primaryQuestion(run);

  if (pending)
    return pending.items.length === 1
      ? "1 question in chat"
      : pending.items.length + " questions in chat";

  if (run.status === "waiting" && stage)
    return "If approved → " + nextStep(f, stage);

  if (run.status === "running") {
    if (p.routing) return "Evaluating rules in order";

    if (!stage)
      return f.sketchcastRunner
        ? "Starting the project runner"
        : "Preparing the first worker";

    if (stage.gate) return "Next · Human approval";

    if (!f.sketchcastRunner) return "Next · " + nextStep(f, stage);
    const plan = selection(f, p);
    const position = plan.indexOf(stage);
    const next = position >= 0 ? plan[position + 1] : undefined;

    if (next) return "Next · " + localStageName(f, next);

    if (stage.id === "intake") return "Choosing a blueprint route";

    if (stage.id === "ship") return "Ready for local review after this step";

    return "Checking the stage outcome";
  }

  if (f.sketchcastRunner && run.status === "completed" && stage?.id === "ship")
    return "Patch applied locally";
  const reports = p.completed + (p.completed === 1 ? " report" : " reports");

  if (f.sketchcastRunner) return reports;

  return (
    reports +
    " · " +
    elapsed(p.trail.reduce((n, v) => n + (v.result?.duration ?? 0), 0)) +
    " worker time"
  );
}

export function overview(h: H, f: Factory, p: Progress, run?: Run) {
  const stage = p.stage;
  const summary = run ? headline(run, p) : f.name;
  const hint = overviewHint(f, p, run);

  const current =
    run?.status === "running" && !p.routing && stage
      ? localDescription(f, stage)
      : undefined;

  return h.div
    .class("factory-overview", "phase-" + (run ? visibleStatus(run) : "ready"))
    .attr("role", "status")
    .children(
      h.div.class("line").children(h.span.class("tiny-dot"), h.strong(summary)),
      current && h.p(current),
      h.span(hint),
    );
}

export function factoryLink(h: H, f: Factory, run: Run) {
  const p = factoryProgress(f, run);

  return h.button
    .class("factory-link", "phase-" + visibleStatus(run))
    .attr("aria-label", "View factory workflow")
    .on("click", set("section", "Blueprint"))
    .children(
      Icon(h, "Workflow", 16),
      h.strong
        .class("truncate")
        .children(p.plan ? label(p.plan.playbook) : f.name),
      h.span
        .class("link-trail")
        .attr("aria-hidden", "true")
        .children(
          p.trail
            .slice(-7)
            .map((v) =>
              h.span.class(
                blocked(run) && v.start.stage === run.stage
                  ? "failed-segment"
                  : v.result
                    ? "done"
                    : v.error
                      ? "failed-segment"
                      : "live",
              ),
            ),
        ),
      h.span.class("truncate").children(headline(run, p)),
      Icon(h, "ChevronRight", 14),
    );
}

export function runJournal(h: H, f: Factory, p: Progress, run: Run) {
  const items = p.turn.filter(
    (e) =>
      ["running", "gate", "answer", "route", "error"].includes(e.kind) ||
      e.factoryOperation === "route" ||
      !!e.factoryQuestions ||
      !!e.hookStatus ||
      !!e.factoryPlan,
  );

  const names = new Map(f.steps.map((s) => [s.id, localStageName(f, s)]));
  const first = p.turn[0]?.time ?? run.created;

  return h.section
    .class("run-journal scroll")
    .attr("aria-label", "Run history for this request")
    .children(
      h.h3("This request"),
      p.plan &&
        h.div
          .class("journal-plan")
          .children(
            Icon(h, "GitBranch", 14),
            [p.plan.playbook, p.plan.size].filter(Boolean).join(" · "),
          ),
      h.p.class("journal-prompt").children(p.turn[0]?.text ?? run.title),
      ...items.map((e) => {
        const name = names.get(e.stage) ?? "Start";
        const routing = e.factoryOperation === "route";
        const target = e.decision?.to;

        return h.div
          .class(
            "journal-item",
            "journal-" + e.kind,
            e.hookStatus && "check-" + e.hookStatus,
          )
          .children(
            h.span.class("journal-dot"),
            h.div.children(
              h.div
                .class("apart")
                .children(
                  h.strong(
                    e.kind === "running"
                      ? name + " · " + e.text
                      : e.kind === "gate"
                        ? "Approval requested"
                        : e.kind === "answer"
                          ? "Human decision"
                          : e.kind === "route" && target
                            ? name + " → " + (names.get(target) ?? "End")
                            : routing
                              ? "Foreman"
                              : e.factoryPlan
                                ? "Blueprint route selected"
                                : e.factoryQuestions
                                  ? "Questions for you"
                                  : e.kind === "log"
                                    ? name + " · Hooks"
                                    : "Stopped",
                  ),
                  h.small("+" + elapsed(Math.max(0, e.time - first))),
                ),
              e.kind !== "running" &&
                h.p(
                  e.decision
                    ? "Rule " + (e.decision.index + 1) + " · " + e.decision.when
                    : e.text,
                ),
            ),
          );
      }),
      run.status === "completed" &&
        !blocked(run) &&
        h.div
          .class("line green")
          .children(Icon(h, "CircleCheck", 16), "Complete"),
      Button(h, {
        label: needsAnswer(run)
          ? "Answer questions"
          : run.status === "waiting"
            ? "Review approval"
            : "Back to conversation",
        onClick: set("section", "Activity"),
        icon: "MessageSquare",
        variant: "plain",
      }),
    );
}

export function retryPanel(h: H, m: Model, run: Run) {
  const retry = retryTarget(run);

  if (!retry) return false;
  const route = retry.kind === "route";
  const saved = retry.kind === "checkpoint";

  return h.details
    .key(run.id + "-" + run.updated)
    .class("factory-retry")
    .children(
      h.summary(
        Icon(h, "RotateCcw", 15),
        saved
          ? "Resume saved checkpoint · " + retry.label
          : route
            ? "Retry routing from " + retry.label
            : "Retry stage · " + retry.label,
        Icon(h, "ChevronDown", 14),
      ),
      h.p(
        saved
          ? "Inspect the worktree and earlier decisions before continuing. Saved results will be reused."
          : route
            ? "Ask the foreman to choose again using the saved result and any approval. The selected route will continue automatically."
            : "Repeat this worker and continue from its result. The worktree may contain partial changes. Review them first to avoid repeating side effects.",
      ),
      h.p(
        "Earlier stages stay saved. This can incur additional model charges.",
      ),
      h.div.class("line").children(
        Button(h, {
          label: saved
            ? "Resume checkpoint"
            : route
              ? "Retry route"
              : "Retry worker",
          icon: "RotateCcw",
          variant: "primary",
          disabled: m.busy || !m.online,
          onClick: send(
            Action.cases.RetryFactory.make({
              id: run.id,
              version: run.updated,
            }),
          ),
        }),
        Button(h, {
          label: "Review changes",
          onClick: set("section", "Changes"),
          icon: "GitBranch",
          variant: "plain",
        }),
      ),
    );
}
