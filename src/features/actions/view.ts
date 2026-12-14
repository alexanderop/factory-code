import { Schema as S } from "effect";
import {
  ActionIcon,
  ProjectRequest,
  scriptDefaults,
  type Script,
} from "../../../shared/projectActions.ts";
import {
  Button,
  Icon,
  Actions,
  Switch,
  inputStyle,
  type IconName,
} from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import { Msg, selected, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { formatKey } from "../shortcuts/shortcuts.ts";
import { available, launchRequest } from "./state.ts";
import "./actions.css";

const icons: Record<Script["icon"], IconName> = {
  play: "Play",
  test: "CircleCheck",
  lint: "ListOrdered",
  configure: "Settings2",
  build: "Box",
  debug: "Terminal",
};

export function projectActions(h: H, m: Model, project: string) {
  const run = selected(m);
  const items = m.data.scripts?.[project]?.items ?? [];
  const first = items[0];
  const pending = !m.online || m.busy || m.actionEditor.pending;

  const live = m.runningShells.some(
    (s) => s.id === m.thread && s.action?.exit === null,
  );

  const create = Msg.OpenActions({ project, create: true });
  const manage = Msg.OpenActions({ project });

  function launch(script: Script) {
    return h.button
      .class("rail-row")
      .attrs({ title: script.command, "aria-label": "Run " + script.name })
      .disabled(pending || !available(run))
      .on(
        "click",
        run
          ? Msg.ScriptRequest({ request: launchRequest(m, run, script) })
          : manage,
      )
      .children(
        Icon(h, icons[script.icon]),
        h.span.class("truncate").children(script.name),
        script.shortcut && h.kbd(formatKey(m.mac, script.shortcut)),
      );
  }

  return h.div.class("line project-launch", live && "scripts-live").children(
    first
      ? launch(first)
      : Button(h, {
          label: "New action",
          icon: "Play",
          variant: "plain",
          className: "rail-row",
          onClick: create,
          disabled: pending,
        }),
    h.button
      .class("icon-only")
      .attrs({
        type: "button",
        popovertarget: "action-menu",
        "aria-label": "Project actions",
        title: "Project actions",
      })
      .children(Icon(h, "ChevronDown", 15)),
    h.div
      .class("workspace-menu action-picker")
      .attrs({ id: "action-menu", popover: "auto" })
      .children(
        items.map(launch),
        Button(h, {
          label: "New action",
          icon: "Plus",
          variant: "plain",
          className: "rail-row",
          onClick: create,
          disabled: pending || items.length >= 50,
        }),
        Button(h, {
          label: "Manage actions",
          icon: "Settings2",
          variant: "plain",
          className: "rail-row",
          onClick: manage,
        }),
      ),
  );
}

function flags(item: Script) {
  return [
    item.runOnWorktreeCreate &&
      (item.async ? "Background setup" : "Setup before agent"),
    item.stopOnSettle && "Stop on settle",
    item.runOnSettle && "Run on settle",
    item.autoOpenPreview && "Open preview",
  ]
    .filter(Boolean)
    .join(" · ");
}

function summary(h: H, item: Script) {
  return h.div
    .class("script-summary")
    .children(
      h.strong(Icon(h, icons[item.icon], 15), item.name),
      h.pre(item.command),
      item.previewUrl && h.code(item.previewUrl),
      flags(item) && h.small(flags(item)),
    );
}

const warning =
  "Saved commands run with your shell permissions. Automatic actions can execute code in new worktrees, including pull requests. Only enable them for checkouts you trust.";

export function actionDialog(h: H, m: Model) {
  const { settings, project, form, imported, pending } = m.actionEditor;
  const projects = m.data.projects;
  const current = projects.find((p) => p.id === project);
  const run = selected(m);
  const disabled = m.busy || !m.online || pending;

  const back = Button(h, {
    label: "Back to actions",
    variant: "plain",
    onClick: Msg.OpenActions({ project }),
    disabled: pending,
  });

  const change = (patch: Partial<Script>) =>
    Msg.EditScript({ form: { ...form, ...patch }, remove: false });

  const save = (label: string, mode: "edit" | "remove" | "import") =>
    Button(h, {
      label,
      disabled,
      variant: "primary",
      onClick: Msg.SaveScripts({ mode, id: form.id }),
    });

  if (!current) return h.p("Choose a local project first.");

  if (m.modal === "Delete action")
    return h.div(
      summary(h, form),
      h.p(
        "Remove this action and its automatic triggers? Existing processes keep running.",
      ),
      Actions(h).children(back, save("Delete action", "remove")),
    );

  if (m.modal === "Import actions")
    return h.div.class("script-settings").children(
      h.p(
        "Review " +
          current.name +
          "/t3.json. Actions with matching names will be replaced. Other local actions and shortcuts stay in place.",
      ),
      imported.map((item) => summary(h, item)),
      h.p.class("script-warning").children(warning),
      Actions(h).children(back, save("Approve import", "import")),
    );

  if (m.modal === "Edit action") {
    function option(
      label: string,
      field:
        | "runOnWorktreeCreate"
        | "stopOnSettle"
        | "runOnSettle"
        | "autoOpenPreview"
        | "async",
      invert = false,
    ) {
      return h.div.class("apart script-option").children(
        h.span(label),
        Switch(h, {
          label,
          checked: invert ? !form[field] : form[field],
          disabled: pending,
          onToggle: () => change({ [field]: !form[field] }),
        }),
      );
    }

    const keys = Array.from(
      { length: 9 },
      (_, i) => "mod+alt+shift+" + (i + 1),
    );

    return h.div.class("script-settings").children(
      h.small(current.name + " · " + current.path),
      h.label(
        "Action name",
        h.input
          .class(inputStyle)
          .attrs({
            "aria-label": "Action name",
            maxlength: "80",
            placeholder: "Run tests",
          })
          .value(form.name)
          .on("input", (e) => change({ name: e.value })),
      ),
      h.label(
        "Command",
        h.textarea
          .class(inputStyle)
          .attrs({
            "aria-label": "Command",
            rows: "3",
            maxlength: "8192",
            placeholder: "pnpm test",
            spellcheck: "false",
          })
          .value(form.command)
          .on("input", (e) => change({ command: e.value })),
      ),
      h.div.class("script-fields").children(
        h.label(
          "Icon",
          Select(h, {
            key: "icon",
            props: {
              label: "Icon",
              framed: true,
              value: form.icon,
              options: ActionIcon.literals.map((value) => ({
                value,
                label: value,
              })),
            },
            onEmit: {
              Changed: ({ value }) =>
                change({ icon: S.decodeUnknownSync(ActionIcon)(value) }),
            },
          }),
        ),
        h.label(
          "Shortcut",
          Select(h, {
            key: "shortcut",
            props: {
              label: "Shortcut",
              framed: true,
              value: form.shortcut,
              options: [
                { label: "None", value: "" },
                ...keys.map((value) => ({
                  value,
                  label: formatKey(m.mac, value),
                  disabled:
                    Object.values(m.keys).includes(value) ||
                    settings.items.some(
                      (s) => s.id !== form.id && s.shortcut === value,
                    ),
                })),
              ],
            },
            onEmit: { Changed: ({ value }) => change({ shortcut: value }) },
          }),
        ),
      ),
      h.label(
        "Custom key binding",
        h.input
          .class(inputStyle)
          .attrs({
            "aria-label": "Custom key binding",
            placeholder: "mod+shift+r",
          })
          .value(form.shortcut)
          .on("input", (e) =>
            change({ shortcut: e.value.trim().toLowerCase() }),
          ),
      ),
      h.p(
        "Use mod for Cmd or Ctrl. Add alt or shift before the key. Global shortcuts take precedence.",
      ),
      h.h4("Automatic actions"),
      option("Run when a worktree is created", "runOnWorktreeCreate"),
      form.runOnWorktreeCreate &&
        option("Wait for success before starting the agent", "async", true),
      option("Stop when the thread settles", "stopOnSettle"),
      option("Run in the worktree on settle", "runOnSettle"),
      h.label(
        "Preview URL",
        h.input
          .class(inputStyle)
          .attrs({
            "aria-label": "Preview URL",
            maxlength: "2048",
            placeholder: "http://localhost:3000",
          })
          .value(form.previewUrl)
          .on("input", (e) => change({ previewUrl: e.value })),
      ),
      option("Open preview on launch", "autoOpenPreview"),
      h.p.class("script-warning").children(warning),
      Actions(h).children(back, save("Save action", "edit")),
    );
  }

  const local = run?.project === project && available(run) ? run : undefined;

  const sessions = m.runningShells.filter(
    (s) => s.id === local?.id && s.action,
  );

  return h.div.class("script-settings").children(
    Select(h, {
      key: "action-project",
      props: {
        label: "Action project",
        value: project,
        disabled: pending,
        framed: true,
        options: projects.map((p) => ({ label: p.name, value: p.id })),
      },
      onEmit: { Changed: ({ value }) => Msg.OpenActions({ project: value }) },
    }),
    h.small.class("script-path").children(local?.cwd ?? current.path),
    sessions.length > 0 && h.h4("Thread terminals"),
    sessions.map(
      ({ slot, action }) =>
        action &&
        h.button
          .class("rail-row")
          .on("click", Msg.ActionShell({ slot }))
          .children(
            Icon(h, "Terminal", 14),
            h.span.class("truncate").children(action.name + " · Shell " + slot),
            h.small(action.exit === null ? "Running" : "Exit " + action.exit),
          ),
    ),
    Actions(h).children(
      Button(h, {
        label: "New action",
        icon: "Plus",
        variant: "primary",
        disabled: disabled || settings.items.length >= 50,
        onClick: Msg.EditScript({ form: scriptDefaults, remove: false }),
      }),
      Button(h, {
        label: "Import t3.json",
        icon: "Download",
        disabled,
        onClick: Msg.ScriptRequest({
          request: ProjectRequest.cases.Import.make({ project }),
        }),
      }),
    ),
    !settings.items.length &&
      h.p(
        "Save a command for this project or review actions from t3.json. Each action starts in a separate terminal.",
      ),
    !local &&
      !!settings.items.length &&
      h.p("Open a local thread in this project to run its actions."),
    settings.items.map((item, index) =>
      h.div
        .key(item.id)
        .class("script-card")
        .children(
          summary(h, item),
          h.div.class("script-buttons").children(
            local &&
              Button(h, {
                label: selected(m)?.remote
                  ? "Run on " + selected(m)?.remote?.name
                  : "Run",
                accessibleLabel: "Run " + item.name,
                variant: "plain",
                icon: "Play",
                disabled,
                onClick: Msg.ScriptRequest({
                  request: ProjectRequest.cases.Run.make({
                    project,
                    revision: settings.revision,
                    thread: local.id,
                    workspace: local.workspaceVersion ?? "",
                    script: item.id,
                  }),
                }),
              }),
            item.shortcut && h.kbd(formatKey(m.mac, item.shortcut)),
            h.span.class("tw:mr-auto"),
            Button(h, {
              label: "Move " + item.name + " up",
              variant: "icon",
              icon: "ArrowUp",
              disabled: disabled || !index,
              onClick: Msg.SaveScripts({ mode: "up", id: item.id }),
            }),
            Button(h, {
              label: "Move " + item.name + " down",
              variant: "icon",
              icon: "ArrowDown",
              disabled: disabled || index === settings.items.length - 1,
              onClick: Msg.SaveScripts({ mode: "down", id: item.id }),
            }),
            Button(h, {
              label: "Edit " + item.name,
              variant: "icon",
              icon: "Pencil",
              disabled,
              onClick: Msg.EditScript({ form: item, remove: false }),
            }),
            Button(h, {
              label: "Delete " + item.name,
              variant: "icon",
              icon: "Trash2",
              disabled,
              onClick: Msg.EditScript({ form: item, remove: true }),
            }),
          ),
        ),
    ),
  );
}
