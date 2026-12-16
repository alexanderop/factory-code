import { Action, type State, type Reply } from "../../shared/contracts.ts";

type Start = Extract<Action, { _tag: "Start" | "StartModels" }>;

// Keep only an opaque digest and ID. An ambiguous retry in the same tab
// reuses the ID, while a confirmed send releases it for intentional repeats.
const pending = new Map<string, string>();

export async function submission(
  database: string,
  draft: string | undefined,
  action: Start,
) {
  const bytes = new TextEncoder().encode(
    JSON.stringify([database, draft, action]),
  );

  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

  const key =
    "factory-code.send/" +
    Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join("");

  let id = pending.get(key);

  try {
    const stored = sessionStorage.getItem(key);

    if (stored && /^[a-f0-9-]{36}$/.test(stored)) id ??= stored;
  } catch {
    /* Storage may be restricted. */
  }

  id ??= crypto.randomUUID();
  pending.set(key, id);

  try {
    sessionStorage.setItem(key, id);
  } catch {
    /* Keep the in-memory ID. */
  }

  return {
    id,
    clear() {
      pending.delete(key);

      try {
        sessionStorage.removeItem(key);
      } catch {
        /* Storage may be restricted. */
      }
    },
  };
}

export function confirmedStart(
  state: State,
  action: Start,
  token: string,
): typeof Reply.Type | undefined {
  const owner = (id: string) =>
    state.runs.find((run) =>
      run.entries.some(
        (e) => e.submission?.id === id && e.submission.run === run.id,
      ),
    )?.id;

  if (Action.guards.Start(action)) {
    const id = owner(token);

    return id ? { id, state } : undefined;
  }

  const ids = action.models
    .map((_, i) => owner(token + "-" + i))
    .filter((id) => id !== undefined);

  if (ids.length === action.models.length && ids.length)
    return { id: ids[0], batch: { ids, error: "" }, state };
}
