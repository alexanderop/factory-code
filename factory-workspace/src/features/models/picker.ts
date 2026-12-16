import { restoreDraftFocus } from "../../app/picker.ts";
import { ProviderMark } from "../../components/ProviderMark.ts";
import { Component, Mount } from "@effect/ui";
import { Effect, Schema } from "effect";
import { Action, providerName } from "../../../shared/contracts.ts";
import {
  LocalProvider,
  isAcpProvider,
  ModelChange,
  effortLabel,
  modelKey,
  type AgentChoice,
} from "../../../shared/models.ts";
import { Msg, send, set, type Model } from "../../app/model.ts";
import { focus, type H } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";
import { formatKey } from "../shortcuts/shortcuts.ts";
import { permissionButton } from "../permissions/view.ts";
import {
  discoveryStatus,
  canCompare,
  effortIssue,
  metadata,
  modelTarget,
  modelTitle,
  optionsFor,
  pickerProviders,
  pickerRows,
  modelDialog,
  activeChoices,
  acpCatalog,
} from "./catalog.ts";

const local = Schema.is(LocalProvider);

function displayName(m: Model, choice: AgentChoice) {
  return (
    m.data.models.custom.find((row) => modelKey(row) === modelKey(choice))
      ?.name ||
    metadata(m, choice)?.name ||
    choice.model ||
    providerName(choice.provider)
  );
}

export function modelTrigger(h: H, m: Model) {
  const active = activeChoices(m);

  const title = active.length
    ? active.map(modelTitle).join(", ")
    : [providerName(m.provider), m.model].filter(Boolean).join(" · ");

  const name = active.length
    ? active.map((choice) => displayName(m, choice)).join(", ")
    : m.model || providerName(m.provider);

  const current = active[0];

  const effort =
    current?.effort || (current && metadata(m, current)?.preferred);

  const unavailable =
    m.provider !== "factory" && !modelTarget(m).providers.includes(m.provider);

  return h.button
    .class("model-trigger")
    .attrs({
      type: "button",
      "aria-haspopup": "dialog",
      "aria-expanded": String(m.modal === "Choose models"),
      "aria-label": "Choose models",
      "aria-description": title,
      title:
        "Choose models · " + formatKey(m.mac, m.keys.models) + "\n" + title,
    })
    .disabled(m.busy)
    .on("click", set("modal", modelDialog(m)))
    .children(
      h.span
        .class("model-marks")
        .children(
          active.length
            ? active
                .slice(0, 3)
                .map((choice) => ProviderMark(h, choice.provider))
            : ProviderMark(h, m.provider),
          active.length > 3 && h.small("+" + (active.length - 3)),
        ),
      h.span.class("truncate").children(name),
      unavailable && Icon(h, "CircleAlert", 14),
      !m.comparisons.length &&
        effort &&
        h.span.class("model-effort-label").children(effortLabel(effort)),
      active.some((row) => row.speed === "priority") && Icon(h, "Zap", 14),
      Icon(h, "ChevronDown", 13),
    );
}

// Keep the picker on screen even when the centered draft has little room above it.
const dock = Mount.make("ModelPicker", {}, (node: HTMLElement) =>
  Effect.gen(function* () {
    const view = node.ownerDocument.defaultView;
    const trigger = node.ownerDocument.querySelector(".model-trigger");

    if (!view || !trigger) return Component.noop;

    const place = () => {
      const rect = trigger.getBoundingClientRect();

      const left = Math.max(
        8,
        Math.min(
          rect.right - node.offsetWidth,
          view.innerWidth - node.offsetWidth - 8,
        ),
      );

      const top = Math.max(
        8,
        Math.min(
          rect.top - node.offsetHeight - 8,
          view.innerHeight - node.offsetHeight - 8,
        ),
      );

      node.style.left = left + "px";
      node.style.top = top + "px";
    };

    const focusSearch = (event: MouseEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(
          ".model-providers button[aria-pressed], .model-clear",
        )
      )
        node
          .querySelector<HTMLInputElement>(".model-heading input")
          ?.focus({ preventScroll: true });
    };

    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const observer = new ResizeObserver(place);
        observer.observe(node);
        observer.observe(trigger);
        node.addEventListener("click", focusSearch, true);
        view.addEventListener("resize", place);
        place();

        return observer;
      }),
      (observer) =>
        Effect.sync(() => {
          observer.disconnect();
          node.removeEventListener("click", focusSearch, true);
          view.removeEventListener("resize", place);
        }),
    );

    return Component.noop;
  }),
);

function effortColumn(h: H, m: Model, choice: AgentChoice | undefined) {
  const remote = modelTarget(m).environment !== "local";
  const levels = choice && !remote ? optionsFor(m, choice) : [];
  const info = choice && metadata(m, choice);
  const current = choice?.effort ?? "";

  function emptyMessage() {
    if (remote) return "Managed by the paired runner";

    if ((m.modelFilter || m.provider) === "factory" && !m.query.trim())
      return "Set by each factory worker";

    if (!choice) return "Choose a model to set effort.";

    if (
      isAcpProvider(choice.provider) &&
      acpCatalog(m, choice.provider)?.loading
    )
      return "Checking effort options…";

    return "No effort levels";
  }

  return h.section.class("model-effort").children(
    h.div
      .class("model-heading")
      .children(
        "Effort",
        choice && h.small.class("truncate").children(displayName(m, choice)),
      ),
    choice && !remote && (levels.length || current)
      ? h.div
          .key(modelKey(choice) + "/" + m.effortTarget)
          .class("scroll effort-options")
          .attrs({ role: "radiogroup", "aria-label": "Reasoning effort" })
          .children(
            (["", ...levels] as const).map((effort, i) => {
              const selected = current === effort;

              const row = h.button
                .class("effort-option")
                .attrs({
                  type: "button",
                  role: "radio",
                  "aria-checked": String(selected),
                  "aria-label": effortLabel(effort),
                })
                .disabled(m.busy)
                .on("click", Msg.Reasoning({ choice, effort }))
                .children(
                  h.span
                    .class("effort-bars")
                    .attr("aria-hidden", "true")
                    .children(
                      [1, 2, 3, 4].map((n) =>
                        h.span.class(
                          n <=
                            Math.ceil((4 * i) / Math.max(1, levels.length)) &&
                            "filled",
                        ),
                      ),
                    ),
                  effortLabel(effort),
                  !!effort && effort === info?.preferred && h.small("Default"),
                  selected && Icon(h, "Check", 14),
                );

              return m.effortTarget === modelKey(choice) &&
                (selected || (!i && current && !levels.includes(current)))
                ? row.onMount(focus({}))
                : row;
            }),
          )
      : h.small.class("effort-empty").children(emptyMessage()),
    effortIssue(m) && h.small.class("model-warning").children(effortIssue(m)),
  );
}

function modelList(
  h: H,
  m: Model,
  active: readonly AgentChoice[],
  effortChoice: AgentChoice | undefined,
) {
  const multi = canCompare(m);
  const rows = pickerRows(m);
  const { providers } = modelTarget(m);
  const searching = !!m.query.trim();
  const tab = m.modelFilter || m.provider;
  const entry = isAcpProvider(tab) ? acpCatalog(m, tab) : undefined;

  let selectable = 0;

  return h.div.class("model-browser").children(
    h.div.class("model-heading").children(
      Icon(h, "Search", 16),
      h.input
        .attrs({
          type: "text",
          "aria-label": "Search models",
          placeholder: "Search models…",
          autocomplete: "off",
          spellcheck: "false",
        })
        .value(m.query)
        .onMount(focus({}))
        .on("input", (e) => set("query", e.value)),
      !!m.query &&
        Button(h, {
          label: "Clear model search",
          icon: "X",
          variant: "icon",
          className: "model-clear",
          onClick: set("modelFilter", tab),
        }),
      !searching &&
        tab &&
        h.small
          .class("truncate")
          .children(tab === "favorites" ? "Favorites" : providerName(tab)),
    ),
    h.div
      .key(m.modelFilter + "/" + m.query)
      .class("model-list scroll")
      .children(
        !searching &&
          entry?.warning &&
          h.div
            .class("model-empty model-warning")
            .attr("role", "alert")
            .children(entry.warning),
        !rows.length &&
          h.div
            .class("model-empty")
            .children(
              m.modelFilter === "favorites" && !searching
                ? "Star a model to keep it here."
                : "No matching models.",
            ),
        rows.map((row) => {
          const { provider, model, favorite, custom } = row;

          const choice =
            local(provider) || isAcpProvider(provider)
              ? { provider, model }
              : undefined;

          const key = provider + "/" + model;
          const chosen = active.find((c) => modelKey(c) === key);

          const selected = choice
            ? !!chosen
            : provider === m.provider && m.model === model;

          const name = choice
            ? modelTitle(choice)
            : providerName(provider) + " · " + (model || "Provider default");

          const disabled =
            provider !== "factory" && !providers.includes(provider);

          const shortcut =
            !disabled && !m.busy && ++selectable <= 9 ? selectable : undefined;

          const info =
            choice && local(provider) ? metadata(m, choice) : undefined;

          const pick = (multiple: boolean) =>
            local(provider)
              ? Msg.PickModel({ choice: { provider, model }, multiple })
              : Msg.Provider({ provider, model });

          return h.div
            .key(key)
            .class("model-row", selected && "picked")
            .children(
              h.button
                .class("model-choice")
                .attrs({
                  type: "button",
                  "aria-pressed": String(selected),
                  "aria-label": custom ? "Use " + name : name,
                  "aria-keyshortcuts": shortcut
                    ? (m.mac ? "Meta+" : "Control+") + shortcut
                    : undefined,
                  title:
                    name +
                    (info?.context
                      ? " · " + info.context.toLocaleString() + " tokens"
                      : ""),
                })
                .disabled(m.busy || disabled)
                .on("click", (e) => pick(e.shift && multi))
                .children(
                  (searching || m.modelFilter === "favorites") &&
                    ProviderMark(h, provider),
                  h.span
                    .class("truncate")
                    .children(
                      custom
                        ? "Use “" + model + "”"
                        : row.name || model || "Provider default",
                    ),
                  disabled && h.small("Unavailable"),
                  selected && Icon(h, "Check", 15),
                  !!shortcut &&
                    h.kbd
                      .class("model-jump")
                      .attr("aria-hidden", "true")
                      .children(formatKey(m.mac, "mod+" + shortcut)),
                ),
              choice &&
                !custom &&
                Button(h, {
                  label: (favorite ? "Unstar " : "Star ") + name,
                  variant: "icon",
                  icon: "Star",
                  className: favorite ? "model-star starred" : "model-star",
                  disabled: m.busy || !m.online,
                  onClick: send(
                    Action.cases.Models.make({
                      revision: m.data.models.revision,
                      change: ModelChange.cases.Favorite.make({
                        choice,
                        favorite: !favorite,
                      }),
                    }),
                  ),
                }),
              multi &&
                local(provider) &&
                choice &&
                Button(h, {
                  label:
                    (selected ? "Remove " : "Add ") +
                    name +
                    (selected ? " from comparison" : " to comparison"),
                  variant: "icon",
                  icon: selected ? "X" : "Plus",
                  className: "model-compare",
                  disabled: m.busy || (selected ? active.length < 2 : disabled),
                  onClick: pick(true),
                }),
              chosen &&
                active.length > 1 &&
                h.button
                  .class("tune-model")
                  .attrs({
                    type: "button",
                    "aria-label": "Reasoning for " + name,
                    "aria-pressed": String(chosen === effortChoice),
                  })
                  .on("click", set("effortTarget", key))
                  .children(effortLabel(chosen.effort ?? "")),
            );
        }),
      ),
  );
}

export function modelPicker(h: H, m: Model) {
  const tab = m.modelFilter || m.provider;
  const active = activeChoices(m);

  const candidates =
    m.query.trim() || tab === "favorites"
      ? active
      : active.filter((row) => row.provider === tab);

  const choice =
    candidates.find((row) => modelKey(row) === m.effortTarget) ?? candidates[0];

  const { discovery, providers, environment } = modelTarget(m);
  const fast = choice?.speed === "priority";

  const speedAvailable =
    environment === "local" &&
    choice &&
    choice.provider === "codex" &&
    (metadata(m, choice)?.fast || fast);

  const acp = isAcpProvider(tab)
    ? { provider: tab, model: m.provider === tab ? m.model : "" }
    : undefined;

  const entry = acp && acpCatalog(m, acp.provider);

  const warning = acp
    ? m.error
    : m.discoveryError ||
      discovery?.warnings.find((w) => w.includes(providerName(tab))) ||
      m.error;

  const status = warning || discoveryStatus(m);

  return h.div
    .key("model-picker")
    .class("backdrop model-backdrop")
    .onMount(restoreDraftFocus({}))
    .children(
      h.button
        .class("dismiss")
        .attr("aria-label", "Dismiss")
        .on("click", Msg.Close()),
      h.div
        .class("dialog model-picker")
        .attrs({
          role: "dialog",
          "aria-modal": "true",
          "aria-label": "Choose models",
        })
        .onMount(dock({}))
        .children(
          h.div.class("model-columns").children(
            h.div
              .class("model-providers scroll", !!m.query.trim() && "searching")
              .attrs({ role: "group", "aria-label": "Filter by provider" })
              .children(
                (["favorites", ...pickerProviders(m)] as const).map((id) => {
                  const name =
                    id === "favorites" ? "Favorites" : providerName(id);

                  return h.button
                    .key(id)
                    .attrs({
                      type: "button",
                      title: name,
                      "aria-label": name,
                      "aria-pressed": String(id === tab),
                    })
                    .on("click", set("modelFilter", id))
                    .children(
                      id === "favorites"
                        ? Icon(h, "Star", 19)
                        : ProviderMark(h, id, 21),
                    );
                }),
                h.span.class("tool-spacer"),
                Button(h, {
                  label: "Manage models",
                  variant: "icon",
                  icon: "Plus",
                  onClick: set("modal", "Models"),
                }),
              ),
            modelList(h, m, active, choice),
            effortColumn(h, m, choice),
          ),
          h.div.class("model-footer").children(
            acp
              ? Button(h, {
                  label: "Refresh " + providerName(acp.provider) + " models",
                  icon: "RefreshCw",
                  variant: "icon",
                  disabled: !!entry?.loading || !m.online,
                  onClick: Msg.Discover({ refresh: true, acp }),
                })
              : providers.includes("codex") &&
                  Button(h, {
                    label: "Refresh Codex catalog",
                    icon: "RefreshCw",
                    variant: "icon",
                    disabled: !!m.discovering || !m.online,
                    onClick: Msg.Discover({ refresh: true }),
                  }),
            !acp &&
              Button(h, {
                label: "Load CLI models",
                icon: "Box",
                variant: "icon",
                disabled: !!m.discovering || !m.online,
                onClick: Msg.Discover({ refresh: false }),
              }),
            speedAvailable &&
              choice &&
              choice.provider === "codex" &&
              h.button
                .class("model-fast")
                .attrs({
                  type: "button",
                  "aria-label": "Fast mode",
                  "aria-description":
                    "Uses more quota. Turn off to request standard speed.",
                  "aria-pressed": String(fast),
                  title:
                    "Fast mode uses more quota. Turn off to request standard speed.",
                })
                .disabled(m.busy)
                .on(
                  "click",
                  Msg.ToggleFast({ choice: { ...choice, provider: "codex" } }),
                )
                .children(Icon(h, "Zap", 14), "Fast"),
            h.small
              .class("truncate", !!warning && "model-warning")
              .attrs({ role: "status", title: status })
              .children(
                warning ||
                  (speedAvailable && fast ? "Increased usage" : status),
              ),
            permissionButton(h, m),
            Button(h, {
              label:
                active.length > 1 ? "Use " + active.length + " models" : "Done",
              variant: "plain",
              onClick: Msg.Close(),
            }),
          ),
        ),
    );
}
