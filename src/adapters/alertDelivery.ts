import { Effect, Schema as S } from "effect";
import { NotificationCommand } from "../app/ports.ts";
import { Msg } from "../app/model.ts";
import {
  AlertSettings,
  initialAlerts,
  soundEnabled,
  systemEnabled,
  noticeTitles,
  type Notice,
} from "../features/notifications/state.ts";

export const preferenceKey = "factory-code.alerts.v1";
const decode = S.decodeSync(S.fromJsonString(AlertSettings));

export function preferences() {
  try {
    return decode(localStorage.getItem(preferenceKey) ?? "");
  } catch {
    return initialAlerts.settings;
  }
}

let context: AudioContext | undefined;

export async function unlock() {
  if (!window.AudioContext)
    throw Error("Audio is unavailable in this browser.");

  if (!context || context.state === "closed") context = new AudioContext();

  if (context.state === "suspended") await context.resume();

  return context;
}

export async function play(kind: Notice["kind"]) {
  const audio = await unlock();

  const notes =
    kind === "completed" ? [523.25, 783.99] : [698.46, 523.25, 698.46];

  for (const [index, hz] of notes.entries()) {
    const start = audio.currentTime + index * 0.115;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.095, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.26);
  }
}

async function permission() {
  const desktop = window.factoryCodeDesktop;

  if (desktop) {
    if (!(await desktop.alertsSupported()))
      throw Error("System notifications are unavailable on this device.");

    return;
  }

  if (!window.Notification || !window.isSecureContext)
    throw Error(
      "System notifications require a supported browser on localhost or HTTPS. Sound only is still available.",
    );

  const access =
    Notification.permission === "default"
      ? await Notification.requestPermission()
      : Notification.permission;

  if (access !== "granted")
    throw Error(
      "Allow notifications in browser settings or choose Sound only.",
    );
}

const active = new Map<string, Notification>();

export async function dismiss(id: string) {
  const desktop = window.factoryCodeDesktop;

  if (desktop) return desktop.closeAlert(id);
  active.get(id)?.close();
  active.delete(id);
}

export async function show(
  id: string,
  kind: Notice["kind"] | "test",
  title: string,
  open: () => void,
) {
  const desktop = window.factoryCodeDesktop;
  const body = title.replace(/[\r\n]/g, " ").slice(0, 160);

  if (desktop) return desktop.showAlert(id, kind, body);

  if (!window.Notification || Notification.permission !== "granted")
    throw Error("Notifications are blocked. Check this site's permissions.");
  const heading = kind === "test" ? "Factory Code" : noticeTitles[kind];
  active.get(id)?.close();

  const notification = new Notification(heading, {
    body,
    silent: true,
    icon: "/mark.svg",
  });

  active.set(id, notification);
  notification.addEventListener("click", () => {
    if (active.get(id) !== notification) return;
    open();
    window.focus();
    notification.close();
  });
  notification.addEventListener("close", () => {
    if (active.get(id) === notification) active.delete(id);
  });
}

export const alertLayer = NotificationCommand.toLayer(
  Effect.succeed(({ settings, test }) =>
    Effect.tryPromise({
      try: async () => {
        const previous = preferences();

        if (systemEnabled(settings) && (test || !systemEnabled(previous)))
          await permission();

        if (soundEnabled(settings)) await unlock();

        if (test) {
          if (systemEnabled(settings))
            await show(
              "",
              "test",
              "Notifications are enabled on this device.",
              () => {},
            );

          if (soundEnabled(settings)) await play("completed");
        } else localStorage.setItem(preferenceKey, JSON.stringify(settings));

        return Msg.AlertSaved({ settings, error: "" });
      },
      catch: (e) =>
        Msg.AlertSaved({
          settings: preferences(),
          error:
            e instanceof Error
              ? e.message
              : "Notification settings could not be saved.",
        }),
    }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
  ),
);
