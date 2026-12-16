import { goalNotice } from "./goals.ts";
import { queuedAction } from "./steering.ts";
import { effortLabel } from "../../../shared/models.ts";
import { menu, accessNote, titles } from "../context/view.ts";
import { accessFields, promptSummary } from "../../../shared/context.ts";
import { promptEditor } from "../composer/mount.ts";
import { uploading, owner } from "../attachments/update.ts";
import { picker, shelf, uploadAttributes } from "../attachments/view.ts";
import {
  Action,
  QueueChange,
  providerName,
  type Run,
} from "../../../shared/contracts.ts";
import { Msg, selected, send, set, type Model } from "../../app/model.ts";
import { focus, type H } from "../../app/ui.ts";
import { pickerInput, reveal } from "../../app/picker.ts";
import { Actions, Button, Icon } from "../../components/controls.ts";

const changes = QueueChange.cases;

export function queuePanel(h: H, m: Model, r: Run) {
  const q = r.queue;

  if (!q?.items.length) return false;

  const disabled =
    m.busy ||
    !m.online ||
    r.archived ||
    !!m.queuePending[r.id] ||
    !!m.steeringPending[r.id] ||
    !!m.data.steering?.[r.id]?.busy;

  const change = (change: typeof QueueChange.Type) =>
    send(Action.cases.Queue.make({ id: r.id, revision: q.revision, change }));

  const items = h.div
    .class("queued-items scroll")
    .attr("hidden", m.queueCollapsed ? "" : undefined);

  return h.section
    .class("turn-queue")
    .attr("aria-label", "Queued messages")
    .children(
      h.div.class("apart").children(
        h.button
          .class("queue-toggle line")
          .attrs({
            type: "button",
            "aria-label": m.queueCollapsed
              ? "Expand queued messages"
              : "Collapse queued messages",
            "aria-expanded": String(!m.queueCollapsed),
            "aria-description":
              q.items.length + " queued" + (q.paused ? ", paused" : ""),
          })
          .on("click", Msg.Toggle({ key: "queueCollapsed" }))
          .children(
            Icon(h, m.queueCollapsed ? "ChevronRight" : "ChevronDown", 14),
            h.strong(q.items.length + " queued"),
            q.paused && h.small("Paused"),
          ),
        Button(h, {
          label: q.paused ? "Resume queue" : "Pause queue",
          variant: "plain",
          icon: q.paused ? "Play" : "Pause",
          onClick: change(
            q.paused ? changes.Resume.make({}) : changes.Pause.make({}),
          ),
          disabled,
        }),
      ),
      items.children(
        q.items.map(
          (
            {
              id: item,
              prompt,
              provider,
              model,
              effort,
              speed,
              attachments,
              resumeToken,
            },
            index,
          ) => {
            const number = index + 1;
            const action = queuedAction(m, r, q.items[index]);

            const next =
              action &&
              Action.guards.Queue(action) &&
              QueueChange.guards.Move(action.change);

            return h.div
              .key(item)
              .class("queued-turn line")
              .children(
                h.small(String(number)),
                resumeToken
                  ? h.span
                      .class("queue-prompt truncate")
                      .children(
                        resumeToken === r.goal?.token
                          ? "Resume goal"
                          : "Resume skipped · goal changed",
                      )
                  : h.button
                      .class("queue-prompt truncate")
                      .attrs({
                        title: prompt,
                        "aria-label": "Edit queued message " + number,
                      })
                      .disabled(disabled)
                      .on("click", Msg.EditQueued({ item }))
                      .children(promptSummary(prompt)),
                !!attachments?.length &&
                  h.small
                    .class("line")
                    .children(
                      Icon(h, "Paperclip", 12),
                      String(attachments.length),
                    ),
                h.small
                  .class("truncate")
                  .children(
                    providerName(provider) +
                      (model ? " · " + model : "") +
                      (speed === "priority" ? " · Fast" : "") +
                      (effort ? " · " + effortLabel(effort) : ""),
                  ),
                action &&
                  Button(h, {
                    label: next
                      ? "Move queued message " + number + " to front"
                      : "Send queued message " + number + " now",
                    icon: next ? "ListOrdered" : "ArrowUpRight",
                    variant: "icon",
                    disabled: disabled || !!r.missing,
                    onClick: send(action),
                  }),
                Button(h, {
                  label: "Move message " + number + " up",
                  variant: "icon",
                  icon: "ArrowUp",
                  disabled: disabled || !index,
                  onClick: change(
                    changes.Move.make({ item, position: index - 1 }),
                  ),
                }),
                Button(h, {
                  label: "Move message " + number + " down",
                  variant: "icon",
                  icon: "ArrowDown",
                  disabled: disabled || number === q.items.length,
                  onClick: change(
                    changes.Move.make({ item, position: index + 1 }),
                  ),
                }),
                Button(h, {
                  label: "Remove queued message " + number,
                  variant: "icon",
                  icon: "X",
                  disabled,
                  onClick: change(changes.Remove.make({ item })),
                }),
              );
          },
        ),
      ),
    );
}

export function editQueued(h: H, m: Model) {
  const queue = selected(m)?.queue;
  const remote = !!selected(m)?.remote;
  const saving = !!m.queuePending[m.thread];
  const stale = !saving && queue?.revision !== m.queueRevision;

  return h.div.attrs(uploadAttributes(m, !stale, true)).children(
    h.p(
      stale
        ? "The queue changed while you were editing. Add your edits and files to your draft to keep them. The queue will stay as it is."
        : queue?.paused
          ? "The queue is paused. Saving keeps it paused."
          : "The queue continues while you edit. Pause it first if you need more time.",
    ),
    shelf(h, m.queueAttachments, m, true),
    goalNotice(
      h,
      m,
      m.queueText,
      queue?.items.find((i) => i.id === m.queueItem)?.provider,
    ),
    accessNote(h, m, m.queueText),
    h.div
      .class("context-host queue-context")
      .attr("data-context-owner", owner(m, true))
      .attr("data-context-remote", remote ? "true" : undefined)
      .children(
        m.richText
          ? promptEditor(h, {
              id: "queue/" + m.queueItem,
              text: m.queueText,
              titles: titles(m, m.queueText),
              hint: "Edit a follow-up…",
              locked: saving || m.busy,
              queue: true,
              queueing: false,
              recalling: false,
            })
          : h.textarea
              .class("queue-input input tw:w-full tw:p-[10px]")
              .attrs({ "aria-label": "Queued message", rows: "6" })
              .onMount(focus({}))
              .disabled(saving)
              .value(m.queueText)
              .on("input", (e) => set("queueText", e.value)),
        menu(h, m, true),
      ),
    Actions(h).children(
      !stale && picker(h, m),
      Button(h, { label: "Cancel", onClick: Msg.Close() }),
      stale
        ? Button(h, {
            label: "Add edits to draft",
            variant: "primary",
            disabled:
              m.busy ||
              uploading(m, true) ||
              (!m.queueText.trim() && !m.queueAttachments.length),
            onClick: Msg.RecoverQueued(),
          })
        : Button(h, {
            label: "Save message",
            variant: "primary",
            disabled:
              saving ||
              m.busy ||
              !m.online ||
              uploading(m, true) ||
              (!m.queueText.trim() && !m.queueAttachments.length),
            onClick: send(
              Action.cases.Queue.make({
                id: m.thread,
                revision: m.queueRevision,
                change: changes.Edit.make({
                  item: m.queueItem,
                  prompt: m.queueText,
                  ...accessFields(m.queueText),
                  attachments: m.queueAttachments,
                }),
              }),
            ),
          }),
    ),
  );
}

export function stashPanel(h: H, m: Model) {
  const query = m.query.trim().toLowerCase();

  const prompts = m.stash.filter((item) =>
    [item.text, ...(item.attachments ?? []).map((f) => f.name)]
      .join(" ")
      .toLowerCase()
      .includes(query),
  );

  const active = Math.min(Math.max(0, m.pickerIndex), prompts.length - 1);

  return h.div(
    h.p(
      "Restoring adds to your draft and keeps the saved copy. Unsent files expire after 24 hours.",
    ),
    (m.draft.trim() || !!m.attachments.length) &&
      Button(h, {
        label: "Stash current draft",
        variant: "primary",
        icon: "Bookmark",
        disabled: m.busy || uploading(m),
        onClick: Msg.StashPrompt(),
      }),
    !!m.stash.length &&
      h.div.class("stash-search").children(
        Icon(h, "Search", 16),
        pickerInput(h, m, {
          id: "stash",
          label: "Search saved prompts",
          placeholder: "Search prompts and files…",
          active,
          count: prompts.length,
          select: (index) => Msg.RestorePrompt({ id: prompts[index].id }),
        }).class("stash-query"),
        h.small
          .attr("role", "status")
          .children(
            query
              ? prompts.length + " of " + m.stash.length
              : m.stash.length + " / 100",
          ),
      ),
    !prompts.length &&
      h.p
        .class("muted")
        .children(
          m.stash.length
            ? "No matching prompts."
            : "Use " +
                (m.mac ? "⌘ S" : "Ctrl + S") +
                " in the message field to stash a draft.",
        ),
    h.div
      .class("stash-results scroll")
      .attr("id", "stash-results")
      .children(
        prompts.map(({ id, text, time, attachments }, index) => {
          const current = index === active;
          const copyKey = "stash-" + id;
          const copied = m.copiedText === copyKey;

          const row = h.div
            .key(id)
            .class("saved-prompt line", current && "selected")
            .children(
              h.button
                .class("queue-prompt")
                .attrs({ id: "stash-" + index, type: "button", title: text })
                .attr("aria-current", current ? "true" : undefined)
                .on("click", Msg.RestorePrompt({ id }))
                .children(
                  h.small(new Date(time).toLocaleString()),
                  h.span(promptSummary(text)),
                  !!attachments?.length &&
                    h.small(attachments.map((f) => f.name).join(", ")),
                ),
              !!text &&
                Button(h, {
                  label: copied ? "Copied" : "Copy saved prompt " + (index + 1),
                  variant: "icon",
                  icon: copied ? "Check" : "Copy",
                  onClick: Msg.CopyText({ key: copyKey, text }),
                }),
              Button(h, {
                label: "Delete saved prompt " + (index + 1),
                variant: "icon",
                icon: "Trash2",
                disabled: m.busy,
                onClick: Msg.DeleteStash({ id }),
              }),
            );

          return current ? row.onMount(reveal({})) : row;
        }),
      ),
    !!prompts.length &&
      h.small
        .class("stash-help")
        .children(
          h.kbd("↑ ↓"),
          " Navigate ",
          h.kbd("Enter"),
          " Restore ",
          h.kbd("Esc"),
          " Close",
        ),
  );
}
