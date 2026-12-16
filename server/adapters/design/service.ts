import { Task } from "../../../shared/tasks.ts";
import { explain } from "../../domain/errors.ts";
import { designChanges } from "../../../shared/designChanges.ts";
import { readReview, reviewTask } from "./review.ts";
import { randomUUID } from "node:crypto";
import {
  DesignAction,
  type DesignRequest,
  type DesignReply,
  type Book,
  needsStyle,
} from "../../../shared/design.ts";
import { scratchId } from "../../../shared/contracts.ts";
import type { Store } from "../../ports.ts";
import { changedSources, inspectEvidence } from "./evidence.ts";
import { designAgent, readResearch } from "./agent.ts";

// Own jobs at the workspace server so changing tabs does not discard paid work.
export function designJobs(store: Store, generate = designAgent) {
  const jobs = new Map<
    string,
    {
      controller: AbortController;
      result: Promise<DesignReply>;
      id: string;
    }
  >();

  const is = DesignAction.guards;

  let closed = false;

  return {
    close() {
      closed = true;

      for (const job of jobs.values()) job.controller.abort();
    },
    async run(request: typeof DesignRequest.Type): Promise<DesignReply> {
      const { project, action } = request;
      const job = jobs.get(project);

      if (job) {
        if ((is.Stop(action) || is.Wait(action)) && action.id !== job.id)
          throw Error("The design task changed. Reload before continuing.");

        if (is.Stop(action)) {
          job.controller.abort();
          await job.result.catch(() => undefined);
        } else if (is.Wait(action)) return job.result;
        else if (is.Load(action))
          return {
            book: store.designBook(project),
            changed: [],
            pending: job.id,
          };
        else throw Error("Another design request is running for this project.");
      }

      const controller = new AbortController();

      if (!is.Research(action) && !is.Review(action))
        return designRequest(store, request, controller.signal, generate);

      const task = Task.cases.Design.make({
        project,
        id: randomUUID(),
        started: Date.now(),
        action,
        versions: [],
        status: "running",
        error: "",
      });

      store.saveTask(task);

      const result = designRequest(store, request, controller.signal, generate);
      jobs.set(project, { controller, result, id: task.id });

      try {
        const reply = await result;

        if (!closed) store.saveTask({ ...task, status: "completed" });

        return reply;
      } catch (error) {
        const stopped = controller.signal.aborted;

        if (!closed)
          store.saveTask({
            ...task,
            status: stopped ? "stopped" : "failed",
            error: stopped ? "" : explain(error).slice(0, 1800),
          });
        throw error;
      } finally {
        jobs.delete(project);
      }
    },
  };
}

export async function designRequest(
  store: Store,
  request: typeof DesignRequest.Type,
  signal: AbortSignal,
  generate = designAgent,
): Promise<DesignReply> {
  const { project, action } = request;
  const p = store.state().projects.find((item) => item.id === project);

  if (!p || project === scratchId || p.example)
    throw Error("Choose a local project.");
  const book = store.designBook(project);
  const is = DesignAction.guards;

  if (is.Load(action) || is.Stop(action) || is.Wait(action))
    return {
      book,
      changed: book.kit ? await changedSources(p.path, book.kit) : [],
    };
  const conflict = "Design changed in another window. Reload before saving.";

  if (request.revision !== book.revision) throw Error(conflict);

  function save(next: Book) {
    signal.throwIfAborted();

    if (
      store.designBook(project).revision !== next.revision - 1 ||
      !store
        .state()
        .projects.some((item) => item.id === project && item.path === p?.path)
    )
      throw Error(conflict);
    store.saveDesign(project, next);
  }

  const next = { ...book, revision: book.revision + 1 };

  if (is.Review(action)) {
    if (!book.kit) throw Error("Generate a design system first.");
    const kit = book.kit;
    const changed = await changedSources(p.path, kit);

    const raw = await generate(
      p.path,
      action.provider,
      signal,
      reviewTask(kit, changed),
    );

    const { catalog, report } = readReview(raw, kit);
    const checked = await inspectEvidence(p.path, action.provider, catalog);

    const candidate =
      kit.starter && needsStyle(checked)
        ? { ...checked, starter: kit.starter }
        : checked;

    if (
      candidate.tokens.length !== catalog.tokens.length ||
      candidate.components.length !== catalog.components.length ||
      candidate.patterns.length !== catalog.patterns.length
    )
      throw Error(
        "Some proposed sources could not be verified. Your system is unchanged. Check again or rebuild the system.",
      );
    const proposal = designChanges(kit, candidate).length ? candidate : null;
    next.review = {
      checked: candidate.created,
      provider: action.provider,
      report,
      proposal,
    };

    // Refresh only citations and fingerprints for a clean check. Existing prototypes
    // should still refer to the current system when no design decision changed.
    if (!proposal)
      next.kit = { ...candidate, created: kit.created, provider: kit.provider };
  } else if (is.Apply(action)) {
    const candidate = book.review?.proposal;

    if (!candidate) throw Error("No design update to apply.");

    if ((await changedSources(p.path, candidate)).length)
      throw Error(
        "Sources changed during review. Check for updates again before applying.",
      );
    next.kit = candidate;
    delete next.review;
  } else if (is.Dismiss(action)) {
    delete next.review;
  } else if (is.Research(action)) {
    delete next.review;
    const raw = await generate(p.path, action.provider, signal);
    next.kit = await inspectEvidence(
      p.path,
      action.provider,
      readResearch(raw),
    );
  } else if (is.Guidance(action)) next.guidance = action.text.trim();
  else if (is.Delete(action)) {
    next.versions = book.versions.filter((v) => v.id !== action.id);
  }

  save(next);

  return {
    book: next,
    changed: next.kit ? await changedSources(p.path, next.kit) : [],
  };
}
