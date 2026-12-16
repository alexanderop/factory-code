import { blocked, visibleStatus } from "../../../shared/factoryRun.ts";
import { needsAnswer } from "../../../shared/questions.ts";
import { localStageName } from "../studio/runPath.ts";
import { modelTitle } from "../models/catalog.ts";
import type { Heading } from "./organization.ts";
import { quickButton, rowArrows } from "./ordering.ts";
import { workspaces, type Run } from "../../../shared/contracts.ts";
import { unread } from "../../../shared/attention.ts";
import { watching } from "../../../shared/watches.ts";
import { linkedPulls, localThread } from "../../../shared/linkedPulls.ts";
import { ThreadItem } from "../../components/ThreadItem.ts";
import { Msg, type Model } from "../../app/model.ts";
import { reveal } from "../../app/picker.ts";
import { statusLabel, type H } from "../../app/ui.ts";

function age(updated: number, now: number) {
  const minutes = Math.floor((now - updated) / 60000);

  if (minutes < 1) return "now";

  if (minutes < 60) return minutes + "m";

  if (minutes < 1440) return Math.floor(minutes / 60) + "h";

  return Math.floor(minutes / 1440) + "d";
}

function threadLabel(run: Run) {
  if (run.triage?.snooze) {
    const until = run.triage.snooze.until;

    return until
      ? new Date(until).toLocaleString(undefined, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : "Indefinite";
  }

  if (run.organization?.settled && run.triage?.reason)
    return "Auto · " + run.triage.reason;

  if (blocked(run)) return "Blocked";

  if (needsAnswer(run)) return "Needs input";

  if (run.status === "waiting") return "Approval";

  if (
    watching(run).length &&
    run.status !== "running" &&
    run.status !== "failed" &&
    run.status !== "interrupted"
  )
    return "Watching";

  if (run.status === "running" && run.factory.path && !run.cloud) {
    const stage = run.factory.steps.find((s) => s.id === run.stage);

    if (stage) return localStageName(run.factory, stage);
  }

  if (run.status === "completed") return "Done";

  return statusLabel(run);
}

export function locationOf(run: Run) {
  if (run.folder)
    return {
      locationIcon: "Folder",
      location: run.cwd.split("/").at(-1) || "Local folder",
    } as const;

  if (run.cloud)
    return {
      locationIcon: "Cloud",
      location:
        "GitHub Actions" + (run.cloud.issue ? " · #" + run.cloud.issue : ""),
    } as const;

  if (run.remote)
    return {
      locationIcon: "Server",
      location: run.remote.name + " · " + run.branch,
    } as const;

  const refs = linkedPulls(run)
    .map((p) => "#" + p.number)
    .join(" ");

  const branch = refs ? refs + " · " + run.branch : run.branch;

  return {
    locationIcon: "GitBranch",
    location: run.comparison
      ? modelTitle(run.comparison) + " · " + branch
      : branch,
  } as const;
}

export function ThreadList(
  h: H,
  m: Model,
  runs: readonly Run[],
  group: Heading,
) {
  const projects = new Map(workspaces(m.data).map((p) => [p.id, p]));

  function dropCount(r: Run) {
    if (
      m.busy ||
      (!localThread(r) &&
        (!r.remote?.interactive || !r.remote.version || r.archived)) ||
      r.provider === "example"
    )
      return -1;

    const files =
      r.id === m.thread ? m.attachments : m.drafts[r.id]?.attachments;

    return (
      (files?.length ?? 0) + m.uploads.filter((u) => u.owner === r.id).length
    );
  }

  return runs.map((r, index) => {
    const awaiting = m.data.approvals?.some((a) => a.id === r.id);

    const location = locationOf(r);

    const local =
      location.locationIcon === "GitBranch" && location.location === r.branch;

    const label =
      (m.thread !== r.id &&
      (m.drafts[r.id]?.text || m.drafts[r.id]?.attachments?.length)
        ? "Draft · "
        : "") + (awaiting ? "Approval" : threadLabel(r));

    const showTime = label === "Done" || label === "Ready";

    const project = projects.get(r.project);

    const item = ThreadItem(h, {
      key: "sidebar-" + r.id,
      props: {
        id: r.id,
        title: r.title,
        issue: r.issueLinks?.items[0] ?? null,
        related: Math.max(0, (r.issueLinks?.items.length ?? 0) - 1),
        updated: r.updated,
        unread: unread(r),
        selected: r.id === m.thread,
        dropCount: dropCount(r),
        sidebar: !r.archived,
        marked: m.marked.includes(r.id),
        project: project?.name ?? "",
        ...(project?.profile && { profile: project.profile }),
        ...(project?.image && { image: project.image }),
        status: visibleStatus(r, awaiting),
        label,
        age: showTime ? age(r.updated, m.sidebarNow) : "",
        pinned: !!r.organization?.pinned,
        environment: local ? (r.inPlace ? "Local" : "Worktree") : "",
        terminal: m.runningShells.some((shell) => shell.id === r.id),
        delegated: !!r.delegation,
        workflow: r.factory.path && r.factory.name,
        ...location,
      },
      onEmit: {
        Selected: ({ id, mark, range }) =>
          mark ? Msg.Mark({ id, range }) : Msg.Select({ id }),
      },
    });

    const row = h.div
      .key(r.id)
      .class(!r.archived && "sidebar-row")
      .attr("data-row", r.archived ? undefined : r.id)
      .attr("role", "group")
      .attr("aria-label", r.title)
      .children(
        item,
        !r.archived &&
          (m.arranging
            ? rowArrows(
                h,
                m,
                group,
                r,
                group.collapsed ? group.rows.indexOf(r) : index,
                true,
              )
            : quickButton(h, m, r)),
      );

    return m.thread === r.id ? row.onMount(reveal({})) : row;
  });
}
