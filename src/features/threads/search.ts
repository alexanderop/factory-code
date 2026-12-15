import { issueLabel } from "../../../shared/issues.ts";
import { matchRank } from "../../../shared/projectPicker.ts";
import { workspaces, type Run } from "../../../shared/contracts.ts";
import { linkedPulls, pullKey, pullUrl } from "../../../shared/linkedPulls.ts";
import { Msg, type Model } from "../../app/model.ts";
import type { visibleDrafts } from "../drafts/sessions.ts";

export interface SearchExcerpt {
  source: string;
  before: string;
  query: string;
  after: string;
}

export interface ThreadMatch {
  run: Run;
  excerpt?: SearchExcerpt & { entry: number };
}

export function selectMatch({ run, excerpt }: ThreadMatch) {
  return Msg.Select({
    id: run.id,
    ...(excerpt && { match: { entry: excerpt.entry, query: excerpt.query } }),
  });
}

function snippet(text: string, term: string) {
  const start = text.toLowerCase().indexOf(term);

  if (start < 0) return;
  const end = start + term.length;

  return {
    before:
      (start > 16 ? "…" : "") + text.slice(Math.max(0, start - 16), start),
    query: text.slice(start, end),
    after: text.slice(end, end + 72) + (text.length > end + 72 ? "…" : ""),
  };
}

function excerptAt(run: Run, term: string): ThreadMatch["excerpt"] {
  for (
    let entry = run.sideChat?.start ?? 0;
    entry < run.entries.length;
    entry++
  ) {
    const { kind, text } = run.entries[entry];
    const hit = snippet(text, term);

    if (!hit) continue;

    return {
      entry,
      source:
        kind === "request" || kind === "steer"
          ? "You"
          : kind === "result"
            ? "Agent"
            : "Activity",
      ...hit,
    };
  }
}

function termsOf(query: string) {
  return Array.from(
    query.toLowerCase().matchAll(/"([^"]+)"|([^\s"]+)/g),
    (match) => match[1] ?? match[2],
  );
}

export function matchDrafts(
  drafts: ReturnType<typeof visibleDrafts>,
  query: string,
) {
  const terms = termsOf(query);
  const fuzzy = !query.includes('"');

  return drafts.flatMap((draft) => {
    const fields = [draft.title, draft.project, draft.group ?? ""].map((s) =>
      s.toLowerCase(),
    );

    let excerpt: SearchExcerpt | undefined;

    for (const term of terms) {
      if (fields.some((s) => s.includes(term))) continue;

      const file = draft.files?.find((f) =>
        f.name.toLowerCase().includes(term),
      );

      const hit = snippet(file?.name ?? draft.text, term);

      if (hit) {
        excerpt ??= { source: file ? "File" : "Draft", ...hit };
      } else if (!fuzzy || !Number.isFinite(matchRank(draft.title, term))) {
        return [];
      }
    }

    return [{ draft, excerpt }];
  });
}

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
): ThreadMatch[] {
  const terms = termsOf(query);

  if (!terms.length) return runs.map((run) => ({ run }));
  const fuzzy = allowFuzzy && !query.includes('"');
  const projects = new Map(workspaces(m.data).map((p) => [p.id, p.name]));

  return runs.flatMap<ThreadMatch>((run) => {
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

    let excerpt: ThreadMatch["excerpt"];

    for (const term of terms) {
      if (fields.some((s) => s.includes(term))) continue;
      const hit = excerptAt(run, term);

      if (hit) {
        excerpt ??= hit;
      } else if (!fuzzy || !Number.isFinite(matchRank(run.title, term))) {
        return [];
      }
    }

    if (!excerpt) return [{ run }];

    // Prefer the whole phrase when adjacent words occur together.
    if (terms.length > 1) excerpt = excerptAt(run, terms.join(" ")) ?? excerpt;

    return [{ run, excerpt }];
  });
}
