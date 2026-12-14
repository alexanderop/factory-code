import { issueLabel } from "../../../shared/issues.ts";
import { matchRank } from "../../../shared/projectPicker.ts";
import { workspaces } from "../../../shared/contracts.ts";
import { linkedPulls, pullKey, pullUrl } from "../../../shared/linkedPulls.ts";
import type { Model } from "../../app/model.ts";

export function findThreads(m: Model) {
  const runs =
    m.modal === "Run history"
      ? m.data.runs
      : m.data.runs.filter((r) => !r.archived && !r.sideChat);

  return matchThreads(m, runs, m.query, m.modal === "Command palette");
}

export function matchThreads(
  m: Model,
  runs: Model["data"]["runs"],
  query: string,
  allowFuzzy: boolean,
) {
  const terms = Array.from(
    query.toLowerCase().matchAll(/"([^"]+)"|([^\s"]+)/g),
    (match) => match[1] ?? match[2],
  );

  if (!terms.length) return runs;
  const fuzzy = allowFuzzy && !query.includes('"');
  const projects = new Map(workspaces(m.data).map((p) => [p.id, p.name]));

  return runs.filter((run) => {
    const fields = [
      run.title,
      run.branch,
      projects.get(run.project) ?? "",
      ...(run.issueLinks?.items ?? []).flatMap((i) => [
        i.key,
        issueLabel(i),
        i.title ?? "",
        i.tracker,
        i.url,
      ]),
      ...linkedPulls(run).flatMap((p) => [
        pullKey(p),
        pullUrl(p),
        p.title ?? "",
      ]),
    ].map((s) => s.toLowerCase());

    return terms.every(
      (term) =>
        fields.some((s) => s.includes(term)) ||
        (fuzzy && Number.isFinite(matchRank(run.title, term))) ||
        run.entries
          .slice(run.sideChat?.start ?? 0)
          .some((e) => e.text.toLowerCase().includes(term)),
    );
  });
}
