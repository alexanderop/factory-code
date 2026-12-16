import { blocked } from "../../../shared/factoryRun.ts";
import { needsAnswer } from "../../../shared/questions.ts";
import { Schema as S } from "effect";
import type { Run } from "../../../shared/contracts.ts";
import type { ToolActivity } from "../../../shared/activity.ts";

export const Visibility = S.Literals([
  "Show all",
  "Hide successful",
  "Hide all",
  "Zen",
]);

export const Announcements = S.Literals([
  "Status only",
  "Status and messages",
  "Everything",
]);

export const FollowBehavior = S.Literals(["Queue", "Steer"]);

export const ActivitySettings = S.Struct({
  follow: S.optionalKey(FollowBehavior),
  slashSkills: S.optionalKey(S.Boolean),
  tools: Visibility,
  speech: Announcements,
  title: S.Boolean,
});

export type ActivitySettings = typeof ActivitySettings.Type;

export const defaults = ActivitySettings.make({
  tools: "Show all",
  speech: "Status only",
  title: false,
});

export const Find = S.Struct({
  open: S.Boolean,
  refocus: S.optionalKey(S.Boolean),
  query: S.String,
  index: S.Int,
});

export const closedFind = Find.make({ open: false, query: "", index: 0 });

export type Call = ToolActivity & {
  index: number;
  updated: number;
  turn: number;
};

export function timeline(
  run: Pick<Run, "entries" | "status" | "sideChat">,
  mode: ActivitySettings["tools"],
  find = closedFind,
) {
  const entries = run.entries;
  const start = run.sideChat?.start ?? 0;
  const calls = new Map<string, Call>();
  let turn = -1;
  let boundary = -1;

  for (let i = start; i < entries.length; i++) {
    const e = entries[i];

    if (e.kind === "request") turn = i;

    if (
      [
        "result",
        "running",
        "request",
        "error",
        "route",
        "gate",
        "answer",
      ].includes(e.kind)
    )
      boundary = i;

    if (!e.tool) continue;
    const previous = calls.get(e.tool.id);
    calls.set(e.tool.id, {
      ...e.tool,
      index: previous?.index ?? i,
      updated: e.time,
      turn,
    });
  }

  const gate =
    run.status === "waiting"
      ? entries.findLastIndex((e) => e.kind === "gate")
      : -1;

  const visible = find.open ? "Show all" : mode;
  const groups = new Map<number, Call[]>();
  const matches: number[] = [];
  const hidden = new Set<number>();
  const query = find.open ? find.query.toLowerCase().trim() : "";
  let group: Call[] | undefined;
  const searched = new Set<string>();

  for (let i = start; i < entries.length; i++) {
    const e = entries[i];

    if (e.tool) {
      const latest = calls.get(e.tool.id);

      if (!latest || latest.index !== i) continue;

      const call: Call =
        latest.status === "running" &&
        (run.status !== "running" || latest.index < boundary)
          ? { ...latest, status: "interrupted" }
          : latest;

      if (
        visible === "Hide all" ||
        visible === "Zen" ||
        (visible === "Hide successful" && call.status === "completed")
      )
        continue;

      if (!group) {
        group = [];
        groups.set(i, group);
      }

      group.push(call);

      if (
        query &&
        [call.name, call.input, call.output, call.status, ...call.files].some(
          (s) => s.toLowerCase().includes(query),
        )
      ) {
        searched.add(call.id);
        matches.push(i);
      }
    } else {
      if (visible === "Zen" && e.intermediate) {
        hidden.add(i);
        continue;
      }

      group = undefined;

      if (
        query &&
        i !== gate &&
        e.kind !== "running" &&
        e.text.toLowerCase().includes(query)
      )
        matches.push(i);
    }
  }

  const position = find.index % Math.max(1, matches.length);
  const index = matches[position];
  const thinking = visible === "Hide all" || visible === "Zen";

  return {
    groups,
    hidden,
    matches,
    position,
    index,
    searched,
    thinking,
    query,
  };
}

const statuses = {
  ready: "Ready",
  running: "Working",
  waiting: "Needs approval",
  completed: "Done",
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Interrupted",
};

type Progress = Partial<Pick<Run, "stage" | "factory">> &
  Pick<Run, "id" | "status" | "entries" | "questions">;

export function announcement(
  before: Progress | undefined,
  run: Progress | undefined,
  mode: ActivitySettings["speech"],
) {
  if (!run) return "";

  if (run.id !== before?.id)
    return run.status === "running" ? statuses.running : "";
  const events = run.entries.slice(before.entries.length);

  if (before.status !== run.status || events.some((e) => e.kind === "request"))
    return blocked(run)
      ? "Blocked"
      : needsAnswer(run)
        ? "Needs input"
        : statuses[run.status];

  if (mode === "Status only" || run.status !== "running") return "";
  const message = events.findLast((e) => e.intermediate);

  if (message) return message.text.slice(0, 320);

  if (mode !== "Everything") return "";
  const step = events.findLast((e) => e.tool?.status === "running");

  if (!step?.tool || before.entries.some((e) => e.tool?.id === step.tool?.id))
    return "";

  return [step.tool.name, step.tool.input]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 160);
}

export function windowTitle(
  run: Pick<Run, "status" | "title" | "questions"> | undefined,
  project: string,
  original: string,
) {
  if (!run) return original;

  const status =
    run.status === "running" || run.status === "waiting"
      ? needsAnswer(run)
        ? "Needs input"
        : statuses[run.status]
      : "";

  return [status, run.title, project, original].filter(Boolean).join(" · ");
}
