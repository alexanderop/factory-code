import { hasPull, localThread } from "../../../shared/linkedPulls.ts";
import { togglePull } from "./linked.ts";
import { Schema as S } from "effect";
import {
  PullAction,
  MergeMethod,
  Verdict,
  type PullDetails,
} from "../../../shared/pulls.ts";
import { Msg, set, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, inputStyle, Icon } from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import { Patch } from "../../components/Patch.ts";
import { patchSearch } from "../git/search.ts";
import { hideWhitespace } from "../threads/diff.ts";
import {
  reviewLink,
  rangeLabel,
  draftFor,
  carryOver,
  tab,
  type Draft,
} from "./state.ts";
import { verdict, canSubmit, revision, ready } from "./dialog.ts";

function link(h: H, label: string, href: string) {
  return h.a
    .class("github-link")
    .attrs({ href, target: "_blank", rel: "noopener noreferrer" })
    .children(label, Icon(h, "ArrowUpRight", 13));
}

function checks(h: H, p: PullDetails) {
  return h.div(
    !p.checks.length && h.p("No checks reported."),
    p.checks.map((c) =>
      h.div
        .class("apart pr-stat")
        .children(
          c.url ? link(h, c.name, c.url) : h.strong(c.name),
          h.span
            .class(
              "pr-badge",
              c.status === "success" && "open",
              c.status === "failure" && "closed",
            )
            .children(c.status),
        ),
    ),
  );
}

function review(h: H, m: Model, p: PullDetails, d: Draft, busy: boolean) {
  const save = (draft: Draft) => Msg.PullDraft({ draft });
  const disabled = busy || !ready(p, d);

  return h.div.class("pr-review").children(
    h.details.class("pr-card").children(
      h.summary("Review guide"),
      h.p(
        "Start with the largest unviewed changes. Verify assumptions in callers, then check error handling and tests.",
      ),
      h.ol(
        [...p.files]
          .filter((f) => f.viewed !== "VIEWED")
          .sort((a, b) => b.added + b.removed - a.added - a.removed)
          .slice(0, 10)
          .map((f) =>
            h.li(
              f.path +
                " · +" +
                f.added +
                " −" +
                f.removed +
                " · " +
                (/test|spec/i.test(f.path)
                  ? "Check edge cases"
                  : /schema|migration|contract/i.test(f.path)
                    ? "Check backwards compatibility"
                    : f.status === "removed"
                      ? "Find remaining references"
                      : "Check callers and failure paths"),
            ),
          ),
      ),
      h.p(
        p.files.some((f) => /test|spec/i.test(f.path))
          ? "Run the changed tests."
          : "No obvious test changes. Check regression coverage.",
      ),
      h.p(
        p.checks.filter((c) => c.status !== "success").length +
          " checks need attention · " +
          (p.threads ?? []).filter((t) => !t.isResolved).length +
          " unresolved conversations",
      ),
      Button(h, {
        label: "Review code",
        onClick: Msg.PullEdit({ patch: { tab: "Code" } }),
      }),
    ),
    h.h3("Your review"),
    h.small(
      "Only saved on this device until you publish. Add draft comments from line numbers in Code.",
    ),
    d.comments.map((note, i) =>
      h.article.class("pr-card").children(
        h.div.class("line").children(
          h.code
            .class("tw:mr-auto")
            .children(note.path + ":" + rangeLabel(note) + " · " + note.side),
          Button(h, {
            label: "Edit draft comment " + (i + 1),
            icon: "Pencil",
            variant: "icon",
            disabled,
            onClick: Msg.PullEdit({
              patch: { note, edit: i },
              modal: "Draft line comment",
            }),
          }),
          Button(h, {
            label: "Remove draft comment " + (i + 1),
            icon: "Trash2",
            variant: "icon",
            disabled,
            onClick: save({
              ...d,
              comments: d.comments.filter((_, index) => index !== i),
            }),
          }),
        ),
        h.p(note.body),
      ),
    ),
    h.textarea
      .class(inputStyle)
      .attrs({
        "aria-label": "Review summary",
        rows: "5",
        placeholder: "Summarize your review…",
      })
      .value(d.body)
      .disabled(disabled)
      .on("input", (e) => save({ ...d, body: e.value })),
    h.div.class("line pr-actions").children(
      Select(h, {
        key: "decision",
        props: {
          label: "Review decision",
          value: d.event,
          disabled,
          framed: true,
          options: Verdict.literals.map((value) => ({
            value,
            label: verdict(value),
          })),
        },
        onEmit: {
          Changed: ({ value }) =>
            save({ ...d, event: S.decodeUnknownSync(Verdict)(value) }),
        },
      }),
      Button(h, {
        label: "Discard review",
        variant: "plain",
        onClick: set("modal", "Discard review"),
        disabled: busy,
      }),
      Button(h, {
        label: "Submit review",
        variant: "primary",
        disabled: disabled || !canSubmit(d),
        onClick: set("modal", "Submit review"),
      }),
    ),
  );
}

function code(h: H, m: Model, p: PullDetails, d: Draft, busy: boolean) {
  const { repo } = m.pulls;
  const viewed = p.files.filter((f) => f.viewed === "VIEWED").length;

  const files = p.files.map((f) => {
    const patch = {
      file: f.path,
      added: f.added,
      removed: f.removed,
      body: f.patch
        ? f.patch.split("\n")
        : ["GitHub did not supply a text patch for this file."],
    };

    if (!m.diffs.hideSpace || !f.patch) return patch;

    return (
      hideWhitespace([patch])[0] ?? {
        file: f.path,
        body: ["Only whitespace changes."],
        added: 0,
        removed: 0,
      }
    );
  });

  const search = patchSearch(h, m, files);
  const selection = m.reviewSelection;

  const anchor =
    selection?.kind === "diff" &&
    selection.start &&
    selection.end &&
    ready(p, d) &&
    !busy
      ? {
          path: selection.path,
          line: selection.end,
          side: selection.removed ? ("LEFT" as const) : ("RIGHT" as const),
          body: "",
        }
      : null;

  const note =
    anchor && selection?.start && selection.start !== anchor.line
      ? { ...anchor, start: selection.start }
      : anchor;

  return h.div.class("pr-code").children(
    h.div.class("line").children(
      h.strong
        .class("tw:mr-auto")
        .children(viewed + " of " + p.files.length + " files viewed"),
      Button(h, {
        label: "Find in diff",
        icon: "Search",
        variant: "icon",
        onClick: Msg.FindDiff({ open: true }),
      }),
      Button(h, {
        label: m.diffs.split ? "Unified diff" : "Split diff",
        variant: "plain",
        onClick: Msg.SetDiffs({
          options: { ...m.diffs, split: !m.diffs.split },
        }),
      }),
    ),
    (search.panel || note) &&
      h.div.class("diff-tools").children(
        search.panel,
        note &&
          Button(h, {
            label: "Comment on selection",
            icon: "MessageSquare",
            onClick: Msg.PullEdit({
              patch: { edit: -1, note },
              modal: "Draft line comment",
            }),
          }),
      ),
    p.files.map((f, i) => {
      const marked = f.viewed === "VIEWED";
      const notes = d.comments.filter((n) => n.path === f.path);

      return h.div
        .key(f.path)
        .class("pr-file")
        .children(
          h.div.class("line").children(
            h.small
              .class("tw:mr-auto truncate")
              .children(f.status + (f.previous ? " from " + f.previous : "")),
            notes.length > 0 && h.small(notes.length + " draft"),
            f.viewed === "DISMISSED" && h.strong("Changed"),
            f.viewed !== "UNKNOWN" &&
              Button(h, {
                label: (marked ? "Mark unviewed " : "Mark viewed ") + f.path,
                className: "pr-mark",
                variant: "plain",
                icon: marked ? "Check" : "Square",
                disabled: busy || p.state !== "open",
                onClick: Msg.Pulls({
                  repo,
                  action: PullAction.cases.Viewed.make({
                    ...revision(p),
                    path: f.path,
                    viewed: !marked,
                  }),
                }),
              }),
          ),
          Patch(h, {
            key: [p.number, p.head, f.path, marked].join(":"),
            props: {
              file: f.path,
              split: m.diffs.split,
              review: !!f.patch && ready(p, d) && !busy,
              collapsed: marked || m.diffs.collapsed,
              lines: files[i].body,
              added: files[i].added,
              removed: files[i].removed,
              ...search.props(i),
            },
            onEmit: {
              Open: () => Msg.PullEdit({ patch: {} }),
              Comment: ({ line, side }) =>
                Msg.PullEdit({
                  patch: {
                    edit: -1,
                    note: { path: f.path, line, side, body: "" },
                  },
                  modal: "Draft line comment",
                }),
            },
          }),
          notes.map((n) =>
            h.div
              .class("pr-card")
              .children(
                h.small("Draft · " + n.side + " " + rangeLabel(n)),
                h.p(n.body),
              ),
          ),
        );
    }),
  );
}

export function detail(h: H, m: Model, p: PullDetails) {
  const s = m.pulls;
  const url = "https://github.com/" + s.repo + "/pull/" + p.number;
  const draft = draftFor(m.pullStorage, s.repo, p);

  const old =
    draft.head !== p.head || draft.base !== p.base || draft.target !== p.target;

  const busy = !!s.offline || s.changed || s.loading || !m.online;

  const custom = reviewLink(m.pullStorage.reviewURL ?? "", s.repo, p);

  const stack = s.items.filter(
    (other) =>
      other.number !== p.number &&
      ((other.branch === p.target && other.sourceRepo === s.repo) ||
        (p.sourceRepo === s.repo && other.target === p.branch)),
  );

  const counts = new Map([
    ["Code", p.files.length],
    ["Discussion", p.comments.length],
    ["Commits", p.commits.length],
    ["Checks", p.checks.length],
    ["Review", draft.comments.length],
  ]);

  function contents() {
    switch (s.tab) {
      case "Checks":
        return checks(h, p);
      case "Commits":
        return h.div(
          !p.commits.length && h.p("No commits available."),
          p.commits.map((c) =>
            h.div
              .class("pr-stat line")
              .children(
                link(h, c.sha.slice(0, 8), url + "/commits/" + c.sha),
                h.strong.class("tw:mr-auto").children(c.subject),
                h.small(c.author),
              ),
          ),
        );
      case "Discussion":
        return h.div(
          p.threads?.map((t) => {
            const key = "reply:" + s.repo + ":" + p.number + ":" + t.id;
            const body = m.dailyForm[key] ?? "";

            function act(op: "reply" | "resolve" | "unresolve") {
              return Msg.Pulls({
                repo: s.repo,
                action: PullAction.cases.Conversation.make({
                  ...revision(p),
                  thread: t.id,
                  op,
                  body,
                }),
              });
            }

            const disabled = busy || p.state !== "open";

            return h.article
              .key(t.id)
              .class("pr-card")
              .children(
                h.strong(
                  t.path +
                    ":" +
                    (t.line ?? "outdated") +
                    " · " +
                    (t.isResolved ? "Resolved" : "Open"),
                ),
                t.comments.nodes.map((c) =>
                  h.div(
                    h.small(c.author?.login ?? "Deleted user"),
                    h.p(c.body),
                  ),
                ),
                h.textarea
                  .class(inputStyle)
                  .attrs({
                    "aria-label": "Reply on " + t.path,
                    placeholder: "Reply on GitHub…",
                  })
                  .value(body)
                  .on("input", (e) =>
                    Msg.DailyForm({
                      values: { ...m.dailyForm, [key]: e.value },
                    }),
                  ),
                h.div.class("line").children(
                  Button(h, {
                    label: "Publish reply",
                    disabled: disabled || !body.trim(),
                    onClick: act("reply"),
                  }),
                  Button(h, {
                    label: t.isResolved
                      ? "Reopen conversation"
                      : "Resolve conversation",
                    disabled,
                    onClick: act(t.isResolved ? "unresolve" : "resolve"),
                  }),
                ),
              );
          }),
          !p.threads?.length && !p.comments.length && h.p("No comments yet."),
          p.comments
            .filter(
              (c) =>
                !c.location ||
                !p.threads?.some(
                  (t) =>
                    t.comments.nodes.some(
                      (n) => n.body === c.body && n.author?.login === c.author,
                    ) && c.location.startsWith(t.path + ":"),
                ),
            )
            .map((c) =>
              h.article
                .class("pr-card")
                .children(
                  h.div
                    .class("line")
                    .children(
                      h.strong(c.author),
                      h.small(c.kind + " · " + c.date.slice(0, 10)),
                    ),
                  c.location && h.code(c.location),
                  h.p(c.body),
                ),
            ),
        );
      case "Code":
        return code(h, m, p, draft, busy);
      case "Review":
        return review(h, m, p, draft, busy);
      case "Overview":
        return h.div(
          h.article
            .class("pr-card")
            .children(h.h4("Description"), h.p(p.body || "No description.")),
          h.div.class("line pr-actions").children(
            custom && link(h, "Open review", custom),
            Button(h, {
              label: "Review URL",
              variant: "plain",
              onClick: set("modal", "Review URL"),
            }),
            ...stack.map((item) =>
              Button(h, {
                label:
                  (item.branch === p.target ? "Parent" : "Child") +
                  " #" +
                  item.number,
                disabled: busy,
                onClick: Msg.Pulls({
                  repo: s.repo,
                  action: PullAction.cases.Load.make({ number: item.number }),
                }),
              }),
            ),
            p.sourceRepo === s.repo &&
              p.state === "open" &&
              Button(h, {
                label: "Stack pull request",
                disabled: busy,
                onClick: set("modal", "Stack pull request"),
              }),
            p.state === "open" &&
              [
                p.autoMerge ? "Disable auto-merge" : "Enable auto-merge",
                p.queued ? "Leave merge queue" : "Join merge queue",
              ].map((label) =>
                Button(h, {
                  label,
                  disabled:
                    busy ||
                    (p.draft &&
                      (label.startsWith("Enable") || label.startsWith("Join"))),
                  onClick: set("modal", label),
                }),
              ),
          ),
          h.div.class("apart pr-stat").children(
            h.div(
              h.strong("Reviewers"),
              h.p(p.reviewers.join(", ") || "None requested"),
            ),
            p.state === "open" &&
              Button(h, {
                label: "Request reviewers",
                onClick: set("modal", "Request reviewers"),
                disabled: busy,
              }),
          ),
          h.div
            .class("apart pr-stat")
            .children(
              h.strong("Checks"),
              h.small(
                p.checks.filter((c) => c.status === "success").length +
                  " of " +
                  p.checks.length +
                  " successful",
              ),
            ),
          p.state === "open" &&
            h.div.class("line pr-actions").children(
              h.small
                .class("tw:mr-auto")
                .children(
                  p.draft
                    ? "Draft pull request"
                    : p.mergeable === false
                      ? "Merge conflicts"
                      : p.mergeable
                        ? "No merge conflicts"
                        : "Mergeability unknown",
                ),
              Select(h, {
                key: "merge",
                props: {
                  label: "Merge method",
                  value: s.method,
                  disabled: busy,
                  framed: true,
                  options: [
                    { value: "merge", label: "Merge commit" },
                    { value: "squash", label: "Squash" },
                    { value: "rebase", label: "Rebase" },
                  ],
                },
                onEmit: {
                  Changed: ({ value }) =>
                    Msg.PullEdit({
                      patch: {
                        method: S.decodeUnknownSync(MergeMethod)(value),
                      },
                    }),
                },
              }),
              Button(h, {
                label: "Merge pull request",
                icon: "GitPullRequest",
                disabled: busy || p.draft || p.mergeable === false,
                onClick: set("modal", "Merge pull request"),
              }),
            ),
        );
    }
  }

  return h.div.key(s.repo + ":" + p.number).children(
    h.div.class("line pr-title").children(
      h.span
        .class("pr-badge", p.state)
        .children(p.draft && p.state === "open" ? "draft" : p.state),
      h.h2.class("tw:mr-auto").children(p.title),
      link(h, "#" + p.number, url),
      togglePull(h, m, { repo: s.repo, number: p.number }),
      p.state === "open" &&
        Button(h, {
          label: "Work on PR",
          variant: "primary",
          icon: "GitBranch",
          disabled: busy || m.busy,
          onClick: Msg.PullEdit({
            patch: { useFactory: false },
            modal: "Work on PR",
          }),
        }),
    ),
    h.small(
      p.author +
        " · " +
        p.branch +
        " → " +
        p.target +
        " · " +
        p.head.slice(0, 8),
    ),
    !!s.prompt &&
      h.div.class("pr-card").children(
        h.strong("Draft for a new PR worktree"),
        h.pre.class("linked-prompt scroll").children(s.prompt),
        Button(h, {
          label: "Remove linked prompt",
          variant: "plain",
          onClick: Msg.PullEdit({ patch: { prompt: "" } }),
        }),
      ),
    m.data.runs
      .filter(
        (r) => localThread(r) && hasPull(r, { repo: s.repo, number: p.number }),
      )
      .map((r) =>
        h.div.class("line pr-local").children(
          Icon(h, "GitBranch", 14),
          h.code
            .class("tw:mr-auto truncate")
            .children(r.branch + " · " + r.base.slice(0, 8)),
          Button(h, {
            label: "Open local thread " + r.branch,
            variant: "plain",
            onClick: Msg.Select({ id: r.id }),
          }),
        ),
      ),
    p.warnings.map((w) => h.p.class("pr-warning").children(w)),
    old &&
      h.div.class("pr-card").children(
        h.p(
          "Your draft belongs to a previous revision. Move its comments into the summary before reviewing the new lines.",
        ),
        Button(h, {
          label: "Keep as summary",
          disabled: busy,
          onClick: Msg.PullDraft({ draft: carryOver(p, draft) }),
        }),
      ),
    h.div.class("line pr-tabs").children(
      tab.literals.map((t) =>
        Button(h, {
          label: t + (counts.get(t) ? " (" + counts.get(t) + ")" : ""),
          variant: "plain",
          selected: s.tab === t,
          onClick: Msg.PullEdit({ patch: { tab: t } }),
        }),
      ),
    ),
    contents(),
  );
}
