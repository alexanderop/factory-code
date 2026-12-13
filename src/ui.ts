import type { Html } from "@effect/ui/html";
import { Component, Mount } from "@effect/ui";
import { Effect, Stream, Schema } from "effect";
import {
  SlidersHorizontal,
  Pencil,
  Archive,
  ArrowRight,
  ArrowDown,
  ChevronLeft,
  RotateCcw,
  ArrowUp,
  ArrowUpRight,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleAlert,
  CircleCheck,
  Cloud,
  CodeXml,
  FileCode2,
  FileDiff,
  Files,
  Folder,
  FolderGit2,
  FolderPlus,
  GitBranch,
  GitPullRequest,
  History,
  Inbox,
  LoaderCircle,
  MessageSquare,
  Monitor,
  Server,
  MoreHorizontal,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Square,
  SquarePen,
  Terminal,
  Trash2,
  UserRound,
  Users,
  Workflow,
  X,
  type IconNode,
} from "lucide";
import { Msg, set, type Model } from "./model.ts";
import type { Run } from "./contracts.ts";
const icons = {
  SlidersHorizontal,
  Pencil,
  Archive,
  ArrowRight,
  ArrowDown,
  ChevronLeft,
  RotateCcw,
  ArrowUp,
  ArrowUpRight,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleAlert,
  CircleCheck,
  Cloud,
  CodeXml,
  FileCode2,
  FileDiff,
  Files,
  Folder,
  FolderGit2,
  FolderPlus,
  GitBranch,
  GitPullRequest,
  History,
  Inbox,
  LoaderCircle,
  MessageSquare,
  Monitor,
  Server,
  MoreHorizontal,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Square,
  SquarePen,
  Terminal,
  Trash2,
  UserRound,
  Users,
  Workflow,
  X,
};
export type Icon = keyof typeof icons;
export type H = Html.H<Msg>;
export const focus = Mount.make("focus", {}, (node: HTMLElement) =>
  Effect.sync(() => {
    node.focus();
    return Component.noop;
  }),
);
export function ui(h: H) {
  function icon(name: Icon, size = 16) {
    const paths: IconNode = icons[name];
    return h.svg
      .class("ic", name === "LoaderCircle" && "spin")
      .attrs({
        viewBox: "0 0 24 24",
        width: String(size),
        height: String(size),
        stroke: "currentColor",
        fill: "none",
        "stroke-width": "1.75",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "aria-hidden": "true",
      })
      .children(
        paths.map(([tag, attr]) => {
          const attrs: Record<string, string> = {};
          for (const [k, v] of Object.entries(attr))
            if (k !== "key") attrs[k] = String(v);
          const kind = tag as
            | "path"
            | "line"
            | "polyline"
            | "polygon"
            | "rect"
            | "circle"
            | "ellipse";
          return h[kind].attrs(attrs);
        }),
      );
  }
  const button = (
    name: string,
    action: Msg,
    ic?: Icon,
    css = "btn",
    disabled = false,
  ) =>
    h.button
      .class(css)
      .attrs({ type: "button", "aria-label": name, title: name })
      .disabled(disabled)
      .on("click", action)
      .children(ic && icon(ic), !css.includes("icon-only") && name);
  const close = () => button("Close", Msg.Close(), "X", "icon-only");
  const row = (title: string, value: string) =>
    h.div.class("property").children(h.small(title), h.code(value));
  const input = (
    key: "path" | "query" | "title" | "model" | "note",
    name: string,
    value: string,
  ) =>
    h.input
      .class("input")
      .attrs({ placeholder: name, "aria-label": name })
      .value(value)
      .on("input", (e) => set(key, e.value));
  return { icon, button, close, row, input };
}
export const stageIcon = (id: string): Icon =>
  (
    ({
      reproduce: "Search",
      fix: "CodeXml",
      implement: "CodeXml",
      review: "GitPullRequest",
      verify: "ShieldCheck",
      qa: "ShieldCheck",
      chat: "MessageSquare",
    }) as Record<string, Icon>
  )[id] ?? "Box";
export const active = (run: Run) => ["waiting", "running"].includes(run.status);
export const statusLabel = (run: Run) =>
  run.cloud
    ? run.cloud.phase
    : run.status === "waiting"
      ? "Needs approval"
      : run.status.charAt(0).toUpperCase() + run.status.slice(1);
export function projectMark(h: H, name: string) {
  const initials = name.split(/[^a-z0-9]+/i).filter(Boolean);
  const short =
    initials.length > 1 ? initials[0][0] + initials[1][0] : name.slice(0, 2);
  const shade = Array.from(name).reduce((a, c) => a + c.charCodeAt(0), 0) % 5;
  return h.span
    .class("project-mark", "tone" + shade)
    .attr("aria-hidden", "true")
    .children(short.toUpperCase());
}

export function threadList(h: H, m: Model, runs: readonly Run[]) {
  const { icon } = ui(h);
  return runs.map((r) => {
    const project = m.data.projects.find((p) => p.id === r.project)?.name ?? "";
    const status =
      r.status === "waiting"
        ? "Approval"
        : r.status === "completed"
          ? "Done"
          : statusLabel(r);
    return h.button
      .key(r.id)
      .class("thread", r.id === m.thread && "chosen")
      .attr("title", r.title + " · " + new Date(r.updated).toLocaleString())
      .attr("aria-current", r.id === m.thread ? "true" : undefined)
      .on("click", Msg.Select({ id: r.id }))
      .children(
        h.span
          .class("thread-meta")
          .children(
            projectMark(h, project),
            h.span.class("truncate").children(project),
            h.span
              .class("thread-state", r.status)
              .children(
                icon(
                  r.status === "waiting"
                    ? "ShieldCheck"
                    : r.status === "completed"
                      ? "CircleCheck"
                      : r.status === "running"
                        ? "LoaderCircle"
                        : "Circle",
                  13,
                ),
                status,
              ),
          ),
        h.span.class("thread-title truncate").children(r.title),
        h.span
          .class("thread-branch")
          .children(
            icon(r.cloud ? "Cloud" : r.remote ? "Server" : "GitBranch", 13),
            h.span
              .class("truncate")
              .children(
                r.cloud
                  ? "GitHub Actions" +
                      (r.cloud.issue ? " · #" + r.cloud.issue : "")
                  : r.remote
                    ? r.remote.name + " · " + r.branch
                    : r.branch,
              ),
            r.factory.path &&
              h.span
                .class("thread-mode")
                .attr("title", r.factory.name)
                .children(icon("Workflow", 14)),
          ),
      );
  });
}

export const follow = Mount.make(
  "follow",
  { args: { entries: Schema.Number } },
  (node: HTMLElement, _args, changes) =>
    Effect.gen(function* () {
      let bottom = true;
      const watch = () => {
        bottom = node.scrollHeight - node.clientHeight - node.scrollTop < 52;
      };
      yield* Effect.acquireRelease(
        Effect.sync(() => node.addEventListener("scroll", watch)),
        () => Effect.sync(() => node.removeEventListener("scroll", watch)),
      );
      yield* Stream.runForEach(changes, () =>
        Effect.sync(() => {
          if (bottom) node.scrollTop = node.scrollHeight;
        }),
      );
      return Component.noop;
    }),
);
