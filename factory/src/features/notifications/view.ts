import { conversationVisible } from "../workspacePanel/state.ts";
import { taskAction, taskTitle } from "../../../shared/tasks.ts";
import { Action, type Run } from "../../../shared/contracts.ts";
import { markable, unread, visit } from "../../../shared/attention.ts";
import { Button, Switch, Actions, Icon } from "../../components/controls.ts";
import { Msg, send, set, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import {
  currentNotice,
  noticeRun,
  noticeTitles,
  systemEnabled,
  type AlertSettings,
} from "./state.ts";

const modes = [
  ["off", "Off"],
  ["notifications", "Notifications only"],
  ["sound", "Sound only"],
  ["both", "Notifications with sound"],
] as const;

export function notificationModeLabel(settings: AlertSettings) {
  const mode = modes.find(([mode]) => mode === settings.mode)?.[1] ?? "Off";

  return settings.inApp
    ? settings.mode === "off"
      ? "In-app only"
      : mode + " · In-app"
    : mode;
}

export function readActions(
  h: H,
  m: Model,
  rows: readonly Run[],
  count: boolean,
) {
  function action(read: boolean, targets: readonly Run[]) {
    if (!targets.length) return;
    const label = read ? "Mark read" : "Mark unread";

    return Button(h, {
      icon: read ? "MailOpen" : "Mail",
      label: count ? label + " (" + targets.length + ")" : label,
      onClick: send(
        Action.cases.MarkRead.make({ read, targets: targets.map(visit) }),
      ),
      disabled: m.busy || !m.online,
      variant: count ? "default" : "plain",
    });
  }

  return [
    action(
      true,
      rows.filter(
        (r) =>
          unread(r) ||
          (!r.archived &&
            r.status === "interrupted" &&
            r.attention?.read === false),
      ),
    ),
    action(
      false,
      rows.filter((r) => markable(r) && !r.triage?.snooze && !unread(r)),
    ),
  ];
}

export function notificationSettings(h: H, m: Model) {
  const { settings, saving, error } = m.alerts;

  return h.div(
    h.h4("Thread notifications"),
    h.p(
      "Choose how this device alerts you when a thread finishes, fails, asks a question or needs approval while Factory Code is open.",
    ),
    h.div
      .class("alert-options")
      .attr("role", "group")
      .attr("aria-label", "Thread notifications")
      .children(
        modes.map(([mode, label]) =>
          Button(h, {
            label,
            selected: mode === settings.mode,
            disabled: saving,
            onClick: Msg.AlertMode({ settings: { ...settings, mode } }),
          }),
        ),
      ),
    h.p(
      "System notifications appear when the window is in the background. They include the thread title. Sound also plays while you work in the app.",
    ),
    h.div.class("apart").children(
      h.strong("In-app notifications"),
      Switch(h, {
        label: "In-app notifications",
        checked: settings.inApp,
        disabled: saving,
        onToggle: () =>
          Msg.AlertMode({
            settings: { ...settings, inApp: !settings.inApp },
          }),
      }),
    ),
    h.p("Show a banner for another thread while this window is focused."),
    error && h.p.class("error").attr("role", "alert").children(error),
    Actions(h).children(
      Button(h, {
        label: "Back to settings",
        onClick: set("modal", "Settings"),
      }),
      Button(h, {
        label: "Test notification",
        icon: systemEnabled(settings) ? "Bell" : "Volume2",
        disabled: saving || settings.mode === "off",
        onClick: Msg.AlertTest(),
      }),
    ),
  );
}

export function banners(h: H, m: Model) {
  const task = m.data.tasks?.find((t) => t.id === m.taskNotice);

  if (!m.alerts.notices.length && !task) return;

  return h.div
    .class("thread-notices")
    .attr("aria-live", "polite")
    .children(
      task &&
        h.div
          .key(task.id)
          .class("thread-notice", task.status)
          .children(
            Icon(
              h,
              task.status === "completed" ? "CircleCheck" : "CircleAlert",
              18,
            ),
            h.button
              .class("notice-title")
              .on("click", Msg.OpenTask({ id: task.id }))
              .children(
                h.strong(
                  taskTitle(task) +
                    (task.status === "completed"
                      ? " · Ready"
                      : " · Needs attention"),
                ),
                h.span
                  .class("truncate")
                  .children(
                    m.data.projects.find((p) => p.id === task.project)?.name ??
                      "",
                  ),
                h.small(taskAction(task)),
              ),
            Button(h, {
              icon: "X",
              variant: "icon",
              label: "Hide task notification",
              onClick: Msg.HideTaskNotice({ id: task.id }),
            }),
          ),
      m.alerts.notices.map((n) => {
        const r = m.data.runs.find((r) => r.id === n.id);

        if (
          !r ||
          !currentNotice(noticeRun(r, m.data), n.key) ||
          (m.thread === r.id && conversationVisible(m))
        )
          return;

        return h.div
          .key(n.key)
          .class("thread-notice", n.kind)
          .children(
            Icon(
              h,
              (
                {
                  completed: "CircleCheck",
                  waiting: "ShieldCheck",
                  blocked: "CircleAlert",
                  question: "MessageSquare",
                  failed: "CircleAlert",
                } as const
              )[n.kind],
              18,
            ),
            h.button
              .class("notice-title")
              .on("click", Msg.OpenNotice({ id: r.id }))
              .children(
                h.strong(noticeTitles[n.kind]),
                h.span.class("truncate").children(r.title),
                h.small("Open thread"),
              ),
            Button(h, {
              icon: "X",
              variant: "icon",
              label: "Dismiss notification",
              onClick: Msg.DismissNotice({ key: n.key }),
            }),
          );
      }),
    );
}
