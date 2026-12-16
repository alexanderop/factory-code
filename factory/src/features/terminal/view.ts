import {
  activeGroup,
  idle,
  layoutOf,
  maxPanes,
  nextSlot,
  type PaneCommand,
} from "./layout.ts";
import "./terminal.css";
import { Mount } from "@effect/ui";
import { Effect, Queue, Schema, Stream } from "effect";
import { Slot } from "../../../shared/terminal.ts";
import { Button, Icon } from "../../components/controls.ts";
import { Msg, selected, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";

const args = Schema.Struct({
  id: Schema.String,
  root: Schema.String,
  directory: Schema.String,
  slot: Slot,
  kill: Schema.Boolean,
  workspace: Schema.String,
  epoch: Schema.Int,
  focus: Schema.Int,
  mac: Schema.Boolean,
  canAddToChat: Schema.Boolean,
});

const mount = Mount.makeStream(
  "WorktreeTerminal",
  { args },
  (node: HTMLElement, initial, changes) =>
    Stream.callback<Msg>(
      Effect.fnUntraced(function* (queue) {
        const { id, slot, epoch } = initial;

        const client = yield* Effect.tryPromise(
          () => import("./client.ts"),
        ).pipe(
          Effect.flatMap(({ start }) =>
            Effect.acquireRelease(
              Effect.try(() =>
                start(node, id, slot, initial.mac, initial.workspace, {
                  root: initial.root,
                  openFile: (target) =>
                    Queue.offerUnsafe(
                      queue,
                      Msg.OpenWorkingFile({
                        ...target,
                        terminal: { id, slot, root: initial.root },
                      }),
                    ),
                  ended: (message) =>
                    Queue.offerUnsafe(
                      queue,
                      Msg.ShellEnded({ id, slot, epoch, message }),
                    ),
                  selection: (text) =>
                    Queue.offerUnsafe(
                      queue,
                      Msg.ShellSelection({ id, slot, epoch, text }),
                    ),
                  addToChat: initial.canAddToChat
                    ? () => Queue.offerUnsafe(queue, Msg.AddTerminal())
                    : undefined,
                  command: (command) =>
                    Queue.offerUnsafe(queue, Msg.Shell({ id, slot, command })),
                  visit: (url) =>
                    Queue.offerUnsafe(queue, Msg.ShellVisit({ id, url })),
                }),
              ),
              (client) => Effect.sync(() => client.dispose()),
            ),
          ),
          Effect.catch(() =>
            Effect.sync(() => {
              Queue.offerUnsafe(
                queue,
                Msg.ShellEnded({
                  id,
                  slot,
                  epoch,
                  message: "Could not load terminal.",
                }),
              );
            }),
          ),
        );

        if (!client) return;
        let last = -1;

        function update(next: typeof initial) {
          if (!client) return;

          client.directory(next.directory);

          if (next.kill) client.kill();

          if (next.focus >= 0 && last !== next.focus) client.focus();
          last = next.focus;
        }

        update(initial);
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            update(next);
          }),
        ).pipe(Effect.forkScoped);
      }),
    ),
);

export function terminalPanel(h: H, m: Model, branch: string, dock = false) {
  const id = m.thread;
  const layout = m.shellPreview ?? layoutOf(m);
  const { active, groups, height } = layout;
  const group = activeGroup(layout);
  const { slots, vertical, dividers } = group;
  const current = m.panes[active] ?? idle;

  const shellInfo = m.runningShells.find(
    (s) => s.id === id && s.slot === active,
  );

  const job = shellInfo?.action;

  const split = slots.length > 1;
  const free = nextSlot(layout);
  const blocked = !free || slots.length >= maxPanes;
  const run = selected(m);

  const servers =
    m.serverList?.id === id && m.serverList.slot === active
      ? m.serverList
      : null;

  const refresh = Msg.Servers({ id, slot: active, stop: null });

  const act = (command: PaneCommand, slot = active) =>
    Msg.Shell({ id, slot, command });

  const tab = (slot: Slot) =>
    Button(h, {
      label: slot,
      accessibleLabel: "Shell " + slot,
      variant: "plain",
      selected: slot === active,
      onClick: act("Select", slot),
    }).key(slot);

  function separator(index: number) {
    const drawer = index === -1;

    const label = drawer
      ? "Resize terminal"
      : "Resize shells " + slots[index] + " and " + slots[index + 1];

    return h.div
      .key("size" + index)
      .class("shell-resizer", drawer && "shell-edge")
      .attrs({
        role: "separator",
        tabindex: "0",
        "aria-label": label,
        "aria-orientation": drawer || vertical ? "horizontal" : "vertical",
        "aria-valuemin": drawer
          ? "0"
          : String((dividers[index - 1] ?? 0) + 120),
        "aria-valuemax": drawer
          ? "4096"
          : String((dividers[index + 1] ?? 1000) - 120),
        "aria-valuenow": String(drawer ? height : dividers[index]),
        "aria-valuetext": drawer
          ? height
            ? height + " pixels"
            : "Automatic"
          : Math.round(dividers[index] / 10) + "%",
        "data-thread": id,
        "data-divider": String(index),
        "data-group": slots.join(","),
        title: label + " · Double-click or press Enter to reset",
      });
  }

  function pane(slot: Slot, i: number) {
    const info = m.panes[slot] ?? idle;
    const weight = (dividers[i] ?? 1000) - (dividers[i - 1] ?? 0);

    return h.section
      .key(id + "-" + slot)
      .class("shell-pane", slot === active && "active")
      .attrs({ "aria-label": "Terminal " + slot, "data-slot": slot })
      .style({ flex: weight + " 1 0px" })
      .children(
        h.div
          .key([id, slot, layout.version, info.epoch].join("/"))
          .class("shell-screen")
          .onMount(
            mount({
              id,
              slot,
              root: run?.cwd ?? "",
              directory:
                m.runningShells.find((s) => s.id === id && s.slot === slot)
                  ?.directory ??
                run?.cwd ??
                "",
              workspace: layout.version,
              epoch: info.epoch,
              kill: !!info.pending,
              mac: m.mac,
              canAddToChat: run?.provider !== "example",
              focus: active === slot ? m.shellFocus : -1,
            }),
          ),
        split &&
          h.button
            .class("shell-badge")
            .attrs({
              "aria-label": "Focus shell " + slot,
              title: "Focus shell " + slot,
            })
            .on("click", act("Select", slot))
            .children(slot),
        info.exit &&
          h.div.class("shell-exit").children(
            h.small
              .class("truncate")
              .attr("title", info.exit)
              .children(info.exit),
            Button(h, {
              label: "Reconnect",
              variant: "plain",
              icon: "RefreshCw",
              onClick: act("Reconnect", slot),
            }),
            Button(h, {
              label: "Close shell " + slot,
              variant: "icon",
              icon: "X",
              onClick: act("Close", slot),
            }),
          ),
      );
  }

  return h.section
    .class(
      "shell-panel",
      m.shellLarge && "large",
      !!m.shellPreview && "dragging",
    )
    .attr("aria-label", "Worktree terminal")
    .style({
      "--drawer-height": height
        ? height + "px"
        : vertical && split
          ? Math.min(58, 22 + 10 * slots.length) + "vh"
          : "min(36vh,380px)",
    })
    .children(
      !m.shellLarge && !dock && separator(-1),
      h.div.class("line").children(
        h.div
          .class("shell-tabs")
          .attr("aria-label", "Terminal groups")
          .children(
            Icon(h, "Terminal", 15),
            shellInfo?.shell &&
              h.small
                .class("truncate")
                .attr("title", shellInfo.directory ?? "")
                .children(
                  shellInfo.shell +
                    (shellInfo.directory
                      ? " · " + shellInfo.directory.split("/").at(-1)
                      : "") +
                    (shellInfo.idle ? " · Idle" : ""),
                ),
            groups.map((g) =>
              h.div
                .key("group-" + g.slots[0])
                .class("shell-tab-group", g === group && "current")
                .children(g.slots.map(tab)),
            ),
            Slot.literals
              .slice(0, 3)
              .filter((s) => !groups.some((g) => g.slots.includes(s)))
              .map(tab),
          ),
        job
          ? h.span
              .class(
                "shell-action truncate",
                job.exit === null && "running",
                !!job.exit && "failed",
              )
              .children(
                job.name +
                  " · " +
                  (job.exit === null ? "Running" : "Exit " + job.exit),
              )
          : h.code.class("truncate tw:mr-auto").children(branch),
        h.div.class("shell-tools").children(
          job?.previewUrl &&
            Button(h, {
              label: "Open action preview",
              icon: "Globe",
              variant: "icon",
              onClick: Msg.ShellVisit({ id, url: job.previewUrl }),
            }),
          !!current.selection &&
            run?.provider !== "example" &&
            Button(h, {
              label: "Add selection to message",
              icon: "MessageSquare",
              variant: "icon",
              onClick: Msg.AddTerminal(),
            }),
          Button(h, {
            label: "New terminal",
            icon: "Plus",
            variant: "icon",
            onClick: act("New"),
            disabled: !free,
          }),
          Button(h, {
            label: "Split terminal horizontally",
            icon: "Columns2",
            variant: "icon",
            onClick: act("Horizontal"),
            disabled: blocked,
          }),
          Button(h, {
            label: "Split terminal vertically",
            icon: "Rows2",
            variant: "icon",
            onClick: act("Vertical"),
            disabled: blocked,
          }),
          split &&
            Button(h, {
              label: "Rotate terminal split",
              icon: "RotateCw",
              variant: "icon",
              onClick: act("Rotate"),
            }),
          split &&
            Button(h, {
              label: "Move shell to separate group",
              icon: "Ungroup",
              variant: "icon",
              onClick: act("Detach"),
            }),
          !current.exit &&
            Button(h, {
              label:
                job && job.exit !== null
                  ? "Close action output"
                  : "Kill terminal",
              icon: "Trash2",
              variant: "icon",
              onClick: act(job ? "Close" : "Kill"),
              disabled: !!current.pending,
            }),
          !run?.remote &&
            Button(h, {
              label: "Running servers",
              icon: "Globe",
              variant: "icon",
              selected: m.serversOpen,
              onClick: m.serversOpen
                ? Msg.Toggle({ key: "serversOpen" })
                : refresh,
            }),
          !m.compact &&
            !m.shellLarge &&
            Button(h, {
              label: m.shellRight
                ? "Move terminal to bottom"
                : "Move terminal to right",
              icon: m.shellRight ? "ArrowDown" : "PanelRight",
              variant: "icon",
              onClick: Msg.Toggle({ key: "shellRight" }),
            }),
          !dock &&
            Button(h, {
              label: m.shellLarge ? "Restore terminal" : "Expand terminal",
              icon: m.shellLarge ? "ArrowDown" : "ArrowUp",
              variant: "icon",
              onClick: Msg.Toggle({ key: "shellLarge" }),
            }),
          Button(h, {
            label: "Hide terminal",
            icon: "X",
            variant: "icon",
            onClick: dock
              ? Msg.Toggle({ key: "panel" })
              : Msg.Shortcut({ command: "terminal" }),
          }),
        ),
      ),
      m.serversOpen &&
        !run?.remote &&
        h.div.class("line").children(
          Button(h, {
            label: "Refresh servers",
            icon: "RefreshCw",
            variant: "icon",
            onClick: refresh,
          }),
          !servers && h.small("Refresh to list servers for this shell."),
          servers &&
            !servers.items.length &&
            h.small(servers.error || "No listening servers"),
          servers?.items.map((s) =>
            h.div.class("line").children(
              Button(h, {
                label: s.name + " · " + s.port,
                variant: "plain",
                onClick: Msg.ShellVisit({ id, url: s.url }),
              }),
              Button(h, {
                label: "Stop server on port " + s.port,
                icon: "X",
                variant: "icon",
                onClick: Msg.Servers({ id, slot: active, stop: s }),
              }),
            ),
          ),
        ),
      h.div
        .key("panes")
        .class("shell-panes", vertical && "stacked", split && "split")
        .children(
          slots.flatMap((slot, i) =>
            i ? [separator(i - 1), pane(slot, i)] : [pane(slot, i)],
          ),
        ),
    );
}
