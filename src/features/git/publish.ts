import { Action, type Entry } from "../../../shared/contracts.ts";
import { Publication } from "../../../shared/git.ts";
import { Msg, type Model, send, set, selected } from "../../app/model.ts";
import { type H, TextInput } from "../../app/ui.ts";
import {
  Button,
  inputStyle,
  Actions,
  Property,
  Icon,
} from "../../components/controls.ts";

export function pullLink(h: H, m: Model, pull: NonNullable<Entry["pull"]>) {
  return h.a
    .class("github-link")
    .attr(
      "data-pull",
      m.diffs.internal === false ||
        !m.data.projects.some(
          (p) => p.githubRepo?.toLowerCase() === pull.repo.toLowerCase(),
        )
        ? undefined
        : String(pull.number),
    )
    .attr("data-repository", pull.repo)
    .attrs({
      href: "https://github.com/" + pull.repo + "/pull/" + pull.number,
      target: "_blank",
      rel: "noopener noreferrer",
    })
    .children("PR #" + pull.number, Icon(h, "ArrowUpRight", 13));
}

export function publicationDialog(h: H, m: Model) {
  const git = m.git;

  if (!git || !git.history.length) return h.p("Refresh Git status.");
  const commit = git.history[0];
  const update = m.modal === "Update PR branch";
  const push = update || m.modal === "Push branch";

  const submit = (publication: Publication, label: string, disabled = false) =>
    Button(h, {
      label,
      variant: "primary",
      disabled:
        m.busy ||
        !m.online ||
        disabled ||
        (Publication.guards.PullRequest(publication) &&
          (!m.title.trim() || !m.pullBase.trim())),
      onClick: send(
        Action.cases.Publish.make({
          id: m.thread,
          revision: git.revision,
          publication,
        }),
      ),
    });

  const cancel = Button(h, {
    label: "Cancel",
    onClick: Msg.Close(),
    disabled: m.busy,
  });

  const path = m.path.trim();

  if (m.modal === "Pull PR updates") {
    const pull = selected(m)?.checkoutPull;

    if (!pull || pull.repo !== git.repo) return h.p("Refresh Git status.");

    const dirty =
      git.files.length > 0 ||
      m.documents.some((d) => d.id === m.thread && d.draft !== d.text);

    return h.div(
      Property(h, "Source", pull.sourceRepo + " · " + pull.branch),
      Property(h, "Into", git.branch),
      h.p(
        dirty
          ? "Save and commit changes first."
          : "Fetch the latest PR revision from GitHub and fast-forward only. Review incoming code before running commands.",
      ),
      Actions(h).children(
        cancel,
        submit(
          Publication.cases.SyncPull.make({ expected: pull.head }),
          "Fast-forward from PR",
          dirty,
        ),
      ),
    );
  }

  if (m.modal === "Pull changes") {
    const dirty =
      git.files.length > 0 ||
      m.documents.some((d) => d.id === m.thread && d.draft !== d.text);

    return h.div(
      Property(h, "Origin", git.source),
      Property(h, "Local branch", git.branch),
      TextInput(h, "path", "Remote branch", m.path),
      h.p(
        dirty
          ? "Save and commit or move all local changes before pulling."
          : "Fast-forward this branch only. Diverging history will stop the pull.",
      ),
      Actions(h).children(
        cancel,
        submit(
          Publication.cases.Pull.make({ branch: path }),
          "Pull from origin",
          dirty || !path,
        ),
      ),
    );
  }

  if (m.modal === "Publish repository") {
    const existing = m.publicationKind === "Existing";

    return h.div(
      Property(h, "Branch", git.branch),
      Property(h, "Commit", commit.sha.slice(0, 8) + " · " + commit.subject),
      Actions(h).children(
        ["Private", "Public", "Existing"].map((kind) =>
          Button(h, {
            label: kind,
            selected: m.publicationKind === kind,
            onClick: set("publicationKind", kind),
          }),
        ),
      ),
      TextInput(
        h,
        "path",
        existing ? "Remote URL or absolute path" : "GitHub owner/repository",
        m.path,
      ),
      h.p(
        existing
          ? "Add this remote as origin and push the branch’s committed history."
          : "Create a " +
              m.publicationKind.toLowerCase() +
              " repository on GitHub, set origin and push the branch’s committed history." +
              (m.publicationKind === "Public"
                ? " Anyone will be able to read it."
                : ""),
      ),
      Actions(h).children(
        cancel,
        existing
          ? submit(
              Publication.cases.ConnectOrigin.make({ destination: path }),
              "Connect and push",
              !path,
            )
          : submit(
              Publication.cases.CreateOrigin.make({
                repo: path,
                private: m.publicationKind === "Private",
              }),
              "Create " +
                m.publicationKind.toLowerCase() +
                " repository and push",
              !path,
            ),
      ),
    );
  }

  if (update) {
    const pull = selected(m)?.checkoutPull;

    if (!pull || pull.repo !== git.repo) return h.p("Refresh Git status.");

    return h.div(
      Property(h, "Pull request", pull.repo + " #" + pull.number),
      Property(h, "Destination", pull.sourceRepo),
      Property(h, "Remote branch", pull.branch),
      Property(h, "Expected tip", pull.head.slice(0, 8)),
      Property(h, "Commit", commit.sha.slice(0, 8) + " · " + commit.subject),
      h.p(
        "Push committed changes to the pull request’s source branch. This can start remote workflows and notify reviewers. Uncommitted edits stay local.",
      ),
      Actions(h).children(
        Button(h, { label: "Cancel", onClick: Msg.Close(), disabled: m.busy }),
        submit(
          Publication.cases.UpdatePull.make(
            pull.sourceRepo.toLowerCase() === pull.repo.toLowerCase()
              ? { expected: pull.head }
              : { expected: pull.head, fork: pull.sourceRepo },
          ),
          "Push to PR",
        ),
      ),
    );
  }

  const create = (draft: boolean) =>
    submit(
      Publication.cases.PullRequest.make({
        title: m.title,
        body: m.pullBody,
        base: m.pullBase.trim(),
        draft,
      }),
      draft ? "Create draft" : "Create pull request",
    );

  return h.div(
    Property(h, "Destination", git.destination),
    Property(h, "Branch", git.branch),
    Property(h, "Commit", commit.sha.slice(0, 8) + " · " + commit.subject),
    push
      ? h.p(
          "Push committed history to origin. Uncommitted edits stay local. This can trigger remote workflows.",
        )
      : h.div(
          TextInput(h, "pullBase", "Target branch", m.pullBase),
          TextInput(h, "title", "Pull request title", m.title),
          h.textarea
            .class(inputStyle)
            .attrs({
              "aria-label": "Pull request description",
              placeholder: "Describe the change…",
              rows: "5",
            })
            .value(m.pullBody)
            .on("input", (e) => set("pullBody", e.value)),
          h.p(
            "This publishes the title and description on GitHub and may notify collaborators. Push the branch first.",
          ),
        ),
    Actions(h).children(
      Button(h, { label: "Cancel", onClick: Msg.Close(), disabled: m.busy }),
      push
        ? submit(Publication.cases.Push.make({}), "Push to origin")
        : create(true),
      !push && create(false),
    ),
  );
}
