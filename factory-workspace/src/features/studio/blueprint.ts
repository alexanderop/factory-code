import { factoryQuestion } from "../../../shared/questions.ts";
import { factoryProgress } from "../../../shared/factoryRun.ts";
import { overview, runJournal } from "./runView.ts";
import {
  runPath,
  elapsed,
  stageArt,
  localStageName,
  localDescription,
} from "./runPath.ts";
import { Button, Icon, Property } from "../../components/controls.ts";
import { CloseButton, type H } from "../../app/ui.ts";
import { Msg, set, projectOf, type Model } from "../../app/model.ts";
import {
  type Factory,
  type Edge,
  type Run,
  type Stage,
  projectFactory,
  providerName,
  label,
} from "../../../shared/contracts.ts";

const statusIcons = {
  completed: "CircleCheck",
  blocked: "CircleAlert",
  pending: "Circle",
  skipped: "Minus",
  ready: "Circle",
  running: "LoaderCircle",
  cancelled: "CircleAlert",
  interrupted: "CircleAlert",
  failed: "CircleAlert",
} as const;

export function pipeline(
  h: H,
  m: Model,
  f: Factory,
  r: Run | undefined,
  full = false,
) {
  const step = f.steps.find((s) => s.id === m.detail);
  const worker = f.workers.find((w) => w.id === step?.worker);

  const agent = r ?? m;
  const automated = !!f.sketchcastRunner && worker?.role === "foreman";
  const hooks = automated ? undefined : worker?.hooks;
  const local = !full && !r?.cloud;

  const description =
    step && local ? localDescription(f, step) : step?.description;

  const progress = factoryProgress(f, r);
  const visits = progress.visits.get(step?.id ?? "") ?? [];

  const nodes: Stage[] = [];

  function walk(id: string) {
    const found = f.steps.find((s) => s.id === id);

    if (found && !nodes.includes(found)) {
      nodes.push(found);
      found.edges.forEach((e) => walk(e.to));
    }
  }

  f.start.forEach((e) => walk(e.to));
  f.steps.forEach((s) => walk(s.id));

  const graph =
    nodes.some(
      (s, i) =>
        s.edges.length !== 1 ||
        !!s.edges[0].when ||
        s.edges[0].to !== (nodes[i + 1]?.id ?? "end"),
    ) ||
    f.start.length !== 1 ||
    f.start.some((e) => e.when);

  const { decisions } = progress;

  const routes = (from: string, edges: readonly Edge[]) =>
    edges.map(({ when, to }, index) => {
      const target = f.steps.find((s) => s.id === to);

      const count = decisions.filter(
        (e) => e.stage === from && e.decision?.index === index,
      ).length;

      return h.button
        .class("route", count > 0 && "chosen-route")
        .disabled(to === "end")
        .on("click", set("detail", to))
        .children(
          when && h.span.class("route-index").children(String(index + 1)),
          h.span.class("rule-text").children(when || "Always"),
          count > 0 &&
            h.span
              .class("line")
              .children(
                Icon(h, "Check", 13),
                count > 1 ? "×" + count : "Taken",
              ),
          Icon(h, "ArrowUpRight", 12),
          h.span
            .class("route-target")
            .children(
              h.b(
                target && local
                  ? localStageName(f, target)
                  : (target?.label ?? label(to)),
              ),
              target && target.label !== label(to) && h.small(to),
            ),
        );
    });

  return h.div.class("flow", full && "full").children(
    h.div.class("flow-name").children(
      h.div
        .class("line")
        .children(
          Icon(h, "Workflow", 17),
          h.strong(full ? f.name : "Factory"),
          !full && r && h.small.class("flow-title").children(f.name),
        ),
      full
        ? Button(h, {
            label: "View YAML",
            onClick: set("modal", "Factory YAML"),
            icon: "FileCode2",
          })
        : Button(h, {
            label: "Blueprint",
            onClick: set("section", "Blueprint"),
            icon: "ArrowUpRight",
            variant: "icon",
          }),
    ),
    overview(h, f, progress, r),
    h.div.class("factory-body", full && r && "with-journal").children(
      step && worker
        ? h.div.class("inspect scroll").children(
            h.div
              .class("apart")
              .children(
                h.h3(local ? localStageName(f, step) : step.label),
                CloseButton(h),
              ),
            Property(h, "Worker", worker.id),
            automated
              ? Property(h, "Execution", "Project runner")
              : Property(
                  h,
                  "Harness",
                  agent.provider !== "factory"
                    ? providerName(agent.provider)
                    : providerName(worker.provider),
                ),
            !automated &&
              Property(
                h,
                "Model",
                r?.provider === "example"
                  ? "Deterministic"
                  : (agent.provider === "factory"
                      ? worker.model
                      : agent.model) || "Default",
              ),
            !!hooks?.length && h.h4("Hooks"),
            hooks?.flatMap((hook) => [
              hook.diagnostic && h.p(hook.diagnostic),
              ...hook.afterWorker.map((rule) =>
                h.p
                  .attr("title", hook.path)
                  .children(
                    rule.name +
                      " · " +
                      hook.scope +
                      (hook.strict ? " · strict" : "") +
                      " · " +
                      ("protect" in rule
                        ? "Protect " + rule.protect.join(", ")
                        : rule.allowOnly.length
                          ? "Allow only " + rule.allowOnly.join(", ")
                          : "No file edits"),
                  ),
              ),
              ...hook.afterPass
                .filter((rule) => rule.stages.includes(step.id))
                .map((rule) =>
                  h.p
                    .attr("title", hook.path)
                    .children("After pass · " + rule.checks.join(" → ")),
                ),
            ]),
            description && h.p.class("stage-description").children(description),
            !(local && f.sketchcastRunner && step.id === "ship") &&
              h.div(h.h4("Stage prompt"), h.p(step.prompt)),
            step.inputs && h.div(h.h4("Inputs"), h.p(step.inputs)),
            step.outputs && h.div(h.h4("Expected output"), h.p(step.outputs)),
            step.gate &&
              h.div(
                h.h4("Approval"),
                h.p(step.gate.question + " " + step.gate.answers),
              ),
            h.h4("Transitions"),
            routes(step.id, step.edges),
            visits.map((visit, i) =>
              h.div
                .class("factory-visit")
                .children(
                  h.h4(
                    "Attempt " +
                      (i + 1) +
                      (visit.result && !f.sketchcastRunner
                        ? " · " + elapsed(visit.result.duration)
                        : ""),
                  ),
                  visit.result && h.pre(visit.result.text),
                  visit.error && h.p.class("red").children(visit.error.text),
                  visit.gate && h.p(visit.gate.text),
                  visit.answer && h.strong(visit.answer.text),
                  visit.route && h.p(visit.route.text),
                ),
            ),
            Button(h, {
              label: "All workers",
              onClick: set("modal", "Workers"),
              icon: "Users",
            }),
          )
        : !full
          ? runPath(h, f, progress, nodes, r)
          : h.div.class("canvas scroll").children(
              h.div.class("graph", graph && "branched").children(
                h.div
                  .class("endpoint")
                  .children(h.span.class("tiny-dot"), "Start"),
                f.start.some((e) => e.when) && routes("", f.start),
                nodes.map((s, i) => {
                  const previous = i ? nodes[i - 1].edges : f.start;

                  const connected =
                    previous.length === 1 &&
                    previous[0].to === s.id &&
                    !previous[0].when;

                  const simple =
                    s.edges.length === 1 &&
                    !s.edges[0].when &&
                    s.edges[0].to === (nodes[i + 1]?.id ?? "end");

                  const status = progress.status(s);
                  const attempts = progress.visits.get(s.id) ?? [];
                  const visit = attempts.at(-1);
                  const gate = visit?.answer ?? visit?.gate;

                  const rejected =
                    gate?.kind === "answer" && gate.text.startsWith("Rejected");

                  const waiting = r?.stage === s.id && r.status === "waiting";

                  return h.div
                    .key(s.id)
                    .class("step-wrap", status, waiting && "at-gate")
                    .children(
                      connected &&
                        h.div
                          .class("connector")
                          .children(Icon(h, "ChevronDown", 12)),
                      h.button
                        .class("node")
                        .on("click", set("detail", s.id))
                        .attr("aria-label", "Inspect " + s.label)
                        .attr(
                          "aria-description",
                          waiting
                            ? factoryQuestion(r)
                              ? "Waiting for input"
                              : "Awaiting approval"
                            : status + " · " + s.worker,
                        )
                        .children(
                          h.span.class("symbol").children(stageArt(h, s.id)),
                          h.span
                            .class("node-text")
                            .children(
                              h.strong(
                                s.label +
                                  (attempts.length > 1
                                    ? " ×" + attempts.length
                                    : ""),
                              ),
                              h.small(
                                s.label !== label(s.id)
                                  ? s.id + " · " + s.worker
                                  : s.worker,
                              ),
                            ),
                          status === "skipped"
                            ? h.small("Skipped")
                            : visit?.result && !f.sketchcastRunner
                              ? h.small
                                  .class("stage-duration")
                                  .children(elapsed(visit.result.duration))
                              : false,
                          h.span
                            .class("node-state")
                            .children(Icon(h, statusIcons[status], 16)),
                        ),
                      s.gate &&
                        h.div
                          .class(
                            "gate-step",
                            waiting && "waiting",
                            rejected && "denied",
                            gate?.kind === "answer" && !rejected && "accepted",
                          )
                          .children(
                            h.div
                              .class("connector")
                              .children(Icon(h, "ChevronDown", 12)),
                            h.button
                              .class("gate-node")
                              .on("click", set("detail", s.id))
                              .children(
                                Icon(
                                  h,
                                  waiting
                                    ? "Pause"
                                    : gate?.kind === "answer"
                                      ? rejected
                                        ? "X"
                                        : "Check"
                                      : "UserRound",
                                  14,
                                ),
                                waiting
                                  ? "Awaiting approval"
                                  : gate?.kind === "answer"
                                    ? gate.text.split(" · ")[0]
                                    : "Human approval",
                              ),
                          ),
                      !simple && routes(s.id, s.edges),
                    );
                }),
                nodes.at(-1)?.edges.length === 1 &&
                  nodes.at(-1)?.edges[0].to === "end" &&
                  h.div.class("connector").children(Icon(h, "ChevronDown", 12)),
                h.div
                  .class("endpoint")
                  .children(h.span.class("tiny-dot"), "End"),
              ),
            ),
      full && r && runJournal(h, f, progress, r),
    ),
    f.builtIn
      ? h.div.class("line factory-actions").children(
          !projectFactory(projectOf(m)) &&
            Button(h, {
              label: "Customize for project",
              icon: "Copy",
              variant: "link",
              onClick: Msg.CopyPStack({ global: false }),
            }),
          !m.data.defaults.factory &&
            Button(h, {
              label: "Copy to Global Studio",
              icon: "Copy",
              variant: "link",
              onClick: Msg.CopyPStack({ global: true }),
            }),
        )
      : projectOf(m).factory &&
          Button(h, {
            label: projectOf(m).inherited
              ? "Open Global Factory Studio"
              : "Open Factory Studio",
            onClick: Msg.Edit(),
            icon: "Pencil",
            variant: "link",
          }),
    h.div.class("flow-bottom").children(
      Button(h, {
        label: f.path || "Direct thread",
        onClick: set("modal", "Factory YAML"),
        icon: "FileCode2",
        variant: "plain",
        disabled: !f.path,
      }),
      Button(h, {
        label: full ? "View worker definitions" : "Workers",
        onClick: set("modal", "Workers"),
        icon: "Users",
        variant: "icon",
      }),
    ),
  );
}
