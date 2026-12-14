import { Schema } from "effect";
import {
  Effort,
  effortLabel,
  modelKey,
  type ModelChoice,
} from "../../../shared/models.ts";
import { Msg, type Model } from "../../app/model.ts";
import { formatKey } from "../shortcuts/shortcuts.ts";
import { focus, type H } from "../../app/ui.ts";
import { Button } from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import {
  modelTarget,
  metadata,
  optionsFor,
  targets,
  modelTitle,
} from "./catalog.ts";

export function reasoning(
  h: H,
  m: Model,
  choice: ModelChoice,
  label: string,
  change?: (effort: Effort) => Msg,
) {
  const value = choice.effort ?? "";
  const options = optionsFor(m, choice);
  const unsupported = !!value && !options.includes(value);

  if (!options.length && !unsupported) return false;
  const provider = metadata(m, choice);

  const tooltip = unsupported
    ? "Choose a supported reasoning level"
    : provider?.preferred
      ? "Model default: " + effortLabel(provider.preferred)
      : "Reasoning effort";

  const bars = value
    ? Math.max(
        1,
        Math.ceil((4 * (options.indexOf(value) + 1)) / options.length),
      )
    : 0;

  return h.span
    .class("reasoning", unsupported && "unsupported")
    .attr("title", tooltip)
    .children(
      h.span
        .class("effort-bars")
        .attr("aria-hidden", "true")
        .children([1, 2, 3, 4].map((n) => h.span.class(n <= bars && "filled"))),
      Select(h, {
        key: label + modelKey(choice),
        props: {
          label,
          value,
          disabled: m.busy || !m.online,
          options: [
            { value: "", label: "CLI default" },
            ...(unsupported
              ? [
                  {
                    value,
                    label: effortLabel(value) + " (unsupported)",
                    disabled: true,
                  },
                ]
              : []),
            ...options.map((level) => ({
              value: level,
              label: effortLabel(level),
            })),
          ],
        },
        onEmit: {
          Changed: ({ value }) => {
            const effort = Schema.decodeUnknownSync(Effort)(value);

            return change ? change(effort) : Msg.Reasoning({ choice, effort });
          },
        },
      }),
    );
}

export function composerReasoning(h: H, m: Model) {
  const [first] = targets(m);

  return first && reasoning(h, m, first, "Reasoning effort");
}

export function discovery(h: H, m: Model) {
  const { discovery: result, providers, environment } = modelTarget(m);
  const disabled = !m.online || m.discovering || m.busy;
  const codex = providers.includes("codex");
  const claude = providers.includes("claude-code");

  if (!codex && !claude) return false;

  return h.div.class("model-discovery").children(
    environment !== "local" && h.small("Catalog from the paired runner"),
    h.div.class("line").children(
      Button(h, {
        label: "Load CLI models",
        icon: "RefreshCw",
        variant: "plain",
        disabled,
        onClick: Msg.Discover({ refresh: false }),
      }),
      codex &&
        Button(h, {
          label: "Refresh Codex catalog",
          variant: "plain",
          disabled,
          onClick: Msg.Discover({ refresh: true }),
        }),
    ),
    h.small
      .attr("role", "status")
      .children(
        m.discovering
          ? "Reading model metadata…"
          : result
            ? result.models.length +
              " found · " +
              [
                codex &&
                  (result.refresh
                    ? "Codex CLI refresh"
                    : "Bundled Codex catalog"),
                claude &&
                  (result.accountClaude
                    ? "Claude account"
                    : "Claude CLI aliases"),
              ]
                .filter(Boolean)
                .join(" · ")
            : "Load installed CLI options for this session." +
              (codex ? " Refresh may contact your Codex provider." : ""),
      ),
    result &&
      codex &&
      h.small(
        "Refresh may contact your Codex provider. Access depends on your account.",
      ),
    result?.warnings.map((w) => h.small.class("model-warning").children(w)),
    m.discoveryError &&
      h.small.attr("role", "alert").children(m.discoveryError),
  );
}

export function effortPicker(h: H, m: Model) {
  const [choice] = targets(m);

  if (!choice) return h.p("Choose an agent first.");
  const options: readonly Effort[] = ["", ...optionsFor(m, choice)];
  const info = metadata(m, choice);

  return h.div.class("effort-picker").children(
    h.h4(modelTitle({ provider: choice.provider, model: choice.model })),
    h.p("Higher reasoning can use more time and credits."),
    options.map((effort, i) => {
      const active = effort === m.effort;

      const button = h.button
        .class("command-item")
        .attrs({ type: "button", "aria-pressed": String(active) })
        .on("click", Msg.Reasoning({ choice, effort }))
        .children(
          h.span(effortLabel(effort)),
          !!effort && effort === info?.preferred && h.small("Model default"),
          h.kbd(formatKey(m.mac, "mod+" + (i + 1))),
        );

      return active || (!options.includes(m.effort) && !i)
        ? button.onMount(focus({}))
        : button;
    }),
  );
}
