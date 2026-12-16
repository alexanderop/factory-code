import { branchSession } from "./sessionBranch.ts";
import { modelOptions } from "../../../shared/models.ts";
import { forkFindings } from "../../domain/handoff.ts";
import { branchPoint, canBranch, mergePoint } from "../../../shared/forks.ts";
import { groupKey, openGroups } from "../../../shared/sidebar.ts";
import { linkedPulls } from "../../../shared/linkedPulls.ts";
import type { Action, Run } from "../../../shared/contracts.ts";
import { membership } from "../../domain/groups.ts";
import { chatFactory } from "../../domain/chatFactory.ts";
import type { Execution, Store } from "../../ports.ts";

type Branch = Extract<Action, { _tag: "BranchThread" }>;

function forkGroup(source: Run, child: Run, runs: readonly Run[]) {
  const prior = groupKey(source);

  const name =
    source.organization?.group ||
    source.title
      .replace(/[\r\n]/g, " ")
      .trim()
      .slice(0, 64) ||
    "Forks";

  const used = new Set(openGroups(runs).values());
  let label = name;

  if (!prior)
    for (let n = 2; used.has(label); n++) {
      const suffix = " (" + n + ")";
      label = name.slice(0, 64 - suffix.length) + suffix;
    }

  const join = membership(
    runs,
    label,
    child.created,
    prior || crypto.randomUUID(),
  );

  const { triage: _sleep, ...grouped } = join(child, 1);

  if (prior) return [grouped];

  return [{ ...join(source, 0), sidebarVersion: crypto.randomUUID() }, grouped];
}

export function branchThread(store: Store, workers: Execution, action: Branch) {
  const source = store.get(action.id);
  const { runs, providers } = store.state();
  const { reply, expected } = action;

  if (
    source.remote ||
    !canBranch(source) ||
    branchPoint(source, reply) !== expected ||
    (reply !== null && source.entries[reply]?.kind !== "result")
  )
    throw Error("Choose an available local thread and a completed reply.");

  if (workers.available && !workers.available(source))
    throw Error("Restore the workspace before creating a thread here.");
  const title = action.title.trim();

  if (!title || title.length > 100 || /[\r\n]/.test(title))
    throw Error("Enter a thread title of up to 100 characters.");
  const id = (source.paired ? "remote-" : "") + crypto.randomUUID();
  const now = Date.now();

  const agent = reply === null ? undefined : source.entries[reply].agent;
  const chosen = agent?.provider ?? source.provider;

  const provider =
    chosen === "claude-code" || chosen === "codex"
      ? chosen
      : providers.includes("codex")
        ? "codex"
        : "claude-code";

  const fresh: Run = {
    id,
    title,
    created: now,
    updated: now,
    archived: false,
    status: "ready",
    stage: "",
    diff: "",
    ...(source.paired ? { paired: source.paired } : undefined),
    permission: source.permission ?? "standard",
    project: source.project,
    cwd: source.cwd,
    folder: !!source.folder,
    inPlace: !!source.inPlace,
    branch: source.branch,
    base: source.base,
    provider,
    ...modelOptions(
      agent ? agent.effort : source.effort,
      agent ? agent.speed : source.speed,
    ),
    model: agent?.model ?? (source.provider === "factory" ? "" : source.model),
    instructions: source.instructions ?? "",
    instructionSource: source.instructionSource ?? "",
    origin: {
      thread: source.id,
      title: source.title,
      reply,
      root: source.origin?.root ?? source.id,
    },
    factory: chatFactory(provider),
    entries: [],
  };

  if (reply === null) {
    store.save(fresh);

    return id;
  }

  const entries = source.entries.slice(0, reply + 1);

  // A checkpoint after a later stage in the same factory turn would disclose
  // changes beyond the selected response.
  const next = source.entries
    .slice(reply + 1)
    .find((e) => e.kind === "request" || e.kind === "result");

  const lastRequest = entries.findLastIndex((e) => e.kind === "request");

  const checkpoints = (source.checkpoints ?? [])
    .filter(
      (point) =>
        point.index <= lastRequest &&
        (point.index !== lastRequest || next?.kind !== "result") &&
        point.after,
    )
    .map((point) => ({ ...point, owner: point.owner ?? source.id }));

  const fork: Run = {
    ...fresh,
    nativeSession: branchSession(source, fresh, entries),
    entries,
    checkpoints,
    pullLinks: source.pullLinks ?? {
      items: linkedPulls(source),
      dismissed: [],
    },
  };

  store.saveAll(
    forkGroup(
      source,
      source.design ? { ...fork, design: source.design } : fork,
      runs,
    ),
  );

  return id;
}

export function mergeBack(
  store: Store,
  action: Extract<Action, { _tag: "MergeBack" | "DiscardMerge" }>,
) {
  const source = store.get(action.id);

  if (!("target" in action)) {
    if (!source.pendingMerge || source.pendingMerge.token !== action.token)
      throw Error("Review the current fork context before removing it.");
    store.save({ ...source, pendingMerge: null });

    return source.id;
  }

  const parent = store.get(action.target);
  const point = source.origin?.reply;

  if (
    source.origin?.thread !== parent.id ||
    point === undefined ||
    point === null ||
    action.reply < 0 ||
    mergePoint(source) !== action.reply
  )
    throw Error("Choose a completed reply from a fork of this thread.");

  if (
    !canBranch(parent) ||
    parent.status === "waiting" ||
    parent.status === "running" ||
    parent.queue?.items.length
  )
    throw Error(
      "Finish work in the parent and clear its queue before merging back.",
    );

  if (parent.pendingMerge && parent.pendingMerge.source !== source.id)
    throw Error(
      "The parent already has context from another fork. Send it or remove it first.",
    );

  if ((parent.pendingMerge?.token ?? "") !== action.token)
    throw Error("Fork context changed. Review the parent thread.");
  const text = forkFindings(source.entries.slice(point + 1, action.reply + 1));
  store.save({
    ...parent,
    pendingMerge: {
      source: source.id,
      title: source.title,
      token: crypto.randomUUID(),
      through: action.reply,
      text,
    },
  });

  return parent.id;
}
