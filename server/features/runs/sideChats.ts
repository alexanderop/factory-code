import { Action, type Run } from "../../../shared/contracts.ts";
import { GitRequest } from "../../../shared/git.ts";
import { canAsk, sideAgent, unused } from "../../../shared/sideChats.ts";
import { branchPoint } from "../../../shared/forks.ts";
import { checkChoice, modelOptions } from "../../../shared/models.ts";
import { chatFactory } from "../../domain/chatFactory.ts";
import { referencedRuns } from "./context.ts";
import { followUp } from "./queue.ts";
import { append, entry } from "./events.ts";
import type { Execution, ProjectFiles, Store } from "../../ports.ts";

export function sideChats(
  store: Store,
  files: ProjectFiles,
  workers: Execution,
  launch: (run: Run) => string,
) {
  return (
    action: Extract<Action, { _tag: "SideChat" | "DeleteSide" | "Delegate" }>,
  ) => {
    const parent = store.get(action.id);

    if ("unused" in action) {
      if (
        !parent.sideChat ||
        parent.updated !== action.version ||
        parent.status === "running" ||
        parent.status === "waiting" ||
        (action.unused && !unused(parent))
      )
        throw Error("The side chat changed. Reopen it before deleting.");
      store.deleteSide(parent.id);

      return parent.id;
    }

    if (
      parent.remote ||
      !canAsk(parent) ||
      action.expected !== branchPoint(parent, null) ||
      action.provider === "example"
    )
      throw Error("Choose an available local parent thread.");

    if (workers.available && !workers.available(parent))
      throw Error("Restore the parent folder before starting a side chat.");
    const { runs, providers } = store.state();
    const agent = sideAgent(parent, action.provider, action.model);
    checkChoice(action);
    checkChoice(agent);

    if (action.attachments?.length) files.verifyUploads(action.attachments);
    referencedRuns(runs, parent.id, action.prompt, action.threadAccess);
    const id = (parent.paired ? "remote-" : "") + crypto.randomUUID();
    const now = Date.now();

    // Inherit stable conversation text, never an in-flight gate or another
    // request's file paths, access grants, automation or tool payloads.
    const end = parent.entries.findLastIndex(
      (e) => e.kind === "result" || e.kind === "answer" || !!e.compaction,
    );

    const start = Math.max(
      parent.entries.findLastIndex((e) => !!e.compaction),
      parent.entries.findLastIndex((e) => e.newSession) + 1,
    );

    const inherited = parent.entries.slice(start, end + 1).flatMap((e) =>
      e.compaction
        ? [e]
        : !e.compactRequest &&
            ["request", "result", "steer", "answer", "route"].includes(e.kind)
          ? [
              {
                kind: e.kind,
                text: e.text,
                stage: e.stage,
                time: e.time,
                duration: e.duration,
              },
            ]
          : [],
    );

    const fresh: Run = {
      id,
      ...(parent.paired ? { paired: parent.paired } : undefined),
      permission: parent.permission ?? "standard",
      project: parent.project,
      title: "Side chat",
      status: "ready",
      created: now,
      updated: now,
      archived: false,
      sideChat: {
        parent: parent.id,
        start: inherited.length,
        withParent: false,
      },
      ...agent,
      ...modelOptions(action.effort, action.speed),
      stage: "",
      factory: chatFactory(agent.provider),
      entries: inherited,
      diff: "",
      instructions: parent.instructions ?? "",
      instructionSource: parent.instructionSource ?? "",
      cwd: parent.cwd,
      branch: parent.branch,
      base: parent.base,
      inPlace: !!parent.inPlace,
      folder: !!parent.folder,
    };

    const run = parent.design ? { ...fresh, design: parent.design } : fresh;

    if (Action.guards.Delegate(action)) {
      const project = store
        .state()
        .projects.find((p) => p.id === parent.project);

      if (
        parent.design ||
        !action.prompt.trim() ||
        !providers.includes(agent.provider) ||
        (action.isolated && (!project || project.folder || parent.folder))
      )
        throw Error(
          "Choose an installed provider, task and available workspace.",
        );
      const { sideChat: _side, ...thread } = run;

      const delegated: Run = {
        ...thread,
        title: action.prompt.trim().split("\n")[0].slice(0, 64),
        delegation: { parent: parent.id, isolated: action.isolated },
        origin: {
          thread: parent.id,
          title: parent.title,
          root: parent.origin?.root ?? parent.id,
          reply: inherited.length - 1,
        },
      };

      const next = followUp(delegated, { ...action, ...agent }, providers);

      if (action.isolated && project) {
        const head = files.review(parent, GitRequest.cases.Status.make({}))
          .history[0]?.sha;

        if (!head) throw Error("Commit the workspace first.");

        return launch({
          ...next,
          ...files.checkout(project, id, head),
          folder: false,
          inPlace: false,
        });
      }

      return launch(next);
    }

    if (!action.prompt.trim() && !action.attachments?.length) {
      store.save(run);

      return id;
    }

    return launch(followUp(run, { ...action, ...agent }, providers));
  };
}

export function cascadeSideChats(
  runs: readonly Run[],
  parents: readonly Run[],
  interrupt?: (id: string) => void,
) {
  const updates = new Map(
    parents
      .values()
      .filter((r) => !r.sideChat)
      .map((r) => [r.id, r]),
  );

  const rows = [...parents];

  for (const chat of runs) {
    const info = chat.sideChat;

    if (!info) continue;
    const parent = updates.get(info.parent);

    if (
      !parent ||
      parent.archived === chat.archived ||
      (!parent.archived && !info.withParent)
    )
      continue;
    let next = chat;

    if (
      parent.archived &&
      (chat.status === "running" || chat.status === "waiting")
    ) {
      interrupt?.(chat.id);
      next = append(
        chat,
        entry(chat.stage, "log", "Stopped when the parent was archived."),
        { status: "cancelled" },
      );
    }

    const queue = next.queue;

    if (queue?.items.length)
      next = {
        ...next,
        queue: { revision: queue.revision + 1, items: [], paused: false },
      };
    rows.push({
      ...next,
      archived: parent.archived,
      sideChat: { ...info, withParent: parent.archived },
      sidebarVersion: crypto.randomUUID(),
    });
  }

  return rows;
}
