import { designChanges } from "../../../shared/designChanges.ts";
import { readReview, reviewTask } from "./review.ts";
import { randomUUID } from "node:crypto";
import {
  DesignAction,
  type DesignRequest,
  type DesignReply,
  type Concept,
  type Version,
} from "../../../shared/design.ts";
import { scratchId } from "../../../shared/contracts.ts";
import type { Store } from "../../ports.ts";
import { changedSources, inspectEvidence } from "./evidence.ts";
import {
  designAgent,
  readResearch,
  readConcepts,
  prototypeTask,
} from "./agent.ts";

// Own jobs at the workspace server so changing tabs does not discard paid work.
export function designJobs(store: Store, generate = designAgent) {
  const jobs = new Map<
    string,
    {
      controller: AbortController;
      result: Promise<DesignReply>;
      kind: "Research" | "Create" | "Review";
    }
  >();

  const is = DesignAction.guards;

  return {
    close() {
      for (const job of jobs.values()) job.controller.abort();
    },
    async run(request: typeof DesignRequest.Type): Promise<DesignReply> {
      const { project, action } = request;
      const job = jobs.get(project);

      if (job) {
        if (is.Stop(action)) {
          job.controller.abort();
          await job.result.catch(() => undefined);
        } else if (is.Wait(action)) return job.result;
        else if (is.Load(action))
          return {
            book: store.designBook(project),
            changed: [],
            pending: job.kind,
          };
        else throw Error("Another design request is running for this project.");
      }

      const controller = new AbortController();
      const result = designRequest(store, request, controller.signal, generate);

      if (!is.Research(action) && !is.Create(action) && !is.Review(action))
        return result;
      jobs.set(project, {
        controller,
        result,
        kind: action._tag,
      });

      try {
        return await result;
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
    const candidate = await inspectEvidence(p.path, action.provider, catalog);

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
  else if (is.Create(action) || is.Save(action)) {
    const base = book.versions.find((v) => v.id === action.base);

    if (action.base && !base) throw Error("Select an existing prototype.");
    const brief = is.Create(action) ? action.brief.trim() : "";

    if (is.Create(action) && !brief)
      throw Error("Describe the interaction to explore.");

    const items: readonly Concept[] = is.Create(action)
      ? readConcepts(
          await generate(
            p.path,
            action.provider,
            signal,
            prototypeTask(book, brief, base, action.pair),
          ),
          action.pair,
        )
      : [action];

    const series = base?.series ?? randomUUID();

    const last = Math.max(
      0,
      ...book.versions.map((v) => (v.series === series ? v.revision : 0)),
    );

    const added = items.map((item, index): Version => {
      const { html, title, description } = item;

      if (!html.trim() || !title.trim() || Buffer.byteLength(html) > 262144)
        throw Error("Use a title and self-contained HTML up to 256 KiB.");

      return {
        id: randomUUID(),
        title,
        description,
        html,
        brief,
        provider: is.Create(action) ? action.provider : "Saved HTML",
        series,
        revision: last + index + 1,
        created: Date.now(),
        favorite: false,
        system: book.kit?.created ?? 0,
      };
    });

    next.versions = [...added, ...book.versions];
  } else if (is.Favorite(action)) {
    next.versions = book.versions.map((v) =>
      v.id === action.id ? { ...v, favorite: !v.favorite } : v,
    );
  } else if (is.Delete(action)) {
    next.versions = book.versions.filter((v) => v.id !== action.id);
  }

  signal.throwIfAborted();

  if (
    store.designBook(project).revision !== book.revision ||
    !store
      .state()
      .projects.some((item) => item.id === project && item.path === p.path)
  )
    throw Error(conflict);
  store.saveDesign(project, next);

  return {
    book: next,
    changed: next.kit ? await changedSources(p.path, next.kit) : [],
  };
}
