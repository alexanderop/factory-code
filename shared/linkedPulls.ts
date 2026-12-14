import type { Run } from "./contracts.ts";
import type { LinkedPull, PullRef } from "./pulls.ts";

export function pullKey(p: PullRef) {
  return p.repo.toLowerCase() + "#" + p.number;
}

export function pullUrl(p: PullRef) {
  return "https://github.com/" + p.repo + "/pull/" + p.number;
}

export function validPull(p: PullRef) {
  return (
    /^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i.test(p.repo) &&
    p.repo.length <= 160 &&
    !/\/\.{1,2}$/.test(p.repo) &&
    Number.isSafeInteger(p.number) &&
    p.number > 0 &&
    p.number <= 999999999
  );
}

export function parsePull(input: string, repo = ""): PullRef | undefined {
  const match =
    /^(?:(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+)(?:\/pull\/|#|\/)|#?)([1-9]\d{0,8})(?:\/(?:files|commits|checks))?\/?(?:[?#]\S*)?$/i.exec(
      input.trim(),
    );

  if (!match) return;
  const p = { repo: match[1] ?? repo, number: Number(match[2]) };

  return validPull(p) ? p : undefined;
}

// Older threads stored PRs only in activity. Once links are edited their
// explicit list is authoritative, including an intentionally empty list.
export function linkedPulls(run: Run): readonly LinkedPull[] {
  if (run.pullLinks) return run.pullLinks.items;
  const items = new Map<string, LinkedPull>();

  for (const { pull } of run.entries)
    if (pull && validPull(pull))
      items.set(pullKey(pull), { repo: pull.repo, number: pull.number });

  return Array.from(items.values()).reverse();
}

export function hasPull(run: Run, pull: PullRef) {
  const key = pullKey(pull);

  return linkedPulls(run).some((item) => pullKey(item) === key);
}

export function localThread(run: Run) {
  return !run.remote && !run.cloud && !run.archived;
}
