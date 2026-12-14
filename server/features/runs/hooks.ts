import type { Worker, Entry } from "../../../shared/contracts.ts";

// Evaluate edit rules against the same two immutable Git trees. A hook checks
// the result before routing. It is not a sandbox and never rolls files back.
export async function withHooks(
  worker: Worker,
  capture: (() => () => Set<string>) | undefined,
  log: (message: string, status: NonNullable<Entry["hookStatus"]>) => void,
  invoke: () => Promise<string>,
) {
  const sources = worker.hooks ?? [];

  if (!sources.length) return invoke();

  for (const hook of sources) {
    if (hook.afterPass.length)
      throw Error("These checks require the project runner.");

    if (hook.diagnostic) log(hook.diagnostic, "warning");
  }

  const active = sources.filter((h) => h.afterWorker.length);

  if (!active.length) return invoke();

  if (!capture) throw Error("This runner cannot enforce worker edit hooks.");

  function unavailable(error: string) {
    const message = "Hook check failed for " + worker.id + ". " + error;

    const strict = active.some((h) => h.strict);
    log(message, strict ? "denied" : "warning");

    if (strict) throw Error(message);
  }

  let diff;

  try {
    diff = capture();
  } catch (error) {
    unavailable(String(error));
  }

  if (!diff) return invoke();

  try {
    return await invoke();
  } finally {
    // A provider can fail after writing files. Check those edits too.
    checkEdits(diff);
  }

  function checkEdits(read: () => Set<string>) {
    let changed;

    try {
      changed = [...read()];
    } catch (error) {
      unavailable(String(error));

      return;
    }

    const denied: string[] = [];

    for (const source of active) {
      for (const rule of source.afterWorker) {
        const file = changed.find((path) =>
          "protect" in rule
            ? rule.protect.some((prefix) => path.startsWith(prefix))
            : !rule.allowOnly.some((prefix) => path.startsWith(prefix)),
        );

        const message =
          "Hook · " + rule.name + (file ? " denied " + file : " passed");

        log(message, file ? "denied" : "passed");

        if (file) denied.push(message);
      }
    }

    if (denied.length)
      throw Error(
        denied.join("\n") + ". Changes remain in the worktree for review.",
      );
  }
}
