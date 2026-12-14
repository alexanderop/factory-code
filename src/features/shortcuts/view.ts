import { available, launchRequest } from "../actions/state.ts";
import { canAsk } from "../../../shared/sideChats.ts";
import { canBranch } from "../../../shared/forks.ts";
import { freshLabel } from "../threads/forks.ts";
import { movable } from "../../../shared/relocation.ts";
import { canRestartSession } from "../../../shared/sessions.ts";
import { Action, workspaces } from "../../../shared/contracts.ts";
import { linkedPulls, localThread } from "../../../shared/linkedPulls.ts";
import { findThreads } from "../threads/search.ts";
import { Button, Icon, Property, Actions } from "../../components/controls.ts";
import {
  Msg,
  send,
  set,
  projectOf,
  selected,
  type Model,
} from "../../app/model.ts";
import { TextInput, focus, type H } from "../../app/ui.ts";
import { shortcuts, availableCommands, formatKey } from "./shortcuts.ts";

export function palette(h: H, m: Model) {
  const query = m.query.trim().toLowerCase();

  const commands = availableCommands(m).filter(
    ([id, label]) => id !== "palette" && label.toLowerCase().includes(query),
  );

  const run = selected(m);

  const lastReply =
    run?.entries.findLastIndex((e) => e.kind === "result") ?? -1;

  const actions =
    run && available(run) ? (m.data.scripts?.[run.project]?.items ?? []) : [];

  const project =
    m.data.projects.find((p) => p.id === projectOf(m)?.id) ??
    m.data.projects[0];

  const links = [
    {
      label: "Project actions",
      message: Msg.OpenActions({ project: project?.id ?? "" }),
      available: !!project,
    },
    ...actions.map((script) => ({
      label: "Run " + script.name,
      message: Msg.ScriptRequest({ request: launchRequest(m, run!, script) }),
      available: true,
    })),
    {
      label: "New blank draft",
      message: Msg.BlankDraft(),
      available: !!projectOf(m),
    },
    {
      label: "New side chat",
      message: Msg.NewSide({ quote: "" }),
      available: !!run && canAsk(run),
    },
    {
      label: "Side chats",
      message: set("modal", "Side chats"),
      available: !!run && canAsk(run),
    },
    {
      label: "Restart agent session",
      available: !!run && canRestartSession(run) && m.online && !m.busy,
      message: send(
        Action.cases.RestartSession.make({
          id: m.thread,
          entries: run?.entries.length ?? 0,
        }),
      ),
    },
    {
      label: "Fork this thread",
      message: Msg.Branch({ id: m.thread, reply: lastReply }),
      available: !!run && canBranch(run) && lastReply >= 0,
    },
    {
      label: run ? freshLabel(run) : "",
      message: Msg.Branch({ id: m.thread, reply: null }),
      available: !!run && canBranch(run),
    },
    {
      label: "Move to project",
      message: Msg.OpenMove({ id: m.thread }),
      available: !!run && movable(run),
    },
    {
      label: "Linked items",
      message: set("modal", "Linked items"),
      available: !!run && localThread(run),
    },
    {
      label: "Copy PR prompt link",
      message: Msg.CopyLink({ kind: "pull", text: m.draft }),
      available: !!m.draft.trim() && !!run && linkedPulls(run).length > 0,
    },
    {
      label: "Open prompt link",
      message: set("modal", "Open prompt link"),
      available: true,
    },
    {
      label: "Copy prompt link",
      message: Msg.CopyLink({ kind: "prompt", text: m.draft }),
      available: !!m.draft.trim(),
    },
    {
      label: "Copy prompt link with repo and model",
      message: Msg.CopyLink({ kind: "project", text: m.draft }),
      available: !!m.draft.trim() && !!projectOf(m)?.githubRepo,
    },
    {
      label: "Copy thread link",
      message: Msg.CopyLink({ kind: "thread", text: "" }),
      available: !!m.thread,
    },
    {
      label: "Copy thread link with draft",
      message: Msg.CopyLink({ kind: "threadDraft", text: m.draft }),
      available:
        !!m.thread &&
        !!m.draft.trim() &&
        selected(m)?.provider !== "example" &&
        !selected(m)?.remote &&
        !selected(m)?.cloud,
    },
  ].filter(
    (item) => item.available && item.label.toLowerCase().includes(query),
  );

  const threads = findThreads(m);

  return h.div.class("palette").children(
    TextInput(h, "query", "Search commands and threads", m.query).onMount(
      focus({}),
    ),
    (commands.length > 0 || links.length > 0) && h.h4("Commands"),
    commands.map(([id, label]) =>
      h.button
        .class("command-item")
        .on("click", Msg.Shortcut({ command: id }))
        .children(
          Icon(h, "ChevronRight", 14),
          h.span(label),
          h.kbd(formatKey(m.mac, m.keys[id])),
        ),
    ),
    links.map(({ label, message }) =>
      h.button
        .class("command-item")
        .on("click", message)
        .children(Icon(h, "Link2", 14), h.span(label)),
    ),
    threads.length > 0 && h.h4("Threads"),
    threads.map((r) =>
      h.button
        .class("command-item")
        .on("click", Msg.Select({ id: r.id }))
        .children(
          Icon(h, "MessageSquare", 14),
          h.span.class("truncate").children(r.title),
          h.small(
            workspaces(m.data).find((p) => p.id === r.project)?.name ?? "",
          ),
        ),
    ),
    !links.length &&
      !threads.length &&
      !commands.length &&
      h.p("No matching commands or threads."),
  );
}

export function keyboard(h: H, m: Model) {
  return h.div.class("key-list").children(
    h.p
      .class("muted")
      .children(
        "Select a shortcut and press a new combination with ⌘ or Ctrl. Escape cancels. Changes stay on this device.",
      ),
    shortcuts.map(([id, label]) =>
      h.div.class("apart key-row").children(
        h.span(label),
        h.button
          .class("keycap", m.recording === id && "recording")
          .attr("aria-label", "Change " + label)
          .attr("data-recording", m.recording === id ? "true" : undefined)
          .on("click", set("recording", m.recording === id ? "" : id))
          .children(
            h.kbd(
              m.recording === id ? "Press keys…" : formatKey(m.mac, m.keys[id]),
            ),
          ),
        m.recording === id && m.error && h.small.class("red").children(m.error),
      ),
    ),
    Property(h, "Jump to visible draft or thread", formatKey(m.mac, "mod+1–9")),
    Property(h, "Send request", "Enter"),
    Property(h, "New line", "Shift + Enter"),
    Property(h, "Stash or restore a prompt", formatKey(m.mac, "mod+s")),
    Property(h, "Recall sent messages", "↑ / ↓"),
    Property(h, "Edit latest queued message", formatKey(m.mac, "alt+↑")),
    Property(h, "Close", "Escape"),
    h.h4("While typing in a terminal"),
    Property(h, "Split horizontally", formatKey(m.mac, "mod+d")),
    Property(h, "Split vertically", formatKey(m.mac, "mod+shift+d")),
    Property(h, "New terminal group", formatKey(m.mac, "mod+n")),
    Property(h, "Close focused shell", formatKey(m.mac, "mod+w")),
    Property(
      h,
      "Previous or next shell",
      formatKey(m.mac, m.mac ? "mod+shift+[ / ]" : "mod+alt+[ / ]"),
    ),
    Actions(h).children(
      Button(h, {
        label: "Reset shortcuts",
        onClick: Msg.ResetKeys(),
        icon: "RefreshCw",
      }),
    ),
  );
}
