import type { Run } from "../../../shared/contracts.ts";
import { localThread } from "../../../shared/linkedPulls.ts";
import {
  parseIssue,
  type LinkedIssue,
  type IssueRef,
  type IssueSnapshot,
} from "../../../shared/issues.ts";

export function changeIssue(
  run: Run,
  url: string,
  operation: "link" | "primary" | "unlink" | "agent" | "detected",
): Run {
  if (!localThread(run)) throw Error("Choose an unarchived local thread.");
  const ref = parseIssue(url);

  if (!ref) throw Error("Enter a Jira Cloud, GitHub or Linear issue URL.");
  const { items, dismissed } = run.issueLinks ?? { items: [], dismissed: [] };
  const old = items.find((i) => i.url === ref.url);
  const rest = items.filter((i) => i !== old);

  if (operation === "unlink") {
    if (!old) return run;

    return {
      ...run,
      issueLinks: { items: rest, dismissed: [...dismissed, ref.url] },
    };
  }

  if (operation === "primary") {
    if (!old) throw Error("This issue is no longer linked.");

    return { ...run, issueLinks: { items: [old, ...rest], dismissed } };
  }

  if (old || (operation !== "link" && dismissed.includes(ref.url))) return run;

  if (items.length >= 24) {
    if (operation === "link") throw Error("A thread can link up to 24 issues.");

    return run;
  }

  const item: LinkedIssue = {
    ...ref,
    source: operation === "link" ? "manual" : operation,
  };

  return {
    ...run,
    issueLinks: {
      items: [...items, item],
      dismissed: dismissed.filter((d) => d !== ref.url),
    },
  };
}

export function detectIssues(run: Run, text: string) {
  if (!localThread(run)) return run;
  let next = run;

  for (const [raw] of text.matchAll(/https:\/\/[^\s<>"'`]+/gi)) {
    const ref = parseIssue(raw.replace(/[.,;:!?)}\]]+$/, ""));

    if (ref) next = changeIssue(next, ref.url, "detected");

    if (next.issueLinks?.items.length === 24) break;
  }

  return next;
}

export type SnapshotWrite = { url: string; snapshot: IssueSnapshot };

export function captureIssue(
  run: Run,
  ref: IssueRef,
  snapshot: IssueSnapshot,
  via: "agent" | "GitHub",
): Run {
  const links = run.issueLinks;

  if (!links?.items.some((i) => i.url === ref.url))
    throw Error("This issue is no longer linked.");

  return {
    ...run,
    issueLinks: {
      ...links,
      items: links.items.map((i) => {
        if (i.url !== ref.url) return i;
        const { status: _, ...item } = i;

        const updated = {
          ...item,
          via,
          title: snapshot.title,
          captured: Math.max(Date.now(), (i.captured ?? 0) + 1),
        };

        return snapshot.status
          ? { ...updated, status: snapshot.status }
          : updated;
      }),
    },
  };
}
