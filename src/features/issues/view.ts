import { Mount } from "@effect/ui";
import { Effect, Queue, Schema as S, Stream } from "effect";
import { Action, type Run } from "../../../shared/contracts.ts";
import {
  IssueSnapshot,
  issueLabel,
  type LinkedIssue,
} from "../../../shared/issues.ts";
import { localThread } from "../../../shared/linkedPulls.ts";
import { Msg, send, set, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";
import { markdown } from "../markdown/view.ts";
import { issueKey } from "../../components/IssueKey.ts";
import "./issues.css";

const load = Mount.makeStream(
  "IssueSnapshot",
  {
    args: {
      id: S.String,
      url: S.String,
      revision: S.Number,
      attempt: S.Number,
      refresh: S.Boolean,
    },
  },
  (_node: HTMLElement, args) =>
    Stream.callback<Msg>(
      Effect.fnUntraced(function* (queue) {
        const c = yield* Effect.acquireRelease(
          Effect.sync(() => new AbortController()),
          (c) => Effect.sync(() => c.abort()),
        );

        const { id, url, revision, attempt, refresh } = args;
        const result = { id, url, revision, attempt };

        async function read(refresh: boolean) {
          const response = await fetch("/api/issue", {
            method: "POST",
            signal: c.signal,
            headers: {
              "X-Factory-Code": "1",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ id, url, refresh }),
          });

          const data: unknown = await response.json();

          if (!response.ok) throw Error(S.decodeUnknownSync(S.String)(data));

          return S.decodeUnknownSync(S.NullOr(IssueSnapshot))(data);
        }

        void read(refresh)
          .then((snapshot) =>
            Queue.offerUnsafe(
              queue,
              Msg.IssueLoaded({ result: { ...result, snapshot, error: "" } }),
            ),
          )
          .catch(async (e) => {
            if (c.signal.aborted) return;

            const snapshot = refresh
              ? await read(false).catch(() => null)
              : null;

            if (!c.signal.aborted)
              Queue.offerUnsafe(
                queue,
                Msg.IssueLoaded({
                  result: {
                    ...result,
                    snapshot,
                    error:
                      e instanceof Error
                        ? e.message
                        : "Could not load this issue.",
                  },
                }),
              );
          });
      }),
    ),
);

export function issueChange(
  id: string,
  url: string,
  operation: "link" | "primary" | "unlink",
) {
  return send(Action.cases.ChangeIssue.make({ id, url, operation }));
}

export function issueButton(h: H, run: Run, open: boolean) {
  const items = run.issueLinks?.items;
  const primary = items?.[0];

  if (!primary || !items) return false;

  return h.a
    .class("issue-chip")
    .attrs({
      href: primary.url,
      target: "_blank",
      rel: "noopener noreferrer",
      "aria-label": "Issue details · " + issueLabel(primary),
      "aria-expanded": String(open),
      title: [
        primary.tracker,
        issueLabel(primary),
        primary.title,
        primary.status,
      ]
        .filter(Boolean)
        .join(" · "),
    })
    .on(
      "click",
      (e) => {
        if (e.ctrl || e.meta || e.shift) return;

        return Msg.ShowIssue({ url: open ? "" : primary.url });
      },
      { preventDefault: true },
    )
    .children(
      issueKey(h, primary, items.length - 1),
      Icon(h, "ChevronDown", 13),
    );
}

function body(h: H, m: Model, run: Run, item: LinkedIssue) {
  const { attempt, result, comments } = m.issue;
  const revision = item.captured ?? 0;
  const url = item.url;
  const id = run.id;

  const same =
    result?.url === url && result.id === id && result.revision === revision;

  const ready = same && result.attempt === attempt;
  const snapshot = same ? result.snapshot : null;
  const canRefresh = item.tracker === "GitHub" && localThread(run);
  const firstOpen = !same && !item.captured && m.issue.url === url;

  const refresh =
    canRefresh && (firstOpen || (same && attempt > result.attempt));

  const details = snapshot?.comments ?? [];
  const scope = "issue-" + url + "-" + revision;

  return h.div.class("issue-details").children(
    h.span
      .key(JSON.stringify([id, url, revision, attempt]))
      .onMount(load({ id, url, revision, attempt, refresh })),
    h.h3(item.title || issueLabel(item)),
    h.div
      .class("issue-meta")
      .children(
        item.status && h.span.class("issue-state").children(item.status),
        snapshot?.assignee &&
          h.span
            .class("line")
            .children(Icon(h, "UserRound", 13), snapshot.assignee),
        snapshot?.priority &&
          h.span.children("Priority · " + snapshot.priority),
      ),
    h.div.class("issue-tabs").children(
      Button(h, {
        label: "Description",
        variant: "plain",
        selected: !comments,
        onClick: Msg.IssueView({ mode: "description" }),
      }),
      Button(h, {
        label: "Comments (" + details.length + ")",
        variant: "plain",
        selected: comments,
        onClick: Msg.IssueView({ mode: "comments" }),
      }),
    ),
    !ready &&
      h.small
        .attr("role", "status")
        .children(refresh ? "Refreshing…" : "Loading…"),
    ready &&
      result.error &&
      h.p.class("error").attr("role", "alert").children(result.error),
    comments
      ? details.length
        ? details.map((d, i) =>
            h.div
              .class("issue-comment")
              .key(String(i))
              .children(
                h.strong(d.author),
                markdown(h, m, d.body, {
                  scope: scope + "-comment-" + i,
                  streaming: true,
                }),
              ),
          )
        : ready && h.p.class("muted").children("No comments in this snapshot.")
      : snapshot?.description
        ? markdown(h, m, snapshot.description, { scope, streaming: true })
        : ready &&
          h.p
            .class("muted")
            .children(
              snapshot
                ? "No description in this snapshot."
                : canRefresh
                  ? "Load details with the GitHub CLI or ask your agent to read the issue."
                  : "Linked to this thread. Ask the agent to read the ticket through your tracker MCP to save its details here.",
            ),
    h.div.class("issue-source").children(
      !!item.captured &&
        h.small.children(
          (item.via === "GitHub" ? "GitHub" : "Agent") +
            " snapshot · " +
            new Date(item.captured).toLocaleString(),
        ),
      localThread(run) &&
        h.div.class("line").children(
          canRefresh &&
            Button(h, {
              label: item.captured ? "Refresh GitHub" : "Load from GitHub",
              variant: "plain",
              icon: "RefreshCw",
              disabled: !ready || !m.online,
              onClick: Msg.IssueView({ mode: "refresh" }),
            }),
          ["factory", "claude-code", "codex"].includes(run.provider) &&
            Button(h, {
              label: "Draft refresh request",
              variant: "plain",
              icon: "MessageSquare",
              onClick: Msg.IssueView({ mode: "draft" }),
            }),
        ),
    ),
  );
}

export function issuePanel(
  h: H,
  m: Model,
  run: Run,
  item: LinkedIssue,
  docked: boolean,
) {
  const items = run.issueLinks?.items ?? [];
  const primary = items[0];
  const editable = localThread(run);

  return h.aside
    .key("issues-" + run.id)
    .class("issue-panel", docked && "docked")
    .attr("aria-label", "Issue details")
    .children(
      h.div.class("issue-head").children(
        issueKey(h, item),
        h.span.class("truncate").children(item.tracker),
        h.div.class("right").children(
          Button(h, {
            label: m.copiedText === item.url ? "Copied" : "Copy issue URL",
            variant: "icon",
            icon: m.copiedText === item.url ? "Check" : "Copy",
            onClick: Msg.CopyText({ key: item.url, text: item.url }),
          }),
          !m.compact &&
            Button(h, {
              label: m.issue.pinned ? "Unpin issue panel" : "Pin issue panel",
              variant: "icon",
              icon: "Pin",
              selected: m.issue.pinned,
              onClick: Msg.IssueView({ mode: "pin" }),
            }),
          Button(h, {
            label: "Close issue details",
            variant: "icon",
            icon: "X",
            onClick: Msg.ShowIssue({ url: "" }),
          }),
        ),
      ),
      h.div
        .key(item.url)
        .class("issue-scroll scroll")
        .children(
          h.div.class("issue-sub").children(
            h.span
              .class("truncate")
              .attr("title", item.scope)
              .children(item.scope),
            h.a
              .class("github-link")
              .attrs({
                href: item.url,
                target: "_blank",
                rel: "noopener noreferrer",
              })
              .children("Open in " + item.tracker, Icon(h, "ArrowUpRight", 13)),
          ),
          body(h, m, run, item),
          items.length > 1 &&
            h.div.class("issue-related").children(
              h.strong("Linked issues"),
              items.map((i) =>
                h.button
                  .key(i.url)
                  .class("issue-row")
                  .attrs({
                    "aria-pressed": String(i === item),
                    title: issueLabel(i) + " · " + (i.title || i.scope),
                  })
                  .on("click", Msg.ShowIssue({ url: i.url }))
                  .children(
                    issueKey(h, i),
                    h.span.class("truncate").children(i.title || i.scope),
                    i === primary && h.small("Primary"),
                  ),
              ),
            ),
        ),
      editable &&
        h.div.class("issue-foot").children(
          Button(h, {
            label: "Linked items",
            variant: "plain",
            icon: "Link2",
            onClick: set("modal", "Linked items"),
          }),
          item !== primary &&
            Button(h, {
              label: "Make primary",
              variant: "plain",
              onClick: issueChange(run.id, item.url, "primary"),
              disabled: m.busy || !m.online,
            }),
          Button(h, {
            label: "Unlink",
            variant: "plain",
            onClick: issueChange(run.id, item.url, "unlink"),
            disabled: m.busy || !m.online,
          }),
        ),
    );
}
