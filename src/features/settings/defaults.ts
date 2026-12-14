import { Schema } from "effect";
import { Select } from "../../components/Select.ts";
import {
  Button,
  Icon,
  Switch,
  inputStyle,
  Actions,
} from "../../components/controls.ts";
import { Msg, send, set, type Model } from "../../app/model.ts";
import { Action, Mode } from "../../../shared/contracts.ts";
import { type H } from "../../app/ui.ts";

export const modes = {
  off: "Project factories only",
  fallback: "Projects without a factory",
  all: "All projects",
  "pstack-fallback": "PStack · Projects without a factory",
  "pstack-all": "PStack · All projects",
} as const;

const descriptions = {
  "pstack-fallback":
    "Use built-in PStack when a Git project has no factory. Saved project choices take priority.",
  "pstack-all":
    "Use built-in PStack for new Git threads unless a project choice is saved.",
  all: "Overrides project factories for new threads. Project files stay untouched.",
  fallback: "Each project’s own factory takes priority.",
  off: "The global factory is off. Choose where to apply it above.",
};

export function defaultsPanel(h: H, m: Model) {
  const d = m.data.defaults;

  const dirty =
    m.globalMode !== d.mode ||
    m.globalText !== d.text ||
    m.globalEnabled !== d.enabled;

  const stale = m.defaultsRevision !== d.revision;
  const locked = m.busy || !m.online;
  const problem = d.problem || d.factory?.warning;

  return h.div.class("defaults").children(
    h.div.class("apart").children(
      h.strong.class("line").children(Icon(h, "Workflow"), "Global factory"),
      d.factory
        ? Button(h, {
            label: "Edit in Studio",
            onClick: Msg.Edit(),
            icon: "Pencil",
            disabled: locked || dirty,
          })
        : !problem &&
            Button(h, {
              label: "Create factory",
              onClick: send(
                Action.cases.CreateGlobal.make({
                  revision: m.defaultsRevision,
                }),
              ),
              icon: "Plus",
              disabled: locked || stale,
            }),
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
    Button(h, {
      label: "Design with agent",
      onClick: Msg.Design({ scope: "global" }),
      icon: "MessageSquare",
      variant: "plain",
      disabled: dirty || locked,
    }),
    problem && h.p.class("error").children(problem),
    dirty &&
      d.factory &&
      h.p.class("muted").children("Save your defaults before opening Studio."),
    Select(h, {
      key: "global-mode",
      props: {
        label: "Apply global factory to",
        value: m.globalMode,
        framed: true,
        disabled: locked,
        options: Object.entries(modes).map(([value, label]) => ({
          value,
          label,
          disabled: !d.factory && (value === "all" || value === "fallback"),
        })),
      },
      onEmit: {
        Changed: ({ value }) =>
          Msg.Mode({ mode: Schema.decodeUnknownSync(Mode)(value) }),
      },
    }),
    h.p.class("muted").children(descriptions[m.globalMode]),
    h.div.class("apart rules-header").children(
      h.strong.class("line").children(Icon(h, "FileCode2"), "Global CLAUDE.md"),
      Switch(h, {
        label: "Apply global CLAUDE.md",
        checked: m.globalEnabled,
        disabled: locked,
        onToggle: () => Msg.ToggleInstructions(),
      }),
    ),
    h.p
      .class("muted")
      .children(
        "When enabled, Codex and Claude Code receive these instructions in every project. Project CLAUDE.md comes last and takes priority.",
      ),
    d.textProblem
      ? h.p.class("error").children(d.textProblem)
      : h.textarea
          .class(inputStyle)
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
      .children(Icon(h, "Folder", 14), h.code(d.root)),
    stale &&
      !m.busy &&
      h.p
        .class("error")
        .children("Defaults changed. Copy your edits before reloading."),
    Actions(h).children(
      Button(h, {
        label: "Reload",
        onClick: send(Action.cases.ReloadDefaults.make({})),
        icon: "RefreshCw",
        variant: "plain",
        disabled: locked,
      }),
      Button(h, { label: "Cancel", onClick: Msg.Close() }),
      Button(h, {
        label: "Save defaults",
        onClick: send(
          Action.cases.SaveDefaults.make({
            revision: m.defaultsRevision,
            mode: m.globalMode,
            text: m.globalText,
            enabled: m.globalEnabled,
          }),
        ),
        icon: "Check",
        variant: "primary",
        disabled: locked || !dirty || stale,
      }),
    ),
  );
}
