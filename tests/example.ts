import {
  cpSync,
  existsSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { command } from "../server/adapters/agents/command.ts";
import { git, inspect } from "../server/adapters/workspace.ts";
import type { Store } from "../server/ports.ts";
import { Action, type Run, type Stage } from "../shared/contracts.ts";

const sample = resolve(import.meta.dirname, "fixtures/example");
export const promptExample = "Fix duplicate todos";

export function initExample(home: string) {
  const folder = join(home, "todo-app");

  if (!existsSync(folder)) {
    cpSync(sample, folder, { recursive: true });
    git(folder, "init", "-b", "main");
    git(folder, "add", ".");
    git(
      folder,
      "-c",
      "user.name=Factory Code",
      "-c",
      "user.email=demo@localhost",
      "commit",
      "-m",
      "Start todo example",
    );
  }

  return folder;
}

const regression = `
test('ignores a repeated submission', () => {
  const todo = { id: 1, title: 'Get milk' }
  assert.deepEqual(addTodo([todo], todo), [todo])
})
`;

// A fixed, offline exercise. Never execute an imported project's scripts as a demo.
export async function demo(run: Run, step: Stage, signal: AbortSignal) {
  const source = "src/todos.mjs",
    tests = "src/todos.test.mjs";

  const original = readFileSync(join(sample, source), "utf8"),
    before = readFileSync(join(sample, tests), "utf8");

  const fixed = original.replace(
    "  return",
    "  if (list.some(item => item.id === todo.id)) return list\n  return",
  );

  const file = (path: string) => join(run.cwd, path);

  const check = (path: string, text: string) => {
    if (
      realpathSync(file(path)) !== realpathSync(run.cwd) + "/" + path ||
      readFileSync(file(path), "utf8") !== text
    )
      throw Error(
        "Example files changed. Start a new demo from a clean example.",
      );
  };

  if (step.id === "reproduce") {
    check(source, original);
    check(tests, before);

    const count = await command(
      run.cwd,
      process.execPath,
      ["--input-type=module"],
      original + "\nconsole.log(addTodo([{id:1}], {id:1}).length)",
      signal,
    );

    if (count !== "2") throw Error("Could not reproduce the duplicate.");

    return "Confirmed the bug. Submitting the same ID twice inserts two rows. addTodo appends every item without checking its ID.";
  }

  if (step.id === "fix") {
    check(source, original);
    check(tests, before);
    writeFileSync(file(source), fixed);
    writeFileSync(file(tests), before + regression);

    return "Added an ID check before inserting a todo and a regression test for repeated submissions.";
  }

  check(source, fixed);
  check(tests, before + regression);

  if (step.id === "review")
    return "Both changes match the expected patch. Todos with the same title and different IDs are still allowed.";

  if (step.id !== "verify") throw Error("Unsupported example stage");

  const output = await command(
    run.cwd,
    process.execPath,
    ["--test", tests],
    "",
    signal,
  );

  return "All 3 tests passed.\n\n" + output;
}

export function startFixture(
  engine: { store: Store; act: (action: Action) => string },
  home: string,
) {
  const { store } = engine;

  if (store.state().projects.length) return;
  const p = inspect("fixture", initExample(home), true);
  store.put(p);

  return engine.act(
    Action.cases.Start.make({
      project: p.id,
      provider: "example",
      prompt: promptExample,
      from: "",
      model: "",
      revision: p.revision,
    }),
  );
}
