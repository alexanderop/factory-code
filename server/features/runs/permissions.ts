import type { Action } from "../../../shared/contracts.ts";
import {
  hostsPermissions,
  permissionNames,
  type Approval,
  type PermissionChoice,
} from "../../../shared/permissions.ts";
import type { Store, RequestPermission } from "../../ports.ts";
import { append, entry } from "./events.ts";

// Pending tool inputs and reply callbacks only exist for the life of one provider process.
export function permissionService(store: Pick<Store, "save" | "get">) {
  const pending = new Map<
    string,
    {
      request: Approval;
      reply: (choice: PermissionChoice) => void;
      signal: AbortSignal;
    }
  >();

  const relayed = new Map<string, readonly Approval[]>();
  const listeners = new Set<() => void>();

  function publish() {
    for (const fn of listeners) fn();
  }

  function open(
    id: string,
    signal: AbortSignal,
    worker: string,
    provider: string,
  ) {
    const owned = new Set<string>();
    let closed = false;

    function close() {
      closed = true;
      signal.removeEventListener("abort", close);
      let changed = false;

      for (const key of owned) if (pending.delete(key)) changed = true;
      owned.clear();

      if (changed) publish();
    }

    signal.addEventListener("abort", close, { once: true });

    const request: RequestPermission = (detail, reply) => {
      if (
        closed ||
        signal.aborted ||
        owned.size >= 12 ||
        detail.details.length +
          detail.reason.length +
          detail.title.length +
          detail.scope.length >
          128 * 1024
      )
        throw Error("Permission request unavailable or too large.");
      const run = store.get(id);

      if (!hostsPermissions(run) || run.status !== "running" || run.archived)
        throw Error("Agent is no longer running.");
      const key = crypto.randomUUID();
      owned.add(key);
      pending.set(key, {
        request: { ...detail, id, key, worker, provider, created: Date.now() },
        signal,
        reply: (choice) => {
          owned.delete(key);
          reply(choice);
        },
      });
      publish();

      return () => {
        owned.delete(key);

        if (pending.delete(key)) publish();
      };
    };

    return { request, close };
  }

  function decide({
    id,
    key,
    choice,
  }: Extract<Action, { _tag: "DecidePermission" }>) {
    const job = pending.get(key);

    if (!job || job.request.id !== id || job.signal.aborted)
      throw Error(
        "This permission request has expired or was already answered.",
      );

    if (choice === "session" && !job.request.session)
      throw Error("This provider requires a one-time decision.");
    const run = store.get(id);

    if (run.status !== "running" || run.archived || !hostsPermissions(run))
      throw Error("This thread is no longer running.");
    pending.delete(key);

    try {
      job.reply(choice);

      const label = {
        deny: "Denied",
        session: "Allowed for this agent session",
        allow: "Approved",
      }[choice];

      store.save(
        append(
          store.get(id),
          entry(
            run.stage,
            "log",
            label + " · " + job.request.title + " · " + job.request.worker,
          ),
        ),
      );
    } finally {
      publish();
    }

    return id;
  }

  function change({
    id,
    mode,
    expected,
  }: Extract<Action, { _tag: "SetPermission" }>) {
    const run = store.get(id);

    if (
      !hostsPermissions(run) ||
      run.archived ||
      run.status === "running" ||
      run.status === "waiting" ||
      run.queue?.items.length
    )
      throw Error(
        "Finish the current run and clear queued requests before changing permissions.",
      );

    if ((run.permission ?? "standard") !== expected)
      throw Error("Permissions changed. Review the current mode.");
    store.save(
      append(
        run,
        entry(run.stage, "log", "Permissions · " + permissionNames[mode]),
        { permission: mode },
      ),
    );

    return id;
  }

  return {
    open,
    decide,
    change,
    snapshot: () => [
      ...Array.from(pending.values(), (j) => j.request),
      ...Array.from(relayed.values()).flat(),
    ],
    outstanding: (id: string, key: string) =>
      relayed.get(id)?.find((job) => job.key === key),
    relay(id: string, jobs: readonly Approval[]) {
      const current = relayed.get(id);

      if (!jobs.length) {
        if (!relayed.delete(id)) return;
      } else {
        if (JSON.stringify(current) === JSON.stringify(jobs)) return;
        relayed.set(id, jobs);
      }

      publish();
    },
    subscribe(fn: () => void) {
      listeners.add(fn);

      return () => listeners.delete(fn);
    },
  };
}
