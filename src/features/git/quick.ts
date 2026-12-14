import { Action, type Run } from "../../../shared/contracts.ts";
import { occupant, sameWorkspace } from "../../../shared/forks.ts";
import { GitRequest, type GitReview } from "../../../shared/git.ts";
import { type Model, Msg, send, set } from "../../app/model.ts";
import { active, type H, TextInput } from "../../app/ui.ts";
import {
  Button,
  Icon,
  inputStyle,
  Property,
} from "../../components/controls.ts";

function command(id: string, request: GitRequest) {
  return send(Action.cases.Git.make({ id, request }));
}

export function commitForm(h: H, m: Model, git: GitReview) {
  const busy = m.busy || !m.online;

  return h.div.class("git-message").children(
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
        m.thread,
        GitRequest.cases.Commit.make({
          message: m.commitMessage,
          revision: git.revision,
        }),
      ),
    }),
  );
}

export function quickGit(h: H, m: Model, run: Run) {
  const git = m.git;
  const branches = m.modal === "Switch branch";
  const busy = m.busy || !m.online;

  const refresh = Button(h, {
    label: "Refresh",
    icon: "RefreshCw",
    variant: "plain",
    disabled: busy,
    onClick: Msg.QuickGit({ branches }),
  });

  if (!git) return m.busy ? h.p("Reading Git status…") : refresh;
  const { revision, files } = git;
  const peers = m.data.runs.filter((r) => sameWorkspace(r, run));

  const reason =
    active(run) || run.archived || occupant(m.data.runs, run)
      ? "Finish active runs and restore the thread before changing Git state."
      : git.branch !== run.branch
        ? "The checkout changed outside Factory Code. Switch back to " +
          run.branch +
          " first."
        : "";

  const header = h.div
    .class("line apart")
    .children(
      h.code.class("truncate").children(git.branch || "Detached HEAD"),
      refresh,
    );

  if (branches) {
    const query = m.query.trim();
    const list = git.branches ?? [];

    const matches = list.filter((b) =>
      b.name.toLowerCase().includes(query.toLowerCase()),
    );

    const blocked =
      reason ||
      (files.length
        ? "Commit or stash local changes before switching branches."
        : peers.some((r) => r.checkoutPull)
          ? "PR checkouts stay on their review branch."
          : m.runningShells.some(
                (s) =>
                  peers.some((r) => r.id === s.id) && s.action?.exit == null,
              )
            ? "Close workspace terminals before switching branches."
            : m.documents.some(
                  (d) => peers.some((r) => r.id === d.id) && d.draft !== d.text,
                )
              ? "Save or discard open edits before switching branches."
              : "");

    const change = (name: string, target: string | null) =>
      command(
        run.id,
        GitRequest.cases.SwitchBranch.make({ name, target, revision }),
      );

    return h.div.class("quick-git").children(
      header,
      blocked
        ? h.p(blocked)
        : h.p(
            "Switching updates " +
              (peers.length > 1
                ? "all " + peers.length + " threads sharing this checkout"
                : "this thread") +
              " and starts a new diff at the selected commit.",
          ),
      TextInput(h, "query", "Search or create a branch", m.query),
      query &&
        !list.some((b) => b.name === query) &&
        Button(h, {
          label: "Create and switch to " + query,
          icon: "Plus",
          disabled: busy || !!blocked,
          onClick: change(query, null),
        }),
      h.div.class("quick-files scroll").children(
        matches.map((b) =>
          h.button
            .class("rail-row")
            .attr("title", b.name)
            .disabled(busy || !!blocked || b.occupied)
            .on("click", change(b.name, b.sha))
            .children(
              Icon(h, b.name === git.branch ? "Check" : "GitBranch"),
              h.span.class("truncate").children(b.name),
              h.small(
                b.occupied
                  ? b.name === git.branch
                    ? "Current"
                    : "In use"
                  : b.sha.slice(0, 7),
              ),
            ),
        ),
      ),
    );
  }

  const staged = files.some((f) => f.index !== " ");
  const locked = busy || !!reason;

  const action = (
    label: string,
    icon: "ArrowUp" | "GitPullRequest" | "ArrowDown",
  ) =>
    Button(h, {
      label,
      icon,
      variant: "plain",
      disabled: locked,
      onClick: set("modal", label),
    });

  return h.div.class("quick-git").children(
    header,
    reason && h.p(reason),
    files.length
      ? h.div.class("quick-files scroll").children(
          files.map((file) =>
            h.div.class("line").children(
              h.code
                .class("truncate")
                .attr("title", file.path)
                .children(file.path),
              file.index !== " " &&
                Button(h, {
                  label: "Staged",
                  accessibleLabel: "Unstage " + file.path,
                  variant: "plain",
                  icon: "Minus",
                  disabled: locked,
                  onClick: command(
                    run.id,
                    GitRequest.cases.Unstage.make({
                      revision,
                      path: file.path,
                    }),
                  ),
                }),
              file.worktree !== " " &&
                Button(h, {
                  label: "Stage",
                  accessibleLabel: "Stage " + file.path,
                  variant: "plain",
                  icon: "Plus",
                  disabled: locked,
                  onClick: command(
                    run.id,
                    GitRequest.cases.Stage.make({
                      revision,
                      path: file.path,
                    }),
                  ),
                }),
            ),
          ),
        )
      : Property(h, "Working tree", "Clean"),
    staged && !reason && commitForm(h, m, git),
    git.history[0] &&
      Property(
        h,
        "Latest commit",
        git.history[0].sha.slice(0, 7) + " · " + git.history[0].subject,
      ),
    h.div
      .class("line")
      .children(
        !git.hasRemote && action("Publish repository", "ArrowUp"),
        git.source && action("Pull changes", "ArrowDown"),
        git.destination && action("Push branch", "ArrowUp"),
        git.repo && action("Open pull request", "GitPullRequest"),
      ),
  );
}
