import { effortLabel, modelOptions } from "../../../shared/models.ts";
import { PullAction, type PullDetails } from "../../../shared/pulls.ts";
import {
  Action,
  localFactoryReady,
  providerName,
} from "../../../shared/contracts.ts";
import { Msg, type Model, send as dispatch, modeFor } from "../../app/model.ts";
import { type H, focus } from "../../app/ui.ts";
import {
  Button,
  inputStyle,
  Actions,
  Property,
  Switch,
} from "../../components/controls.ts";
import { reviewLink, rangeLabel, draftFor, type Draft } from "./state.ts";

export function revision(p: PullDetails) {
  return { number: p.number, head: p.head, base: p.base, target: p.target };
}

export function ready(p: PullDetails, d: Draft) {
  return (
    p.state === "open" &&
    d.head === p.head &&
    d.base === p.base &&
    d.target === p.target
  );
}

export function canSubmit(d: Draft) {
  return (
    d.event === "APPROVE" ||
    !!d.body.trim() ||
    (d.event === "COMMENT" && d.comments.length > 0)
  );
}

export function verdict(event: Draft["event"]) {
  if (event === "APPROVE") return "Approve";

  if (event === "REQUEST_CHANGES") return "Request changes";

  return "Comment";
}

export function pullDialog(h: H, m: Model) {
  const s = m.pulls;
  const p = s.item;

  if (!p) return h.p("Reopen the pull request.");
  const d = draftFor(m.pullStorage, s.repo, p);
  const note = s.note;
  const busy = s.loading || s.changed || !m.online || p.state !== "open";

  function confirm(label: string, onClick: Msg, disabled = false) {
    return Actions(h).children(
      Button(h, { label: "Cancel", onClick: Msg.Close() }),
      Button(h, { label, onClick, variant: "primary", disabled }),
    );
  }

  const send = (action: PullAction) => Msg.Pulls({ action, repo: s.repo });

  const target = Property(
    h,
    "Pull request",
    s.repo + " #" + p.number + " · " + p.head.slice(0, 8),
  );

  const form = m.dailyForm;

  function field(key: string, label: string, fallback = "") {
    return h.input
      .class(inputStyle)
      .attrs({ "aria-label": label, placeholder: label })
      .value(form[key] ?? fallback)
      .on("input", (e) =>
        Msg.DailyForm({ values: { ...form, [key]: e.value } }),
      );
  }

  if (m.modal === "Review URL") {
    const value = (form.url ?? m.pullStorage.reviewURL ?? "").trim();

    return h.div(
      h.p(
        "HTTPS template for all repositories on this device. Use {repo}, {number} and {head}. Clear to remove.",
      ),
      field("url", "Review URL template", m.pullStorage.reviewURL),
      confirm(
        "Save link",
        Msg.ReviewURL({ value }),
        !!value && !reviewLink(value, s.repo, p),
      ),
    );
  }

  if (m.modal === "Stack pull request") {
    const branch = form.branch?.trim() ?? "",
      title = form.title?.trim() ?? "";

    return h.div(
      target,
      h.p(
        "Create another GitHub PR targeting " +
          p.branch +
          " from a branch already pushed to " +
          s.repo +
          ".",
      ),
      field("branch", "Stack branch"),
      field("title", "Stack title"),
      field("body", "Stack description"),
      confirm(
        "Create stacked PR",
        send(
          PullAction.cases.Stack.make({
            ...revision(p),
            branch,
            title,
            body: form.body ?? "",
          }),
        ),
        busy || !branch || !title || branch === p.branch || branch === p.target,
      ),
    );
  }

  const modes = new Map([
    ["Enable auto-merge", "auto"],
    ["Disable auto-merge", "disable"],
    ["Join merge queue", "enqueue"],
    ["Leave merge queue", "dequeue"],
  ] as const);

  for (const [label, mode] of modes)
    if (m.modal === label)
      return h.div(
        target,
        Property(h, "Into", p.target),
        h.p(
          "GitHub enforces branch rules. Enabling automatic merging or joining the queue may merge and deploy this PR as soon as requirements pass.",
        ),
        mode === "auto" && Property(h, "Method", s.method),
        confirm(
          "Confirm change",
          send(
            PullAction.cases.MergePolicy.make({
              ...revision(p),
              mode,
              method: s.method,
            }),
          ),
          busy,
        ),
      );

  if (m.modal === "Work on PR") {
    const project = m.data.projects.find((project) => project.id === s.project);

    if (!project) return h.p("Choose an existing project.");
    const available = localFactoryReady(project);
    const factory = available && s.useFactory;

    const { provider, model, effort } = modeFor(
      m,
      factory,
      undefined,
      project.id,
    );

    const settings = m.data.scripts?.[project.id];

    const automatic =
      settings?.items.filter((s) => s.runOnWorktreeCreate || s.runOnSettle) ??
      [];

    const pull = {
      ...revision(p),
      repo: s.repo,
      branch: p.branch,
      sourceRepo: p.sourceRepo,
    };

    const prepare = {
      project: s.project,
      pull,
      provider,
      model,
      ...modelOptions(effort),
      direct: !factory,
      revision: project.revision,
    };

    return h.div(
      target,
      Property(h, "Project", project.path),
      Property(h, "Source", (p.sourceRepo || s.repo) + " · " + p.branch),
      Property(h, "Target", p.target),
      !!s.prompt && h.pre.class("linked-prompt scroll").children(s.prompt),
      h.p(
        "Fetch this revision into a new local branch and worktree. Your current checkout stays in place. Inspect the files before running code or sending a request.",
      ),
      p.sourceRepo.toLowerCase() !== s.repo.toLowerCase() &&
        h.p
          .class("error")
          .children(
            "This PR comes from a fork or a missing repository. Updating a fork requires a separate confirmation and write access.",
          ),
      available &&
        h.div.class("apart").children(
          h.strong("Use project factory"),
          Switch(h, {
            label: "Use project factory",
            checked: factory,
            disabled: m.busy,
            onToggle: () => Msg.PullEdit({ patch: { useFactory: !factory } }),
          }),
        ),
      Property(
        h,
        "Thread",
        factory ? (project.factory?.name ?? "Factory") : "Direct agent",
      ),
      Property(
        h,
        "Provider",
        providerName(provider) +
          (model ? " · " + model : "") +
          (effort ? " · " + effortLabel(effort) : ""),
      ),
      h.small(
        "You can choose an agent in the thread. Creating it starts no model calls.",
      ),
      confirm(
        "Create PR worktree",
        dispatch(Action.cases.PreparePull.make(prepare)),
        busy || m.busy,
      ),
      h.details(
        h.summary("Use the original folder"),
        h.p(
          "Switch " +
            project.path +
            " from " +
            project.branch +
            " to a new local PR branch. Requires a clean, unused checkout. Automatic actions are disabled.",
        ),
        Button(h, {
          label: "Check out in original folder",
          disabled: busy || m.busy,
          onClick: dispatch(
            Action.cases.PreparePull.make({ ...prepare, original: true }),
          ),
        }),
      ),
      settings &&
        automatic.length > 0 &&
        h.div.class("script-settings").children(
          h.h4("Optional project actions"),
          h.p
            .class("script-warning")
            .children(
              "Only enable these commands if you trust this PR. They can run code from the checkout with your shell permissions.",
            ),
          automatic.map((item) =>
            h.div
              .class("script-summary")
              .children(
                h.strong(item.name),
                h.pre(item.command),
                h.small(
                  [
                    item.runOnWorktreeCreate &&
                      (item.async ? "Background setup" : "Setup before agent"),
                    item.runOnSettle && "Run on settle",
                  ]
                    .filter(Boolean)
                    .join(" · "),
                ),
              ),
          ),
          Button(h, {
            label: "Create PR worktree with actions",
            disabled: busy || m.busy,
            onClick: dispatch(
              Action.cases.PreparePull.make({
                ...prepare,
                pullActionRevision: settings.revision,
              }),
            ),
          }),
        ),
    );
  }

  if (m.modal === "Discard review")
    return h.div(
      h.p("Delete your local summary and all draft line comments?"),
      confirm("Delete draft", Msg.PullDraft({ draft: null })),
    );

  if (m.modal === "Draft line comment" && note) {
    const comments = [...d.comments];

    if (s.edit < 0) comments.push(note);
    else comments[s.edit] = note;

    return h.div(
      h.code(note.path + ":" + rangeLabel(note) + " · " + note.side),
      h.textarea
        .class(inputStyle)
        .attrs({
          "aria-label": "Line comment",
          rows: "5",
          placeholder: "Leave feedback on this line…",
        })
        .onMount(focus({}))
        .value(note.body)
        .on("input", (e) =>
          Msg.PullEdit({ patch: { note: { ...note, body: e.value } } }),
        ),
      h.small("Saved on this device until you submit the review."),
      confirm(
        "Save draft comment",
        Msg.PullDraft({ draft: { ...d, comments } }),
        !note.body.trim() || !ready(p, d) || busy,
      ),
    );
  }

  if (m.modal === "Request reviewers") {
    const reviewers = Array.from(
      new Set(
        s.reviewers
          .split(/[,\s]+/)
          .map((x) => x.replace(/^@/, ""))
          .filter(Boolean),
      ),
    );

    return h.div(
      target,
      h.p("GitHub will notify these collaborators."),
      h.input
        .class(inputStyle)
        .attrs({ "aria-label": "GitHub usernames", placeholder: "alex, blair" })
        .onMount(focus({}))
        .value(s.reviewers)
        .on("input", (e) => Msg.PullEdit({ patch: { reviewers: e.value } })),
      confirm(
        "Send requests",
        send(PullAction.cases.Request.make({ ...revision(p), reviewers })),
        busy || !reviewers.length,
      ),
    );
  }

  if (m.modal === "Merge pull request") {
    return h.div(
      target,
      Property(h, "Merge into", p.target),
      Property(h, "From", p.branch),
      Property(h, "Method", s.method),
      h.p(
        "This changes the remote branch and may start deployments. GitHub enforces the repository’s branch rules.",
      ),
      confirm(
        "Confirm merge",
        send(PullAction.cases.Merge.make({ ...revision(p), method: s.method })),
        busy || p.draft || p.mergeable === false,
      ),
    );
  }

  return h.div(
    target,
    Property(h, "Decision", verdict(d.event)),
    h.p(d.body),
    d.comments.map((c) =>
      h.div(h.code(c.path + ":" + rangeLabel(c) + " · " + c.side), h.p(c.body)),
    ),
    h.p("Publish this review and its comments on GitHub?"),
    confirm(
      "Publish review",
      send(
        PullAction.cases.Review.make({
          ...revision(p),
          body: d.body,
          event: d.event,
          comments: d.comments,
        }),
      ),
      busy || !ready(p, d) || !canSubmit(d),
    ),
  );
}
