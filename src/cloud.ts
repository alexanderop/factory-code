import { type CloudPlan, type Run } from "./contracts.ts";
import { type Model, Msg, send } from "./model.ts";
import { type H, ui } from "./ui.ts";
import "./cloud.css";

export function cloudConfirmation(h: H, m: Model, plan: CloudPlan) {
  const { button, icon, row } = ui(h);
  const existing = plan.issue > 0;
  const dispatch = plan.dispatch;
  return h.div
    .class("cloud-confirm")
    .children(
      h.div
        .class("line")
        .children(
          icon("Cloud", 18),
          h.strong(plan.repo),
          h.span.class("cloud-tag").children(plan.visibility),
        ),
      row("GitHub account", "@" + plan.login),
      row(
        "Workflow",
        (dispatch?.workflow ?? "factory.yml") + " · " + plan.branch,
      ),
      row(
        "Trigger",
        dispatch
          ? "workflow_dispatch · " + dispatch.input
          : (existing ? "Issue #" + plan.issue : "New issue") + " · factory:go",
      ),
      h.div
        .class("issue-preview")
        .children(
          !dispatch && h.strong(plan.title),
          plan.body && h.p(plan.body),
        ),
      h.p
        .class("notice")
        .children(
          dispatch
            ? "This sends the request to GitHub as workflow input. It can appear in run logs. No issue will be created."
            : existing
              ? "Adds the label to this existing issue. Its current text and owner comments are the request."
              : plan.visibility === "public"
                ? "The title and message above will be published as a public GitHub issue."
                : "The title and message above will be posted to this repository as a new issue.",
        ),
      h.p
        .class("muted")
        .children(
          "The workflow uses the default branch and its own credentials. It can incur Actions and agent costs, push a branch and open a pull request. Local edits, drafts and global instructions stay here.",
        ),
      h.div
        .class("actions")
        .children(
          button("Cancel", Msg.Close(), undefined, "btn", m.busy),
          button(
            m.busy
              ? "Submitting…"
              : dispatch
                ? "Run workflow"
                : existing
                  ? "Label issue and run"
                  : "Create issue and run",
            send({ _tag: "StartCloud", token: plan.token }),
            "Cloud",
            "btn primary",
            m.busy || !m.online,
          ),
        ),
    );
}

export function cloudCard(h: H, m: Model, r: Run) {
  const c = r.cloud!;
  const { button, icon } = ui(h);
  const link = (title: string, path: string) =>
    h.a
      .class("github-link")
      .attrs({
        href: "https://github.com/" + c.repo + "/" + path,
        target: "_blank",
        rel: "noopener noreferrer",
      })
      .children(title, icon("ArrowUpRight", 13));
  return h.article
    .class("cloud-card")
    .children(
      h.div
        .class("apart")
        .children(
          h.strong.class("line").children(icon("Cloud", 18), "GitHub Actions"),
          h.span.class("cloud-tag", r.status).children(c.phase),
        ),
      h.div
        .class("cloud-meta")
        .children(
          c.repo,
          " · ",
          r.branch,
          " · " + (c.dispatch?.workflow ?? "factory:go"),
        ),
      h.p(c.summary || "Submitting the request to GitHub…"),
      h.div
        .class("cloud-links")
        .children(
          !c.dispatch &&
            (c.issue > 0
              ? link("Issue #" + c.issue, "issues/" + c.issue)
              : link("Issues", "issues")),
          c.runId
            ? link("Run log", "actions/runs/" + c.runId)
            : link(
                "Workflow",
                "actions/workflows/" + (c.dispatch?.workflow ?? "factory.yml"),
              ),
          c.pr && link("PR #" + c.pr, "pull/" + c.pr),
          (c.issue > 0 || !!c.runId) &&
            button(
              "Refresh status",
              send({ _tag: "RefreshCloud", id: r.id }),
              "RefreshCw",
              "plain",
              m.busy || !m.online || c.phase === "Submitting",
            ),
        ),
      h.small(
        "GitHub runs the published workflow. The blueprint here is a local reference.",
      ),
    );
}
