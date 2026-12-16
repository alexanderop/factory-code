import { conversationVisible } from "../features/workspacePanel/state.ts";
import { windowTitle } from "../features/activity/state.ts";
import { projectOf, selected } from "../app/model.ts";
import { visiblePanel } from "../features/sideChats/update.ts";
import { Subscription } from "@effect/ui";
import { Action } from "../../shared/contracts.ts";
import { visit } from "../../shared/attention.ts";
import { Msg, type Model } from "../app/model.ts";
import {
  notificationGate,
  currentNotice,
  noticeRun,
  soundEnabled,
  systemEnabled,
  type Notice,
} from "../features/notifications/state.ts";
import {
  preferenceKey,
  preferences,
  play,
  unlock,
  show,
  dismiss,
} from "./alertDelivery.ts";

export { preferences, alertLayer } from "./alertDelivery.ts";

const focused = () =>
  document.visibilityState === "visible" && document.hasFocus();

const gate = notificationGate();
let emit: ((msg: Msg) => void) | undefined;
let latest: Model | undefined;
let opened = "";
let sideOpened = "";
let timer: ReturnType<typeof setTimeout> | undefined;
const pending = new Map<string, string>();
const scheduled = new Map<string, ReturnType<typeof setTimeout>>();
let originalTitle = "";

function problem(error: Error) {
  emit?.(
    Msg.AlertError({
      error: error instanceof Error ? error.message : "Notification failed.",
    }),
  );
}

function title() {
  const base = latest?.activity.title
    ? windowTitle(
        selected(latest),
        projectOf(latest)?.name ?? "",
        originalTitle,
      )
    : originalTitle;

  document.title = (pending.size ? "(" + pending.size + ") " : "") + base;
}

function badge() {
  const count = pending.size;
  title();
  void window.factoryCodeDesktop?.badge(count).catch(problem);
}

function clear(id: string) {
  if (!pending.delete(id)) return;
  void dismiss(id).catch(problem);
  badge();
}

function find(id: string) {
  return latest?.data.runs.find((r) => r.id === id);
}

function visitCurrent() {
  const m = latest;

  if (!m?.online || !focused()) return;
  const targets = [];

  for (const [panel, run] of [find(m.thread), visiblePanel(m)].entries()) {
    if (panel ? m.modal || m.mobileSidebar : !conversationVisible(m)) continue;
    const marker = JSON.stringify([run?.id, m.opened, run?.attention?.key]);

    if (panel) {
      if (marker === sideOpened) continue;
      sideOpened = marker;
    } else {
      if (marker === opened) continue;
      opened = marker;
    }

    if (run && !run.archived && run.attention && !run.attention.read)
      targets.push(visit(run));
  }

  if (!targets.length) return;
  const previous = opened;
  const previousSide = sideOpened;
  // This lightweight visit never locks the composer or closes an open dialog.
  void fetch("/api/action", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Factory-Code": "1" },
    body: JSON.stringify(Action.cases.MarkRead.make({ read: true, targets })),
  })
    .then(async (response) => {
      if (!response.ok) throw Error("Could not save your thread visit.");
      await response.body?.cancel();
    })
    .catch((error) => {
      if (previous === opened) opened = "";

      if (previousSide === sideOpened) sideOpened = "";
      problem(error);
    });
}

// Focused tabs get the first chance to present the event. The lock and
// shared event key suppress duplicate system alerts in other tabs.
async function claim(notice: Notice) {
  const name = "factory-code.notice." + notice.id;

  const take = () => {
    try {
      if (localStorage.getItem(name) === notice.key) return false;
      localStorage.setItem(name, notice.key);
    } catch {
      /* Per-tab suppression still works in private browsing. */
    }

    return true;
  };

  return navigator.locks ? navigator.locks.request(name, take) : take();
}

async function present(notice: Notice) {
  const { id, key, kind } = notice;

  if (!latest?.online || !(await claim(notice))) return;
  // A different tab can read or supersede the event while the lock is held.
  const run = find(id);

  if (
    !latest?.online ||
    !run ||
    !currentNotice(noticeRun(run, latest.data), key)
  )
    return;
  const settings = latest.alerts.settings;

  if (soundEnabled(settings)) void play(kind).catch(problem);

  if (focused()) {
    if (
      settings.inApp &&
      (latest.thread !== id || !conversationVisible(latest)) &&
      visiblePanel(latest)?.id !== id
    )
      emit?.(Msg.Notice({ notice }));

    return;
  }

  if (!systemEnabled(settings)) return;
  pending.set(id, key);

  try {
    await show(id, kind, run.title, () => emit?.(Msg.OpenNotice({ id })));

    if (pending.get(id) === key) badge();
  } catch (error) {
    if (pending.get(id) === key) clear(id);
    throw error;
  }
}

function schedule(n: Notice) {
  const settings = latest?.alerts.settings;

  if (!settings || (!settings.inApp && settings.mode === "off")) return;

  const deliver = () => {
    scheduled.delete(n.key);
    void present(n).catch(problem);
  };

  if (focused()) deliver();
  else scheduled.set(n.key, setTimeout(deliver, 220));
}

function sync(m: Model) {
  latest = m;
  title();
  clearTimeout(timer);

  if (!m.online) {
    gate.pause();

    return;
  }

  for (const [id, key] of pending) {
    const run = find(id);

    if (
      !run ||
      !currentNotice(noticeRun(run, m.data), key) ||
      !systemEnabled(m.alerts.settings)
    )
      clear(id);
  }

  const { ready, next } = gate.observe(
    m.data.approvals?.length
      ? m.data.runs.map((run) => noticeRun(run, m.data))
      : m.data.runs,
    Date.now(),
  );

  ready.forEach(schedule);

  if (Number.isFinite(next))
    timer = setTimeout(
      () => {
        if (latest) sync(latest);
      },
      Math.max(1, next - Date.now()),
    );
  visitCurrent();
}

export function alertSubscription(m: Model) {
  return Subscription.direct<Model, Msg>(
    "attention",
    [
      m.snapshot,
      conversationVisible(m),
      !!m.modal,
      m.mobileSidebar,
      visiblePanel(m)?.id ?? "",
      m.opened,
      m.online,
      m.activity.title,
      m.thread,
      m.alerts.settings.mode,
      m.alerts.settings.inApp,
    ],
    m,
    (_, controls) => {
      queueMicrotask(() => controls.enter(sync));

      return () => {};
    },
  );
}

export function alertEvents(send: (msg: Msg) => void) {
  emit = send;
  originalTitle = document.title;
  const controller = new AbortController();
  const options = { signal: controller.signal };

  function focus() {
    if (!focused()) return;

    for (const id of pending.keys()) clear(id);
    visitCurrent();
  }

  function audio() {
    if (latest && soundEnabled(latest.alerts.settings))
      void unlock().catch(problem);
  }

  window.addEventListener("focus", focus, options);
  document.addEventListener("visibilitychange", focus, options);
  window.addEventListener("pointerdown", audio, options);
  window.addEventListener("keydown", audio, options);
  window.addEventListener(
    "storage",
    (e) => {
      if (e.key === preferenceKey || e.key === null)
        send(Msg.AlertSaved({ settings: preferences(), error: "" }));
    },
    options,
  );

  const dispose = window.factoryCodeDesktop?.onAlert((id) =>
    send(Msg.OpenNotice({ id })),
  );

  return () => {
    dispose?.();
    controller.abort();
    clearTimeout(timer);

    for (const handle of scheduled.values()) clearTimeout(handle);
    scheduled.clear();

    for (const id of pending.keys()) clear(id);
    emit = undefined;
    latest = undefined;
  };
}
