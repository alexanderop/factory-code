import { Subscription } from "@effect/ui";
import { Story } from "@effect/ui/testing";
import { Effect, Stream } from "effect";
import { it, expect } from "vitest";
import { workspace } from "../src/app/Workspace.ts";
import { initial, Msg, set } from "../src/app/model.ts";
import { Request, SaveKeys } from "../src/app/ports.ts";
import { defaultKeys } from "../src/features/shortcuts/shortcuts.ts";
import { Action, Project } from "../shared/contracts.ts";

const project = Project.make({
  id: "project",
  name: "Example",
  path: "/example",
  revision: "v1",
  branch: "main",
  example: false,
  problem: "",
  factory: null,
});

const app = workspace(
  { ...initial, keys: defaultKeys },
  {
    snapshots: Stream.empty,
    browserEvents: () => Subscription.make("browser", Stream.empty),
  },
);

it("asks for confirmation before submitting and keeps the draft after a failed request", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(app, {});
    story
      .send(
        Msg.Live({
          state: { ...initial.data, projects: [project], providers: ["codex"] },
        }),
      )
      .send(set("draft", "Fix the preview"))
      .send(Msg.Submit());
    expect(story.model.modal).toBe("Confirm run");
    expect(story.pending).toHaveLength(0);
    story.send(Msg.Submit()).send(Msg.Submit()).expectExact(Request);
    expect(story.pending[0].command.args).toEqual({
      action: Action.cases.Start.make({
        project: project.id,
        revision: "v1",
        from: "",
        prompt: "Fix the preview",
        direct: true,
        provider: "codex",
        model: "",
      }),
    });
    story.resolve(Request, Msg.Error({ message: "Offline" }));
    expect(story.model).toMatchObject({
      draft: "Fix the preview",
      busy: false,
      error: "Offline",
    });
  }).pipe(Effect.scoped, Effect.runSync));

it("retains the active shortcut until storage confirms the change", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(app, {});
    story
      .send(set("recording", "palette"))
      .send(Msg.Key({ chord: "mod+p" }))
      .expectExact(SaveKeys);
    expect(story.model.keys).toEqual(defaultKeys);
    story.resolve(SaveKeys, Msg.KeysFailed());
    expect(story.model.keys).toEqual(defaultKeys);
    expect(story.model.error).toContain("save shortcuts");
    const keys = { ...defaultKeys, palette: "mod+p" };
    story.send(Msg.Key({ chord: "mod+p" })).expectExact(SaveKeys);
    expect(story.pending[0].command.args).toEqual({ keys });
    story.resolve(SaveKeys, Msg.KeysSaved({ keys }));
    expect(story.model).toMatchObject({ keys, recording: "", error: "" });
  }).pipe(Effect.scoped, Effect.runSync));
