import { scrollToEnd } from "../threads/scroll.ts";
import { approvalCards } from "../permissions/view.ts";
import { questionPanel } from "../questions/view.ts";
import { previewFor, liveReply, incomplete } from "../activity/replies.ts";
import { effortLabel, modelOptions } from "../../../shared/models.ts";
import { handoffReceipt, sessionReceipt } from "../context/history.ts";
import { rendered } from "../markdown/view.ts";
import { timeline } from "../activity/state.ts";
import { activityGroup } from "../activity/view.ts";
import {
  Action,
  providerName,
  type Run,
  promptLimit,
} from "../../../shared/contracts.ts";
import {
  canAsk,
  children,
  sideAgent,
  sideCommand,
  unused,
} from "../../../shared/sideChats.ts";
import { accessFields } from "../../../shared/context.ts";
import { attachmentFields } from "../../../shared/uploads.ts";
import { Msg, send, set, type Model } from "../../app/model.ts";
import { type H, focus, statusLabel, active } from "../../app/ui.ts";
import { Actions, Button, Icon, Property } from "../../components/controls.ts";
import { accessNote } from "../context/view.ts";
import { panelChat, sideRequest } from "./update.ts";

function hasEdits(m: Model, chat: Run) {
  return m.documents.some((d) => d.id === chat.id && d.text !== d.draft);
}

function remove(chat: Run, onlyUnused: boolean) {
  return send(
    Action.cases.DeleteSide.make({
      id: chat.id,
      version: chat.updated,
      unused: onlyUnused,
    }),
  );
}

function add(h: H, chat: Run) {
  return (
    !unused(chat) &&
    !chat.archived &&
    Button(h, {
      label: "Add to chat",
      variant: "plain",
      icon: "Link2",
      onClick: Msg.AddSide({ id: chat.id }),
    })
  );
}

export function parentLink(h: H, m: Model, chat: Run) {
  const parent = m.data.runs.find((r) => r.id === chat.sideChat?.parent);

  if (!parent) return;

  return h.nav
    .class("side-chat-origin line")
    .attr("aria-label", "Side chat controls")
    .children(
      Button(h, {
        label: "Back to " + parent.title,
        variant: "plain",
        icon: "ChevronLeft",
        onClick:
          unused(chat) && !hasEdits(m, chat)
            ? remove(chat, true)
            : Msg.Select({ id: parent.id }),
      }),
      add(h, chat),
    );
}

export function sideList(h: H, m: Model, parent: Run) {
  const items = children(m.data.runs, parent.id);

  return h.div(
    h.p(
      "Ask a separate question with this thread’s recent context and current files. Your original draft stays here.",
    ),
    Button(h, {
      label: "New side chat",
      icon: "Plus",
      variant: "primary",
      disabled: !canAsk(parent) || m.busy || !m.online,
      onClick: Msg.NewSide({ quote: "" }),
    }),
    items.length > 0 && h.h4("Conversations"),
    items.map((chat) =>
      h.button
        .key(chat.id)
        .class("command-item")
        .on("click", (e) =>
          Msg.ShowSide({ id: chat.id, main: e.meta || e.ctrl }),
        )
        .on("mousedown", (e) =>
          e.button === 1
            ? Msg.ShowSide({ id: chat.id, main: true })
            : undefined,
        )
        .children(
          Icon(h, "MessageSquare", 15),
          h.span.class("truncate").children(chat.title),
          h.small(chat.questions?.length ? "Needs input" : statusLabel(chat)),
        ),
    ),
    items.length > 0 &&
      h.p.class("muted").children("Ctrl or ⌘ click to open in the main view."),
  );
}

export function sideConfirm(h: H, m: Model, parent: Run) {
  const first = m.modal === "New side question";
  const chat = first ? parent : panelChat(m);

  if (!chat) return h.p("The side chat is no longer available.");
  const prompt = first ? sideCommand(parent, m.draft) : m.drafts[chat.id]?.text;

  if (prompt === undefined) return h.p("Review the side question again.");
  const files = first ? m.attachments : (m.drafts[chat.id]?.attachments ?? []);
  const request = { ...accessFields(prompt), ...attachmentFields(files) };

  const action = first
    ? Action.cases.SideChat.make({
        ...sideRequest(m, parent, prompt),
        ...request,
      })
    : Action.cases.Start.make({
        from: chat.id,
        permission: chat.permission ?? "standard",
        sideParent: parent.id,
        project: chat.project,
        revision: "",
        direct: true,
        prompt,
        provider: chat.provider,
        model: chat.model,
        ...modelOptions(chat.effort, chat.speed),
        workspaceVersion: chat.workspaceVersion ?? "",
        ...request,
      });

  const effort = first ? m.effort : chat.effort;
  const agent = first ? sideAgent(parent, m.provider, m.model) : chat;
  const empty = !prompt.trim() && !files.length;

  return h.div(
    prompt && h.pre.class("branch-quote scroll").children(prompt),
    files.length > 0 &&
      Property(h, "Files", files.map((f) => f.name).join(", ")),
    accessNote(h, m, prompt),
    Property(
      h,
      "Agent",
      providerName(agent.provider) +
        " · " +
        (agent.model || "Default model") +
        (effort ? " · " + effortLabel(effort) : ""),
    ),
    Property(h, "Shared folder", chat.cwd),
    h.p(
      chat.design
        ? "This question keeps the parent’s read-only design permissions."
        : "The agent can read and edit the same files while the parent works. Changes are visible to both.",
    ),
    !empty &&
      h.p
        .class("muted")
        .children(
          "This sends a separate request to the model provider and may incur charges.",
        ),
    Actions(h).children(
      Button(h, { label: "Cancel", onClick: Msg.Close() }),
      Button(h, {
        label: empty ? "Open side chat" : "Send question",
        variant: "primary",
        onClick: send(action),
        disabled:
          m.busy ||
          !m.online ||
          (!first && (empty || active(chat))) ||
          prompt.length > promptLimit,
      }),
    ),
  );
}

export function deleteSideDialog(h: H, m: Model, r: Run) {
  const chat = r.sideChat ? r : panelChat(m);

  if (!chat) return h.p("The side chat is no longer available.");

  const dirty = hasEdits(m, chat);

  return h.div(
    dirty &&
      h.p
        .class("red")
        .children(
          "Save or discard this chat’s file edits in the main view before deleting it.",
        ),
    h.p(
      "Permanently delete “" +
        chat.title +
        "” and its messages? Shared files and the parent conversation stay in place.",
    ),
    Actions(h).children(
      Button(h, { label: "Cancel", onClick: Msg.Close() }),
      Button(h, {
        label: "Delete conversation",
        className: "danger",
        disabled: m.busy || !m.online || active(chat) || dirty,
        onClick: remove(chat, false),
      }),
    ),
  );
}

export function sidePanel(h: H, m: Model, parent: Run, chat: Run) {
  const text = m.drafts[chat.id]?.text ?? "";
  const start = chat.sideChat?.start ?? 0;
  const rows = chat.entries.slice(start);
  const log = timeline(chat, m.activity.tools);
  const submit = set("modal", "Send side message");
  const pending = active(chat);
  const preview = previewFor(m, chat);

  const disabled =
    m.busy ||
    !m.online ||
    pending ||
    !!chat.missing ||
    !text.trim() ||
    text.length > promptLimit;

  return h.aside
    .class("side-chat")
    .key(chat.id)
    .attr("aria-label", "Side chat")
    .children(
      h.div.class("side-chat-head line").children(
        Icon(h, "MessageSquare", 15),
        h.strong.class("truncate").children("Side chat"),
        Button(h, {
          label: "New side chat",
          icon: "Plus",
          variant: "icon",
          onClick: Msg.NewSide({ quote: "" }),
          disabled: m.busy || !m.online,
        }),
        Button(h, {
          label: "Open in main view",
          icon: "Maximize2",
          variant: "icon",
          onClick: Msg.ShowSide({ id: chat.id, main: true }),
        }),
        Button(h, {
          label: "Close side chat",
          icon: "X",
          variant: "icon",
          disabled: m.busy,
          onClick:
            unused(chat) && !hasEdits(m, chat)
              ? remove(chat, true)
              : set("sideId", ""),
        }),
      ),
      h.nav
        .class("side-tabs scroll line")
        .attr("aria-label", "Side chats")
        .children(
          children(m.data.runs, parent.id).map((item) =>
            h.button
              .key(item.id)
              .class("truncate")
              .attr("aria-current", item.id === chat.id ? "true" : undefined)
              .attr("title", item.title)
              .on("click", (e) =>
                Msg.ShowSide({ id: item.id, main: e.meta || e.ctrl }),
              )
              .on("mousedown", (e) =>
                e.button === 1
                  ? Msg.ShowSide({ id: item.id, main: true })
                  : undefined,
              )
              .children(item.title),
          ),
        ),
      h.div.class("side-feed scroll").children(
        h.div.class("side-stream").children(
          !rows.length &&
            h.div
              .class("side-welcome")
              .children(
                Icon(h, "MessageSquare", 22),
                h.h3("Ask a side question"),
                h.p(
                  "This conversation shares the folder and previous replies with “" +
                    parent.title +
                    "”. New messages stay here until you share them.",
                ),
              ),
          rows.map((row, i) =>
            row.tool
              ? activityGroup(h, m, chat, log, i + start, true)
              : log.hidden.has(i + start)
                ? false
                : row.interrupted
                  ? incomplete(h, row.text, i, "")
                  : row.kind === "request" ||
                      row.kind === "steer" ||
                      row.kind === "result" ||
                      row.kind === "error"
                    ? h.article
                        .key(String(i))
                        .class("side-row", "side-" + row.kind)
                        .children(
                          h.small(
                            {
                              request: "You",
                              steer: "You · Sent during turn",
                              error: "Error",
                              result: providerName(chat.provider),
                            }[row.kind],
                          ),
                          row.kind === "result"
                            ? rendered(h, m, row.text, {
                                scope: "side-" + chat.id + "-" + i,
                                workspace: chat,
                                root: chat.missing ? undefined : chat.cwd,
                              })
                            : h.div(row.text),
                          row.handoff && handoffReceipt(h, row.handoff),
                          row.session && sessionReceipt(h, row.session),
                          row.attachments?.map((file) => h.small(file.name)),
                        )
                    : row.kind === "log" &&
                      h.small.class("muted").children(row.text),
          ),
          preview
            ? liveReply(h, m, preview)
            : pending &&
                h.p
                  .class("line")
                  .attr("role", "status")
                  .children(
                    Icon(h, "LoaderCircle", 14),
                    log.thinking ? "Thinking…" : "Working…",
                  ),
          chat.status === "cancelled" && h.p("Stopped"),
          chat.missing &&
            h.p(
              "Open in the main view to check the folder or move the parent thread.",
            ),
        ),
        scrollToEnd(h, "side/" + chat.id),
      ),
      h.div.class("side-compose").children(
        approvalCards(h, m, chat),
        questionPanel(h, m, chat),
        h.div.class("apart").children(
          add(h, chat),
          Button(h, {
            label: "Delete side chat",
            variant: "icon",
            icon: "Trash2",
            disabled: m.busy || pending,
            onClick: set("modal", "Delete side chat"),
          }),
        ),
        h.textarea
          .attrs({
            "aria-label": "Side message",
            placeholder: "Ask a question…",
            rows: "3",
          })
          .value(text)
          .onMount(focus({}))
          .on("input", (e) => Msg.SideText({ id: chat.id, text: e.value }))
          .on(
            "keydown",
            (e) =>
              e.key === "Enter" && !e.shift && !e.composing && !disabled
                ? submit
                : undefined,
            { preventDefault: true },
          ),
        h.div.class("apart").children(
          h.small
            .class("truncate")
            .children(
              providerName(chat.provider) +
                " · " +
                (chat.model || "Default model"),
            ),
          pending
            ? Button(h, {
                label:
                  m.stopping[chat.id] !== undefined
                    ? "Stopping…"
                    : "Stop side chat",
                disabled: !m.online || m.stopping[chat.id] !== undefined,
                icon: "Square",
                onClick: send(
                  Action.cases.Stop.make({
                    id: chat.id,
                    turn: chat.entries.findLastIndex(
                      (e) => e.kind === "request",
                    ),
                  }),
                ),
              })
            : Button(h, {
                label: "Send side message",
                variant: "primary",
                icon: "ArrowUp",
                disabled,
                onClick: submit,
              }),
        ),
      ),
    );
}
