import { effortLabel } from "../../../shared/models.ts";
import { workspaces } from "../../../shared/contracts.ts";
import {
  Button,
  Actions,
  Property,
  inputStyle,
} from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import {
  type Model,
  Msg,
  set,
  currentDrafts,
  activeDraft,
} from "../../app/model.ts";
import { focus, type H } from "../../app/ui.ts";
import { PullAction } from "../../../shared/pulls.ts";
import { pullNumber } from "../pulls/state.ts";
import { readLink, linkedThreads } from "./links.ts";

export function linkDialog(h: H, m: Model) {
  if (m.modal === "Share link")
    return h.div(
      h.p(
        m.copied ? "Copied to clipboard." : "Select the link below to copy it.",
      ),
      h.textarea
        .class(inputStyle)
        .attrs({ "aria-label": "Shareable link", rows: "4", readonly: "" })
        .value(m.linkText)
        .onMount(focus({})),
      !m.linkText.startsWith("#") &&
        !m.linkText.startsWith("https://github.com/") &&
        h.p(
          "This link uses your local Factory Code address. Prompt text is visible to anyone who receives the link. Prompt links omit attachments. A thread link requires access to the same workspace.",
        ),
    );

  if (m.modal === "Open prompt link")
    return h.div(
      h.p("Paste a Factory Code link or a T3 Code new prompt link."),
      h.textarea
        .class(inputStyle)
        .attrs({ "aria-label": "Prompt link", rows: "4" })
        .value(m.linkText)
        .onMount(focus({}))
        .on("input", (e) => set("linkText", e.value)),
      Button(h, {
        label: "Review link",
        variant: "primary",
        disabled: !m.linkText.trim(),
        onClick: Msg.ReceiveLink({ link: m.linkText }),
      }),
    );
  const link = readLink(m.incoming);
  const thread = m.data.runs.find((r) => r.id === link.thread);
  const project = workspaces(m.data).find((p) => p.id === m.linkProject);
  const drafts = currentDrafts(m);

  const draft =
    drafts[
      link.thread ||
        (!m.thread && m.project === m.linkProject
          ? activeDraft(m)
          : "new/" + m.linkProject)
    ];

  const related = !link.thread && link.pull ? linkedThreads(m, link.pull) : [];

  const number =
    !link.thread && project?.githubRepo
      ? pullNumber(link.pull, project.githubRepo)
      : undefined;

  return h.div(
    h.p(
      "Review the text and destination. Opening this draft will not start a run or change your checkout.",
    ),
    link.cleaned &&
      h.p
        .class("error")
        .children("Invisible characters were removed from the linked prompt."),
    h.pre.class("linked-prompt scroll").children(link.prompt),
    link.repo && Property(h, "Repository", link.repo),
    link.provider && Property(h, "Requested provider", link.provider),
    link.model && Property(h, "Requested model", link.model),
    link.effort && Property(h, "Requested reasoning", effortLabel(link.effort)),
    thread
      ? Property(h, "Thread", thread.title)
      : Select(h, {
          key: "link-project",
          props: {
            label: "Draft project",
            value: m.linkProject,
            framed: true,
            options: [
              { label: "Choose a project", value: "" },
              ...workspaces(m.data).map((p) => ({
                label: p.name,
                value: p.id,
              })),
            ],
          },
          onEmit: { Changed: ({ value }) => set("linkProject", value) },
        }),
    link.repo &&
      project?.githubRepo?.toLowerCase() !== link.repo.toLowerCase() &&
      h.p("The selected project does not match the repository in this link."),
    (number !== undefined || related.length > 0) &&
      h.div.class("tw:flex tw:flex-col tw:gap-2").children(
        h.strong("Linked pull request"),
        h.small(
          "Keep the thread’s model or use project defaults for a new PR worktree. Check your settings before sending.",
        ),
        related.map((run) =>
          Button(h, {
            label:
              (drafts[run.id]?.text ? "Append to " : "Open draft in ") +
              run.branch,
            onClick: Msg.OpenLinkedDraft({ thread: run.id }),
          }),
        ),
        number !== undefined &&
          project &&
          Button(h, {
            label: "Review PR for checkout",
            disabled: m.pulls.loading || !m.online || m.busy,
            onClick: Msg.Pulls({
              action: PullAction.cases.Load.make({ number }),
              repo: project.githubRepo ?? link.repo,
              project: project.id,
              prompt: link.prompt,
            }),
          }),
        h.strong("Project draft"),
      ),
    !!draft?.attachments?.length &&
      h.p("Your draft already includes files. Check them before sending."),
    !!draft?.text && h.p("The text will be appended to your current draft."),
    Actions(h).children(
      Button(h, { label: "Cancel", onClick: Msg.Close() }),
      Button(h, {
        label: draft?.text ? "Append to draft" : "Open draft",
        variant: "primary",
        onClick: Msg.OpenLinkedDraft({}),
        disabled: !project || (!!link.thread && !thread),
      }),
    ),
  );
}
