import { restoreDraftFocus } from "../../app/picker.ts";
import { Component, Mount } from "@effect/ui";
import { Effect, Schema as S } from "effect";
import { Action, type Run } from "../../../shared/contracts.ts";
import { GitRequest } from "../../../shared/git.ts";
import { Button, Icon, Switch, inputStyle } from "../../components/controls.ts";
import { Msg, set, send, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import {
  FollowBehavior,
  Visibility,
  Announcements,
  closedFind,
  type Call,
  type timeline,
} from "./state.ts";

type Timeline = ReturnType<typeof timeline>;

export function activitySettings(h: H, m: Model) {
  const settings = m.activity;

  const change = (patch: Partial<typeof settings>) =>
    Msg.ActivitySettings({ settings: { ...settings, ...patch } });

  return h.div.class("activity-settings").children(
    h.label.class("apart").children(
      h.strong("Follow-up behavior"),
      h.select
        .class(inputStyle)
        .attr("aria-label", "Follow-up behavior")
        .value(settings.follow ?? "Queue")
        .on("change", (e) =>
          change({ follow: S.decodeUnknownSync(FollowBehavior)(e.value) }),
        )
        .children(
          FollowBehavior.literals.map((value) =>
            h.option.attr("value", value).children(value),
          ),
        ),
    ),
    h.p(
      "Queue waits for a new turn. Steer sends compatible messages to an active agent. Enable streaming Codex or steering for Claude under Providers → Models. Use " +
        (m.mac ? "⌘" : "Ctrl") +
        " + Enter for the other action.",
    ),

    h.div.class("apart").children(
      h.strong("Show skills in slash menu"),
      Switch(h, {
        label: "Show skills in slash menu",
        checked: settings.slashSkills !== false,
        disabled: false,
        onToggle: () => change({ slashSkills: settings.slashSkills === false }),
      }),
    ),
    h.p("Type / for commands or $ to browse the selected provider’s skills."),
    h.label.class("apart").children(
      h.strong("Tool calls in chat"),
      h.select
        .class(inputStyle)
        .attr("aria-label", "Tool calls in chat")
        .value(settings.tools)
        .on("change", (e) =>
          change({ tools: S.decodeUnknownSync(Visibility)(e.value) }),
        )
        .children(
          ["Show all", "Hide successful", "Hide all", "Zen"].map((s) =>
            h.option.attr("value", s).children(s),
          ),
        ),
    ),
    h.p(
      "Zen also hides progress messages. Find in thread temporarily reveals hidden activity. Approvals and errors remain visible.",
    ),
    h.label.class("apart").children(
      h.strong("Screen reader announcements"),
      h.select
        .class(inputStyle)
        .attr("aria-label", "Screen reader announcements")
        .value(settings.speech)
        .on("change", (e) =>
          change({ speech: S.decodeUnknownSync(Announcements)(e.value) }),
        )
        .children(
          ["Status only", "Status and messages", "Everything"].map((s) =>
            h.option.attr("value", s).children(s),
          ),
        ),
    ),
    h.p(
      "Hear turn status, intermediate messages or each new tool as it starts. Final replies stay available to read at your own pace.",
    ),
    h.div.class("apart").children(
      h.strong("Screen reader window title"),
      Switch(h, {
        label: "Screen reader window title",
        checked: settings.title,
        disabled: false,
        onToggle: () => change({ title: !settings.title }),
      }),
    ),
    h.p(
      "Include the thread, project and current status in your window title. These details may appear in shared screens and time trackers.",
    ),
  );
}

const icons = {
  command: "Terminal",
  search: "Search",
  tool: "Box",
  edit: "FileDiff",
} as const;

const phases = {
  completed: "Succeeded",
  failed: "Failed",
  running: "Running",
  declined: "Declined",
  interrupted: "Interrupted",
};

function label(call: Call) {
  if (call.kind === "command" && call.input)
    return call.input.split("\n")[0].slice(0, 120);

  if (call.kind === "edit" && call.files.length)
    return (
      "Edit · " +
      call.files[0] +
      (call.files.length > 1 ? " +" + (call.files.length - 1) : "")
    );

  return call.name;
}

export function highlight(h: H, text: string, query: string) {
  const at = query ? text.toLowerCase().indexOf(query) : -1;

  if (at < 0) return text;

  return [
    text.slice(0, at),
    h.span.class("activity-term").children(text.slice(at, at + query.length)),
    text.slice(at + query.length),
  ];
}

const decodeRecord = S.decodeUnknownSync(
  S.fromJsonString(
    S.Struct({
      events: S.Array(S.Json),
      before: S.optionalKey(S.String),
      after: S.optionalKey(S.String),
      patch: S.optionalKey(S.String),
    }),
  ),
);

const inspectRecord = Mount.make(
  "ToolRecord",
  { args: { id: S.String, tool: S.String } },
  (node: HTMLElement, args) =>
    Effect.gen(function* () {
      const controller = yield* Effect.acquireRelease(
        Effect.sync(() => new AbortController()),
        (c) => Effect.sync(() => c.abort()),
      );

      const { signal } = controller;
      let requested = false;
      node.addEventListener(
        "toggle",
        () => {
          if (!node.hasAttribute("open")) return;
          const output = node.querySelector("pre")!;

          if (requested) return;
          requested = true;
          output.textContent = "Loading…";
          void fetch("/api/tool-record", {
            method: "POST",
            signal,
            headers: {
              "Content-Type": "application/json",
              "X-Factory-Code": "1",
            },
            body: JSON.stringify(args),
          })
            .then(async (response) => {
              const text = S.decodeUnknownSync(S.String)(await response.json());
              const { patch, ...record } = decodeRecord(text);
              output.textContent =
                JSON.stringify(record, null, 2) + (patch ? "\n\n" + patch : "");
            })
            .catch(() => {
              requested = false;
              output.textContent = "Tool record unavailable. Reopen to retry.";
            });
        },
        { signal },
      );

      return Component.noop;
    }),
);

// Measure the rendered lines so wrapping and pane resizing are accounted for.
const measureOutput = Mount.make("MeasureToolOutput", {}, (node: HTMLElement) =>
  Effect.gen(function* () {
    const output = node.parentElement;

    if (!output) return Component.noop;

    const observer = new ResizeObserver(() => {
      if (!node.clientHeight) return;

      const expanded = output.parentElement?.querySelector(
        ".tool-expand input:checked",
      );

      output.classList.toggle(
        "long-output",
        !!expanded || output.scrollHeight > output.clientHeight,
      );
    });

    observer.observe(node);
    observer.observe(output);
    yield* Effect.addFinalizer(() => Effect.sync(() => observer.disconnect()));

    return Component.noop;
  }),
);

function callView(
  h: H,
  m: Model,
  r: Run,
  call: Call,
  found: boolean,
  selected: boolean,
  side: boolean,
) {
  const phase = phases[call.status];
  const query = found ? m.activityFind.query.trim().toLowerCase() : "";
  const checkpoint = r.checkpoints?.find((c) => c.index === call.turn);
  const review = checkpoint?.before && checkpoint.after;
  const elapsed = Math.max(0, call.updated - call.started);

  function copy(part: "input" | "output", label: string) {
    const key =
      "tool/" + r.id + "/" + call.id + "/" + part + "/" + call.updated;

    const copied = m.copiedText === key;

    return Button(h, {
      label: copied ? "Copied" : label,
      icon: copied ? "Check" : "Copy",
      variant: "plain",
      onClick: Msg.CopyText({ key, text: call[part] }),
    });
  }

  return h.details
    .key(call.id)
    .class("activity-call", selected && "activity-hit")
    .attr("open", found ? "" : undefined)
    .children(
      h.summary.children(
        Icon(h, icons[call.kind], 14),
        h.span.class("truncate").children(label(call)),
        h.small.class("tool-state", call.status).children(phase),
      ),
      h.div.class("activity-detail").children(
        h.div
          .class("activity-meta")
          .children(
            h.small(call.kind === "command" ? "Command" : call.name),
            call.exit !== null && h.small("Exit code " + call.exit),
            call.status !== "running" &&
              elapsed > 0 &&
              h.small((elapsed / 1000).toFixed(1) + " s"),
            (call.input || call.output) &&
              h.div
                .class("tool-actions")
                .children(
                  !!call.input &&
                    copy(
                      "input",
                      call.kind === "command" ? "Copy command" : "Copy input",
                    ),
                  !!call.output &&
                    copy(
                      "output",
                      call.clipped ? "Copy retained output" : "Copy output",
                    ),
                  !!call.output &&
                    h.label
                      .class("tool-expand")
                      .children(
                        h.input.attrs({ type: "checkbox" }),
                        "Expand output",
                      ),
                ),
          ),
        !!call.input &&
          h.pre.class("tool-input").children(highlight(h, call.input, query)),
        !!call.output &&
          h.div
            .class(
              "tool-output scroll",
              call.status === "running" && !query && "live",
            )
            .attr("tabindex", "0")
            .children(
              h.pre
                .onMount(measureOutput({}))
                .children(highlight(h, call.output, query)),
            ),
        call.inspection &&
          !r.remote &&
          h.details
            .onMount(inspectRecord({ id: r.id, tool: call.id }))
            .children(
              h.summary(
                call.kind === "edit"
                  ? "Inspect edit snapshot"
                  : "Inspect tool payload",
              ),
              h.pre.class("tool-output scroll").attr("tabindex", "0"),
            ),
        call.clipped && h.small("Only the most recent output was retained."),
        !call.output &&
          !call.input &&
          !call.clipped &&
          !call.inspection &&
          h.small("No additional details recorded."),
        call.kind === "edit" &&
          !side &&
          !r.remote &&
          !r.cloud &&
          !r.folder &&
          !r.missing &&
          (review || !!r.diff) &&
          Button(h, {
            label: review
              ? call.files.length
                ? "Open file diff"
                : "Open turn diff"
              : "Open recorded diff",
            variant: "plain",
            icon: "FileDiff",
            disabled: m.busy || !m.online,
            onClick: review
              ? send(
                  Action.cases.Git.make({
                    id: r.id,
                    request: GitRequest.cases.InspectTurn.make({
                      index: call.turn,
                      tool: call.id,
                    }),
                  }),
                )
              : set("section", "Changes"),
          }),
      ),
    );
}

export function activityGroup(
  h: H,
  m: Model,
  r: Run,
  log: Timeline,
  index: number,
  side = false,
) {
  const calls = log.groups.get(index);

  if (!calls) return false;
  const working = calls.findLast((c) => c.status === "running");

  const failed = calls.filter(
    (c) => c.status !== "completed" && c.status !== "running",
  ).length;

  const last = working ?? calls[calls.length - 1];
  const found = calls.some((c) => log.searched.has(c.id));

  const summary =
    calls.length === 1 ? "1 tool call" : calls.length + " tool calls";

  return h.details
    .key("activity-" + index)
    .class("activity-group")
    .attr("open", found ? "" : undefined)
    .children(
      h.summary.children(
        Icon(h, working ? "LoaderCircle" : "Terminal", 14),
        h.strong(summary),
        failed > 0 &&
          h.small.class("tool-issue").children(failed + " unsuccessful"),
        h.span.class("truncate").children(label(last)),
      ),
      calls.map((c) =>
        callView(
          h,
          m,
          r,
          c,
          log.searched.has(c.id),
          log.index === c.index,
          side,
        ),
      ),
    );
}

const reveal = Mount.make("RevealActivity", {}, (node: HTMLElement) =>
  Effect.sync(() => {
    (
      node.querySelector(".activity-hit .activity-term") ??
      node.querySelector(".activity-hit") ??
      node.querySelector(".activity-term") ??
      node
    ).scrollIntoView({
      block: "center",
      inline: "nearest",
    });

    return Component.noop;
  }),
);

export function hit(h: H, log: Timeline, i: number) {
  return log.index === i ||
    log.groups.get(i)?.some((c) => c.index === log.index)
    ? h.div
        .key("found-" + log.index + "/" + log.query)
        .class("activity-match")
        .onMount(reveal({}))
    : undefined;
}

const focusQuery = Mount.make(
  "FocusThreadQuery",
  {},
  (input: HTMLInputElement) =>
    Effect.sync(() => {
      input.focus({ preventScroll: true });
      input.select();

      return Component.noop;
    }),
);

export function findActivity(h: H, m: Model, log: Timeline) {
  const find = m.activityFind;

  if (!find.open) return false;
  const total = log.matches.length;

  const step = (delta: number) =>
    Msg.ActivityFind({
      find: {
        ...find,
        index: (log.position + delta + total) % Math.max(1, total),
      },
    });

  const bar = h.div
    .class("activity-search line")
    .onMount(restoreDraftFocus({}));

  return bar.children(
    h.div.class("activity-query").children(
      h.input
        .key(find.refocus ? "refocus" : "query")
        .class(inputStyle)
        .attrs({
          "aria-label": "Find in thread",
          placeholder: "Find messages or tools…",
        })
        .value(find.query)
        .onMount(focusQuery({}))
        .on("input", (e) =>
          Msg.ActivityFind({ find: { ...find, index: 0, query: e.value } }),
        )
        .on("keydown", (e) =>
          !e.composing && e.key === "Enter"
            ? step(e.shift ? -1 : 1)
            : undefined,
        ),
      !!find.query &&
        Button(h, {
          label: "Clear thread search",
          icon: "X",
          variant: "icon",
          onClick: Msg.ActivityFind({
            find: { open: true, query: "", index: 0, refocus: !find.refocus },
          }),
        }),
    ),
    h.small
      .attr("role", "status")
      .children(
        total
          ? log.position + 1 + " of " + total
          : log.query
            ? "No matches"
            : "",
      ),
    Button(h, {
      label: "Previous match",
      shortcut: "Shift + Enter",
      icon: "ArrowUp",
      variant: "icon",
      disabled: !total,
      onClick: step(-1),
    }),
    Button(h, {
      label: "Next match",
      shortcut: "Enter",
      icon: "ArrowDown",
      variant: "icon",
      disabled: !total,
      onClick: step(1),
    }),
    Button(h, {
      label: "Close thread search",
      shortcut: "Esc",
      icon: "X",
      variant: "icon",
      onClick: Msg.ActivityFind({ find: closedFind }),
    }),
  );
}
