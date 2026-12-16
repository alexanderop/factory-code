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

it("sends immediately, ignores duplicate submits and keeps the draft on failure", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(app, {});
    story
      .send(
        Msg.Live({
          state: { ...initial.data, projects: [project], providers: ["codex"] },
        }),
      )
      .send(set("draft", "Fix the preview"))
      .send(Msg.Submit({ background: false }));
    expect(story.model.modal).toBe("");
    expect(story.model.busy).toBe(true);
    expect(story.model.sendingDraft).toBe("new/project");
    story.expectExact(Request);
    story.send(Msg.Submit({ background: false })).expectExact(Request);
    expect(story.pending[0].command.args).toEqual({
      draftKey: "new/project",
      action: Action.cases.Start.make({
        project: project.id,
        revision: "v1",
        permission: "standard",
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
      sendingDraft: "",
    });
  }).pipe(Effect.scoped, Effect.runSync));

it("keeps a second draft when a slow send completes after navigation", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(app, {});
    const other = { ...project, id: "other" };

    const state = {
      ...initial.data,
      projects: [project, other],
      providers: ["codex"],
    };

    story
      .send(Msg.Live({ state }))
      .send(set("draft", "First request"))
      .send(Msg.Submit({ background: false }))
      .expectExact(Request);
    story.send(Msg.New({ id: other.id })).send(set("draft", "Next request"));
    story.resolve(
      Request,
      Msg.Done({
        action: Action.cases.Start.make({
          project: project.id,
          revision: project.revision,
          from: "",
          prompt: "First request",
          provider: "codex",
          model: "",
          direct: true,
          permission: "standard",
        }),
        id: "first-run",
        receipt: null,
        batch: null,
        files: null,
        git: null,
        plan: null,
        remotePlan: null,
        defaults: state.defaults,
      }),
    );
    expect(story.model).toMatchObject({
      project: other.id,
      draft: "Next request",
      busy: false,
      sendingDraft: "",
    });
    story.send(Msg.New({ id: project.id }));
    expect(story.model.draft).toBe("");
  }).pipe(Effect.scoped, Effect.runSync));

it("closes a goal review if another client changes the default permissions", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(app, {});

    const state = {
      ...initial.data,
      projects: [project],
      providers: ["codex"],
    };

    story
      .send(Msg.Live({ state }))
      .send(set("draft", "/goal Check this change"))
      .send(Msg.Submit({ background: false }));
    expect(story.model.modal).toBe("Review goal");
    story.send(
      Msg.Live({
        state: {
          ...state,
          threadSettings: {
            ...state.threadSettings,
            permissions: { mode: "full", projects: {} },
          },
        },
      }),
    );
    expect(story.model.modal).toBe("");
    expect(story.model.error).toMatch(/Permissions changed/);
    expect(story.pending).toHaveLength(0);
    expect(story.model.draft).toBe("/goal Check this change");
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

it("keeps both custom shortcuts when a default has been reassigned", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(app, {});

    const keys = {
      ...defaultKeys,
      sidebar: "mod+shift+y",
      files: defaultKeys.sidebar,
    };

    story.send(Msg.KeysSaved({ keys })).send(Msg.ResetKey({ id: "sidebar" }));
    expect(story.pending).toHaveLength(0);
    expect(story.model.keys).toEqual(keys);
    expect(story.model.error).toContain("Browse files");
    story.send(Msg.ResetKey({ id: "files" })).expectExact(SaveKeys);
    const restored = { ...keys, files: defaultKeys.files };
    expect(story.pending[0].command.args).toEqual({ keys: restored });
    story.resolve(SaveKeys, Msg.KeysSaved({ keys: restored }));
    expect(story.model).toMatchObject({ keys: restored, error: "" });
  }).pipe(Effect.scoped, Effect.runSync));

it("blocks submission while a file uploads and routes completion to the original draft", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(app, {});
    const other = { ...project, id: "other" };
    const file = { id: "file", name: "notes.md", size: 5, type: "text/plain" };
    const token = "test";
    story
      .send(
        Msg.Live({
          state: {
            ...initial.data,
            projects: [project, other],
            providers: ["codex"],
          },
        }),
      )
      .send(set("draft", "Read this"))
      .send(
        Msg.UploadProgress({
          token,
          owner: "new/project",
          name: file.name,
          percent: 20,
        }),
      )
      .send(Msg.Submit({ background: false }))
      .send(Msg.StashPrompt());
    expect(story.model.modal).toBe("");
    expect(story.pending).toHaveLength(0);
    story
      .send(Msg.New({ id: other.id }))
      .send(Msg.UploadDone({ token, file, error: "" }));
    expect(story.model.attachments).toEqual([]);
    story.send(Msg.New({ id: project.id }));
    expect(story.model.attachments).toEqual([file]);
    story.send(Msg.Submit({ background: false })).expectExact(Request);
    expect(story.pending[0].command.args).toMatchObject({
      action: { prompt: "Read this", attachments: [file] },
    });
    story.resolve(Request, Msg.Error({ message: "Try again" }));
    expect(story.model.attachments).toEqual([file]);
  }).pipe(Effect.scoped, Effect.runSync));
