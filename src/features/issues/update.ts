import { syncSurface } from "../workspacePanel/state.ts";
import { Workspace } from "../../app/definition.ts";
import { selected } from "../../app/model.ts";
import { closedIssue } from "./state.ts";

export const issueUpdates = {
  ShowIssue: Workspace.update("ShowIssue", ($, { url }) => {
    if (!url) return syncSurface({ ...$.model, issue: closedIssue });
    const m = $.model;
    const run = selected(m);

    if (!run?.issueLinks?.items.some((i) => i.url === url)) return m;

    return syncSurface({
      ...m,
      modal: "",
      query: "",
      section: "Activity",
      issue:
        m.issue.open && m.issue.result?.url === url
          ? m.issue
          : { ...closedIssue, open: true, pinned: m.issue.pinned, url },
    });
  }),
  IssueView: Workspace.update("IssueView", ($, { mode }) => {
    const m = $.model;
    const issue = m.issue;

    if (mode === "refresh")
      return $.evolve({ issue: { ...issue, attempt: issue.attempt + 1 } });

    if (mode === "pin")
      return $.evolve({ issue: { ...issue, pinned: !issue.pinned } });

    if (mode === "draft") {
      const items = selected(m)?.issueLinks?.items;
      const item = items?.find((i) => i.url === issue.url) ?? items?.[0];

      if (!item) return m;

      const request =
        "Read " +
        item.url +
        " using the tracker MCP and refresh this thread’s issue details with factory_code link_issue. Include the description, acceptance criteria and relevant comments. Do not edit the ticket or code.";

      return syncSurface({
        ...m,
        draft: [m.draft, request].filter(Boolean).join("\n\n"),
        recall: -1,
        draftEpoch: m.draftEpoch + 1,
        issue: closedIssue,
      });
    }

    return $.evolve({ issue: { ...issue, comments: mode === "comments" } });
  }),
  IssueLoaded: Workspace.update("IssueLoaded", ($, { result }) => {
    const m = $.model;
    const items = selected(m)?.issueLinks?.items;
    const item = items?.find((i) => i.url === m.issue.url) ?? items?.[0];

    if (
      !m.issue.open ||
      m.thread !== result.id ||
      item?.url !== result.url ||
      m.issue.attempt !== result.attempt ||
      (item.captured ?? 0) !== result.revision
    )
      return m;

    return $.evolve({ issue: { ...m.issue, result } });
  }),
};
