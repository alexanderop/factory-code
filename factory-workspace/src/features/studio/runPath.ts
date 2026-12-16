import { needsAnswer } from "../../../shared/questions.ts";
import {
  label,
  type Factory,
  type Run,
  type Stage,
} from "../../../shared/contracts.ts";
import { factoryProgress } from "../../../shared/factoryRun.ts";
import { set } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Icon } from "../../components/controls.ts";
import { art } from "./canvas.ts";

type Progress = ReturnType<typeof factoryProgress>;

export function stageArt(h: H, name: string) {
  return h.svg
    .class("factory-art")
    .attrs({ viewBox: "0 0 64 64", "aria-hidden": "true" })
    .children(h.use.attr("href", "/workflow.svg#" + art(name)));
}

export const elapsed = (ms: number) =>
  ms < 1000
    ? ms + " ms"
    : ms < 60000
      ? (ms / 1000).toFixed(1) + " s"
      : Math.floor(ms / 60000) + "m " + Math.floor((ms % 60000) / 1000) + "s";

const playbookNames = new Map([
  ["contract", "Refactoring"],
  ["reproduce", "Bug fix"],
  ["plan", "Planning"],
  ["baseline", "Performance"],
  ["small", "Focused edit"],
  ["parity", "Visual parity"],
  ["eval", "Evaluation"],
]);

function playbookName(id: string) {
  return playbookNames.get(id) ?? label(id);
}

// The hosted workflow publishes a PR. The local adapter stops at git apply.
export function localStageName(f: Factory, stage: Stage) {
  if (f.builtIn && (playbookNames.has(stage.id) || stage.id === "feature")) {
    const name = playbookName(stage.id);

    if (name !== stage.label) return name + " · " + stage.label;
  }

  return f.sketchcastRunner && stage.id === "ship"
    ? "Apply patch"
    : stage.label;
}

export function localDescription(f: Factory, stage: Stage) {
  return f.sketchcastRunner && stage.id === "ship"
    ? "Apply the verified patch to this worktree for local review. Nothing is published."
    : stage.description;
}

export function hookCount(f: Factory) {
  return new Set(f.workers.flatMap((w) => w.hooks?.map((h) => h.path) ?? []))
    .size;
}

// Stop at the first decision. A blueprint can branch or revisit any stage.
function previewPath(f: Factory) {
  const path: Stage[] = [];
  let edges = f.start;

  while (edges.length === 1 && !edges[0].when) {
    const step = f.steps.find((s) => s.id === edges[0].to);

    if (!step || path.includes(step)) break;
    path.push(step);
    edges = step.edges;
  }

  return {
    path,
    branch: edges.some((e) => e.when) || edges.length > 1 ? edges.length : 0,
  };
}

export function preview(h: H, f: Factory, ready: boolean) {
  const { path, branch } = previewPath(f);
  const books = f.playbooks ?? [];
  const hooks = hookCount(f);
  const gates = f.steps.filter((s) => s.gate).length;
  const count = path.length > 4 || branch ? 3 : 4;
  const more = path.length - count;

  const routes = books.length || branch;
  const route = routes ? routes + (routes === 1 ? " route" : " routes") : "";

  const visible = path.slice(0, count);
  const end = more > 0 ? "+" + (f.steps.length - count) + " stages" : route;

  return h.button
    .class("factory-preview")
    .attrs({
      type: "button",
      "aria-label": "View factory workflow",
      title: "View factory workflow",
    })
    .on("click", set("section", "Blueprint"))
    .children(
      h.span.class("preview-track").children(
        visible.map((step) =>
          h.span
            .class("preview-station")
            .children(
              h.span.class("preview-art").children(stageArt(h, step.id)),
              h.span.class("truncate").children(step.label),
            ),
        ),
        end &&
          h.span
            .class("preview-station")
            .children(
              h.span
                .class("preview-art")
                .children(
                  Icon(h, more > 0 ? "MoreHorizontal" : "GitBranch", 20),
                ),
              h.span.class("truncate").children(end),
            ),
        !!books.length &&
          f.steps.some((s) => s.id === "ship") &&
          h.span
            .class("preview-station")
            .children(
              h.span.class("preview-art").children(stageArt(h, "ship")),
              h.span("Apply patch"),
            ),
      ),
      h.span
        .class("preview-caption")
        .children(
          Icon(h, "Workflow", 15),
          h.strong.class("truncate").children(f.name),
          h.span(ready ? "Factory ready" : "Factory detected"),
          !!hooks &&
            h.span
              .class("preview-extra")
              .children(
                Icon(h, "ShieldCheck", 13),
                hooks + " hook" + (hooks === 1 ? "" : "s"),
              ),
          !!gates &&
            h.span
              .class("preview-extra")
              .children(
                Icon(h, "UserRound", 13),
                gates + " gate" + (gates === 1 ? "" : "s"),
              ),
          Icon(h, "ChevronRight", 14),
        ),
    );
}

export function selection(f: Factory, p: Progress) {
  if (!p.plan) return [];

  return p.plan.stages.flatMap((id) => f.steps.filter((s) => s.id === id));
}

export function stageHooks(f: Factory, s: Stage) {
  const worker = f.workers.find((w) => w.id === s.worker);

  if (f.sketchcastRunner && worker?.role === "foreman") return [];

  return (
    worker?.hooks?.flatMap((source) => [
      ...source.afterWorker.map((rule) => rule.name),
      ...source.afterPass
        .filter((rule) => rule.stages.includes(s.id))
        .flatMap((rule) => rule.checks.map(label)),
    ]) ?? []
  );
}

function row(h: H, f: Factory, p: Progress, s: Stage, r?: Run) {
  const visits = p.visits.get(s.id) ?? [];
  const last = visits.at(-1);
  const gate = last?.answer ?? last?.gate;

  const waiting =
    r && r.stage === s.id && (r.status === "waiting" || needsAnswer(r));

  const approval = waiting && !needsAnswer(r);

  const status = waiting
    ? "waiting"
    : p.stage === s && p.routing && r && !last?.result
      ? r.status
      : p.status(s);

  const hooks = stageHooks(f, s);

  const current =
    p.stage === s &&
    !!r &&
    ["running", "waiting", "failed", "interrupted"].includes(r.status);

  const skipped = status === "skipped";

  const icon =
    status === "completed"
      ? "Check"
      : status === "waiting"
        ? "Pause"
        : status === "running"
          ? "LoaderCircle"
          : skipped
            ? "Minus"
            : status === "pending"
              ? "Circle"
              : "CircleAlert";

  const name = localStageName(f, s);
  const detail = localDescription(f, s) || s.outputs || s.prompt;

  return h.div
    .key(s.id)
    .class("path-stop", "path-" + status, current && "current")
    .children(
      h.button
        .class("path-stage")
        .attrs({
          type: "button",
          "aria-label": "Inspect " + name,
          "aria-description": status + " · " + s.worker,
          title: detail,
        })
        .attr("aria-current", current ? "step" : undefined)
        .on("click", set("detail", s.id))
        .children(
          h.span
            .class("path-marker")
            .children(Icon(h, icon, icon === "Circle" ? 10 : 13)),
          h.span
            .class("path-copy")
            .children(
              h.strong
                .class("truncate")
                .children(name, visits.length > 1 && " ×" + visits.length),
              h.small
                .class("truncate")
                .children(
                  label(s.worker),
                  hooks.length > 0 &&
                    h.span
                      .attr("title", hooks.join(" · "))
                      .children(
                        Icon(h, "ShieldCheck", 11),
                        String(hooks.length),
                      ),
                ),
            ),
          last?.result && !f.sketchcastRunner
            ? h.small.class("path-time").children(elapsed(last.result.duration))
            : skipped
              ? h.small("Skipped")
              : stageArt(h, s.id),
        ),
      s.gate &&
        !skipped &&
        h.button
          .class("path-gate", approval && "pending-gate")
          .on("click", set("detail", s.id))
          .children(
            Icon(h, "UserRound", 12),
            gate?.kind === "answer"
              ? gate.text.split(" · ")[0]
              : approval
                ? "Awaiting approval"
                : "Human approval",
          ),
    );
}

export function runPath(
  h: H,
  f: Factory,
  p: Progress,
  nodes: Stage[],
  r?: Run,
) {
  const selected = selection(f, p);

  const routes = f.builtIn
    ? f.steps.find((s) => s.id === "intake")?.edges
    : undefined;

  const books =
    routes?.map((edge) => ({
      id: edge.to,
      description: edge.when,
    })) ??
    f.playbooks ??
    [];

  const preflight = routes
    ? !p.visits.size
    : !!f.sketchcastRunner && !!books.length && !selected.length;

  const decision =
    f.builtIn && p.decisions.find((e) => e.stage === "intake")?.decision;

  const path = selected.length
    ? selected
    : preflight
      ? nodes.filter((s) => s.id === "intake")
      : nodes;

  const complete = path.filter(
    (s) =>
      p.status(s) === "completed" &&
      !(p.stage === s && r?.status === "waiting"),
  ).length;

  const skipped = path.filter((s) => p.status(s) === "skipped").length;

  const tally = skipped
    ? complete + " done · " + skipped + " skipped"
    : complete + " of " + path.length + " done";

  const active = p.stage;
  const hooks = active && stageHooks(f, active);

  const issues = p.turn.filter(
    (e) => e.hookStatus === "denied" || e.hookStatus === "warning",
  );

  const passed = p.turn.filter((e) => e.hookStatus === "passed").length;
  const visited = path.filter((s) => p.visits.has(s.id));

  const large =
    !preflight && !selected.length && path.length > 7 && visited.length > 0;

  const show = large
    ? Array.from(p.visits.keys()).flatMap((id) =>
        path.filter((s) => s.id === id),
      )
    : path;

  return h.section
    .class("run-path")
    .attr("aria-label", "Factory path")
    .children(
      h.div
        .class("path-heading")
        .children(
          h.strong
            .class("truncate")
            .children(
              p.plan
                ? label(p.plan.playbook)
                : large
                  ? "Visited stages"
                  : preflight
                    ? "Entry stage"
                    : "Stages",
            ),
          p.plan?.size &&
            h.span.class("path-size").children(label(p.plan.size)),
          !preflight &&
            !large &&
            h.span
              .class("path-count")
              .children(r ? tally : String(path.length)),
        ),
      decision &&
        h.p
          .class("muted")
          .children(
            decision.to === "blocked"
              ? "Intake blocked"
              : "Intake chose " + playbookName(decision.to),
          ),
      h.div.class("path-list").children(show.map((s) => row(h, f, p, s, r))),
      large &&
        visited.length < path.length &&
        h.details.class("path-book").children(
          h.summary(Icon(h, "ChevronRight", 13), "Other stages"),
          path.flatMap((s) => (p.visits.has(s.id) ? [] : [row(h, f, p, s, r)])),
        ),
      preflight &&
        h.div.class("path-books").children(
          h.div
            .class("path-heading")
            .children(
              h.strong("Blueprint routes"),
              h.small("Chosen at intake"),
            ),
          books.map((book) =>
            h.details
              .key(book.id)
              .class("path-book")
              .children(
                h.summary(
                  Icon(h, "ChevronRight", 13),
                  f.builtIn ? playbookName(book.id) : label(book.id),
                ),
                h.p(book.description),
                f.steps.flatMap((s) =>
                  (routes ? s.id === book.id : s.id.startsWith(book.id + "-"))
                    ? [row(h, f, p, s, r)]
                    : [],
                ),
              ),
          ),
        ),
      issues.length > 0 &&
        h.div
          .class("path-alert")
          .children(
            Icon(h, "CircleAlert", 14),
            h.span(issues.at(-1)?.text ?? ""),
          ),
      active &&
        hooks &&
        hooks.length > 0 &&
        r?.status === "running" &&
        !p.routing &&
        h.div
          .class("path-checks")
          .children(
            h.strong(Icon(h, "ShieldCheck", 14), "Stage hooks"),
            h.p(hooks.join(" · ")),
          ),
      passed > 0 &&
        h.div
          .class("path-passed")
          .children(
            Icon(h, "ShieldCheck", 14),
            passed + " hook check" + (passed === 1 ? "" : "s") + " passed",
          ),
    );
}
