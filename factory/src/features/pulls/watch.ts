import { effortLabel } from "../../../shared/models.ts";
import { Action, providerName, type Run } from "../../../shared/contracts.ts";
import { canWatch, watching, type Watch } from "../../../shared/watches.ts";
import type { PullRef } from "../../../shared/pulls.ts";
import {
  parsePull,
  pullKey,
  pullUrl,
  hasPull,
} from "../../../shared/linkedPulls.ts";
import { Msg, selected, send, set, type Model } from "../../app/model.ts";
import { Actions, Button, Icon, Property } from "../../components/controls.ts";
import type { H } from "../../app/ui.ts";

function current(run: Run, p: PullRef) {
  return run.watches?.find((w) => pullKey(w) === pullKey(p));
}

function request(r: Run, p: PullRef, mode: "start" | "check" | "stop") {
  return send(
    Action.cases.WatchPull.make({
      id: r.id,
      pull: { repo: p.repo, number: p.number },
      mode,
      token: current(r, p)?.token ?? "",
    }),
  );
}

function status(w: Watch) {
  if (w.pending.length) return "Follow-up pending · " + w.pending.join(" · ");

  if (w.stopped) return w.stopped;

  if (w.errors)
    return "GitHub unavailable · " + w.errors + " of 8 failed reads";

  if (!w.snapshot) return "Reading GitHub…";
  const s = w.snapshot;

  return [
    "Watching",
    s.pending + " pending",
    s.failures.length + " failed",
    s.conflict && "Conflict",
    s.queued && "In merge queue",
    "Checked " + new Date(w.checked).toLocaleTimeString(),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function watchControls(h: H, m: Model, p: PullRef) {
  const run = selected(m);

  if (!run || !canWatch(run) || !hasPull(run, p)) return false;
  const w = current(run, p);
  const busy = m.busy || !m.online;
  const active = w && (!w.stopped || w.pending.length > 0);

  return h.div.class("pr-watch").children(
    w && h.small.class(w.errors > 0 && "error").children(status(w)),
    h.div.class("line").children(
      w &&
        !w.stopped &&
        Button(h, {
          label: "Check now",
          accessibleLabel: "Check now · " + pullKey(p),
          icon: "RefreshCw",
          variant: "plain",
          disabled: busy,
          onClick: request(run, p, "check"),
        }),
      active
        ? Button(h, {
            label: "Stop watching",
            accessibleLabel: "Stop watching · " + pullKey(p),
            icon: "Square",
            variant: "plain",
            disabled: busy,
            onClick: request(run, p, "stop"),
          })
        : Button(h, {
            label: "Watch PR",
            accessibleLabel: "Watch PR · " + pullKey(p),
            icon: "Eye",
            variant: "plain",
            disabled: busy,
            onClick: Msg.PullMenu({ url: pullUrl(p), watch: true }),
          }),
    ),
  );
}

export function watchConfirmation(h: H, m: Model) {
  const run = selected(m);
  const p = parsePull(m.query);

  if (!run || !p || !hasPull(run, p) || !canWatch(run))
    return h.p("Choose an active thread and linked PR.");

  return h.div(
    Property(h, "Pull request", pullKey(p)),
    Property(h, "Thread", run.title),
    Property(
      h,
      "Current provider",
      providerName(run.provider) +
        (run.model ? " · " + run.model : "") +
        (run.effort ? " · " + effortLabel(run.effort) : ""),
    ),
    h.p(
      "Factory Code will check GitHub every two minutes while the server is running. New failures, completed checks, comments, reviews, conflicts, merge queue removals and closing or merging the PR can trigger an agent turn.",
    ),
    h.p(
      "These automatic turns use the thread’s current agent and permissions. They can edit files and incur model costs. Pending approvals and queued work come first.",
    ),
    h.p(
      "The watch survives a restart. Stop it in Linked items, or settle or archive this thread.",
    ),
    Actions(h).children(
      Button(h, {
        label: "Cancel",
        disabled: m.busy,
        onClick: set("modal", "Linked items"),
      }),
      Button(h, {
        label: "Start watching",
        variant: "primary",
        disabled: m.busy || !m.online,
        onClick: request(run, p, "start"),
      }),
    ),
  );
}

export function watchSummary(h: H, run: Run) {
  const active = watching(run);

  if (!active.length) return false;

  return h.div.class("pr-local line").children(
    Icon(h, "Eye", 14),
    h.strong("Watching " + active.map((w) => pullKey(w)).join(", ")),
    h.small(
      active.some((w) => w.pending.length)
        ? "Follow-up pending"
        : active.some((w) => w.errors)
          ? "Retrying GitHub"
          : "Every 2 minutes",
    ),
    Button(h, {
      label: "Manage watches",
      variant: "plain",
      onClick: set("modal", "Linked items"),
    }),
  );
}
