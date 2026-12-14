import { createHash } from "node:crypto";
import type { Action, Run } from "../../../shared/contracts.ts";
import {
  hostsPermissions,
  permissionNames,
  type Approval,
  type PermissionChoice,
} from "../../../shared/permissions.ts";
import type { Store, RequestPermission } from "../../ports.ts";
import { append, entry } from "./events.ts";

function ruleKey(run: Run, job: Approval) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        run.id,
        run.cwd,
        run.workspaceVersion,
        run.permission,
        job.provider,
        job.worker,
        job.title,
        job.details,
        job.reason,
        job.scope,
        ...(job.commandScope ? [job.commandScope] : []),
      ]),
    )
    .digest("hex");
}

// Pending tool inputs and reply callbacks only exist for the life of one provider process.
export function permissionService(store: Pick<Store, "save" | "get">) {
  const pending = new Map<
    string,
    {
      request: Approval;
      reply: (choice: PermissionChoice, answer?: string) => void;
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
      const job = { ...detail, id, key, worker, provider, created: Date.now() };

      const rule =
        !job.form &&
        !run.paired &&
        run.requestPolicy !== "ask" &&
        job.details &&
        run.toolRules?.find((r) => r.key === ruleKey(run, job));

      if (rule || run.requestPolicy === "deny") {
        let cancelled = false;
        queueMicrotask(() => {
          if (cancelled || closed || signal.aborted) return;
          const current = store.get(id);

          const stillAllowed =
            !!rule &&
            (current.requestPolicy ?? "rules") === "rules" &&
            current.status === "running" &&
            current.toolRules?.some(
              (r) => r.key === rule.key && r.decision === "allow",
            );

          try {
            if (stillAllowed && current.execution)
              store.save({
                ...current,
                execution: { ...current.execution, approval: true },
              });
            reply(stillAllowed ? "allow" : "deny");
            store.save(
              append(
                store.get(id),
                entry(
                  current.stage,
                  "log",
                  (stillAllowed
                    ? "Approved by policy · "
                    : "Denied by policy · ") + job.title,
                ),
              ),
            );
          } catch {
            return;
          }
        });

        return () => {
          cancelled = true;
        };
      }

      if (run.execution)
        store.save({ ...run, execution: { ...run.execution, approval: true } });
      owned.add(key);
      pending.set(key, {
        request: job,
        signal,
        reply: (choice, answer) => {
          if (answer === undefined) reply(choice);
          else reply(choice, answer);
          owned.delete(key);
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
    answer,
    remember,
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

    if (
      remember &&
      (run.paired ||
        job.request.form ||
        !job.request.details ||
        choice === "session" ||
        (run.toolRules?.length ?? 0) >= 50)
    )
      throw Error("This request requires an individual decision.");

    const rules =
      remember && choice !== "session"
        ? [
            ...(run.toolRules ?? []),
            {
              key: ruleKey(run, job.request),
              description: [
                job.request.provider,
                job.request.title,
                job.request.scope,
                job.request.details,
              ]
                .join(" · ")
                .slice(0, 2000),
              decision: choice,
            },
          ]
        : undefined;

    try {
      job.reply(choice, answer);
      pending.delete(key);

      // A reply may start a command immediately. Keep the durable marker
      // until the worker returns a report, even after its prompt closes.
      const patch = rules ? { toolRules: rules } : {};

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
            (rules ? label + " by new thread rule" : label) +
              " · " +
              job.request.title +
              " · " +
              job.request.worker,
          ),
          patch,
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
    editRule,
    policy,
  }: Extract<Action, { _tag: "SetPermission" }>) {
    const run = store.get(id);

    if (policy) {
      if (
        !hostsPermissions(run) ||
        run.paired ||
        run.archived ||
        mode !== expected ||
        (run.permission ?? "standard") !== expected ||
        editRule
      )
        throw Error("Policy changed. Review permissions.");
      store.save(
        append(
          run,
          entry(run.stage, "log", "Tool request policy · " + policy),
          { requestPolicy: policy },
        ),
      );

      return id;
    }

    if (editRule) {
      const { key, decision } = editRule;

      if (
        !hostsPermissions(run) ||
        run.paired ||
        run.archived ||
        mode !== expected ||
        (run.permission ?? "standard") !== expected ||
        !run.toolRules?.some((rule) => rule.key === key)
      )
        throw Error("Rule changed. Reopen permissions.");

      const toolRules = run.toolRules.flatMap((rule) =>
        rule.key !== key
          ? [rule]
          : decision === "ask"
            ? []
            : [{ ...rule, decision }],
      );

      store.save(
        append(
          run,
          entry(run.stage, "log", "Updated thread rule · " + decision),
          { toolRules },
        ),
      );

      return id;
    }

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
        { permission: mode, toolRules: [], requestPolicy: "rules" },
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
