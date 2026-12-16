import { Action, type Run } from "../../../shared/contracts.ts";
import {
  SidebarChange,
  target,
  type OrderSection,
} from "../../../shared/sidebar.ts";
import { Msg, send, type Model } from "../../app/model.ts";
import { type H, active } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";
import { groups, type Heading } from "./organization.ts";

type Drop = Extract<Msg, { _tag: "DropGroup" }>;

export function quickAction(r: Run) {
  if (r.triage?.snooze) return "Wake";

  if (r.organization?.settled) return "Reopen";

  if (!active(r)) return "Settle";
}

export function sweep(m: Model, action: string, ids: readonly string[]) {
  const selected = new Set(ids);

  const runs = groups(m)
    .flatMap((g) => g.visible)
    .filter((r) => selected.has(r.id));

  if (
    !runs.length ||
    runs.length !== ids.length ||
    runs.some((r) => quickAction(r) !== action)
  )
    return;

  const change =
    action === "Wake"
      ? SidebarChange.cases.Snooze.make({ until: 0 })
      : SidebarChange.cases.Settle.make({ settled: action === "Settle" });

  return Action.cases.Sidebar.make({ targets: runs.map(target), change });
}

function arrange(
  rows: readonly Run[],
  section: OrderSection,
  into: string,
  anchor: Run | undefined,
  after: boolean,
  heading = false,
) {
  return Action.cases.Sidebar.make({
    targets: rows.map(target),
    change: SidebarChange.cases.Arrange.make({
      section,
      into,
      anchor: anchor ? target(anchor) : null,
      after,
      heading,
    }),
  });
}

export function planDrop(m: Model, drop: Drop, lists: readonly Heading[]) {
  const { id, heading, source, anchor, after } = drop;
  const destination = lists.find((g) => g.key === heading);
  const part = destination?.section ?? heading;
  const into = destination?.group ?? "";
  const visible = lists.flatMap((g) => g.visible);

  if (part !== "Active" && part !== "Pinned" && part !== "Settled") return;

  if (source) {
    const from = lists.find((g) => g.key === source);

    if (
      !from?.group ||
      !destination?.group ||
      part === "Settled" ||
      part !== from.section ||
      into === from.group ||
      m.projectFilter
    )
      return;

    return arrange(from.rows, part, into, destination.rows[0], after, true);
  }

  const ids = new Set(m.marked.includes(id) ? m.marked : [id]);
  const moving = visible.filter((r) => ids.has(r.id));

  if (moving.length !== ids.size || !moving.some((r) => r.id === id)) return;

  if (part === "Settled") {
    if (moving.some((r) => active(r))) return;
    const items = moving.filter((r) => !r.organization?.settled);

    if (!items.length) return;

    return Action.cases.Sidebar.make({
      targets: items.map(target),
      change: SidebarChange.cases.Settle.make({ settled: true }),
    });
  }

  if (m.layout.projects && part === "Active") return;
  const peer = destination?.visible.find((r) => r.id === anchor);

  if (anchor && (!peer || moving.includes(peer))) return;

  return arrange(moving, part, into, peer, after);
}

function arrows(
  h: H,
  m: Model,
  up: Action | undefined,
  down: Action | undefined,
  inline: boolean,
) {
  return h.div.class("order-arrows", inline && "inline-order").children(
    [up, down].map((action, i) =>
      Button(h, {
        label: i ? "Move down" : "Move up",
        icon: i ? "ArrowDown" : "ArrowUp",
        variant: inline ? "icon" : "default",
        disabled: !action || m.busy || !m.online,
        onClick: action ? send(action) : Msg.Close(),
      }),
    ),
  );
}

export function rowArrows(
  h: H,
  m: Model,
  g: Heading,
  r: Run,
  index: number,
  inline: boolean,
) {
  if (g.project || (g.section !== "Active" && g.section !== "Pinned")) return;

  const prev = g.rows[index - 1],
    next = g.rows[index + 1];

  return arrows(
    h,
    m,
    prev && arrange([r], g.section, g.group, prev, false),
    next && arrange([r], g.section, g.group, next, true),
    inline,
  );
}

export function moveControls(h: H, m: Model, r: Run, heading?: Heading) {
  const lists = groups({ ...m, filter: "Threads" });

  if (!heading) {
    const g = lists.find((g) => g.rows.some((row) => row.id === r.id));

    if (g && g.rows.length > 1)
      return rowArrows(
        h,
        m,
        g,
        r,
        g.rows.findIndex((row) => row.id === r.id),
        false,
      );

    return;
  }

  const part = heading.section;

  if (
    m.projectFilter ||
    !heading.group ||
    (part !== "Active" && part !== "Pinned")
  )
    return;
  const peers = lists.filter((g) => g.section === part && g.group);
  const index = peers.findIndex((g) => g.key === heading.key);

  if (index < 0 || peers.length < 2) return;

  const to = (g: Heading | undefined, after: boolean) =>
    g && arrange(heading.rows, part, g.group, g.rows[0], after, true);

  return arrows(
    h,
    m,
    to(peers[index - 1], false),
    to(peers[index + 1], true),
    false,
  );
}

export function quickButton(h: H, m: Model, r: Run) {
  const action = quickAction(r);

  if (!action) return;

  const icon =
    action === "Wake"
      ? "Sun"
      : r.organization?.settled
        ? "RotateCcw"
        : "CircleCheck";

  return h.button
    .class("quick-triage")
    .attrs({
      type: "button",
      "aria-label": action,
      "aria-description": r.title,
      title: action + " · Drag across rows to apply to a range",
      "data-quick": action,
    })
    .disabled(!m.online || m.busy)
    .on("click", Msg.Sweep({ ids: [r.id], action }))
    .children(Icon(h, icon, 16));
}
