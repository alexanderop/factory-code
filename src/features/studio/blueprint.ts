import { Button, Icon, Property } from "../../components/controls.ts";
import { CloseButton, type H, stageIcon } from "../../app/ui.ts";
import { Msg, set, projectOf, type Model } from "../../app/model.ts";
import {
  type Factory,
  type Edge,
  type Run,
  type Stage,
  providerName,
  label,
} from "../../../shared/contracts.ts";

const statusIcons = {
  completed: "CircleCheck",
  pending: "Circle",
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

  const visits =
    r?.entries.filter((e) => e.kind === "result" && e.stage === step?.id) ?? [];

  const done = new Set(
    r?.entries.filter((e) => e.kind === "result").map((e) => e.stage),
  );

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

  const lastGate = (s: Stage) =>
    r?.entries.findLast(
      (e) => e.stage === s.id && ["gate", "answer"].includes(e.kind),
    );

  const decisions =
    r?.entries
      .slice(r.entries.findLastIndex((e) => e.kind === "request"))
      .filter((e) => e.kind === "route") ?? [];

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
              h.b(target?.label ?? label(to)),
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
          !full && h.small.class("flow-title").children(f.name),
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
    step && worker
      ? h.div.class("inspect scroll").children(
          h.div.class("apart").children(h.h3(step.label), CloseButton(h)),
          Property(h, "Worker", worker.id),
          Property(
            h,
            "Harness",
            r && r.provider !== "factory"
              ? providerName(r.provider)
              : providerName(worker.provider),
          ),
          Property(
            h,
            "Model",
            r?.provider === "example"
              ? "Deterministic"
              : r?.model || worker.model || "Default",
          ),
          h.h4("Stage prompt"),
          h.p(step.prompt),
          step.inputs && h.div(h.h4("Inputs"), h.p(step.inputs)),
          step.outputs && h.div(h.h4("Expected output"), h.p(step.outputs)),
          step.gate &&
            h.div(
              h.h4("Approval"),
              h.p(step.gate.question + " " + step.gate.answers),
            ),
          h.h4("Transitions"),
          routes(step.id, step.edges),
          visits.map((e, i) =>
            h.div(
              h.h4(
                "Result " +
                  (i + 1) +
                  " · " +
                  (e.duration < 1000
                    ? e.duration + " ms"
                    : (e.duration / 1000).toFixed(1) + " s"),
              ),
              h.pre(e.text),
            ),
          ),
          Button(h, {
            label: "All workers",
            onClick: set("modal", "Workers"),
            icon: "Users",
          }),
        )
      : h.div.class("canvas scroll").children(
          h.div.class("graph", graph && "branched").children(
            h.div.class("endpoint").children(h.span.class("tiny-dot"), "Start"),
            graph && routes("", f.start),
            nodes.map((s) => {
              const status =
                r?.stage === s.id &&
                r.status !== "waiting" &&
                r.status !== "completed" &&
                lastGate(s)?.kind !== "answer"
                  ? r.status
                  : done.has(s.id)
                    ? "completed"
                    : "pending";

              const gate = lastGate(s);
              const waiting = r?.stage === s.id && r.status === "waiting";

              return h.div
                .key(s.id)
                .class("step-wrap", status)
                .children(
                  !graph &&
                    h.div
                      .class("connector")
                      .children(Icon(h, "ChevronDown", 12)),
                  h.button
                    .class("node")
                    .on("click", set("detail", s.id))
                    .attr("aria-label", "Inspect " + s.label)
                    .children(
                      h.span
                        .class("symbol")
                        .children(Icon(h, stageIcon(s.id), 17)),
                      h.span
                        .class("node-text")
                        .children(
                          h.strong(s.label),
                          h.small(
                            s.label !== label(s.id)
                              ? s.id + " · " + s.worker
                              : s.worker,
                          ),
                        ),
                      h.span
                        .class("node-state")
                        .children(Icon(h, statusIcons[status], 16)),
                    ),
                  s.gate &&
                    h.div.class("gate-step", waiting && "waiting").children(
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
                                ? "Check"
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
                  graph && routes(s.id, s.edges),
                );
            }),
            !graph &&
              h.div.class("connector").children(Icon(h, "ChevronDown", 12)),
            h.div.class("endpoint").children(h.span.class("tiny-dot"), "End"),
          ),
        ),
    projectOf(m).factory &&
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
