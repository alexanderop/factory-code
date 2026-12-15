import {
  codexModels,
  claudeModels,
} from "../server/adapters/agents/discovery.ts";
import { checkChoice } from "../shared/models.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { chatFactory } from "../server/domain/chatFactory.ts";
import { changeQueue, consume } from "../server/features/runs/queue.ts";
import { steerable } from "../shared/steering.ts";
import { Action, Project, QueueChange, Run } from "../shared/contracts.ts";
import { ModelChange, type ModelChoice } from "../shared/models.ts";
import { openStore } from "../server/adapters/sqlite.ts";
import { changeModels, startModels } from "../server/features/runs/models.ts";
import { initial, modeFor, fresh, Msg } from "../src/app/model.ts";
import { actionResult } from "../src/app/actionResult.ts";
import { runnerModes } from "../src/features/permissions/state.ts";
import { designForm } from "../src/features/studio/setup.ts";
import {
  discoveryStatus,
  pickerProviders,
  pickerRows,
  toggleFast,
  pick,
  targets,
  setEffort,
  effortIssue,
} from "../src/features/models/catalog.ts";

const first = { provider: "codex", model: "fast" } as const;
const second = { provider: "claude-code", model: "slow" } as const;
const third = { provider: "codex", model: "other" } as const;
const providers = ["codex", "claude-code"];

const project = Project.make({
  id: "demo",
  name: "demo",
  path: "/demo",
  branch: "main",
  revision: "one",
  problem: "",
  example: false,
  factory: null,
});

const state = {
  ...initial.data,
  providers,
  projects: [
    project,
    { ...project, id: "other", name: "other", path: "/other" },
  ],
};

const request = (models: readonly ModelChoice[]) =>
  Action.cases.StartModels.make({
    models,
    project: project.id,
    revision: "one",
    prompt: "Fix the problem",
    direct: true,
  });

const model = {
  ...initial,
  project: project.id,
  data: state,
  runner: "local",
  workflow: "direct",
  ...first,
};

it("opens the new project's factory even if HTTP finishes before the live project list", () => {
  const addedProject = {
    ...project,
    id: "checkout",
    path: "/checkout",
    factory: { ...chatFactory("codex"), path: "factory/factory.yaml" },
  };

  const done = Msg.Done({
    addedProject,
    action: Action.cases.Add.make({ path: addedProject.path }),
    id: addedProject.id,
    receipt: null,
    batch: null,
    files: null,
    git: null,
    plan: null,
    remotePlan: null,
    defaults: state.defaults,
  });

  if (!Msg.guards.Done(done)) throw Error("Expected result");
  const next = actionResult(model, done);
  expect(next.project).toBe("checkout");
  expect(next.workflow).toBe("factory");
  expect(actionResult(next, done).data.projects).toHaveLength(
    state.projects.length + 1,
  );
});

it("persists named models and defaults on the server and removes defaults with their project", () => {
  const home = mkdtempSync(join(tmpdir(), "factory-model-settings-"));
  let store = openStore(home, providers);

  try {
    store.put(project);

    const save = (
      change: ModelChange,
      revision = store.state().models.revision,
    ) =>
      store.setModels(
        changeModels(
          store.state(),
          Action.cases.Models.make({ revision, change }),
        ),
      );

    const named = ModelChange.cases.Save.make({
      ...second,
      name: " Reviewer ",
    });

    save(named);
    save(ModelChange.cases.Favorite.make({ choice: second, favorite: true }));
    expect(() => save(named, 0)).toThrow(/changed/);
    expect(() =>
      save(
        ModelChange.cases.Save.make({ ...first, model: "--bad", name: "bad" }),
      ),
    ).toThrow(/model name/);
    expect(() =>
      save(
        ModelChange.cases.Default.make({ project: "missing", choice: second }),
      ),
    ).toThrow(/project/);
    save(
      ModelChange.cases.Default.make({ project: project.id, choice: second }),
    );
    store.close();
    store = openStore(home, providers);
    const saved = store.state().models;
    expect(saved.favorites).toEqual([second]);
    save(ModelChange.cases.Favorite.make({ choice: second, favorite: false }));
    expect(store.state().models.favorites).toEqual([]);
    expect(saved.custom).toEqual([{ ...second, name: "Reviewer" }]);
    expect(saved.defaults).toEqual([{ project: project.id, ...second }]);
    save(ModelChange.cases.Delete.make(second));
    expect(store.state().models.custom).toEqual([]);
    expect(store.state().models.defaults).toEqual(saved.defaults);
    store.remove(project.id);
    expect(store.state().models.defaults).toEqual([]);
  } finally {
    store.close();
    rmSync(home, { recursive: true, force: true });
  }
});

it("applies only the destination project's default without changing factory or remote routing", () => {
  const data = {
    ...state,
    models: { ...state.models, defaults: [{ project: project.id, ...second }] },
  };

  const m = { ...model, data };
  expect(fresh(m, project.id)).toMatchObject(second);
  expect(fresh(m, "other")).toMatchObject({ provider: "codex", model: "" });
  expect(modeFor(m, true)).toMatchObject({ provider: "factory", model: "" });
  expect(modeFor(m, false, providers)).toMatchObject({
    provider: "codex",
    model: "",
  });
  expect(
    modeFor({ ...m, data: { ...data, providers: ["codex"] } }, false),
  ).toMatchObject({ provider: "codex", model: "" });
});

it("restores multi-model drafts and removes the primary choice without losing the others", () => {
  const m = pick(
    pick({ ...model, draft: "Test it" }, second, true),
    third,
    true,
  );

  expect(targets(m)).toEqual([first, second, third]);
  const away = fresh(m, "other");
  expect(away.comparisons).toEqual([]);
  const restored = fresh(away, project.id);
  expect(targets(restored)).toEqual([first, second, third]);
  expect(targets(pick(restored, first, true))).toEqual([second, third]);
  expect(targets(pick(restored, second, false))).toEqual([second]);
});

it("rejects duplicate, invalid or unavailable targets before creating a worktree", () => {
  const calls: string[] = [];

  for (const models of [
    [first],
    [first, first],
    [first, { ...third, model: "--bad" }],
    [first, second],
  ]) {
    expect(() =>
      startModels(
        request(models),
        ["codex"],
        (action) => {
          calls.push(action.model);

          return "id";
        },
        () => "sha",
      ),
    ).toThrow();
  }

  expect(calls).toEqual([]);
});

it("pins the base and offers only unsent models when a later checkout fails", () => {
  const action = request([first, second, third]);
  const calls: { key: string; base: string | undefined }[] = [];

  const { id, batch } = startModels(
    action,
    providers,
    (row, key, base) => {
      calls.push({ key: key.id, base });

      if (row.provider === "claude-code") throw Error("checkout failed");

      return "started";
    },
    () => "original-commit",
  );

  expect(calls).toHaveLength(2);
  expect(calls[0].base).toBeUndefined();
  expect(calls[1]).toEqual({ key: calls[0].key, base: "original-commit" });
  expect(batch).toEqual({ ids: ["started"], error: "checkout failed" });

  const done = Msg.Done({
    receipt: null,
    action,
    batch,
    id,
    files: null,
    git: null,
    plan: null,
    remotePlan: null,
    defaults: state.defaults,
  });

  if (!Msg.guards.Done(done)) throw Error("Expected result");

  const ui = actionResult(
    {
      ...model,
      draft: action.prompt,
      comparisons: [second, third],
      busy: true,
    },
    done,
  );

  expect(ui.error).toContain("Started 1 of 3");
  expect(ui.draft).toBe(action.prompt);
  expect(ui.busy).toBe(false);
  expect(targets(ui)).toEqual([second, third]);
});

it("projects only visible, validated model metadata from the Codex catalog", () => {
  const record = {
    visibility: "list",
    slug: "planned",
    display_name: "Planner",
    supported_reasoning_levels: [
      { effort: "high" },
      { effort: "low" },
      { effort: "unknown" },
      { effort: "high" },
    ],
    default_reasoning_level: "low",
    context_window: 65536,
    base_instructions: "private instructions",
    tools: ["internal"],
  };

  const models = codexModels(
    JSON.stringify({
      models: [
        record,
        record,
        null,
        { ...record, slug: "hidden", visibility: "hide" },
        { ...record, slug: "--config" },
        { ...record, slug: "incomplete", supported_reasoning_levels: "medium" },
      ],
    }),
  );

  expect(models).toEqual([
    {
      model: "planned",
      name: "Planner",
      provider: "codex",
      context: 65536,
      levels: ["low", "high"],
      preferred: "low",
    },
  ]);
  expect(() => codexModels("not json")).toThrow();
  expect(() => codexModels('{"response":"bad"}')).toThrow();
});

it("limits Claude aliases and effort options to their own help sections", () => {
  expect(
    claudeModels(`--model <model> alias 'sonnet', 'sonnet' or 'opus'
 --effort <level> (low, high)
 --other <arg> 'hidden' medium`),
  ).toEqual(
    ["sonnet", "opus"].map((model) => ({
      provider: "claude-code",
      model,
      name: model === "sonnet" ? "Sonnet" : "Opus",
      levels: ["low", "high"],
      preferred: "",
      context: 0,
    })),
  );
  expect(claudeModels("unknown flag")).toEqual([]);
});

it("retains independent effort choices through drafts, removal and a partial launch", () => {
  const primary = { ...first, effort: "high" } as const;
  const other = { ...second, effort: "medium" } as const;

  const active = pick(
    { ...model, draft: "Test it", effort: primary.effort },
    other,
    true,
  );

  const away = fresh(active, "other");
  const restored = fresh(away, project.id);
  expect(targets(restored)).toEqual([primary, other]);
  expect(targets(pick(restored, primary, true))).toEqual([other]);
  const updated = setEffort(restored, second, "xhigh");
  expect(targets(updated)).toEqual([primary, { ...other, effort: "xhigh" }]);
  expect(targets(pick(updated, third, false))).toEqual([third]);

  const result = startModels(
    request(targets(updated)),
    providers,
    (action, comparison) => {
      expect(action.effort).toBe(comparison.effort);

      if (action.provider === "claude-code") throw Error("Disk full");

      return "a";
    },
    () => "base",
  );

  expect(result.batch.ids).toEqual(["a"]);
  expect(result.batch.error).toContain("Disk full");
});

it("rejects foreign provider options before creating any worktree", () => {
  const invalid = { ...second, effort: "ultra" } as const;
  const calls: string[] = [];
  expect(() =>
    startModels(
      request([first, invalid]),
      providers,
      (action) => {
        calls.push(action.model);

        return "one";
      },
      () => "base",
    ),
  ).toThrow(/reasoning/);
  expect(calls).toEqual([]);
  expect(() =>
    changeModels(
      state,
      Action.cases.Models.make({
        revision: 0,
        change: ModelChange.cases.Default.make({
          project: project.id,
          choice: invalid,
        }),
      }),
    ),
  ).toThrow(/reasoning/);
  expect(() =>
    checkChoice({ provider: "factory", model: "", effort: "medium" }),
  ).toThrow(/reasoning/);
});

it("preserves an unsupported selection for review when discovery changes and allows clearing it", () => {
  const stale = {
    ...model,
    effort: "max" as const,
    discovery: {
      refresh: true,
      warnings: [],
      models: [
        {
          ...first,
          name: "First",
          levels: ["low", "high"] as const,
          preferred: "low" as const,
          context: 123,
        },
      ],
    },
  };

  expect(effortIssue(stale)).toContain("fast");
  expect(setEffort(stale, first, "medium")).toBe(stale);
  const reset = setEffort(stale, first, "");
  expect(effortIssue(reset)).toBe("");
  expect(targets(reset)).toEqual([first]);
});

it("offers installed Copilot for direct work with ACP permissions and optional model IDs", () => {
  const m = {
    ...model,
    provider: "copilot" as const,
    model: "",
    data: { ...state, providers: ["copilot", ...providers] },
  };

  expect(pickerProviders(model)).not.toContain("copilot");
  expect(pickerRows(m)).toMatchObject([{ provider: "copilot", model: "" }]);
  expect(pickerRows({ ...m, query: "model-id" })).toMatchObject([
    { provider: "copilot", model: "model-id", custom: true },
  ]);
  expect(runnerModes(m)).toEqual(["standard", "supervised"]);
  expect(designForm(m, "project").designer).toBe("codex");
  const factory = { ...chatFactory("codex"), path: "factory/factory.yaml" };
  expect(
    pickerProviders({
      ...m,
      workflow: "factory",
      data: { ...m.data, projects: [{ ...project, factory }] },
    }),
  ).not.toContain("copilot");
});

it("searches every provider, preserves the active tab and only offers valid custom IDs", () => {
  const m = {
    ...model,
    modelFilter: "codex",
    data: {
      ...state,
      models: {
        ...state.models,
        favorites: [second],
        custom: [{ ...second, name: "Reviewer" }],
      },
    },
  };

  expect(pickerRows({ ...m, query: "claude reviewer" })).toMatchObject([
    { ...second, favorite: true },
  ]);
  expect(pickerRows({ ...m, modelFilter: "favorites" })).toMatchObject([
    second,
  ]);
  expect(pickerRows({ ...m, query: "slow" })).toMatchObject([
    second,
    { provider: "codex", model: "slow", custom: true },
  ]);
  expect(pickerRows({ ...m, query: "--bad" })).toEqual([]);
  expect(pickerRows({ ...m, query: first.model })).toMatchObject([first]);
});

it("ranks exact model IDs ahead of favorites and accepts abbreviated search terms", () => {
  const m = {
    ...model,
    modelFilter: "codex",
    data: {
      ...state,
      models: {
        ...state.models,
        favorites: [third],
        custom: [
          { ...first, name: "Fast tier" },
          { ...third, name: "Faster tier" },
          { ...second, name: "Reviewer" },
        ],
      },
    },
  };

  expect(pickerRows(m)[0]).toMatchObject(third);
  expect(pickerRows({ ...m, query: "fast" })).toMatchObject([first, third]);
  expect(pickerRows({ ...m, query: "codex fst" })).toMatchObject([
    third,
    first,
  ]);
  expect(pickerRows({ ...m, query: "cld rvwr" })).toMatchObject([second]);
  expect(pickerRows({ ...m, query: "ft" })).toMatchObject([
    { provider: "codex", model: "ft", custom: true },
  ]);
});

it("guards unavailable providers and limits comparison to new local Git threads", () => {
  const unavailable = { ...model, data: { ...state, providers: ["codex"] } };
  expect(pick(unavailable, second, false)).toBe(unavailable);
  const existing = { ...model, thread: "running" };
  expect(pick(existing, second, true)).toBe(existing);

  const folder = {
    ...model,
    data: { ...state, projects: [{ ...project, folder: true }] },
  };

  expect(pick(folder, second, true)).toBe(folder);
  expect(pick({ ...model, effort: "high" }, second, false)).toMatchObject({
    ...second,
    effort: "",
  });
});

it("keeps Fast opt-in and scoped to a supported Codex selection", () => {
  const discovery = {
    refresh: true,
    warnings: [],
    models: [
      {
        ...first,
        name: "First",
        levels: [],
        preferred: "" as const,
        context: 0,
        fast: true,
      },
    ],
  };

  const m = { ...model, discovery };
  expect(toggleFast(model, first)).toBe(model);
  const fast = toggleFast(m, first);
  expect(targets(fast)).toEqual([{ ...first, speed: "priority" }]);
  expect(targets(pick(fast, second, false))).toEqual([second]);
  expect(toggleFast(fast, first).speed).toBe("default");
  expect(fresh(fast, "other").speed).toBe("");
  expect(
    effortIssue({
      ...fast,
      discovery: {
        ...discovery,
        models: [{ ...discovery.models[0], fast: false }],
      },
    }),
  ).toContain("Fast mode");
  expect(() => checkChoice({ ...second, speed: "priority" })).toThrow(/Codex/);
});

it("queues a speed change instead of steering the running turn and starts with its own options", () => {
  const active = Run.make({
    id: "active",
    project: project.id,
    title: "Current turn",
    ...first,
    branch: "topic",
    cwd: project.path,
    base: "",
    status: "running",
    stage: "",
    diff: "",
    created: 1,
    updated: 1,
    archived: false,
    factory: chatFactory(first.provider),
    entries: [],
  });

  const queued = {
    ...first,
    speed: "priority",
    effort: "high",
    prompt: "Next",
  } as const;

  expect(steerable(active, queued)).toBe(false);

  const { next } = changeQueue(
    active,
    Action.cases.Queue.make({
      id: active.id,
      revision: 0,
      change: QueueChange.cases.Add.make(queued),
    }),
    providers,
  );

  expect(next.queue?.items).toMatchObject([queued]);
  expect(consume({ ...next, status: "completed" }, providers)).toMatchObject({
    ...first,
    speed: "priority",
    effort: "high",
  });
});

it("restores selected ACP models and effort without making them comparison targets", () => {
  const m = {
    ...model,
    provider: "copilot" as const,
    model: "pilot",
    effort: "high" as const,
    draft: "Hello",
    data: { ...state, providers: [...providers, "copilot"] },
  };

  const restored = fresh(fresh(m, "other"), project.id);
  expect(restored).toMatchObject({
    provider: "copilot",
    model: "pilot",
    effort: "high",
    comparisons: [],
  });
  expect(targets(restored)).toEqual([]);
  expect(pick(restored, first, true)).toBe(restored);
});

it("shows a pending state before an ACP lookup starts and counts only models on this runner", () => {
  const m = {
    ...model,
    online: true,
    modal: "Choose models",
    modelFilter: "copilot",
  };

  expect(discoveryStatus(m)).toBe("GitHub Copilot CLI · Loading models…");

  const entry = {
    environment: "local",
    project: project.id,
    model: "",
    loading: false,
    warning: "",
    models: [
      {
        provider: "copilot" as const,
        model: "pilot",
        name: "Pilot",
        levels: [],
        preferred: "" as const,
        context: 0,
      },
    ],
  };

  expect(discoveryStatus({ ...m, acpCatalogs: { copilot: entry } })).toBe(
    "GitHub Copilot CLI · 1 found",
  );
  expect(
    discoveryStatus({
      ...m,
      acpCatalogs: { copilot: { ...entry, environment: "remote" } },
    }),
  ).toBe("GitHub Copilot CLI · Loading models…");
});
