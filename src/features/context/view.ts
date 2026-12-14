import { Component, Mount } from "@effect/ui";
import { Effect } from "effect";
import { parsePull } from "../../../shared/linkedPulls.ts";
import { togglePull } from "../pulls/linked.ts";
import { openPull } from "../pulls/view.ts";
import {
  referenceText,
  chipLabel,
  references,
  threadIds,
  type Reference,
} from "../../../shared/context.ts";
import { Msg, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";
import { owner } from "../attachments/update.ts";
import { commands } from "./commands.ts";
import { choices } from "./choices.ts";

const reveal = Mount.make("RevealCommand", {}, (node: HTMLElement) =>
  Effect.sync(() => {
    node.scrollIntoView({ block: "nearest", inline: "nearest" });

    return Component.noop;
  }),
);

const icons = {
  command: "Terminal",
  skill: "Workflow",
  file: "FileCode2",
  review: "MessageSquare",
  project: "Folder",
  model: "Terminal",
  thread: "MessageSquare",
  pull: "GitPullRequest",
} as const;

export function titles(m: Model, text: string) {
  return Object.fromEntries(
    threadIds(text).map((id) => [
      id,
      m.data.runs.find((r) => r.id === id)?.title ?? id,
    ]),
  );
}

export function accessNote(h: H, m: Model, text: string) {
  const names = Object.values(titles(m, text));

  return (
    names.length > 0 &&
    h.div
      .class("context-note")
      .children(
        h.strong("Agent can read messages in "),
        names.join(", "),
        ". Only requests, replies and answers are shared for this turn.",
      )
  );
}

export function menu(h: H, m: Model, queue = false) {
  const { trigger, index, result, error } = m.context;

  if (
    !trigger ||
    trigger.owner !== owner(m, queue) ||
    !(queue ? m.queueText : m.draft).startsWith(trigger.raw, trigger.from) ||
    m.modal !== (queue ? "Edit queued message" : "")
  )
    return false;
  const actions = /^[$/]/.test(trigger.raw);

  const rows = actions
    ? commands(m, trigger, queue)
    : choices(m).map(({ ref, label, detail }) => ({
        value: referenceText(ref),
        label,
        detail,
        kind: ref.kind,
        open: false,
      }));

  if (actions && !rows.length && result && trigger.raw.startsWith("/"))
    return false;
  const active = index % Math.max(1, rows.length);

  const start = actions
    ? 0
    : Math.max(0, Math.min(active - 3, rows.length - 7));

  return h.div
    .class("context-menu")
    .attrs({
      role: "listbox",
      "aria-label": actions ? "Commands and skills" : "Context suggestions",
      "data-count": String(rows.length),
      "data-active": String(active),
      "data-from": String(trigger.from),
      "data-raw": trigger.raw,
    })
    .children(
      rows
        .slice(start, actions ? rows.length : start + 7)
        .map(({ value, label, detail, kind, open }, i) =>
          (actions && active === i
            ? h.button.key("active" + kind + value).onMount(reveal({}))
            : h.button.key(kind + value)
          )
            .attrs({
              type: "button",
              role: "option",
              "aria-selected": String(active === start + i),
              "data-insert-context": value,
              "data-open-command": open ? "true" : undefined,
              tabindex: "-1",
              title: detail,
            })
            .children(
              Icon(h, icons[kind], 14),
              h.span.class("truncate").children(label),
              h.small.class("truncate").children(detail),
              h.small(kind),
            ),
        ),
      (!rows.length || !result) &&
        h.small
          .class("context-status")
          .children(
            error ||
              (result
                ? actions
                  ? "No matching skills"
                  : "No matches"
                : actions
                  ? "Loading skills…"
                  : "Loading…"),
          ),
    );
}

function chip(h: H, m: Model, ref: Reference) {
  const title =
    ref.kind === "thread"
      ? m.data.runs.find((r) => r.id === ref.value)?.title
      : undefined;

  return h.button
    .class("context-chip")
    .attrs({ title: ref.value, type: "button" })
    .on("click", Msg.InspectContext({ ref }))
    .children(chipLabel(ref, title));
}

export function requestContent(h: H, m: Model, text: string) {
  let pos = 0;

  const parts = references(text).flatMap(({ ref, from, to }) => {
    const prefix = text.slice(pos, from);
    pos = to;

    return [prefix, chip(h, m, ref)];
  });

  return [...parts, text.slice(pos)];
}

export function previewContext(h: H, m: Model) {
  const { inspected: ref, result, error, returnModal } = m.context;

  if (!ref) return false;
  const pull = ref.kind === "pull" ? parsePull(ref.value) : undefined;

  const run =
    ref.kind === "thread"
      ? m.data.runs.find((r) => r.id === ref.value)
      : undefined;

  return h.div.class("context-preview").children(
    h.strong
      .class("line")
      .children(
        Icon(h, icons[ref.kind]),
        ref.kind === "review" ? "Review comment" : (run?.title ?? ref.value),
      ),
    ref.kind === "review" && h.pre(ref.value),
    ref.kind === "file" &&
      h.pre(error || (result ? result.text || "Empty file" : "Loading…")),
    ref.kind === "thread" && !run && h.p("Thread unavailable."),
    run &&
      run.entries
        .slice(run.sideChat?.start ?? 0)
        .filter((e) =>
          ["result", "request", "steer", "answer"].includes(e.kind),
        )
        .slice(-4)
        .map((e) => h.div(h.small(e.kind), h.pre(e.text.slice(0, 1500)))),
    ref.kind === "model" &&
      h.p("This mention leaves the selected model unchanged."),
    ref.kind === "project" && h.p("The agent receives this project path."),
    ref.kind === "pull" &&
      h.a
        .attrs({
          href: ref.value,
          target: "_blank",
          rel: "noopener noreferrer",
        })
        .children("Open on GitHub ↗"),
    h.div.class("actions").children(
      Button(h, { label: "Done", onClick: Msg.Close() }),
      pull && !returnModal && togglePull(h, m, pull),
      ref.kind === "pull" &&
        !returnModal &&
        Button(h, {
          label: "Review in Factory Code",
          variant: "primary",
          disabled: m.pulls.loading,
          onClick: openPull(
            ref.value.split("/").slice(3, 5).join("/"),
            Number(ref.value.split("/").at(-1)),
          ),
        }),
      run &&
        !returnModal &&
        Button(h, {
          label: "Open thread",
          variant: "primary",
          onClick: Msg.Select({ id: run.id }),
        }),
    ),
  );
}
