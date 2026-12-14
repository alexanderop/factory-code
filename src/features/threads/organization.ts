import { factoryQuestion } from "../../../shared/questions.ts";
import { workspaces } from "../../../shared/contracts.ts";
import { Schema as S } from "effect";
import { unread, needsReview } from "../../../shared/attention.ts";
import { section, rowOrder, groupOrder } from "../../../shared/order.ts";
import { groupKey } from "../../../shared/sidebar.ts";
import type { Run } from "../../../shared/contracts.ts";
import type { Model } from "../../app/model.ts";

export const shelves = ["Working", "Snoozed", "Settled"];
const sections = ["Pinned", "Active", ...shelves];

export function shelfClosed(m: Model, part: string) {
  return (
    m.filter === "Threads" &&
    shelves.includes(part) &&
    (m.folded["shelf/" + part] ?? true)
  );
}

export const SidebarLayout = S.Struct({
  width: S.optionalKey(S.Int),
  pinnedProjects: S.optionalKey(S.Array(S.String)),
  sideMain: S.optionalKey(S.Boolean),
  working: S.Boolean,
  projects: S.Boolean,
});

export const defaultLayout = { working: true, projects: false };
export const pageSize = 10;

export interface Heading {
  readonly key: string;
  readonly title: string;
  readonly section: string;
  readonly group: string;
  readonly project: string;
  readonly more: number;
  readonly name: string;
  readonly collapsed: boolean;
  readonly rows: Run[];
  readonly visible: Run[];
}

export function groups(m: Model) {
  const working = m.layout.working && !m.layout.projects;
  const projects = new Map(workspaces(m.data).map((p) => [p.id, p.name]));

  const visible = m.data.runs.filter(
    (r) =>
      !r.sideChat &&
      (m.filter === "Archived" ? r.archived : !r.archived) &&
      (m.filter !== "Unread" || unread(r)) &&
      (m.filter !== "Inbox" || needsReview(r, m.data.approvals)) &&
      (m.filter !== "Approvals" ||
        (r.status === "waiting" && !factoryQuestion(r))) &&
      (!m.projectFilter || r.project === m.projectFilter) &&
      (!sections.includes(m.filter) || m.filter === section(r, working)),
  );

  const result: Heading[] = [];

  for (const part of m.filter === "Threads" ? sections : [m.filter]) {
    const closed = shelfClosed(m, part);
    const buckets = new Map<string, Run[]>();

    const folders = part === "Active" && m.layout.projects;

    for (const run of visible) {
      if (m.filter === "Threads" && section(run, working) !== part) continue;
      const key = folders ? run.project : groupKey(run);
      const bucket = buckets.get(key) ?? [];
      bucket.push(run);
      buckets.set(key, bucket);
    }

    const ordered = Array.from(buckets.entries());

    if (!folders) ordered.sort((a, b) => groupOrder(a[1]) - groupOrder(b[1]));

    for (const [bucket, rows] of ordered) {
      const group = folders ? "" : bucket;
      const project = folders ? bucket : "";

      if (!folders && (part === "Pinned" || part === "Active"))
        rows.sort(rowOrder(part, group));
      else if (group)
        rows.sort(
          (a, b) =>
            (a.grouping?.joined ?? a.created) -
            (b.grouping?.joined ?? b.created),
        );
      const key = folders ? "project/" + project : part + "/" + group;

      const name = folders
        ? (projects.get(project) ?? project)
        : (rows[0].organization?.group ?? "");

      const collapsed = !!bucket && part !== "Archived" && !!m.folded[key];

      const limit =
        part === "Settled" ? (m.limits[key] ?? pageSize) : rows.length;

      const shown = collapsed ? 0 : limit;

      const page =
        rows.length <= shown
          ? rows
          : rows.filter((r, i) => i < shown || r.id === m.thread);

      result.push({
        key,
        section: part,
        group,
        project,
        more: closed || collapsed ? 0 : rows.length - page.length,
        name,
        title: name ? part + " · " + name : part,
        collapsed,
        rows,
        visible: closed ? [] : page,
      });
    }
  }

  return result;
}
