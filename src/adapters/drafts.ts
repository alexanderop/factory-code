import { Subscription } from "@effect/ui";
import { Schema as S } from "effect";
import {
  activeDraft,
  ComposerDraft,
  currentDrafts,
  draftAddress,
  Msg,
  type Model,
} from "../app/model.ts";

const decode = S.decodeSync(S.fromJsonString(ComposerDraft));

const prefix = (database: string) =>
  "factory-code.drafts.v2/" + encodeURIComponent(database) + "/";

const observed = new Map<string, string>();
let scope = "";
let warned = false;

function read(key: string, raw: string | null) {
  if (!raw) return null;

  try {
    const draft = decode(raw);
    observed.set(key, raw);
    cached.set(draft, raw);

    return draft;
  } catch {
    return null;
  }
}

export function loadDrafts(database: string) {
  scope = prefix(database);
  observed.clear();
  const drafts: Record<string, ComposerDraft> = {};

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const path = localStorage.key(i);

      if (!path?.startsWith(scope)) continue;
      const key = path.slice(scope.length);

      if (!draftAddress(key)) continue;
      const draft = read(key, localStorage.getItem(path));

      if (draft) drafts[key] = draft;
    }
  } catch {
    // Session storage is still available in some restricted profiles.
  }

  return drafts;
}

type Sessions = ReturnType<typeof currentDrafts>;

const cached = new WeakMap<ComposerDraft, string>();

function encode(draft: ComposerDraft | undefined) {
  if (!draft) return;
  const raw = cached.get(draft);

  if (raw) return raw;
  const value = JSON.stringify(draft);
  cached.set(draft, value);

  return value;
}

type Emit = (event: Msg) => void;

// Each key is independent. Check the baseline before deleting or replacing
// anything, including when a storage event is still waiting for delivery.
function reconcile(key: string, drafts: Sessions, emit: Emit, save: boolean) {
  if (!draftAddress(key)) return;
  const previous = observed.get(key);
  const local = encode(drafts[key]);

  if (save && previous === local) return;
  const raw = localStorage.getItem(scope + key);
  const disk = raw === null ? undefined : raw;

  if (previous !== disk) {
    observed.delete(key);
    const draft = read(key, raw);

    if (raw && !draft && local && save) {
      localStorage.setItem(scope + key, local);
      observed.set(key, local);

      return;
    }

    if (local !== observed.get(key))
      emit(Msg.SyncDraft({ key, draft, conflict: previous !== local }));

    return;
  }

  if (!save) return;

  if (local) {
    localStorage.setItem(scope + key, local);
    observed.set(key, local);
  } else {
    localStorage.removeItem(scope + key);
    observed.delete(key);
  }
}

export function syncStorage(
  event: StorageEvent,
  database: string,
  drafts: Sessions,
  emit: Emit,
) {
  if (!database || scope !== prefix(database)) return;

  if (event.key === null) {
    for (const key of observed.keys()) reconcile(key, drafts, emit, false);
  } else if (event.key.startsWith(scope)) {
    reconcile(event.key.slice(scope.length), drafts, emit, false);
  }
}

export function persist(database: string, drafts: Sessions, emit: Emit) {
  if (!database || scope !== prefix(database)) return drafts;

  try {
    const session = { ...drafts };

    for (const key of new Set([...observed.keys(), ...Object.keys(drafts)])) {
      if (!draftAddress(key)) continue;
      reconcile(key, drafts, emit, true);
      delete session[key];
    }

    warned = false;

    return session;
  } catch {
    if (!warned) {
      warned = true;
      emit(
        Msg.DraftError({
          message:
            "Could not save drafts in this browser. Keep this tab open or copy your text.",
        }),
      );
    }

    return drafts;
  }
}

// Effect UI dependency keys are primitive. Track immutable collections by
// identity so rendering a new snapshot doesn't re-encode every saved prompt.
const revisions = new WeakMap<object, number>();
let revision = 0;

function identity(
  value: Model["drafts"] | Model["attachments"] | Model["comparisons"],
) {
  const known = revisions.get(value);

  if (known !== undefined) return known;
  revisions.set(value, ++revision);

  return revision;
}

export function draftSync(m: Model) {
  return Subscription.direct<Model, Msg>(
    "drafts",
    [
      m.data.database,
      identity(m.drafts),
      activeDraft(m),
      m.draft,
      identity(m.attachments),
      m.workflow,
      m.model,
      m.effort,
      m.speed,
      m.provider,
      m.runner,
      identity(m.comparisons),
    ],
    m,
    (_, controls) => {
      queueMicrotask(() =>
        controls.enter((state) => {
          if (state.loaded)
            persist(state.data.database, currentDrafts(state), (msg) =>
              controls.emit(msg),
            );
        }),
      );

      return () => {};
    },
  );
}
