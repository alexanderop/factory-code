import { recoveryDefaults } from "../../../shared/recovery.ts";
import { permissionSettings } from "../permissions/view.ts";
import { SidebarChange, target } from "../../../shared/sidebar.ts";
import { Action, type Run } from "../../../shared/contracts.ts";
import { settingsIssue, defaultThreads } from "../../../shared/triage.ts";
import { Msg, send, set, threadForm, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import {
  Actions,
  Button,
  NavigationItem,
  Switch,
  inputStyle,
} from "../../components/controls.ts";

function wakeLabel(r: Run) {
  const until = r.triage?.snooze?.until;

  return until ? "Until " + new Date(until).toLocaleString() : "Indefinitely";
}

function snoozeAction(r: Run, until: number | null) {
  return send(
    Action.cases.Snooze.make({ id: r.id, until, after: r.entries.length }),
  );
}

export function triageControls(h: H, m: Model, r: Run) {
  const never = r.triage?.never ?? false;
  const sleeping = !!r.triage?.snooze;
  const blocked = m.busy || !m.online;

  return h.div(
    !r.organization?.settled &&
      NavigationItem(h, {
        icon: sleeping ? "Sun" : "Moon",
        label: sleeping ? "Wake thread" : "Snooze thread",
        detail: sleeping
          ? wakeLabel(r)
          : r.status === "waiting"
            ? "Resolve the pending approval first"
            : "Choose when to return",
        disabled: blocked || r.status === "waiting",
        onClick: sleeping ? snoozeAction(r, 0) : set("modal", "Snooze"),
      }),
    h.div.class("apart").children(
      h.strong("Never auto-settle"),
      Switch(h, {
        label: "Never auto-settle",
        checked: never,
        disabled: blocked,
        onToggle: () =>
          send(Action.cases.AutoSettle.make({ id: r.id, never: !never })),
      }),
    ),
  );
}

export function snoozePanel(h: H, m: Model, r: Run, rows?: readonly Run[]) {
  const targets = rows?.map(target);

  const timed = (until: number | null) =>
    targets
      ? send(
          Action.cases.Sidebar.make({
            targets,
            change: SidebarChange.cases.Snooze.make({ until }),
          }),
        )
      : snoozeAction(r, until);

  const disabled =
    m.busy ||
    !m.online ||
    r.archived ||
    !!r.organization?.settled ||
    r.status === "waiting";

  const sleep = (preset: string) =>
    targets
      ? Msg.Sleep({ id: r.id, after: r.entries.length, preset, targets })
      : Msg.Sleep({ id: r.id, after: r.entries.length, preset });

  const time = new Date(m.sleepTime);

  const valid =
    Number.isFinite(time.getTime()) &&
    time.getTime() > Date.now() &&
    time.getHours() === Number(m.sleepTime.split("T")[1]?.slice(0, 2));

  return h.div(
    h.strong(rows ? "Snooze " + rows.length + " selected threads" : r.title),
    h.p(
      "Work continues. A new message, approval request or error wakes this thread early.",
    ),
    !rows &&
      r.triage?.snooze &&
      NavigationItem(h, {
        label: "Wake thread",
        detail: wakeLabel(r),
        icon: "Sun",
        disabled,
        onClick: snoozeAction(r, 0),
      }),
    Actions(h).children(
      m.data.threadSettings.presets.map((label) =>
        Button(h, { label, disabled, onClick: sleep(label) }),
      ),
      Button(h, {
        label: "Indefinitely",
        disabled,
        onClick: timed(null),
      }),
    ),
    h.h4("Custom duration"),
    h.div.class("line").children(
      h.input
        .class(inputStyle)
        .attrs({ "aria-label": "Custom duration", placeholder: "45 minutes" })
        .value(m.sleepDuration)
        .on("input", (e) => set("sleepDuration", e.value)),
      Button(h, {
        label: "Snooze for duration",
        disabled: disabled || !m.sleepDuration.trim(),
        onClick: sleep(m.sleepDuration),
      }),
    ),
    h.h4("Local date and time"),
    h.div.class("line").children(
      h.input
        .class(inputStyle)
        .attrs({ type: "datetime-local", "aria-label": "Local date and time" })
        .value(m.sleepTime)
        .on("input", (e) => set("sleepTime", e.value)),
      Button(h, {
        label: "Snooze until",
        disabled: disabled || !valid,
        onClick: timed(valid ? time.getTime() : null),
      }),
    ),
    m.sleepTime && !valid && h.p("Choose a future time on your local clock."),
    Button(h, {
      label: "Edit snooze options",
      variant: "link",
      onClick: set("modal", "Threads"),
    }),
  );
}

export function threadSettings(h: H, m: Model) {
  const form = m.threadForm;

  const change = (patch: Partial<typeof form>) =>
    Msg.ThreadForm({ form: { ...form, ...patch } });

  const settings = {
    ...form,
    days: /^\d+$/.test(form.days) ? Number(form.days) : -1,
    presets: form.presets.split(",").map((s) => s.trim()),
  };

  const issue = settingsIssue(settings);

  const toggle = (
    key: "background" | "onMerge" | "keepPulls" | "handoffDetails",
    label: string,
  ) =>
    h.div.class("apart").children(
      h.strong(label),
      Switch(h, {
        label,
        checked: !!form[key],
        disabled: m.busy,
        onToggle: () => change({ [key]: !form[key] }),
      }),
    );

  const recovery = form.recovery ?? recoveryDefaults;

  const recoverySwitch = (
    key: Exclude<keyof typeof recovery, "limit">,
    label: string,
  ) =>
    h.div.class("apart").children(
      h.strong(label),
      Switch(h, {
        label,
        checked: recovery[key],
        disabled: m.busy,
        onToggle: () =>
          change({ recovery: { ...recovery, [key]: !recovery[key] } }),
      }),
    );

  const layoutSwitch = (key: "projects" | "working", label: string) => {
    const disabled = key === "working" && m.layout.projects;

    return h.div.class("apart").children(
      h.strong(label),
      Switch(h, {
        label,
        disabled,
        checked: !disabled && m.layout[key],
        onToggle: () =>
          Msg.Layout({ layout: { ...m.layout, [key]: !m.layout[key] } }),
      }),
    );
  };

  return h.div(
    h.h4("Sidebar on this device"),
    layoutSwitch("projects", "Group active threads by project"),
    layoutSwitch("working", "Working section"),
    h.p(
      m.layout.projects
        ? "Active threads stay in their project folders. Turn off project grouping to restore the previous layout."
        : "Show running threads and watched PRs separately. Pinned and grouped threads stay in place.",
    ),
    h.p(
      "Sidebar changes save immediately on this device. The settings below apply to this server.",
    ),
    permissionSettings(h, m),
    h.h4("Conversation history"),
    toggle("handoffDetails", "Include tool details in follow-ups"),
    h.p(
      "Share saved commands, output excerpts and edited paths with future local agents, including after switching providers. These can contain private information. Off shares only the outcome and exit code.",
    ),
    h.h4("Background execution"),
    toggle("background", "Keep running after closing the last window on macOS"),
    h.p("Reopen Factory Code from the Dock. Quit the app to stop its server."),
    h.h4("Restart recovery"),
    h.p(
      "After a server restart, continue eligible work in the same checkout. Continuations can change files and incur model charges. Changes to the checkout or pending decisions require review.",
    ),
    recoverySwitch("conversations", "Continue interrupted conversations"),
    recoverySwitch("factories", "Resume local factories"),
    recoverySwitch("delegates", "Recover delegated tasks and side chats"),
    recoverySwitch("goals", "Continue active goals"),
    recoverySwitch("queues", "Continue queued messages after recovery"),
    h.div.class("apart").children(
      h.strong("Maximum recoveries per request"),
      h.select
        .attrs({ "aria-label": "Maximum recoveries per request" })
        .value(String(recovery.limit))
        .on("change", (e) =>
          change({ recovery: { ...recovery, limit: Number(e.value) } }),
        )
        .children(
          ...[0, 1, 2, 3].map((n) =>
            h.option
              .attr("value", String(n))
              .selected(recovery.limit === n)
              .children(n ? String(n) : "Off"),
          ),
        ),
    ),
    h.h4("Snooze options"),
    h.p(
      "Separate up to eight durations or local times with commas. Try 3 hours, 9:00 PM tomorrow.",
    ),
    h.input
      .class(inputStyle)
      .attrs({ "aria-label": "Snooze options" })
      .value(form.presets)
      .on("input", (e) => change({ presets: e.value })),
    h.h4("Automatic settlement"),
    h.p(
      "Settle inactive threads after this many days. Use 0 to disable the timer. Pinned threads, pending work and open terminals stay active.",
    ),
    h.input
      .class(inputStyle)
      .attrs({
        "aria-label": "Inactive days",
        type: "number",
        min: "0",
        max: "365",
      })
      .value(form.days)
      .on("input", (e) => change({ days: e.value })),
    toggle("keepPulls", "Keep threads with a PR"),
    h.p(
      "Exempt linked threads from the inactivity timer. A closed PR can still settle its thread.",
    ),
    toggle("onMerge", "Settle when a PR merges"),
    h.p(
      "All linked PRs must be finished. Reopening or sending a message keeps an earlier closure from settling the thread again.",
    ),
    issue && h.p.attr("role", "alert").children(issue),
    Actions(h).children(
      Button(h, {
        label: "Back to settings",
        onClick: set("modal", "Settings"),
      }),
      Button(h, {
        label: "Reset defaults",
        disabled: m.busy,
        onClick: Msg.ThreadForm({
          form: { ...threadForm(defaultThreads), revision: form.revision },
        }),
      }),
      Button(h, {
        label: "Save thread settings",
        variant: "primary",
        disabled: !!issue || m.busy || !m.online,
        onClick: issue
          ? Msg.Close()
          : send(Action.cases.ThreadSettings.make({ settings })),
      }),
    ),
  );
}
