import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { savedClarification } from "../server/adapters/sketchcast.ts";
import { stageQuestions } from "../server/adapters/stageQuestions.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";
import { entry } from "../server/features/runs/events.ts";
import { waitForAnswers } from "../server/features/runs/questions.ts";
import { openStore } from "../server/adapters/sqlite.ts";
import { Run, Action } from "../shared/contracts.ts";
import { factoryProgress } from "../shared/factoryRun.ts";
import { factoryQuestion } from "../shared/questions.ts";
import { questionService } from "../server/features/runs/questions.ts";
import { steeringService } from "../server/features/runs/steering.ts";

it("keeps ambiguous questions in prose and only recommends explicit options", () => {
  const questions = stageQuestions([
    { title: "Where?", detail: "1. Local\n2. Cloud\nI recommend option 2." },
    { title: "When?", detail: "1. When do you start?\n2. When is it due?" },
    { title: "Which setting?", detail: "1. Day\n2. Night" },
  ]);

  expect(questions?.[0].options.map((o) => o.recommended)).toEqual([
    false,
    true,
  ]);
  expect(questions?.[1].options).toEqual([]);
  expect(questions?.[1].detail).toContain("When is it due?");
  expect(questions?.[2].options.some((o) => o.recommended)).toBe(false);
  expect(stageQuestions([])).toBeUndefined();
  expect(stageQuestions([{ title: " ", detail: "" }])).toBeUndefined();
});

it("recovers a matching local report, persists questions and rejects stale or incomplete replies", async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "factory-stage-")));
  const dir = join(home, "factory-runs/run-Abcd12");

  const factory = {
    ...chatFactory("codex"),
    path: "factory.yaml",
    runnerScope: "checkout",
    sketchcastRunner: "trusted",
  };

  const problem = {
    title: "Which locale?",
    detail: "You can supply a locale.",
  };

  const state = {
    playbook: { name: "feature" },
    stations: [{ key: "review", title: "Review", status: "failed" }],
  };

  const output = (reason: string) =>
    writeFileSync(
      join(dir, "out/state.json"),
      JSON.stringify({ ...state, blocked: { reason, problems: [problem] } }),
    );

  const stage = "feature-review";

  const run = Run.make({
    id: "thread",
    title: "Translate",
    project: "project",
    provider: "factory",
    model: "",
    branch: "dev",
    cwd: home,
    base: "main",
    stage,
    status: "failed",
    diff: "",
    archived: false,
    created: 1,
    updated: 2,
    factory: {
      ...factory,
      steps: [{ ...factory.steps[0], id: stage, label: "Review" }],
    },
    entries: [
      entry("", "request", "Translate"),
      entry("", "log", "Starting project runner · " + dir),
      entry(stage, "running", "reviewer"),
      entry(
        stage,
        "error",
        "Review needs you. Review " + join(dir, "out/status.md"),
      ),
    ],
  });

  let store = openStore(home, ["codex"]);

  try {
    mkdirSync(join(dir, "out"), { recursive: true });
    writeFileSync(join(dir, "request.md"), "Translate");
    output("Exceeded the round limit.");
    expect(savedClarification(home, run)).toBeUndefined();
    output("Review needs you.");
    writeFileSync(join(dir, "request.md"), "Someone else's request");
    expect(savedClarification(home, run)).toBeUndefined();
    writeFileSync(join(dir, "request.md"), "Translate");

    const recovered = savedClarification(home, run);

    if (!recovered) throw Error("Missing questions");
    store.put(
      {
        id: run.project,
        path: home,
        name: "Demo",
        example: false,
        branch: "main",
        revision: "one",
        problem: "",
        factory: run.factory,
      },
      true,
    );
    store.save(run);
    store.save(waitForAnswers(run, recovered));
    store.close();
    store = openStore(home, ["codex"]);
    const waiting = store.get(run.id);
    const set = factoryQuestion(waiting);

    if (!set) throw Error("Lost questions on restart");
    expect(waiting.attention?.kind).toBe("question");
    expect(
      factoryProgress(waiting.factory, waiting).trail[0].error,
    ).toBeUndefined();
    expect(savedClarification(home, waiting)).toBeUndefined();

    const service = questionService(store, steeringService(store));

    const action = Action.cases.ReplyQuestion.make({
      id: run.id,
      key: set.key,
      mode: "reply",
      token: "",
      version: waiting.updated,
      answers: [],
    });

    const deliver = (reply: typeof action) =>
      service.deliver(
        reply,
        () => [],
        () => {
          throw Error("Unexpected rerun");
        },
      );

    await expect(deliver({ ...action, version: 1 })).rejects.toThrow(/latest/);
    await expect(deliver(action)).rejects.toThrow(/each question/);
    const project = store.state().projects.find((p) => p.id === run.project)!;

    const updated = {
      ...project,
      factory: { ...run.factory, sketchcastRunner: "updated" },
    };

    const reviewed = { ...action, runnerRevision: "updated" };

    store.put(updated);
    await expect(deliver(action)).rejects.toThrow(/blueprint changed/);
    await expect(deliver(reviewed)).rejects.toThrow(/each question/);

    store.put(updated, false);
    store.put(updated);
    await expect(deliver(reviewed)).rejects.toThrow(/enable/);

    store.put(updated, true);
    store.saveAll([], {
      ...updated,
      factory: { ...updated.factory, runnerScope: "replacement" },
    });
    await expect(deliver(reviewed)).rejects.toThrow(/enable/);
    store.put(updated);
    await expect(deliver(reviewed)).rejects.toThrow(/enable/);
    await deliver({ ...action, mode: "dismiss" });
    expect(store.get(run.id).status).toBe("cancelled");
    expect(store.get(run.id).questions).toEqual([]);
    await expect(deliver(action)).rejects.toThrow(/already resolved/);
  } finally {
    store.close();
    rmSync(home, { recursive: true, force: true });
  }
});
