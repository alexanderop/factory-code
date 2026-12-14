import { occupant } from "../../../shared/forks.ts";
import { promptSummary } from "../../../shared/context.ts";
import { Action, type Run } from "../../../shared/contracts.ts";
import { linkedPulls } from "../../../shared/linkedPulls.ts";
import { pullLink } from "./publish.ts";
import { GitRequest } from "../../../shared/git.ts";
import { Msg, type Model, send, set } from "../../app/model.ts";
import { active, type H } from "../../app/ui.ts";
import { Button, Icon, inputStyle } from "../../components/controls.ts";
import { Patch } from "../../components/Patch.ts";
import { patchSearch } from "./search.ts";
import { Select } from "../../components/Select.ts";
import { diffFiles, hideWhitespace } from "../threads/diff.ts";

export function Changes(
  h: H,
  m: Model,
  r: Run,
  recorded: ReturnType<typeof diffFiles>,
) {
  const git = m.git,
    tab = m.gitTab,
    busy = m.busy || !m.online;

  const local = !r.cloud && !r.remote;

  const command = (request: GitRequest) =>
    send(Action.cases.Git.make({ id: r.id, request }));

  const turns = r.checkpoints?.filter((c) => c.before && c.after) ?? [];
  const latest = turns.at(-1);

  const inspect = (index: number) =>
    command(GitRequest.cases.InspectTurn.make({ index }));

  const refresh =
    tab === "Turn changes" && git && git.turn !== null
      ? inspect(git.turn)
      : command(GitRequest.cases.Status.make({}));

  const branch = git ? git.branch || "Detached HEAD" : r.branch;
  const pulls = linkedPulls(r);

  const locked =
    active(r) ||
    r.archived ||
    branch !== r.branch ||
    !!occupant(m.data.runs, r);

  const all =
    !git || tab === "Recorded"
      ? recorded
      : diffFiles({
          diff:
            new Map([
              ["Branch", git.comparison],
              ["Staged", git.staged],
              ["Working tree", git.working],
            ]).get(tab) ?? git.patch,
        });

  // Activity paths only filter the recorded patch. They never reach a
  // filesystem API or select a checkout.
  const tool =
    tab === "Turn changes" && m.diffTool
      ? r.entries.findLast((e) => e.tool?.id === m.diffTool)?.tool
      : undefined;

  const paths = new Set(tool?.files);
  const raw = paths.size ? all.filter((f) => paths.has(f.file)) : all;
  const visible = m.diffs.hideSpace ? hideWhitespace(raw) : raw;
  const search = patchSearch(h, m, visible);
  const selection = m.reviewSelection;

  function patches() {
    if (raw.length && !visible.length) return h.p("Only whitespace changes.");

    return visible.map((f, i) =>
      Patch(h, {
        key: [
          r.id,
          tab,
          git?.commit,
          git?.turn,
          m.diffs.collapsed,
          f.file,
        ].join(":"),
        props: {
          file: f.file,
          workspace: local && !busy,
          split: m.diffs.split,
          collapsed: m.diffs.collapsed && !paths.size,
          ...search.props(i),
          review:
            local && !r.archived && !active(r) && r.provider !== "example",
          lines: f.body,
          added: f.added,
          removed: f.removed,
        },
        onEmit: {
          Open: () => Msg.OpenWorkingFile({ path: f.file }),
          Comment: ({ location, source }) =>
            Msg.ReviewLine({ location, source }),
        },
      }),
    );
  }

  function contents() {
    if (!git || tab === "Recorded")
      return [!recorded.length && h.p("No recorded changes yet."), patches()];

    if (tab === "Turn changes") {
      const requests = r.entries.flatMap((e, i) =>
        e.kind === "request" ? [i] : [],
      );

      return [
        Select(h, {
          key: "turn",
          props: {
            label: "Review turn",
            framed: true,
            value: String(git.turn),
            disabled: busy,
            options: turns
              .map(({ index }) => ({
                value: String(index),
                label:
                  "Turn " +
                  (requests.indexOf(index) + 1) +
                  " · " +
                  promptSummary(r.entries[index].text).slice(0, 90),
              }))
              .reverse(),
          },
          onEmit: { Changed: ({ value }) => inspect(Number(value)) },
        }),
        paths.size > 0 &&
          h.div.class("activity-scope apart").children(
            h.small(
              raw.length
                ? "Turn changes for files named by this tool"
                : "No matching files in the saved turn diff.",
            ),
            Button(h, {
              label: "Show entire turn",
              variant: "plain",
              icon: "FileDiff",
              onClick: set("diffTool", ""),
            }),
          ),
        !git.patch && h.p("No changes during this turn."),
        patches(),
      ];
    }

    if (tab === "Branch")
      return [
        h.small("Committed changes since " + r.base.slice(0, 8)),
        !git.comparison && h.p("No committed changes on this branch."),
        patches(),
      ];

    if (tab === "Commits") {
      const current = git.history.find((item) => item.sha === git.commit);

      return [
        current &&
          h.div
            .class("commit-detail")
            .children(
              h.h3(current.subject),
              h.small(
                current.author +
                  " · " +
                  current.date +
                  " · " +
                  current.sha.slice(0, 8),
              ),
              git.patch ? patches() : h.p("No patch for this commit."),
            ),
        h.h4("Recent commits"),
        git.history.map((item) =>
          h.button
            .key(item.sha)
            .class("git-row", item.sha === git.commit && "highlight")
            .disabled(busy)
            .attr("aria-label", "Inspect " + item.subject)
            .on(
              "click",
              command(GitRequest.cases.InspectCommit.make({ sha: item.sha })),
            )
            .children(
              h.code(item.sha.slice(0, 8)),
              h.span.class("truncate").children(item.subject),
              h.small(item.date),
            ),
        ),
      ];
    }

    const staged = tab === "Staged";

    const files = git.files.filter(
      (f) => (staged ? f.index : f.worktree) !== " ",
    );

    const revision = git.revision;

    return [
      locked &&
        h.p
          .class("muted")
          .children(
            branch !== r.branch
              ? "Switch back to " + r.branch + " to stage or commit."
              : "Finish the run and restore archived threads to stage or commit.",
          ),
      !files.length && h.p(staged ? "Nothing staged." : "No unstaged changes."),
      files.map((f) =>
        h.div
          .class("git-row")
          .key(f.path)
          .children(
            h.code(staged ? f.index : f.worktree),
            h.code.class("truncate").attr("title", f.path).children(f.path),
            Button(h, {
              label: (staged ? "Unstage " : "Stage ") + f.path,
              icon: staged ? "Minus" : "Plus",
              variant: "icon",
              disabled: locked || busy,
              onClick: command(
                (staged
                  ? GitRequest.cases.Unstage
                  : GitRequest.cases.Stage
                ).make({ revision, path: f.path }),
              ),
            }),
          ),
      ),
      staged &&
        files.length > 0 &&
        !locked &&
        h.div.class("git-message").children(
          h.textarea
            .class(inputStyle)
            .attrs({
              "aria-label": "Commit message",
              rows: "2",
              placeholder: "Describe the staged changes…",
            })
            .value(m.commitMessage)
            .disabled(busy)
            .on("input", (e) => set("commitMessage", e.value)),
          Button(h, {
            label: "Commit staged changes",
            icon: "Check",
            variant: "primary",
            disabled: busy || !m.commitMessage.trim(),
            onClick: command(
              GitRequest.cases.Commit.make({
                message: m.commitMessage,
                revision,
              }),
            ),
          }),
        ),
      patches(),
    ];
  }

  return h.div
    .class("scroll diff", m.diffs.accessible && "accessible-diff")
    .children(
      h.div.class("stream").children(
        h.div.class("line diff-header").children(
          Icon(h, "GitBranch"),
          h.code.class("tw:mr-auto").children(branch),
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
          pulls.map((pull) => pullLink(h, m, pull)),
          r.checkoutPull &&
            git?.repo === r.checkoutPull.repo &&
            !!r.checkoutPull.sourceRepo &&
            Button(h, {
              label: "Pull PR updates",
              disabled: locked || busy,
              onClick: set("modal", "Pull PR updates"),
            }),
          r.checkoutPull &&
            git?.repo &&
            git.repo === r.checkoutPull.repo &&
            !!r.checkoutPull.sourceRepo &&
            Button(h, {
              label:
                r.checkoutPull.sourceRepo.toLowerCase() ===
                git.repo.toLowerCase()
                  ? "Update PR branch"
                  : "Update fork branch",
              icon: "GitPullRequest",
              variant: "plain",
              disabled:
                locked || busy || git.history[0]?.sha === r.checkoutPull.head,
              onClick: set("modal", "Update PR branch"),
            }),
          git &&
            !git.hasRemote &&
            Button(h, {
              label: "Publish repository",
              icon: "ArrowUp",
              variant: "plain",
              disabled: locked || busy,
              onClick: set("modal", "Publish repository"),
            }),
          git?.source &&
            Button(h, {
              label: "Pull changes",
              icon: "ArrowDown",
              variant: "icon",
              disabled: locked || busy,
              onClick: set("modal", "Pull changes"),
            }),
          git?.destination &&
            Button(h, {
              label: "Push branch",
              icon: "ArrowUp",
              variant: "icon",
              disabled: locked || busy,
              onClick: set("modal", "Push branch"),
            }),
          git?.repo &&
            Button(h, {
              label: "Open pull request",
              icon: "GitPullRequest",
              variant: "icon",
              disabled: locked || busy,
              onClick: set("modal", "Open pull request"),
            }),
          local &&
            Button(h, {
              label: git ? "Refresh Git status" : "Source control",
              icon: git ? "RefreshCw" : "FolderGit2",
              disabled: busy,
              variant: git ? "icon" : "default",
              onClick: refresh,
            }),
        ),
        (git || latest) &&
          h.div.class("git-tabs line").children(
            latest &&
              Button(h, {
                label: "Turn changes",
                variant: "plain",
                selected: tab === "Turn changes",
                disabled: busy,
                onClick: inspect(latest.index),
              }),
            git &&
              ["Recorded", "Working tree", "Staged", "Branch", "Commits"].map(
                (label) =>
                  Button(h, {
                    label,
                    selected: tab === label,
                    variant: "plain",
                    onClick: set("gitTab", label),
                    disabled: m.busy,
                  }),
              ),
          ),
        (m.diffFind || selection?.kind === "diff") &&
          h.div.class("diff-tools").children(
            search.panel,
            selection?.kind === "diff" &&
              !active(r) &&
              Button(h, {
                label: "Comment on selection",
                icon: "MessageSquare",
                onClick: Msg.ReviewLine({
                  location: selection.location,
                  source: selection.source,
                }),
              }),
          ),
        contents().flat(),
      ),
    );
}
