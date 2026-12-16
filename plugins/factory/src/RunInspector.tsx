import { useWebHost } from "@factory-code/plugin-host/web";
import * as S from "effect/Schema";
import { T, useGT } from "gt-react";
import {
  CircleDotIcon,
  CircleCheckIcon,
  CirclePauseIcon,
  CircleAlertIcon,
  GitBranchIcon,
  FileCodeIcon,
  RotateCcwIcon,
  WorkflowIcon,
  ChevronRightIcon,
} from "lucide-react";

import { useState } from "react";

const Routes = S.Array(S.Struct({ order: S.Int, when: S.String, to: S.String }));
const Snapshot = S.Struct({
  type: S.Literal("factory.run"),
  key: S.NonEmptyString,
  id: S.NonEmptyString,
  version: S.Number,
  request: S.String,
  upcoming: S.Array(S.String),
  running: S.Boolean,
  covered: S.Boolean,
  stopping: S.Boolean,
  name: S.String,
  status: S.String,
  stage: S.String,
  branch: S.String,
  disabled: S.Boolean,
  retry: S.Literals(["", "worker", "route", "checkpoint"]),
  start: Routes,
  stages: S.Array(
    S.Struct({
      id: S.String,
      name: S.String,
      worker: S.String,
      prompt: S.String,
      inputs: S.String,
      instructions: S.String,
      hooks: S.Array(S.String),
      condition: S.String,
      answers: S.String,
      outputs: S.String,
      gate: S.String,
      routes: Routes,
    }),
  ),
  trail: S.Array(
    S.Struct({
      position: S.Int,
      stage: S.String,
      state: S.String,
      duration: S.String,
      route: S.String,
      note: S.String,
      started: S.Number,
      attempt: S.Int,
      tokens: S.NullOr(S.Number),
      model: S.String,
      provider: S.String,
      rule: S.NullOr(S.Int),
      report: S.String,
      artifacts: S.Array(S.String),
      latest: S.String,
    }),
  ),
  changes: S.Array(S.Struct({ file: S.String, added: S.Number, removed: S.Number })),
});
export type Snapshot = typeof Snapshot.Type;
export const isSnapshot = S.is(Snapshot);
export const isSnapshotClosed = S.is(
  S.Struct({ type: S.Literal("factory.run.closed"), key: S.String }),
);

export function Rules({ edges }: { edges: typeof Routes.Type }) {
  return (
    <ol className="list-inside list-decimal space-y-1">
      {edges.map((edge) => (
        <li key={edge.order}>
          {edge.when || <T>Always</T>} → {edge.to}
        </li>
      ))}
    </ol>
  );
}

export function RunInspector({
  run,
  send,
  selected,
  select,
}: {
  run: Snapshot;
  send: (message: unknown) => void;
  selected: number | null;
  select: (position: number) => void;
}) {
  const { Button, Switcher } = useWebHost();
  const gt = useGT();
  const [blueprint, setBlueprint] = useState(false);
  const act = (action: string) =>
    send({ type: "factory.inspect", key: run.key, version: run.version, action });
  return (
    <aside
      aria-label={gt`Factory inspector`}
      className="min-h-0 w-full shrink-0 space-y-4 overflow-y-auto border-l bg-background p-4 text-sm sm:w-76"
    >
      <div className="flex items-center justify-between gap-1">
        <strong className="truncate font-medium">{run.name}</strong>
        <Button size="xs" variant="ghost" disabled={run.disabled} onClick={() => act("yaml")}>
          <FileCodeIcon />
          YAML
        </Button>
      </div>
      <Switcher
        label={gt`Factory view`}
        items={[
          { label: gt`This run`, active: !blueprint, run: () => setBlueprint(false) },
          { label: gt`Blueprint`, active: blueprint, run: () => setBlueprint(true) },
        ]}
      />
      {blueprint ? (
        <div className="space-y-2 text-xs text-muted-foreground">
          <strong>
            <T>Start</T>
          </strong>
          <Rules edges={run.start} />
        </div>
      ) : (
        <p role="status" className="text-xs text-muted-foreground">
          <span className="capitalize">{run.status}</span>
          {run.stage && " · " + run.stage}
        </p>
      )}
      <div className="divide-y">
        {blueprint
          ? run.stages.map((stage) => (
              <details key={stage.id} className="group py-2">
                <summary className="flex cursor-pointer list-none items-center gap-2">
                  <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground group-open:rotate-90" />
                  <span className="min-w-0 flex-1 truncate">
                    {stage.name}
                    <span className="block truncate text-xs text-muted-foreground">
                      {stage.worker}
                    </span>
                  </span>
                </summary>
                <div className="space-y-2 pt-2 pl-5 text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap text-muted-foreground">
                  {stage.gate && (
                    <p>
                      <strong>
                        <T>Approval</T>
                      </strong>
                      <br />
                      {stage.gate}
                    </p>
                  )}
                  {stage.prompt && (
                    <p>
                      <strong>
                        <T>Stage prompt</T>
                      </strong>
                      <br />
                      {stage.prompt}
                    </p>
                  )}
                  {stage.outputs && (
                    <p>
                      <strong>
                        <T>Expected output</T>
                      </strong>
                      <br />
                      {stage.outputs}
                    </p>
                  )}
                  <Rules edges={stage.routes} />
                </div>
              </details>
            ))
          : run.trail.map((visit) => (
              <VisitRow
                key={visit.position}
                run={run}
                visit={visit}
                selected={selected === visit.position}
                select={select}
                compact
              />
            ))}
      </div>
      {!blueprint && !!run.upcoming.length && (
        <div className="space-y-2 text-xs text-muted-foreground">
          <strong className="font-medium">
            <T>Up next</T>
          </strong>
          <div className="wrap-anywhere">{run.upcoming.join(" → ")}</div>
        </div>
      )}
      {run.retry && <Recovery run={run} retry={() => act("retry")} />}
      <div className="space-y-2 border-t pt-3">
        <Button size="xs" variant="ghost" disabled={run.disabled} onClick={() => act("blueprint")}>
          <WorkflowIcon />
          <T>Open full blueprint</T>
        </Button>
        <div className="flex items-center gap-2">
          <Button size="xs" variant="ghost" disabled={run.disabled} onClick={() => act("changes")}>
            <GitBranchIcon />
            <T>Changes</T> · {run.changes.length}
          </Button>
          <span className="min-w-0 text-xs wrap-anywhere text-muted-foreground">{run.branch}</span>
        </div>
        {run.changes.map((file) => (
          <div key={file.file} className="flex gap-2 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 wrap-anywhere">{file.file}</span>
            <span className="tabular-nums">
              +{file.added} −{file.removed}
            </span>
          </div>
        ))}
      </div>
    </aside>
  );
}

export type Visit = Snapshot["trail"][number];

export function VisitRow({
  run,
  visit,
  selected,
  select,
  compact = false,
}: {
  run: Snapshot;
  visit: Visit;
  selected?: boolean;
  select: (position: number) => void;
  compact?: boolean;
}) {
  const { LiveDuration } = useWebHost();
  const stage = run.stages.find((s) => s.id === visit.stage);
  const live = visit.state === "running";
  const failed = ["failed", "interrupted", "cancelled", "blocked"].includes(visit.state);
  const waiting = visit.state === "waiting";
  const Icon = live
    ? CircleDotIcon
    : failed
      ? CircleAlertIcon
      : waiting
        ? CirclePauseIcon
        : CircleCheckIcon;
  const summary = live ? visit.latest : visit.report || visit.note;
  return (
    <button
      type="button"
      aria-current={selected ? "step" : undefined}
      onClick={() => select(visit.position)}
      className="flex w-full cursor-pointer items-start gap-2 rounded-lg px-2 py-3 text-left hover:bg-accent aria-[current=step]:bg-accent"
    >
      <Icon
        className={`mt-0.5 size-4 shrink-0 ${live ? "text-primary" : failed ? "text-destructive" : waiting ? "text-amber-500" : "text-muted-foreground"}`}
      />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex items-center gap-2">
          <span className="truncate font-medium">
            {stage?.name ?? visit.stage}
            {visit.attempt > 1 && " · #" + visit.attempt}
          </span>
          <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
            {live ? <LiveDuration started={visit.started} /> : visit.duration}
          </span>
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {[stage?.worker, visit.state].filter(Boolean).join(" · ")}
        </span>
        {summary && (!compact || live || failed) && (
          <span
            className={
              compact
                ? "block truncate text-xs text-muted-foreground"
                : "line-clamp-2 text-sm wrap-anywhere text-muted-foreground"
            }
          >
            {summary}
          </span>
        )}
        {!compact && visit.note && summary !== visit.note && (
          <span className="block truncate text-xs text-muted-foreground">{visit.note}</span>
        )}
        {!compact && visit.route && (
          <span className="block text-xs text-muted-foreground">
            {visit.rule !== null && "#" + visit.rule + " · "}
            {visit.route}
          </span>
        )}
      </span>
      <ChevronRightIcon className="mt-1 size-3 shrink-0 text-muted-foreground" />
    </button>
  );
}

export function Recovery({ run, retry }: { run: Snapshot; retry: () => void }) {
  const { Button } = useWebHost();
  return (
    <details key={run.version} className="space-y-2 rounded-lg border p-3 text-xs">
      <summary className="cursor-pointer font-medium">
        {run.retry === "route" ? (
          <T>Retry routing</T>
        ) : run.retry === "checkpoint" ? (
          <T>Resume checkpoint</T>
        ) : (
          <T>Retry stage</T>
        )}
      </summary>
      <p>
        {run.retry === "worker" ? (
          <T>Review partial changes before repeating this worker.</T>
        ) : (
          <T>Saved worker results will be reused.</T>
        )}{" "}
        <T>Continuing can incur model charges.</T>
      </p>
      <Button size="xs" variant="outline" disabled={run.disabled} onClick={retry}>
        <RotateCcwIcon />
        <T>Confirm and continue</T>
      </Button>
    </details>
  );
}
