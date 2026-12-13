import { ThreadItem } from "../../components/ThreadItem.ts";
import type { Run } from "../../../shared/contracts.ts";
import { Msg, type Model } from "../../app/model.ts";
import { statusLabel, type H } from "../../app/ui.ts";

function threadLabel(run: Run) {
  if (run.status === "waiting") return "Approval";

  if (run.status === "completed") return "Done";

  return statusLabel(run);
}

function locationOf(run: Run) {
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

  return { locationIcon: "GitBranch", location: run.branch } as const;
}

export function ThreadList(h: H, m: Model, runs: readonly Run[], list: string) {
  const projects = new Map(m.data.projects.map((p) => [p.id, p.name]));

  return runs.map((r) =>
    ThreadItem(h, {
      key: list + "-" + r.id,
      props: {
        id: r.id,
        title: r.title,
        updated: r.updated,
        selected: r.id === m.thread,
        project: projects.get(r.project) ?? "",
        status: r.status,
        label: threadLabel(r),
        workflow: r.factory.path && r.factory.name,
        ...locationOf(r),
      },
      onEmit: { Selected: ({ id }) => Msg.Select({ id }) },
    }),
  );
}
