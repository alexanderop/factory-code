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
import { projectOf, selected, send, type Model } from "../../app/model.ts";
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

export function linkedItems(h: H, m: Model) {
  const run = selected(m);

  if (!run || !localThread(run))
    return h.p("Choose an unarchived local thread.");
  const linked = linkedPulls(run);
  const repo = projectOf(m)?.githubRepo;
  const candidate = parsePull(m.query, repo);

  return h.div.class("linked-items").children(
    h.p
      .class("muted")
      .children(
        "Add GitHub PRs to " +
          run.title +
          ". The first link is used for sharing. Linking keeps your current checkout and push destination.",
      ),
    h.div
      .class("line")
      .children(
        TextInput(
          h,
          "query",
          "Pull request link",
          m.query,
          repo ? "PR URL, owner/repo#123 or #123" : "PR URL or owner/repo#123",
        ).onMount(focus({})),
        candidate && togglePull(h, m, candidate),
      ),
    !!m.query.trim() &&
      (candidate
        ? h.small.class("truncate").children(pullUrl(candidate))
        : h.small("Enter a GitHub pull request URL or owner/repo#123.")),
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
