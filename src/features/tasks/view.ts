import { visibleStatus } from "../../../shared/factoryRun.ts";
import { Component, Mount } from "@effect/ui";
import { Effect, Schema as S } from "effect";

import { needsReview } from "../../../shared/attention.ts";
import { workspaces, type Run } from "../../../shared/contracts.ts";
import {
  taskTitle,
  taskAction,
  Task,
  DesignWork,
} from "../../../shared/tasks.ts";
import { Msg, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";
import "./tasks.css";

// A clock should not rerender the workspace or announce every tick.
export const elapsed = Mount.make(
  "TaskElapsed",
  { args: { started: S.Number } },
  (node: HTMLElement, { started }) =>
    Effect.gen(function* () {
      const refresh = () => {
        const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
        node.textContent =
          Math.floor(seconds / 60) +
          ":" +
          String(seconds % 60).padStart(2, "0");
      };

      node.setAttribute("aria-hidden", "true");
      refresh();
      const timer = setInterval(refresh, 1000);
      yield* Effect.addFinalizer(() => Effect.sync(() => clearInterval(timer)));

      return Component.noop;
    }),
);

interface ActivityItem {
  id: string;
  project: string;
  started: number;
  title: string;
  detail: string;
  status: Task["status"] | Run["status"] | "blocked";
  action: string;
  thread: boolean;
}

export function taskMenu(h: H, m: Model) {
  const projects = workspaces(m.data);

  const items: ActivityItem[] = (m.data.tasks ?? []).map((t) => ({
    id: t.id,
    project: t.project,
    started: t.started,
    title:
      Task.guards.Design(t) && DesignWork.guards.Create(t.action)
        ? taskTitle(t) + " · " + t.action.brief.trim()
        : taskTitle(t),
    detail: Task.guards.Evaluation(t)
      ? t.done + " of " + t.total + " trials"
      : t.status === "running" && t.progress
        ? t.progress
        : t.action.provider === "codex"
          ? "Codex"
          : "Claude Code",
    status: t.status,
    action: taskAction(t),
    thread: false,
  }));

  for (const r of m.data.runs) {
    if (
      r.archived ||
      (r.status !== "running" && !needsReview(r, m.data.approvals))
    )
      continue;

    const status = visibleStatus(
      r,
      m.data.approvals?.some((a) => a.id === r.id),
    );

    items.push({
      id: r.id,
      project: r.project,
      started:
        r.entries.findLast((e) => e.kind === "request")?.time ?? r.created,
      title: r.title,
      detail: r.sideChat
        ? "Side chat"
        : r.delegation
          ? "Subagent"
          : r.factory.path && r.provider !== "example"
            ? (r.factory.steps.find((s) => s.id === r.stage)?.label ?? "Thread")
            : "Thread",
      status,
      action:
        status === "waiting"
          ? "Respond"
          : r.status === "running"
            ? "Inspect"
            : "Open thread",
      thread: true,
    });
  }

  if (!items.length) return;
  const running = items.filter((t) => t.status === "running").length;
  const waiting = items.filter((t) => t.status === "waiting").length;

  const failed = items.filter(
    (t) => t.status === "failed" || t.status === "interrupted",
  ).length;

  const stalled = items.filter((t) => t.status === "blocked").length;
  const updates = items.length - running - waiting - failed - stalled;

  const single = items.length === 1 ? m.data.tasks?.[0] : undefined;

  const label = [
    running && running + " running",
    waiting && waiting + (waiting === 1 ? " needs input" : " need input"),
    failed && failed + " failed",
    stalled && stalled + " blocked",
    updates && updates + (updates === 1 ? " update" : " updates"),
  ]
    .filter(Boolean)
    .join(" · ");

  const rank = (status: string) => ({ waiting: 0, running: 1 })[status] ?? 2;

  items.sort(
    (a, b) => rank(a.status) - rank(b.status) || b.started - a.started,
  );

  return h.div.class("task-menu").children(
    h.button
      .class(
        "task-trigger",
        running > 0 && "active",
        !!(waiting || failed || stalled) && "attention",
      )
      .attrs({
        type: "button",
        popovertarget: "agent-activity",
        "aria-label": "Agent activity",
        "aria-description": label,
        title: label,
      })
      .children(
        Icon(
          h,
          running
            ? "LoaderCircle"
            : waiting || failed || stalled
              ? "CircleAlert"
              : "CircleCheck",
          15,
        ),
        h.span
          .class("task-text")
          .children(
            single
              ? (Task.guards.Design(single) ? "Design" : "Evaluation") +
                  " · " +
                  label
              : label,
          ),
        h.span.class("task-count").children(String(running || items.length)),
      ),
    h.div
      .class("task-list scroll")
      .attrs({
        popover: "auto",
        id: "agent-activity",
        role: "region",
        "aria-label": "Agent activity",
      })
      .children(
        h.div
          .class("apart")
          .children(h.strong("Agent activity"), h.small(label)),
        items.map((item) =>
          h.div
            .key(item.id)
            .class("task-row")
            .children(
              h.button
                .class("task-open")
                .attrs({
                  type: "button",
                  popovertarget: "agent-activity",
                  popovertargetaction: "hide",
                })
                .on(
                  "click",
                  item.thread
                    ? Msg.OpenNotice({ id: item.id })
                    : Msg.OpenTask({ id: item.id }),
                )
                .children(
                  h.small
                    .class("truncate")
                    .children(
                      (projects.find((p) => p.id === item.project)?.name ??
                        "Workspace") +
                        " · " +
                        item.detail,
                    ),
                  h.strong.class("truncate").children(item.title),
                  h.span
                    .class("task-state", item.status)
                    .children(
                      item.status === "waiting"
                        ? "Needs input"
                        : item.status[0].toUpperCase() + item.status.slice(1),
                      item.status === "running" &&
                        h.span
                          .key(String(item.started))
                          .onMount(elapsed({ started: item.started })),
                      h.span(item.action + " →"),
                    ),
                ),
              !item.thread &&
                item.status !== "running" &&
                Button(h, {
                  label: "Dismiss " + item.title,
                  variant: "icon",
                  icon: "X",
                  onClick: Msg.DismissTask({ id: item.id }),
                }),
            ),
        ),
      ),
  );
}
