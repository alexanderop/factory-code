import { Schema as S } from "effect";
import { Slot } from "../../../shared/terminal.ts";
import type { Model } from "../../app/model.ts";

export function canOpenTerminal(m: Model) {
  const run = m.data.runs.find((r) => r.id === m.thread);

  if (!run || run.cloud || run.missing) return false;
  const remote = run.remote;

  if (!remote) return true;
  const env = m.data.environments.find((e) => e.id === remote.environment);

  return !!(
    remote.interactive &&
    remote.version &&
    !run.archived &&
    env?.projects[run.project] === remote.project &&
    env.capabilities[run.project]?.terminal
  );
}

export const maxPanes = 4;

const Group = S.Struct({
  slots: S.Array(Slot).check(S.isMinLength(1), S.isMaxLength(maxPanes)),
  vertical: S.Boolean,
  // Divider positions in thousandths of the group, independent of screen size.
  dividers: S.Array(S.Int).check(S.isMaxLength(maxPanes - 1)),
});

type Group = typeof Group.Type;

export const TerminalLayout = S.Struct({
  version: S.String,
  active: Slot,
  groups: S.Array(Group).check(
    S.isMinLength(1),
    S.isMaxLength(Slot.literals.length),
  ),
  height: S.Int.check(S.isBetween({ minimum: 0, maximum: 4096 })),
});

export type TerminalLayout = typeof TerminalLayout.Type;

export const PaneCommand = S.Literals([
  "Horizontal",
  "Vertical",
  "New",
  "Detach",
  "Rotate",
  "Close",
  "Kill",
  "Reconnect",
  "Next",
  "Previous",
  "Focus",
  "Select",
]);

export type PaneCommand = typeof PaneCommand.Type;

export const Pane = S.Struct({
  epoch: S.Int,
  pending: S.Literals(["", "Kill", "Close"]),
  exit: S.String,
  selection: S.String,
});

export const idle: typeof Pane.Type = {
  epoch: 0,
  pending: "",
  exit: "",
  selection: "",
};

function equal(slots: readonly Slot[], vertical = false): Group {
  return {
    slots,
    vertical,
    dividers: slots
      .slice(1)
      .map((_, i) => Math.round((1000 * (i + 1)) / slots.length)),
  };
}

export function initialLayout(version = ""): TerminalLayout {
  return { version, active: "1", groups: [equal(["1"])], height: 0 };
}

export function validLayout(layout: TerminalLayout) {
  const slots = layout.groups.flatMap((g) => g.slots);

  return (
    slots.includes(layout.active) &&
    new Set(slots).size === slots.length &&
    layout.groups.every(
      (g) =>
        g.dividers.length === g.slots.length - 1 &&
        [...g.dividers, 1000].every(
          (v, i) => v - (g.dividers[i - 1] ?? 0) >= 120,
        ),
    )
  );
}

export function layoutOf(m: Model) {
  const version =
    m.data.runs.find((r) => r.id === m.thread)?.workspaceVersion ?? "";

  const saved = m.terminals[m.thread];

  const live = m.runningShells
    .filter((s) => s.id === m.thread)
    .map((s) => s.slot);

  const first = live[0] ?? "1";

  const layout =
    saved?.version === version
      ? saved
      : { ...initialLayout(version), active: first, groups: [equal([first])] };

  const hidden = live.filter(
    (slot) => !layout.groups.some((g) => g.slots.includes(slot)),
  );

  return hidden.length
    ? {
        ...layout,
        groups: [...layout.groups, ...hidden.map((slot) => equal([slot]))],
      }
    : layout;
}

export const activeGroup = (layout: TerminalLayout) =>
  layout.groups.find((g) => g.slots.includes(layout.active))!;

export function nextSlot(layout: TerminalLayout) {
  return Slot.literals.find(
    (s) => !layout.groups.some((g) => g.slots.includes(s)),
  );
}

export function selectSlot(layout: TerminalLayout, slot: Slot): TerminalLayout {
  return {
    ...layout,
    active: slot,
    groups: layout.groups.some((g) => g.slots.includes(slot))
      ? layout.groups
      : [...layout.groups, equal([slot])],
  };
}

export function removeSlot(
  layout: TerminalLayout,
  slot: Slot,
): TerminalLayout | undefined {
  const index = layout.groups.findIndex((g) => g.slots.includes(slot));
  const group = layout.groups[index];

  if (!group) return layout;
  const other = group.slots.filter((s) => s !== slot);

  const groups = layout.groups.flatMap((g) =>
    g !== group ? [g] : other.length ? [equal(other, g.vertical)] : [],
  );

  if (!groups.length) return;

  const active =
    layout.active !== slot
      ? layout.active
      : (other[Math.max(0, group.slots.indexOf(slot) - 1)] ??
        groups[Math.max(0, index - 1)].slots[0]);

  return { ...layout, groups, active };
}

export function arrange(
  layout: TerminalLayout,
  command: PaneCommand,
): TerminalLayout {
  const current = activeGroup(layout);

  const replace = (group: Group) =>
    layout.groups.map((g) => (g === current ? group : g));

  switch (command) {
    case "Next":
    case "Previous": {
      const all = layout.groups.flatMap((g) => g.slots);

      // Keep the original three quick slots reachable before they are launched.
      const options = [
        ...all,
        ...Slot.literals.slice(0, 3).filter((s) => !all.includes(s)),
      ];

      const delta = command === "Next" ? 1 : -1;

      return selectSlot(
        layout,
        options[
          (options.indexOf(layout.active) + delta + options.length) %
            options.length
        ],
      );
    }

    case "Detach": {
      if (current.slots.length < 2) return layout;
      const remaining = removeSlot(layout, layout.active);

      return remaining ? selectSlot(remaining, layout.active) : layout;
    }

    case "Rotate":
      return {
        ...layout,
        groups: replace({ ...current, vertical: !current.vertical }),
      };
    case "New":
    case "Horizontal":
    case "Vertical": {
      const slot = nextSlot(layout);

      if (!slot) return layout;

      if (command === "New") return selectSlot(layout, slot);

      if (current.slots.length >= maxPanes) return layout;
      const slots = [...current.slots];
      slots.splice(slots.indexOf(layout.active) + 1, 0, slot);

      return {
        ...layout,
        active: slot,
        groups: replace(equal(slots, command === "Vertical")),
      };
    }

    default:
      return layout;
  }
}

export function resize(
  layout: TerminalLayout,
  index: number,
  value: number | null,
): TerminalLayout {
  if (index === -1)
    return {
      ...layout,
      height:
        value === null ? 0 : Math.min(4096, Math.max(145, Math.round(value))),
    };
  const group = activeGroup(layout);

  if (index < 0 || index >= group.dividers.length) return layout;
  const dividers = [...group.dividers];
  const min = (dividers[index - 1] ?? 0) + 120;
  const max = (dividers[index + 1] ?? 1000) - 120;
  dividers[index] = Math.min(
    max,
    Math.max(min, Math.round(value ?? (min + max) / 2)),
  );

  return {
    ...layout,
    groups: layout.groups.map((g) => (g === group ? { ...g, dividers } : g)),
  };
}
