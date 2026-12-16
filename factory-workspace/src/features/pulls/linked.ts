import { issueChange } from "../issues/view.ts";
import { issueKey } from "../../components/IssueKey.ts";
import { parseIssue, issueLabel } from "../../../shared/issues.ts";
import { watchControls } from "./watch.ts";
import { Action } from "../../../shared/contracts.ts";
import {
  hasPull,
  linkedPulls,
  localThread,
  parsePull,
  pullKey,
  pullUrl,
} from "../../../shared/linkedPulls.ts";
import type { PullRef } from "../../../shared/pulls.ts";
import { Msg, projectOf, selected, send, type Model } from "../../app/model.ts";
import { type H, TextInput, focus } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";
import { pullLink } from "../git/publish.ts";

export function togglePull(h: H, m: Model, p: PullRef, named = false) {
  const run = selected(m);

  if (!run || !localThread(run)) return false;
  const linked = hasPull(run, p);

  const label = linked ? "Unlink from thread" : "Link to thread";

  return Button(h, {
    label,
    accessibleLabel: named ? label + " · " + pullKey(p) : label,
    icon: "Link2",
    variant: linked ? "plain" : "default",
    disabled: m.busy || !m.online,
    onClick: send(
      Action.cases.LinkPull.make({
        id: run.id,
        pull: { repo: p.repo, number: p.number },
        link: !linked,
      }),
    ),
  });
}

export function linkedItems(
  h: H,
  m: Model,
  field: "query" | "panelLink" = "query",
) {
  const run = selected(m);

  if (!run || !localThread(run))
    return h.p("Choose an unarchived local thread.");
  const linked = linkedPulls(run);
  const repo = projectOf(m)?.githubRepo;
  const candidate = parsePull(m[field], repo);
  const issue = parseIssue(m[field]);
  const issues = run.issueLinks?.items ?? [];
  const already = issues.some((i) => i.url === issue?.url);
  const disabled = m.busy || !m.online;

  return h.div.class("linked-items").children(
    h.p
      .class("muted")
      .children(
        "Add Jira, GitHub or Linear issues and GitHub PRs to " +
          run.title +
          ". The first issue appears in the header. The first PR is used for sharing.",
      ),
    h.div.class("line").children(
      TextInput(
        h,
        field,
        "Issue or pull request link",
        m[field],
        repo
          ? "Issue URL, PR URL or #123 for a PR"
          : "Issue URL, PR URL or owner/repo#123",
      ).onMount(focus({})),
      candidate && togglePull(h, m, candidate),
      issue &&
        Button(h, {
          label: already ? "Already linked" : "Link issue",
          disabled: disabled || already,
          onClick: issueChange(run.id, issue.url, "link"),
        }),
    ),
    !!m[field].trim() &&
      (issue
        ? h.small(issue.tracker + " · " + issueLabel(issue))
        : candidate
          ? h.small.class("truncate").children(pullUrl(candidate))
          : h.small(
              "Paste a Jira Cloud, Linear or GitHub issue URL, or a GitHub PR reference.",
            )),
    issues.length > 0 && h.h4("Issues"),
    issues.map((item, index) =>
      h.div
        .key(item.url)
        .class("pr-card")
        .children(
          h.button
            .class("issue-row")
            .attr("aria-label", "View issue " + issueLabel(item))
            .on("click", Msg.ShowIssue({ url: item.url }))
            .children(
              issueKey(h, item),
              h.span.class("truncate").children(item.title || item.scope),
              index === 0 && h.small("Primary"),
            ),
          h.div.class("line").children(
            index > 0 &&
              Button(h, {
                label: "Make primary",
                accessibleLabel: "Make primary · " + issueLabel(item),
                variant: "plain",
                disabled,
                onClick: issueChange(run.id, item.url, "primary"),
              }),
            Button(h, {
              label: "Unlink issue",
              accessibleLabel: "Unlink issue · " + issueLabel(item),
              variant: "plain",
              disabled,
              onClick: issueChange(run.id, item.url, "unlink"),
            }),
          ),
        ),
    ),
    linked.length > 0 && h.h4("Pull requests"),
    !linked.length && h.p("No linked pull requests."),
    linked.map((p, i) =>
      h.div
        .key(pullKey(p))
        .class("pr-card")
        .children(
          h.div
            .class("line")
            .children(
              Icon(h, "GitPullRequest"),
              h.strong(p.repo),
              i === 0 && h.small("Primary"),
              pullLink(h, m, p),
              p.state && h.span.class("pr-badge", p.state).children(p.state),
            ),
          p.title && h.p(p.title),
          watchControls(h, m, p),
          h.div.class("line tw:flex-wrap").children(
            i > 0 &&
              Button(h, {
                label: "Make primary",
                accessibleLabel: "Make primary · " + pullKey(p),
                variant: "plain",
                disabled: m.busy || !m.online,
                onClick: send(
                  Action.cases.LinkPull.make({
                    id: run.id,
                    pull: { repo: p.repo, number: p.number },
                    link: true,
                  }),
                ),
              }),
            togglePull(h, m, p, true),
          ),
        ),
    ),
  );
}
