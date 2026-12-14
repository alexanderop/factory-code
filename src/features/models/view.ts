import { permissionButton } from "../permissions/view.ts";
import { Schema } from "effect";
import { Action, providerName, type Run } from "../../../shared/contracts.ts";
import {
  LocalProvider,
  ModelChange,
  modelKey,
  sameChoice,
} from "../../../shared/models.ts";
import { Msg, projectOf, send, set, type Model } from "../../app/model.ts";
import { focus, TextInput, statusLabel, type H } from "../../app/ui.ts";
import { Actions, Button, Icon, Switch } from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import { reasoning, discovery } from "./reasoning.ts";
import {
  targets,
  modelTarget,
  catalog,
  modelTitle,
  metadata,
  effortIssue,
} from "./catalog.ts";

export function modelSettings(h: H, m: Model) {
  const p = projectOf(m);
  const saved = m.data.models.custom;
  const current = m.data.models.defaults.find((d) => d.project === p.id);
  const options = catalog(m);

  const form = {
    provider: m.modelProvider,
    model: m.modelId.trim(),
    name: m.modelLabel.trim(),
  };

  const blocked = m.busy || !m.online;
  const editing = saved.some((row) => sameChoice(row, form));

  const change = (change: ModelChange) =>
    send(
      Action.cases.Models.make({ revision: m.data.models.revision, change }),
    );

  return h.div.class("model-settings").children(
    discovery(h, m),
    h.div.class("apart").children(
      h.strong("Keep native sessions"),
      Switch(h, {
        label: "Keep native sessions",
        checked: !!m.data.models.nativeSessions,
        disabled: blocked,
        onToggle: () =>
          change(
            ModelChange.cases.NativeSessions.make({
              enabled: !m.data.models.nativeSessions,
            }),
          ),
      }),
    ),
    h.p(
      "Let Codex and Claude Code save conversations on the agent machine and reopen them for direct follow-ups. Applies across this server and to new paired threads on supported runners. Turning this off leaves existing provider files in place. Codex goals always use a saved session.",
    ),
    h.div.class("apart").children(
      h.strong("Stream Codex replies"),
      Switch(h, {
        label: "Stream Codex replies",
        checked: !!m.data.models.streamCodex,
        disabled: blocked,
        onToggle: () =>
          change(
            ModelChange.cases.Streaming.make({
              enabled: !m.data.models.streamCodex,
            }),
          ),
      }),
    ),
    h.p(
      "Use codex app-server for Factory default mode and new paired runner threads. Saved sessions and other local permission modes always use app-server. Codex may retry interrupted streams.",
    ),

    h.div.class("apart").children(
      h.strong("Steer Claude Code"),
      Switch(h, {
        label: "Steer Claude Code",
        checked: !!m.data.models.steerClaude,
        disabled: blocked,
        onToggle: () =>
          change(
            ModelChange.cases.ClaudeInput.make({
              enabled: !m.data.models.steerClaude,
            }),
          ),
      }),
    ),
    h.p(
      "Enable streaming input for Factory default mode and new paired runner threads. Other local permission modes enable it automatically. Claude can finish its current work before reading a message.",
    ),
    h.h4("Default for " + p.name),
    Select(h, {
      key: "model-default",
      props: {
        label: "Project model",
        value: current ? modelKey(current) : "",
        framed: true,
        disabled: blocked,
        options: [
          { label: "Remember last direct chat", value: "" },
          ...options.map((row) => ({
            value: modelKey(row),
            label: (row.name ? row.name + " · " : "") + modelTitle(row),
            disabled: !m.data.providers.includes(row.provider),
          })),
        ],
      },
      onEmit: {
        Changed: ({ value }) => {
          const row = options.find((c) => modelKey(c) === value);

          return change(
            ModelChange.cases.Default.make({
              project: p.id,
              choice: row ? { provider: row.provider, model: row.model } : null,
            }),
          );
        },
      },
    }),
    current &&
      h.div.class("apart").children(
        h.span("Reasoning effort"),
        reasoning(h, m, current, "Project reasoning effort", (effort) =>
          change(
            ModelChange.cases.Default.make({
              project: p.id,
              choice: {
                provider: current.provider,
                model: current.model,
                effort,
              },
            }),
          ),
        ),
      ),
    h.p(
      "Applies to new local direct chats in this project. Factories keep their worker settings.",
    ),
    current &&
      !m.data.providers.includes(current.provider) &&
      h.p
        .class("error")
        .children(
          "Install " +
            providerName(current.provider) +
            " to use this default. Using the last available provider for now.",
        ),
    h.h4("Custom models"),
    h.p(
      "Use the ID your CLI accepts. Saving a model makes it available across projects on this server.",
    ),
    Select(h, {
      key: "custom-provider",
      props: {
        label: "Model provider",
        value: form.provider,
        framed: true,
        disabled: blocked,
        options: ["codex", "claude-code"].map((value) => ({
          value,
          label: providerName(value),
        })),
      },
      onEmit: {
        Changed: ({ value }) =>
          Msg.ModelForm({
            provider: Schema.decodeUnknownSync(LocalProvider)(value),
            model: m.modelId,
            name: m.modelLabel,
          }),
      },
    }),
    TextInput(h, "modelId", "Model ID", m.modelId).disabled(blocked),
    TextInput(
      h,
      "modelLabel",
      "Display name",
      m.modelLabel,
      "Display name (optional)",
    ).disabled(blocked),
    Actions(h).children(
      Button(h, {
        label: editing ? "Update model" : "Save model",
        variant: "primary",
        onClick: change(ModelChange.cases.Save.make(form)),
        disabled: blocked || !form.model,
      }),
      !!m.modelId &&
        Button(h, {
          label: "Clear fields",
          variant: "plain",
          onClick: Msg.ModelForm({
            provider: m.modelProvider,
            name: "",
            model: "",
          }),
        }),
    ),
    saved.map((row) =>
      h.div
        .key(modelKey(row))
        .class("model-row")
        .children(
          h.div
            .class("model-copy")
            .children(
              h.strong(row.name || row.model),
              h.small(modelTitle(row)),
            ),
          Button(h, {
            label: "Edit " + modelTitle(row),
            variant: "icon",
            icon: "Pencil",
            disabled: blocked,
            onClick: Msg.ModelForm(row),
          }),
          Button(h, {
            label: "Remove " + modelTitle(row),
            variant: "icon",
            icon: "Trash2",
            disabled: blocked,
            onClick: change(
              ModelChange.cases.Delete.make({
                provider: row.provider,
                model: row.model,
              }),
            ),
          }),
        ),
    ),
    !!saved.length &&
      h.p("Removing a saved name keeps project defaults and recent models."),
    Actions(h).children(
      Button(h, {
        label: "Back to settings",
        onClick: set("modal", "Settings"),
      }),
      m.runner === "local" &&
        Button(h, {
          label: "Choose models",
          onClick: set("modal", "Choose models"),
        }),
    ),
  );
}

export function picker(h: H, m: Model) {
  const active = targets(m);

  const multi =
    !m.thread &&
    m.runner === "local" &&
    !projectOf(m).folder &&
    projectOf(m).branch !== "Preview";

  const options = catalog(m).filter(
    (row) =>
      (!m.modelFilter || row.provider === m.modelFilter) &&
      (modelTitle(row) + " " + row.name)
        .toLowerCase()
        .includes(m.query.trim().toLowerCase()),
  );

  return h.div.class("model-picker").children(
    h.div
      .class("model-providers")
      .attrs({ role: "group", "aria-label": "Filter by provider" })
      .children(
        ["", ...LocalProvider.literals].map((id) =>
          h.button
            .attrs({
              type: "button",
              "aria-pressed": String(id === m.modelFilter),
            })
            .on("click", set("modelFilter", id))
            .children(id ? providerName(id) : "All"),
        ),
      ),
    TextInput(h, "query", "Search models", m.query).onMount(focus({})),
    discovery(h, m),
    permissionButton(h, m, true),
    effortIssue(m) && h.p.class("model-warning").children(effortIssue(m)),
    multi &&
      h.p(
        "Shift-click a model or use + to run the same request in separate worktrees.",
      ),
    !options.length && h.p("No matching models."),
    h.div.class("model-list scroll").children(
      options.map((row) => {
        const chosen = active.find((c) => sameChoice(c, row));
        const selected = !!chosen;
        const info = metadata(m, row);
        const choice = { provider: row.provider, model: row.model };
        const disabled = !modelTarget(m).providers.includes(row.provider);
        const pick = (multiple: boolean) => Msg.PickModel({ choice, multiple });

        return h.div
          .key(modelKey(row))
          .class("model-row", selected && "picked")
          .children(
            h.button
              .class("model-choice")
              .attrs({
                type: "button",
                "aria-pressed": String(selected),
                "aria-label": modelTitle(row),
              })
              .disabled(disabled)
              .on("click", (e) => pick(e.shift && multi))
              .children(
                Icon(h, selected ? "CircleCheck" : "Circle", 16),
                h.span
                  .class("model-copy")
                  .children(
                    h.strong(row.name || row.model || "Provider default"),
                    h.small(
                      providerName(row.provider) +
                        (row.name ? " · " + row.model : "") +
                        (info?.context
                          ? " · " + info.context.toLocaleString() + " tokens"
                          : "") +
                        (disabled ? " · CLI missing" : ""),
                    ),
                  ),
              ),
            chosen &&
              reasoning(h, m, chosen, "Reasoning for " + modelTitle(row)),
            multi &&
              Button(h, {
                label:
                  (selected ? "Remove " : "Add ") +
                  modelTitle(row) +
                  (selected ? " from comparison" : " to comparison"),
                variant: "icon",
                icon: selected ? "X" : "Plus",
                disabled: selected ? active.length < 2 : disabled,
                onClick: pick(true),
              }),
          );
      }),
    ),
    h.small
      .class("model-caution")
      .children(
        "Higher reasoning can use more time and credits. Custom models and Claude aliases depend on CLI support.",
      ),
    Actions(h).children(
      Button(h, {
        label: "Manage models",
        variant: "plain",
        icon: "Settings2",
        onClick: set("modal", "Models"),
      }),
      h.span.class("tool-spacer"),
      Button(h, {
        label: active.length > 1 ? "Use " + active.length + " models" : "Done",
        variant: "primary",
        onClick: Msg.Close(),
      }),
    ),
  );
}

export function comparisonDraft(h: H, m: Model) {
  return h.div
    .class("model-targets")
    .attr("aria-label", "Selected models")
    .children(
      targets(m).map((choice) =>
        h.button
          .key(modelKey(choice))
          .class("target-chip")
          .attr("aria-label", "Remove " + modelTitle(choice))
          .disabled(m.busy)
          .on("click", Msg.PickModel({ choice, multiple: true }))
          .children(
            h.span.class("truncate").children(modelTitle(choice)),
            Icon(h, "X", 12),
          ),
      ),
    );
}

export function siblings(h: H, m: Model, r: Run) {
  if (!r.comparison) return false;

  const group = r.comparison.id;

  const runs = m.data.runs
    .filter((s) => s.comparison?.id === group)
    .sort((a, b) => a.created - b.created);

  return h.nav
    .class("model-targets compare-nav")
    .attr("aria-label", "Model runs")
    .children(
      runs.map((s) =>
        h.button
          .key(s.id)
          .class("target-chip")
          .attr("aria-current", s.id === r.id ? "true" : undefined)
          .on("click", Msg.Select({ id: s.id }))
          .children(
            h.span
              .class("truncate")
              .children(
                s.comparison
                  ? modelTitle(s.comparison)
                  : providerName(s.provider),
              ),
            h.small(statusLabel(s)),
          ),
      ),
    );
}
