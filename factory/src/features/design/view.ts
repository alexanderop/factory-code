import { Mount } from "@effect/ui";
import { Stream } from "effect";
import {
  Task,
  DesignWork,
  designTitle,
  type DesignTask,
} from "../../../shared/tasks.ts";
import { elapsed } from "../tasks/view.ts";
import { Html } from "@effect/ui/html";
import { Schema as S } from "effect";
import {
  DesignAction,
  groups,
  versionName,
  type System,
} from "../../../shared/design.ts";
import {
  Button,
  Icon,
  Segmented,
  inputStyle,
} from "../../components/controls.ts";
import { Draft, Event, Model, initial, tabs, update } from "./state.ts";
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

const field = (
  name: "search" | "group" | "confirm" | "guidance" | "saved",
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
  name: "search" | "guidance",
  value: string,
  placeholder: string,
  rows = 0,
) {
  const attrs = {
    "aria-label": placeholder,
    placeholder,
    maxlength: "4000",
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
    h.h3(
      kit ? "Refresh the design system" : "Use your project’s styles in chat",
    ),
    h.p(
      kit
        ? "Read this checkout again to replace the catalog. Your guidance stays intact."
        : "You can prototype directly in chat. Generate a design system if you want the agent to reuse your project’s colors, typography, spacing and components.",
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
                t.value.trim() !== t.resolved && h.code(t.value),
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

function archive(h: H, m: Model) {
  const versions = m.book.versions;
  const item = versions.find((v) => v.id === m.saved) ?? versions[0];

  return h.section.class("ds-stack").children(
    h.h3("Saved prototypes"),
    h.p(
      "Ask for new prototypes in chat. Your previous designs are still available here.",
    ),
    item &&
      h.div.class("ds-stack ds-frame").children(
        h.select
          .class(inputStyle)
          .attr("aria-label", "Saved prototype")
          .value(item.id)
          .on("change", (e) => field("saved", e.value))
          .children(
            versions.map((v) =>
              h.option
                .attr("value", v.id)
                .selected(v.id === item.id)
                .children((v.favorite ? "★ " : "") + versionName(v)),
            ),
          ),
        h.p(item.description),
        item.brief &&
          h.details.children(h.summary("Design brief"), h.p(item.brief)),
        h.iframe.key(item.id).attrs({
          title: item.title,
          src: "/api/prototype/" + h.props.project + "/" + item.id,
          sandbox: "allow-scripts",
          referrerpolicy: "no-referrer",
        }),
        h.details.children(
          h.summary("HTML source"),
          h.pre.class("scroll").children(item.html),
        ),
        m.confirm === item.id
          ? h.div.class("ds-row").children(
              Button(h, {
                label: "Delete permanently",
                disabled: !!m.request,
                onClick: send(actions.Delete.make({ id: item.id })),
              }),
              Button(h, { label: "Cancel", onClick: field("confirm", "") }),
            )
          : Button(h, {
              label: "Delete saved prototype",
              variant: "plain",
              disabled: !!m.request,
              onClick: field("confirm", item.id),
            }),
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
    tasks.find((t) => !DesignWork.guards.Create(t.action))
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

  if (
    task.status === "completed" &&
    m.tab === "System" &&
    !DesignWork.guards.Create(action)
  )
    return false;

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
      DesignWork.guards.Create(action) &&
        h.p.class("ds-brief").children(action.brief),
      running &&
        h.small(
          "Keep working here or switch threads. You’ll find the result in Agent activity.",
        ),
      task.error && h.p.class("ds-task-error").children(task.error),
      !running &&
        task.status !== "completed" &&
        !DesignWork.guards.Create(action) &&
        Button(h, {
          label: "Retry",
          disabled: !!m.request,
          onClick: send({ ...action, provider: m.provider }),
        }),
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
    Event.guards.Dismiss(e)
      ? $.emit(Draft.Dismiss({ id: e.id }))
      : update($.model, e),
  view: (h, m) => {
    const kit = m.book.kit;
    const action = m.request;

    const task = currentTask(h.props.tasks, m.focus);
    const target = h.props.tasks.find((t) => t.id === h.props.target);

    const starting =
      action && DesignAction.isAnyOf(["Research", "Review"])(action);

    const sections =
      m.book.versions.length || m.tab === "Archive" ? tabs : tabs.slice(0, 2);

    return h.div.class("ds-panel").children(
      h.div.class("ds-content scroll").children(
        h.div.class("ds-body").children(
          h.div.class("ds-between ds-header").children(
            h.div
              .class("ds-row")
              .children(
                Icon(h, "Palette", 18),
                h.h2.class("truncate").children(h.props.name),
              ),
            Segmented(h, "Design sections", m.tab, sections, (tab) =>
              Event.Tab({ tab }),
            ),
          ),
          m.error &&
            m.error !== task?.error &&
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
              : m.tab === "Archive"
                ? archive(h, m)
                : h.div.class("ds-stack ds-card").children(
                    h.h3("Project guidance"),
                    h.p(
                      "Add design decisions the code cannot explain. Local agents can use these when you ask for a prototype or a UI change in chat.",
                    ),
                    entry(h, "guidance", m.guidance, "Design guidance", 7),
                    Button(h, {
                      label: "Save guidance",
                      variant: "primary",
                      disabled: !!m.request || m.guidance === m.book.guidance,
                      onClick: send(
                        actions.Guidance.make({ text: m.guidance }),
                      ),
                    }),
                  ),
        ),
      ),
    );
  },
});
