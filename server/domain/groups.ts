import { ungrouped, type Run } from "../../shared/contracts.ts";
import { groupKey, openGroups } from "../../shared/sidebar.ts";
import { snooze } from "./triage.ts";

export function membership(
  runs: readonly Run[],
  name: string,
  now: number,
  key?: string,
) {
  const found = Array.from(openGroups(runs)).find(
    ([, title]) => title === name,
  );

  const id = key ?? found?.[0] ?? crypto.randomUUID();
  const members = runs.filter((r) => !r.archived && groupKey(r) === id);
  const open = members.filter((r) => !r.organization?.settled);

  const order = members.length
    ? Math.min(...members.map((r) => r.grouping?.order ?? r.created))
    : now;

  const joined = Math.max(
    now,
    ...members.map((r) => (r.grouping?.joined ?? r.created) + 1),
  );

  const untils = open.map((r) => r.triage?.snooze?.until);
  const inherit = open.length > 0 && !untils.includes(undefined);

  const until = untils.includes(null)
    ? null
    : Math.max(...untils.map((t) => t ?? 0));

  return (run: Run, index: number): Run => {
    if (
      (run.organization?.group ?? "") === name &&
      (!key || groupKey(run) === key)
    )
      return run;

    const next = {
      ...run,
      sidebarPosition: null,
      organization: { ...(run.organization ?? ungrouped), group: name },
      grouping: name ? { id, joined: joined + index, order } : null,
    };

    if (
      !name ||
      !inherit ||
      run.archived ||
      run.organization?.settled ||
      run.status === "waiting" ||
      (until !== null && until <= now)
    )
      return next;

    return snooze(next, until, run.entries.length, now);
  };
}

export function joinGroup(
  runs: readonly Run[],
  key: string | undefined,
  now: number,
) {
  if (!key) return (run: Run) => run;

  const name = runs.find((r) => !r.archived && groupKey(r) === key)
    ?.organization?.group;

  if (!name)
    throw Error(
      "The group no longer exists. Copy your message into a new draft.",
    );
  const join = membership(runs, name, now, key);

  return (run: Run) => join(run, 0);
}
