import { Effect } from "effect";
import { Engine } from "../server/application.ts";
import { engineLayer } from "../server/engine.ts";
import { Action } from "../shared/contracts.ts";
import { factoryClient } from "../shared/client.ts";
import { groupKey } from "../shared/sidebar.ts";
import { demo, promptExample, startFixture } from "./example.ts";

export async function prepareWorkspace(home: string) {
  const prepare = Effect.gen(function* () {
    const engine = yield* Engine;
    const { store } = engine;
    const id = startFixture(engine, home);

    if (!id) return;
    const deadline = Date.now() + 10000;

    while (store.get(id).status === "running" && Date.now() < deadline)
      yield* Effect.sleep("20 millis");
    const run = store.get(id);

    if (run.status !== "waiting")
      throw Error(
        "Fixture failed to reach approval. " + run.entries.at(-1)?.text,
      );
  });

  await Effect.runPromise(
    prepare.pipe(Effect.provide(engineLayer(home, new Map(), undefined, demo))),
  );
}

export async function runFixture(origin: string, group?: string) {
  const client = factoryClient(origin);
  const state = await client.state();
  const project = state.projects.find((p) => p.example)!;

  const member =
    group && state.runs.find((r) => r.organization?.group === group);

  if (group && !member) throw Error("Missing test group " + group);
  await client.act(
    Action.cases.Start.make({
      project: project.id,
      revision: project.revision,
      from: "",
      model: "",
      provider: "example",
      prompt: promptExample,
      draftGroup: member ? groupKey(member) : "",
    }),
  );
}
