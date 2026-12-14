import { workspaces } from "../../../shared/contracts.ts";
import { linkedPulls, pullKey, pullUrl } from "../../../shared/linkedPulls.ts";
import type { Model } from "../../app/model.ts";

export function findThreads(m: Model) {
  const terms = Array.from(
    m.query.toLowerCase().matchAll(/"([^"]+)"|([^\s"]+)/g),
    (match) => match[1] ?? match[2],
  );

  const runs =
    m.modal === "Run history"
      ? m.data.runs
      : m.data.runs.filter((r) => !r.archived && !r.sideChat);

  if (!terms.length) return runs;
  const projects = new Map(workspaces(m.data).map((p) => [p.id, p.name]));

  return runs.filter((run) => {
    const fields = [
      run.title,
      run.branch,
      projects.get(run.project) ?? "",
      ...linkedPulls(run).flatMap((p) => [
        pullKey(p),
        pullUrl(p),
        p.title ?? "",
      ]),
    ].map((s) => s.toLowerCase());

    return terms.every(
      (term) =>
        fields.some((s) => s.includes(term)) ||
        run.entries
          .slice(run.sideChat?.start ?? 0)
          .some((e) => e.text.toLowerCase().includes(term)),
    );
  });
}
