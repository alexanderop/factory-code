import { Workspace } from "../../app/definition.ts";
import type { Model } from "../../app/model.ts";
import { setupPreview } from "../actions/update.ts";
import { SaveTerminal, InspectServers } from "../../app/ports.ts";
import { Slot } from "../../../shared/terminal.ts";
import {
  activeGroup,
  arrange,
  layoutOf,
  removeSlot,
  selectSlot,
  resize,
  idle,
  initialLayout,
  type TerminalLayout,
} from "./layout.ts";

// An exited shell stays readable until dismissed. Don't restart it as a side
// effect of reopening a different pane after hiding the drawer or reloading.
export function savedLayout(m: Model, layout = layoutOf(m)) {
  let saved = layout;

  for (const slot of Slot.literals) {
    if (!m.panes[slot]?.exit) continue;
    const remaining = removeSlot(saved, slot);

    if (!remaining)
      return { ...initialLayout(saved.version), height: saved.height };
    saved = remaining;
  }

  return saved;
}

function change(m: Model, layout: TerminalLayout, focus = true) {
  return {
    terminals: { ...m.terminals, [m.thread]: layout },
    shellFocus: m.shellFocus + Number(focus),
    shellPreview: null,
  };
}

function save(m: Model, layout: TerminalLayout) {
  return SaveTerminal.make({ id: m.thread, layout: savedLayout(m, layout) });
}

function drop(m: Model, slot: Slot) {
  const prev = layoutOf(m);
  const result = removeSlot(prev, slot);
  const panes = { ...m.panes };
  panes[slot] = { ...idle, epoch: (panes[slot]?.epoch ?? 0) + 1 };

  const layout = result ?? {
    ...initialLayout(prev.version),
    height: prev.height,
  };

  return {
    ...m,
    ...change(m, layout),
    panes,
    shell: !!result,
    shellLarge: !!result && m.shellLarge,
  };
}

export const terminalUpdates = {
  Servers: Workspace.update("Servers", ($, { id, slot, stop }) => {
    if (id !== $.model.thread || (!slot && $.model.scanning && !stop))
      return $.model;

    const { workspaceServers, serverList } = $.model;

    const keep = (item: { identity: string; pid: number }) =>
      item.pid !== stop?.pid || item.identity !== stop.identity;

    return $.evolve({
      scanning: !slot || $.model.scanning,
      serversOpen: !!slot || $.model.serversOpen,
      serverList:
        slot || !serverList
          ? null
          : { ...serverList, items: serverList.items.filter(keep) },
      workspaceServers:
        stop && workspaceServers
          ? { ...workspaceServers, items: workspaceServers.items.filter(keep) }
          : workspaceServers,
    }).run(InspectServers.make({ id, slot, stop }));
  }),
  Listeners: Workspace.update("Listeners", ($, { id, slot, items, error }) => {
    if (id !== $.model.thread) return $.model;

    return slot
      ? $.evolve({ serverList: { id, slot, items, error } })
      : $.evolve({ scanning: false, workspaceServers: { id, items, error } });
  }),
  ShellList: Workspace.update("ShellList", ($, { items }) => {
    const m = $.model;
    const terminals = { ...m.terminals };
    let nextState = m;

    for (const { id, slot, action } of m.runningShells) {
      if (items.some((s) => s.id === id && s.slot === slot)) continue;

      if (action && m.thread === id && nextState.shell) {
        nextState = drop(nextState, slot);
        nextState = {
          ...nextState,
          runningShells: nextState.runningShells.filter(
            (s) => s.id !== id || s.slot !== slot,
          ),
        };
        terminals[id] = nextState.terminals[id];
        continue;
      }

      const layout = terminals[id];

      if (!layout) continue;

      if (
        m.shell &&
        m.thread === id &&
        activeGroup(layout).slots.includes(slot)
      )
        continue;
      const next = removeSlot(layout, slot);

      if (next) terminals[id] = next;
      else delete terminals[id];
    }

    const next = { ...nextState, runningShells: items, terminals };
    const updated = $.evolve(next);

    if (nextState !== m) return updated.run(save(next, layoutOf(next)));

    const open = setupPreview(next, m.runningShells);

    return open ? $.evolve(open.model).run(open.request) : updated;
  }),
  Shell: Workspace.update("Shell", ($, { id, slot, command }) => {
    const m = $.model;

    if (!m.shell || m.thread !== id) return m;
    const layout = layoutOf(m);
    const pane = m.panes[slot] ?? idle;

    if (command !== "Select" && !activeGroup(layout).slots.includes(slot))
      return m;

    if (command === "Focus" && layout.active === slot) return m;

    if (command === "Kill" || command === "Close") {
      if (pane.pending) return m;

      if (pane.exit) {
        const next = drop(m, slot);

        return $.evolve(next).run(save(next, layoutOf(next)));
      }

      return $.evolve({
        panes: { ...m.panes, [slot]: { ...pane, pending: command } },
      });
    }

    let next = arrange(selectSlot(layout, slot), command);
    const panes = { ...m.panes };
    const target = panes[next.active] ?? idle;

    if (command === "Reconnect" || (command === "Select" && target.exit)) {
      panes[next.active] = { ...idle, epoch: target.epoch + 1 };
    }

    if (activeGroup(layout) !== activeGroup(next)) {
      for (const old of activeGroup(layout).slots) {
        if (activeGroup(next).slots.includes(old)) continue;

        if (panes[old]?.pending) return m;

        if (panes[old]?.exit) next = removeSlot(next, old) ?? next;
        panes[old] = { ...idle, epoch: (panes[old]?.epoch ?? 0) + 1 };
      }
    }

    const state = { ...m, ...change(m, next, command !== "Focus"), panes };

    return $.evolve(state).run(save(state, next));
  }),
  ShellEnded: Workspace.update(
    "ShellEnded",
    ($, { id, slot, message, epoch }) => {
      const m = $.model;
      const current = m.panes[slot] ?? idle;

      if (
        !m.shell ||
        m.thread !== id ||
        current.epoch !== epoch ||
        !activeGroup(layoutOf(m)).slots.includes(slot)
      )
        return m;

      if (current.pending === "Close") {
        const next = drop(m, slot);

        return $.evolve(next).run(save(next, layoutOf(next)));
      }

      const panes = {
        ...m.panes,
        [slot]: { ...current, exit: message, pending: "" as const },
      };

      return $.evolve({ panes }).run(save({ ...m, panes }, layoutOf(m)));
    },
  ),
  ShellSelection: Workspace.update(
    "ShellSelection",
    ($, { id, slot, text, epoch }) => {
      const m = $.model;
      const current = m.panes[slot] ?? idle;

      if (
        !m.shell ||
        m.thread !== id ||
        current.epoch !== epoch ||
        !activeGroup(layoutOf(m)).slots.includes(slot)
      )
        return m;

      return $.evolve({
        panes: { ...m.panes, [slot]: { ...current, selection: text } },
      });
    },
  ),
  ShellSize: Workspace.update(
    "ShellSize",
    ($, { id, group, index, value, commit }) => {
      const m = $.model;
      const layout = layoutOf(m);

      if (
        !m.shell ||
        m.thread !== id ||
        activeGroup(layout).slots.join(",") !== group
      )
        return m;
      const next = resize(layout, index, value);

      if (!commit)
        return $.evolve({ shellPreview: value === null ? null : next });

      return $.evolve(change(m, next, false)).run(save(m, next));
    },
  ),
  ShellSaved: Workspace.update("ShellSaved", ($, { error }) =>
    error ? $.evolve({ error }) : $.model,
  ),
};
