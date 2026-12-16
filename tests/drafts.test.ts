import { expect, it } from "vitest";
import {
  navigateHistory,
  historyTarget,
} from "../src/features/threads/history.ts";
import { Project, Action, QueueChange } from "../shared/contracts.ts";
import { queueResult } from "../src/app/actionResult.ts";
import {
  activeDraft,
  currentDrafts,
  draftId,
  fresh,
  initial,
} from "../src/app/model.ts";
import {
  blankDraft,
  discard,
  openDraft,
  syncDraft,
  undoDrafts,
  visibleDrafts,
} from "../src/features/drafts/sessions.ts";

const project = Project.make({
  id: "local",
  name: "One",
  path: "/one",
  revision: "v1",
  branch: "main",
  example: false,
  problem: "",
  factory: null,
});

const start = fresh(
  {
    ...initial,
    data: {
      ...initial.data,
      providers: ["codex"],
      projects: [project, { ...project, id: "other", name: "Two" }],
    },
  },
  project.id,
);

const primary = activeDraft(start);
const remote = { text: "Written elsewhere", note: "", commit: "", created: 23 };

it("clears only submitted content after leaving a thread with an outstanding queue request", () => {
  const sent = { id: "sent", name: "one", size: 3, type: "text/plain" };
  const added = { ...sent, id: "added", name: "two" };

  const action = Action.cases.Queue.make({
    id: "origin",
    revision: 1,
    change: QueueChange.cases.Add.make({
      provider: "codex",
      model: "",
      prompt: "Queued text",
      attachments: [sent],
    }),
  });

  const origin = {
    ...remote,
    note: "Keep my decision",
    attachments: [sent, added],
  };

  const next = queueResult(
    {
      ...start,
      draft: "Queued text",
      attachments: [sent],
      drafts: { origin },
    },
    action,
  );

  expect(next.drafts.origin).toEqual({ ...origin, attachments: [added] });
  expect(next.draft).toBe("Queued text");
  expect(next.attachments).toEqual([sent]);
});

it("walks saved drafts across slots and skips discarded or empty ones", () => {
  const second = blankDraft({ ...start, draft: "First" }, project.id);
  const third = blankDraft({ ...second, draft: "Second" }, project.id);
  const next = fresh(third, "other");
  expect(historyTarget(next, "back")).toBe(activeDraft(second));

  const remaining = discard(next, activeDraft(second));
  const previous = navigateHistory({ ...remaining, draft: "Third" }, "back");
  expect(previous.draft).toBe("First");
  expect(historyTarget(previous, "back")).toBeUndefined();
  expect(navigateHistory(previous, "forward").draft).toBe("Third");
});

it("keeps numbered navigation stable during typing and respects project filters", () => {
  const first = { ...start, draft: "Primary", draftCreated: 10 };
  expect(visibleDrafts(first)).toHaveLength(0);

  const extra = {
    ...blankDraft(first, project.id),
    draft: "Second",
    draftCreated: 11,
  };

  const next = { ...fresh(extra, "other"), draft: "Third", draftCreated: 12 };
  const back = openDraft(next, primary);
  expect(visibleDrafts(back).map((d) => d.title)).toEqual([
    "Third",
    "Second",
    "Primary",
  ]);
  expect(
    visibleDrafts({ ...back, projectFilter: project.id }).map((d) => d.title),
  ).toEqual(["Second", "Primary"]);
  expect(visibleDrafts({ ...back, filter: "Archived" })).toHaveLength(0);
  expect(back.draft).toBe("Primary");
});

it("recovers a removed group's draft without overwriting an ungrouped prompt", () => {
  const group = draftId(project.id, "removed");

  const opened = openDraft(
    { ...start, draft: "Project task", drafts: { [group]: remote } },
    group,
  );

  expect(opened.draftGroup).toBe("");
  expect(opened.error).toContain("removed");
  const drafts = currentDrafts(opened);
  expect(drafts[group]).toBeUndefined();
  expect(drafts[primary].text).toBe("Project task");
  expect(drafts[activeDraft(opened)].text).toBe(remote.text);
});

it("keeps both versions and the correct upload destination when tabs conflict", () => {
  const edited = {
    ...start,
    draft: "Local version",
    uploads: [{ owner: primary, token: "file", name: "a.txt", percent: 10 }],
  };

  const next = syncDraft(edited, primary, remote, true);
  const drafts = currentDrafts(next);
  expect(activeDraft(next)).not.toBe(primary);
  expect(next.uploads[0].owner).toBe(activeDraft(next));
  expect(drafts[primary].text).toBe(remote.text);
  expect(drafts[activeDraft(next)].text).toBe("Local version");

  const reviewed = syncDraft(
    { ...start, draft: "About to send", busy: true },
    primary,
    remote,
    false,
  );

  expect(reviewed.draft).toBe("About to send");
  expect(reviewed.drafts[primary].text).toBe(remote.text);
});

it("expires discards independently and refuses to replace new attachments", () => {
  const first = { ...start, draft: "One" };
  const second = { ...blankDraft(first, project.id), draft: "Two" };
  const key = activeDraft(second);
  const deleted = discard(discard(second, primary, 1000), key, 2000);
  expect(deleted.draft).toBe("");
  const restored = undoDrafts(deleted, 6000);
  expect(restored.draft).toBe("Two");
  expect(restored.drafts[primary]).toBeUndefined();

  const attachment = {
    id: "file",
    name: "sample",
    size: 5,
    type: "text/plain",
  };

  const newer = undoDrafts({ ...deleted, attachments: [attachment] }, 3000);
  expect(newer.attachments).toEqual([attachment]);
  expect(newer.draft).toBe("");
  expect(newer.drafts[primary].text).toBe("One");
  expect(newer.error).toContain("newer");
});

it("keeps the factory preference independent of model, project, thread and draft overrides", () => {
  const data = {
    ...start.data,
    providers: ["codex", "claude-code"],
    models: {
      ...start.data.models,
      defaults: [
        {
          project: project.id,
          provider: "claude-code" as const,
          model: "opus",
          effort: "high" as const,
        },
      ],
    },
    defaults: {
      ...start.data.defaults,
      factories: { [project.id]: "pstack" as const },
    },
  };

  const draft = fresh({ ...start, data }, project.id);
  expect(draft).toMatchObject({
    workflow: "pstack",
    provider: "claude-code",
    model: "opus",
    effort: "high",
  });
  const once = { ...draft, workflow: "direct", draft: "One-off request" };
  const next = blankDraft(once, project.id);
  expect(next.workflow).toBe("pstack");
  expect(openDraft(next, activeDraft(once)).workflow).toBe("direct");
  expect(fresh(next, "other").workflow).toBe("direct");
});

it("uses PStack fallback only for eligible Git drafts and respects explicit opt-outs", () => {
  const fallback = { ...start.data.defaults, mode: "pstack-fallback" as const };
  const data = { ...start.data, defaults: fallback };
  expect(fresh({ ...start, data }, project.id).workflow).toBe("pstack");

  const invalid = {
    ...project,
    factoryProblem: "Unsupported manifest",
    problem: "Unsupported manifest",
  };

  expect(
    fresh({ ...start, data: { ...data, projects: [invalid] } }, project.id)
      .workflow,
  ).toBe("factory");

  const defaults = {
    ...fallback,
    mode: "pstack-all" as const,
    factories: { other: "direct" as const },
  };

  expect(
    fresh({ ...start, data: { ...data, defaults } }, "other").workflow,
  ).toBe("direct");
  expect(
    fresh(
      {
        ...start,
        data: { ...data, defaults, projects: [{ ...project, folder: true }] },
      },
      project.id,
    ).workflow,
  ).toBe("direct");
});
