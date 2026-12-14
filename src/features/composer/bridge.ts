import type { Msg } from "../../app/model.ts";

// Use the same synchronous Effect UI subscription as keyboard shortcuts.
// Otherwise an immediate thread switch can overtake the last edit.
export const promptEvents = new WeakMap<Document, (msg: Msg) => void>();

// The page can close before the last edit is rendered.
// Use the active editor only for the matching draft and only while it is mounted.
export const snapshots = new WeakMap<
  Element,
  {
    id: string;
    read: () => string;
    selection: () => { from: number; to: number };
    point: (x: number, y: number) => number | null;
    insert: (from: number, to: number, text: string) => void;
  }
>();

export function lastEdit(field: Element | null, id: string, fallback: string) {
  if (!field) return fallback;

  if (field instanceof HTMLTextAreaElement) return field.value;
  const snapshot = snapshots.get(field);

  return snapshot?.id === id ? snapshot.read() : fallback;
}
