import { Msg, send, set, type Model } from "./model.ts";
import { Mode } from "./contracts.ts";
import { type H, ui } from "./ui.ts";

export const modes = {
  off: "Project factories only",
  fallback: "Projects without a factory",
  all: "All projects",
} as const;

export function defaultsPanel(h: H, m: Model) {
  const { button, icon } = ui(h);
  const d = m.data.defaults;
  const dirty =
    m.globalMode !== d.mode ||
    m.globalText !== d.text ||
    m.globalEnabled !== d.enabled;
  const stale = m.defaultsRevision !== d.revision;
  const locked = m.busy || !m.online;
  const problem = d.problem || d.factory?.warning;
  return h.div.class("defaults").children(
    h.div
      .class("apart")
      .children(
        h.strong.class("line").children(icon("Workflow"), "Global factory"),
        d.factory
          ? button(
              "Edit in Studio",
              Msg.Edit(),
              "Pencil",
              "btn",
              locked || dirty,
            )
          : !problem &&
              button(
                "Create factory",
                send({ _tag: "CreateGlobal", revision: m.defaultsRevision }),
                "Plus",
                "btn",
                locked || stale,
              ),
      ),
    d.factory
      ? h.p
          .class("muted")
          .children(d.factory.name + " · " + d.factory.steps.length + " stages")
      : !problem &&
          h.p
            .class("muted")
            .children(
              "Start with a plan, an approval, implementation and review. Customize the stages in Studio.",
            ),
    button(
      "Design with agent",
      Msg.Design({ scope: "global" }),
      "MessageSquare",
      "plain",
      dirty || locked,
    ),
    problem && h.p.class("error").children(problem),
    dirty &&
      d.factory &&
      h.p.class("muted").children("Save your defaults before opening Studio."),
    (d.factory || d.mode !== "off") &&
      h.select
        .class("input")
        .attr("aria-label", "Apply global factory to")
        .value(m.globalMode)
        .disabled(locked)
        .on("change", (e) =>
          Msg.Mode({ mode: Mode.make(e.value as typeof Mode.Type) }),
        )
        .children(
          Object.entries(modes).map(([key, title]) =>
            h.option
              .attr("value", key)
              .selected(m.globalMode === key)
              .children(title),
          ),
        ),
    d.factory &&
      h.p
        .class("muted")
        .children(
          m.globalMode === "all"
            ? "Overrides project factories for new threads. Project files stay untouched."
            : m.globalMode === "fallback"
              ? "Each project’s own factory takes priority."
              : "The global factory is off. Choose where to apply it above.",
        ),
    h.div.class("apart rules-header").children(
      h.strong.class("line").children(icon("FileCode2"), "Global CLAUDE.md"),
      h.button
        .class("switch", m.globalEnabled && "on")
        .attrs({
          role: "switch",
          "aria-label": "Apply global CLAUDE.md",
          "aria-checked": String(m.globalEnabled),
        })
        .disabled(locked)
        .on("click", Msg.ToggleInstructions())
        .children(h.i.class("knob")),
    ),
    h.p
      .class("muted")
      .children(
        "When enabled, Codex and Claude Code receive these instructions in every project. Project CLAUDE.md comes last and takes priority.",
      ),
    d.textProblem
      ? h.p.class("error").children(d.textProblem)
      : h.textarea
          .class("input")
          .attrs({
            "aria-label": "Global CLAUDE.md",
            rows: "5",
            placeholder:
              "Use pnpm when there’s a pnpm lockfile.\nRun relevant tests before finishing.",
          })
          .value(m.globalText)
          .disabled(locked)
          .on("input", (e) => set("globalText", e.value)),
    h.div
      .class("defaults-location")
      .children(icon("Folder", 14), h.code(d.root)),
    stale &&
      !m.busy &&
      h.p
        .class("error")
        .children("Defaults changed. Copy your edits before reloading."),
    h.div.class("actions").children(
      button(
        "Reload",
        send({ _tag: "ReloadDefaults" }),
        "RefreshCw",
        "plain",
        locked,
      ),
      button("Cancel", Msg.Close()),
      button(
        "Save defaults",
        send({
          _tag: "SaveDefaults",
          revision: m.defaultsRevision,
          mode: m.globalMode,
          text: m.globalText,
          enabled: m.globalEnabled,
        }),
        "Check",
        "btn primary",
        locked || !dirty || stale,
      ),
    ),
  );
}
