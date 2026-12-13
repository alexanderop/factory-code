import type { Html } from "@effect/ui/html";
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

export type IconName = keyof typeof icons;

export function Icon<M>(h: Html.H<M>, name: IconName, size = 16) {
  const paths: IconNode = icons[name];

  return h.svg
    .class(
      "ic tw:inline-block tw:flex-none tw:align-middle",
      name === "LoaderCircle" && "tw:motion-safe:animate-spin",
    )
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

        // SAFETY: The Lucide icons registered here only use these SVG primitives.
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
