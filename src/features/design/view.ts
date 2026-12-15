import { Mount } from "@effect/ui";
import { Stream } from "effect";
import {
  Task,
  designTitle,
  taskAction,
  type DesignTask,
} from "../../../shared/tasks.ts";
import { elapsed } from "../tasks/view.ts";
import { Html } from "@effect/ui/html";
import { Schema as S } from "effect";
import {
  DesignAction,
  groups,
  type System,
  type Version,
} from "../../../shared/design.ts";
import {
  Button,
  Icon,
  Segmented,
  inputStyle,
} from "../../components/controls.ts";
import {
  Draft,
  Event,
  Model,
  initial,
  tabs,
  update,
  selected,
  implementation,
} from "./state.ts";
import { review } from "./review.ts";
import { request } from "./request.ts";
import "./design.css";

const props = S.Struct({
  project: S.String,
  tasks: S.Array(Task.cases.Design),
  target: S.String,
  visit: S.Int,
  name: S.String,
  codex: S.Boolean,
  claude: S.Boolean,
});

type H = Html.H<Event> & { readonly props: typeof props.Type };

const actions = DesignAction.cases;
const send = (action: DesignAction) => Event.Request({ action });
const mode = (mode: Model["mode"]) => Event.Mode({ mode });

const field = (
  name:
    | "search"
    | "brief"
    | "title"
    | "html"
    | "guidance"
    | "group"
    | "confirm"
    | "compare",
  value: string,
) => Event.Field({ name, value });

function provider(h: H, m: Model) {
  return h.div.class("ds-row").children(
    Segmented(
      h,
      "Design agent",
      m.provider,
      ["codex", "claude-code"] as const,
      (provider) => Event.Provider({ provider }),
      (value) => (value === "codex" ? "Codex" : "Claude Code"),
    ),
    !(m.provider === "codex" ? h.props.codex : h.props.claude) &&
      h.small("CLI not detected"),
  );
}

function entry(
  h: H,
  name: "search" | "brief" | "title" | "html" | "guidance",
  value: string,
  placeholder: string,
  rows = 0,
) {
  const attrs = {
    "aria-label": placeholder,
    placeholder,
    maxlength: {
      html: "262144",
      title: "120",
      search: "4000",
      brief: "4000",
      guidance: "4000",
    }[name],
  };

  if (rows)
    return h.textarea
      .class(inputStyle)
      .attrs({ ...attrs, rows: String(rows) })
      .value(value)
      .on("input", (e) => field(name, e.value));

  return h.input
    .class(inputStyle)
    .attrs(attrs)
    .value(value)
    .on("input", (e) => field(name, e.value));
}

function research(h: H, m: Model) {
  const kit = m.book.kit;

  return h.section.class("ds-start").children(
    !kit &&
      h.div
        .class("ds-print")
        .attr("aria-hidden", "true")
        .children(
          [
            "var(--blue)",
            "var(--teal)",
            "var(--green)",
            "var(--orange)",
            "var(--purple)",
          ].map((color) => h.i.style({ background: color })),
          h.b("Aa"),
        ),
    h.h3(kit ? "Refresh the design system" : "Discover your project’s design"),
    h.p(
      kit
        ? "Research this checkout again. A successful result replaces the catalog and keeps your prototypes and guidance."
        : "Find the colors, type, controls and interaction patterns your product already uses. Each finding includes a source location.",
    ),
    provider(h, m),
    h.small(
      "Your selected CLI reads this project and sends context to its AI provider. Usage may incur charges. Results stay in local SQLite. No project files are written.",
    ),
    h.div.class("ds-row").children(
      Button(h, {
        label: kit ? "Regenerate system" : "Generate design system",
        variant: "primary",
        icon: "Sparkle",
        disabled: !!m.request,
        onClick: send(actions.Research.make({ provider: m.provider })),
      }),
      kit &&
        Button(h, {
          label: "Cancel rebuild",
          variant: "plain",
          onClick: field("confirm", ""),
        }),
    ),
  );
}

function swatch(value: string) {
  return /^(?:#[\da-f]{3,8}|(?:oklch|oklab|hsl|hsla|rgba?|hwb|lab|lch|color-mix|color)\([\w#.,%/ ()+-]+\)|[a-z]+)$/i.test(
    value,
  ) && !/(?:url|var)\(/i.test(value)
    ? value
    : "";
}

function matches(query: string, ...values: string[]) {
  return values.join(" ").toLowerCase().includes(query.trim().toLowerCase());
}

function system(h: H, m: Model, kit: System) {
  const tokens = kit.tokens.filter(
    (t) =>
      (m.group === "All" || t.group === m.group) &&
      matches(
        m.search,
        t.name,
        t.source,
        t.usage,
        t.value,
        t.resolved,
        t.group,
      ),
  );

  const examples = (items: System["components"]) =>
    items.filter((t) =>
      matches(m.search, t.name, t.source, t.usage, ...t.states),
    );

  const components = examples(kit.components);
  const patterns = examples(kit.patterns);

  function list(title: string, items: System["components"]) {
    return (
      !!items.length &&
      h.section
        .class("ds-stack")
        .children(
          h.h3(title + " · " + items.length),
          h.div
            .class("ds-grid")
            .children(
              items.map((t) =>
                h.div
                  .class("ds-card")
                  .children(
                    h.strong(t.name),
                    h.p(t.usage),
                    h.div
                      .class("ds-row")
                      .children(
                        t.states.map((s) =>
                          h.span.class("ds-badge").children(s),
                        ),
                      ),
                    h.code(t.source + ":" + t.line),
                  ),
              ),
            ),
        )
    );
  }

  const colors = kit.tokens.flatMap((t) =>
    t.group === "Color" && swatch(t.resolved) ? [t] : [],
  );

  return h.div.class("ds-stack").children(
    h.div.class("ds-update").children(
      h.div.class("ds-between").children(
        provider(h, m),
        Button(h, {
          label: "Check for updates",
          disabled: !!m.request,
          variant: "primary",
          icon: "RefreshCw",
          onClick: send(actions.Review.make({ provider: m.provider })),
        }),
      ),
      h.small(
        "The agent checks project sources against this design system. Review changes before applying. Provider charges may apply.",
      ),
    ),
    review(h, m, kit, h.props.project),
    !m.search &&
      h.section
        .class("ds-summary")
        .children(
          !!colors.length &&
            h.div
              .class("ds-spectrum")
              .children(
                colors.map((t) =>
                  h.i
                    .style({ backgroundColor: t.resolved })
                    .attr("title", t.name + " · " + t.resolved),
                ),
              ),
          h.div
            .class("ds-stack")
            .children(
              h.p(kit.summary.replaceAll("`", "")),
              h.div
                .class("ds-row")
                .children(
                  h.strong(kit.tokens.length + " tokens"),
                  h.strong(kit.components.length + " components"),
                  h.strong(kit.patterns.length + " patterns"),
                ),
              h.small(
                (kit.provider === "codex" ? "Codex" : "Claude Code") +
                  " · " +
                  new Date(kit.created).toLocaleDateString() +
                  " · " +
                  kit.files.length +
                  " sources",
              ),
            ),
        ),
    !!m.changed.length &&
      h.div
        .class("ds-warning")
        .children(
          h.strong("Source changed since research"),
          h.code(m.changed.join(", ")),
        ),
    !m.search &&
      kit.showcase &&
      h.section.class("ds-stack").children(
        h.h3("AI component preview"),
        h.iframe.key(String(kit.created)).attrs({
          src: "/api/prototype/" + h.props.project + "/showcase",
          sandbox: "",
          title: "Component preview",
          referrerpolicy: "no-referrer",
        }),
      ),
    h.div.class("ds-row").children(
      entry(h, "search", m.search, "Search tokens, components and sources"),
      Button(h, {
        label: "Rebuild system",
        variant: "plain",
        onClick: field("confirm", "refresh"),
      }),
    ),
    h.div.class("ds-row").children(
      ["All", ...groups].map(
        (g) =>
          (g === "All" || kit.tokens.some((t) => t.group === g)) &&
          h.button
            .class("ds-filter")
            .attr("aria-pressed", String(g === m.group))
            .on("click", field("group", g))
            .children(g),
      ),
    ),
    !!tokens.length &&
      h.div.class("ds-grid ds-tokens").children(
        tokens.map((t) =>
          h.details.class("ds-token").children(
            h.summary.children(
              t.group === "Color" && swatch(t.resolved)
                ? h.i.style({ backgroundColor: t.resolved })
                : h.i(
                    {
                      Type: "Aa",
                      Space: "↔",
                      Motion: "↗",
                      Color: "◇",
                      Other: "◇",
                      Radius: "◇",
                    }[t.group],
                  ),
              h.span.children(h.strong(t.name), h.code(t.resolved)),
              Icon(h, "ChevronDown"),
            ),
            h.div
              .class("ds-stack")
              .children(
                h.p(t.usage),
                t.value !== t.resolved && h.code(t.value),
                h.small(
                  t.verified ? "CSS declaration verified" : "AI interpretation",
                ),
                h.code(t.source + ":" + t.line),
              ),
          ),
        ),
      ),
    !tokens.length &&
      (m.group !== "All" || (!components.length && !patterns.length)) &&
      h.p("No matching findings."),
    m.group === "All" && list("Components", components),
    m.group === "All" && list("Interaction patterns", patterns),
  );
}

function create(h: H, m: Model) {
  const base = m.mode === "Revise" ? selected(m) : undefined;
  const manual = m.mode === "HTML";

  return h.section.class("ds-stack ds-card").children(
    h.h3(
      manual
        ? "Save a self-contained prototype"
        : base
          ? "Iterate on " + base.title
          : "Explore an idea",
    ),
    manual
      ? h.div
          .class("ds-stack")
          .children(
            entry(h, "title", m.title, "Prototype title"),
            entry(h, "html", m.html, "Self-contained HTML", 9),
            h.small("Inline styles and scripts only. Up to 256 KiB."),
          )
      : h.div.class("ds-stack").children(
          entry(
            h,
            "brief",
            m.brief,
            base ? "What should change?" : "Describe a screen or interaction",
            4,
          ),
          provider(h, m),
          Segmented(
            h,
            "Number of concepts",
            m.pair ? "Two directions" : "One concept",
            ["One concept", "Two directions"],
            (value) =>
              value === (m.pair ? "Two directions" : "One concept")
                ? mode(m.mode)
                : Event.Pair(),
          ),
          h.small(
            "Uses your CLI, project sources, saved design system and guidance. Provider charges may apply.",
          ),
        ),
    h.div.class("ds-row").children(
      manual
        ? Button(h, {
            label: "Save prototype",
            variant: "primary",
            disabled: !!m.request || !m.title.trim() || !m.html.trim(),
            onClick: send(
              actions.Save.make({
                base: "",
                title: m.title.trim() || "Untitled",
                html: m.html || " ",
                description: "Imported HTML",
              }),
            ),
          })
        : Button(h, {
            label: base ? "Generate revision" : "Generate prototypes",
            icon: "Sparkle",
            variant: "primary",
            disabled: !!m.request || !m.brief.trim(),
            onClick: send(
              actions.Create.make({
                provider: m.provider,
                brief: m.brief,
                base: base?.id ?? "",
                pair: m.pair,
              }),
            ),
          }),
      Button(h, {
        label: "Cancel",
        variant: "plain",
        onClick: mode("Browse"),
      }),
    ),
  );
}

function frame(h: H, m: Model, v: Version) {
  const active = selected(m)?.id === v.id;

  return h.section
    .key(v.id)
    .class("ds-stack ds-frame")
    .children(
      h.div.class("ds-between").children(
        h.strong(v.title + " · v" + v.revision),
        active
          ? Button(h, {
              label: v.favorite ? "Remove favorite" : "Favorite",
              icon: "Star",
              selected: v.favorite,
              variant: "icon",
              disabled: !!m.request,
              onClick: send(actions.Favorite.make({ id: v.id })),
            })
          : Button(h, {
              label: "Select this version",
              onClick: Event.Choose({ id: v.id }),
            }),
      ),
      h.p(v.description),
      m.source
        ? h.pre.class("scroll").children(v.html)
        : h.iframe.class(m.phone && "ds-phone").attrs({
            title: v.title,
            sandbox: "allow-scripts",
            referrerpolicy: "no-referrer",
            src: "/api/prototype/" + h.props.project + "/" + v.id,
          }),
      h.small(
        v.provider +
          " · " +
          new Date(v.created).toLocaleString() +
          (v.system && m.book.kit?.created !== v.system
            ? " · Earlier design system"
            : ""),
      ),
      v.brief && h.details.children(h.summary("Design brief"), h.p(v.brief)),
    );
}

function prototypes(h: H, m: Model) {
  const current = selected(m);

  const other = m.book.versions.find(
    (v) => v.id === m.compare && v.id !== current?.id,
  );

  if (m.mode !== "Browse") return create(h, m);

  function picker(label: string, value: string, compare: boolean) {
    return h.label.class("ds-stack").children(
      label,
      h.select
        .class(inputStyle)
        .attr("aria-label", label)
        .value(value)
        .on("change", (e) =>
          compare ? field("compare", e.value) : Event.Choose({ id: e.value }),
        )
        .children(
          compare &&
            h.option
              .attr("value", "")
              .selected(!value)
              .children("No comparison"),
          m.book.versions.map(
            (v) =>
              (!compare || v.id !== current?.id) &&
              h.option
                .attr("value", v.id)
                .selected(v.id === value)
                .children(
                  (v.favorite ? "★ " : "") + v.title + " · v" + v.revision,
                ),
          ),
        ),
    );
  }

  return h.div.class("ds-stack").children(
    h.div.class("ds-between").children(
      h.div.class("ds-row").children(
        Button(h, {
          label: "New prototype",
          variant: "primary",
          icon: "Plus",
          disabled: !m.book.kit,
          onClick: mode("Create"),
        }),
        Button(h, {
          label: "Import HTML",
          variant: "plain",
          onClick: mode("HTML"),
        }),
      ),
      current &&
        h.div.class("ds-row").children(
          Button(h, {
            label: "Phone width",
            selected: m.phone,
            variant: "icon",
            icon: "Smartphone",
            onClick: Event.Phone(),
          }),
          Button(h, {
            label: "Show HTML",
            selected: m.source,
            variant: "icon",
            icon: "CodeXml",
            onClick: Event.Source(),
          }),
        ),
    ),
    !current
      ? h.div
          .class("ds-start")
          .children(
            Icon(h, "Columns2", 32),
            h.h3("Explore before you build"),
            h.p(
              m.book.kit
                ? "Generate one concept or compare two directions. Each iteration stays here across threads."
                : "Generate a design system in System first, or bring in a self-contained HTML prototype.",
            ),
          )
      : h.div.class("ds-stack").children(
          h.div
            .class("ds-pickers")
            .children(
              picker("Selected prototype", current.id, false),
              m.book.versions.length > 1 &&
                picker("Compare with", other?.id ?? "", true),
            ),
          h.div
            .class("ds-frames", !!other && "paired")
            .children(frame(h, m, current), other && frame(h, m, other)),
          h.div.class("ds-row").children(
            Button(h, {
              label: "Implement in new draft",
              icon: "ArrowUpRight",
              variant: "primary",
              onClick: Event.Implement({ text: implementation(current) }),
            }),
            Button(h, {
              label: "Iterate",
              icon: "Sparkle",
              disabled: !m.book.kit,
              onClick: mode("Revise"),
            }),
            Button(h, {
              label: "Delete version",
              disabled: !!m.request,
              variant: "icon",
              icon: "Trash2",
              onClick: field("confirm", current.id),
            }),
          ),
          m.confirm === current.id &&
            h.div.class("ds-row").children(
              h.strong("Delete this version permanently?"),
              Button(h, {
                label: "Delete permanently",
                disabled: !!m.request,
                onClick: send(actions.Delete.make({ id: current.id })),
              }),
              Button(h, {
                label: "Keep version",
                onClick: field("confirm", ""),
              }),
            ),
          h.small(
            "Review the draft and select a local Codex or Claude Code workflow before sending. No code changes are started here.",
          ),
        ),
  );
}

const inspectTarget = Mount.makeStream(
  "InspectDesignTask",
  { args: { task: Task.cases.Design } },
  (_node: HTMLElement, { task }) => Stream.make(Event.Inspect({ task })),
);

const watch = Mount.makeStream(
  "WatchDesignTask",
  { args: { id: S.String } },
  (_node: HTMLElement, { id }) => Stream.make(send(actions.Wait.make({ id }))),
);

function currentTask(tasks: readonly DesignTask[], focus: string) {
  return (
    tasks.find((t) => t.status === "running") ??
    tasks.find((t) => t.id === focus) ??
    tasks[0]
  );
}

function taskStatus(h: H, m: Model, task: DesignTask) {
  const running = task.status === "running";
  const failed = task.status === "failed" || task.status === "interrupted";
  const action = task.action;
  const title = designTitle(action);

  const label = running
    ? "Working"
    : failed
      ? "Failed"
      : task.status === "stopped"
        ? "Stopped"
        : "Ready";

  const missing =
    DesignAction.guards.Create(action) &&
    action.base &&
    !m.book.versions.some((v) => v.id === action.base);

  return h.div
    .key(task.id)
    .class("ds-task", running && "ds-working", failed && "ds-failed")
    .children(
      h.div.class("ds-between").children(
        h.div
          .class("ds-row")
          .attr("role", "status")
          .children(
            Icon(
              h,
              running
                ? "LoaderCircle"
                : failed
                  ? "CircleAlert"
                  : task.status === "stopped"
                    ? "Square"
                    : "CircleCheck",
              16,
            ),
            h.strong(title + " · " + label),
            h.small(action.provider === "codex" ? "Codex" : "Claude Code"),
            running && h.small.onMount(elapsed({ started: task.started })),
          ),
        running
          ? Button(h, {
              label: "Stop generation",
              disabled: !!m.request && DesignAction.guards.Stop(m.request),
              onClick: Event.Cancel({ id: task.id }),
            })
          : Button(h, {
              label: "Dismiss design update",
              variant: "icon",
              icon: "X",
              onClick: Event.Dismiss({ id: task.id }),
            }),
      ),
      DesignAction.guards.Create(action) &&
        h.small.class("truncate").children(action.brief),
      running &&
        h.small(
          "Keep working here or switch threads. You’ll find the result in Agent activity.",
        ),
      task.error && h.p.class("ds-task-error").children(task.error),
      !running &&
        h.div.class("ds-row").children(
          Button(h, {
            label: taskAction(task),
            disabled: !!m.request,
            onClick: Event.Inspect({ task }),
          }),
          task.status !== "completed" &&
            !missing &&
            Button(h, {
              label: "Retry",
              disabled: !!m.request,
              onClick: send(action),
            }),
        ),
    );
}

export const DesignPanel = Html.component({
  name: "ProjectDesign",
  props,
  model: Model,
  message: Event,
  events: Draft,
}).make({
  init: () => initial,
  update: ($, e) =>
    Event.guards.Implement(e)
      ? $.emit(Draft.Implement({ text: e.text }))
      : Event.guards.Dismiss(e)
        ? $.emit(Draft.Dismiss({ id: e.id }))
        : update(
            $.model,
            e,
            currentTask($.props.tasks, $.model.focus || $.props.target),
          ),
  view: (h, m) => {
    const kit = m.book.kit;
    const action = m.request;

    const task = currentTask(h.props.tasks, m.focus);
    const target = h.props.tasks.find((t) => t.id === h.props.target);

    const starting =
      action && DesignAction.isAnyOf(["Research", "Create", "Review"])(action);

    return h.div.class("ds-panel scroll").children(
      h.div.class("ds-body").children(
        h.div
          .class("ds-between")
          .children(
            h.div
              .class("ds-row")
              .children(Icon(h, "Palette", 18), h.h2(h.props.name)),
            h.small("Project design"),
          ),
        Segmented(h, "Design sections", m.tab, tabs, (tab) =>
          Event.Tab({ tab }),
        ),
        m.error &&
          h.div
            .class("ds-warning")
            .attr("role", "alert")
            .children(
              m.error,
              Button(h, {
                label: "Reload design",
                onClick: send(actions.Load.make({})),
              }),
            ),
        action &&
          h.div
            .key("request-" + m.attempt)
            .attr("hidden", "")
            .onMount(
              request({
                input: {
                  project: h.props.project,
                  revision: m.book.revision,
                  action,
                },
                attempt: m.attempt,
              }),
            ),
        target &&
          h.div
            .key("target-" + h.props.visit)
            .attr("hidden", "")
            .onMount(inspectTarget({ task: target })),
        !action &&
          !m.error &&
          task?.status === "running" &&
          h.div
            .key("watch-" + task.id)
            .attr("hidden", "")
            .onMount(watch({ id: task.id })),
        task && taskStatus(h, m, task),
        starting &&
          task?.status !== "running" &&
          h.small.attr("role", "status").children("Starting design agent…"),
        action && DesignAction.guards.Load(action)
          ? h.div
              .attr("role", "status")
              .children(h.div.class("ds-progress"), "Loading design…")
          : m.tab === "System"
            ? !kit || m.confirm === "refresh"
              ? research(h, m)
              : system(h, m, kit)
            : m.tab === "Prototypes"
              ? prototypes(h, m)
              : h.div.class("ds-stack ds-card").children(
                  h.h3("Project guidance"),
                  h.p(
                    "Add design decisions the code cannot explain. Future prototypes and local agents can use these alongside the source findings.",
                  ),
                  entry(h, "guidance", m.guidance, "Design guidance", 7),
                  Button(h, {
                    label: "Save guidance",
                    variant: "primary",
                    disabled: !!m.request || m.guidance === m.book.guidance,
                    onClick: send(actions.Guidance.make({ text: m.guidance })),
                  }),
                ),
      ),
    );
  },
});
