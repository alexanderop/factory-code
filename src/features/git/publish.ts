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

  const submit = (publication: Publication, label: string) =>
    Button(h, {
      label,
      variant: "primary",
      disabled:
        m.busy ||
        !m.online ||
        (!push && (!m.title.trim() || !m.pullBase.trim())),
      onClick: send(
        Action.cases.Publish.make({
          id: m.thread,
          revision: git.revision,
          publication,
        }),
      ),
    });

  if (update) {
    const pull = selected(m)?.checkoutPull;

    if (!pull || pull.repo !== git.repo) return h.p("Refresh Git status.");

    return h.div(
      Property(h, "Pull request", pull.repo + " #" + pull.number),
      Property(h, "Remote branch", pull.branch),
      Property(h, "Expected tip", pull.head.slice(0, 8)),
      Property(h, "Commit", commit.sha.slice(0, 8) + " · " + commit.subject),
      h.p(
        "Push committed changes to the pull request’s source branch. This can start remote workflows and notify reviewers. Uncommitted edits stay local.",
      ),
      Actions(h).children(
        Button(h, { label: "Cancel", onClick: Msg.Close(), disabled: m.busy }),
        submit(
          Publication.cases.UpdatePull.make({ expected: pull.head }),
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
