import type { Html } from "@effect/ui/html";
import {
  modelLabel,
  noAgent,
  type Catalog,
  type Suite,
} from "../../../shared/evaluations.ts";
import { validModelId } from "../../../shared/models.ts";
import {
  Button,
  Icon,
  Segmented,
  inputStyle,
} from "../../components/controls.ts";
import { Event, type Panel } from "./state.ts";

type H = Html.H<Event>;

export function option(
  h: H,
  m: Panel,
  kind: "tasks" | "variants" | "localIds",
  value: string,
  name: string,
  detail: string,
) {
  const yes = m[kind].includes(value);

  return h.button
    .key(value)
    .class("ev-choice", yes && "chosen")
    .attrs({ "aria-pressed": String(yes), "aria-label": name })
    .on("click", Event.Toggle({ kind, value }))
    .children(
      h.span.class("ev-check").children(yes && Icon(h, "Check", 14)),
      h.span.children(h.strong(name), h.small(detail)),
    );
}

export function networkSwitch(h: H, m: Panel) {
  return h.div.class("ev-box").children(
    h.div.class("ev-line").children(
      h.strong("Execution environment"),
      Segmented(
        h,
        "Execution environment",
        m.offline ? "No internet" : "Factory defaults",
        ["Factory defaults", "No internet"],
        (v) => Event.Internet({ offline: v === "No internet" }),
      ),
    ),
    h.p(
      m.offline
        ? "One edit to a pinned module. Network, tools, Git and skills are disabled. Hidden examples decide the score."
        : "Workers use the project’s usual permissions and provider tools. They may access the internet.",
    ),
  );
}

export function modelControls(h: H, m: Panel, names: readonly string[]) {
  const choice = { provider: m.provider, model: m.fields.model.trim() };
  const name = modelLabel(choice);

  const duplicate =
    names.includes(name) || m.models.some((x) => modelLabel(x) === name);

  return h.div.class("ev-models").children(
    m.models.map((x) =>
      h.div
        .key(modelLabel(x))
        .class("ev-flex")
        .children(
          option(
            h,
            m,
            "variants",
            modelLabel(x),
            modelLabel(x),
            "Saved workflow · override all workers",
          ),
          Button(h, {
            variant: "icon",
            label: "Remove " + modelLabel(x),
            icon: "X",
            onClick: Event.RemoveModel({ name: modelLabel(x) }),
          }),
        ),
    ),
    h.div.class("ev-rule"),
    h.h3("Compare worker models"),
    h.div.class("ev-flex").children(
      Segmented(
        h,
        "Model provider",
        m.provider,
        ["codex", "claude-code"] as const,
        (provider) => Event.Provider({ provider }),
      ),
      h.input
        .class(inputStyle)
        .attrs({
          "aria-label": "Model ID",
          placeholder: "Model ID",
          maxlength: "100",
        })
        .value(m.fields.model)
        .on("input", (e) => Event.Field({ name: "model", value: e.value })),
      Button(h, {
        icon: "Plus",
        label: "Add model",
        disabled:
          !validModelId(choice.model) || duplicate || m.models.length >= 8,
        onClick: validModelId(choice.model)
          ? Event.AddModel({ choice })
          : Event.Back(),
      }),
    ),
    h.p(
      duplicate
        ? "Already in this comparison."
        : choice.model && !validModelId(choice.model)
          ? "Enter a valid model ID."
          : "Use an ID supported by your provider. Deselect the original configurations to compare models alone.",
    ),
    h.div.class("ev-line").children(
      "Factory skills",
      Segmented(
        h,
        "Factory skills",
        m.omitSkills ? "Omit" : "Include",
        ["Include", "Omit"],
        (v) => Event.OmitSkills({ omit: v === "Omit" }),
      ),
    ),
    h.p(
      "Omit skips shared and worker skill prompts. Provider tools may still discover skills.",
    ),
  );
}

export function offlineControls(h: H, m: Panel, c: Catalog, suite: Suite) {
  const policy = m.policy;
  const local = c.sandbox?.models ?? [];

  const missing = m.localIds.filter(
    (id) => id !== noAgent && !local.some((x) => x.id === id),
  );

  return h.div.class("ev-box").children(
    !c.sandbox &&
      h.p
        .class("ev-warning")
        .children(
          "Requires the macOS sandbox and local execution permissions. This mode never falls back to a live provider.",
        ),
    h.h3("Compare local models"),
    m.localIds.length > 8 &&
      h.p.class("ev-warning").children("Choose up to eight configurations."),
    option(
      h,
      m,
      "localIds",
      noAgent,
      noAgent,
      "Score the unchanged starting file as a baseline",
    ),
    local.map((x) =>
      option(
        h,
        m,
        "localIds",
        x.id,
        x.name,
        "Local GGUF · " + x.id.slice(0, 10),
      ),
    ),
    missing.map((id) =>
      option(
        h,
        m,
        "localIds",
        id,
        "Unavailable model",
        "Deselect to continue · " + id.slice(0, 10),
      ),
    ),
    c.sandbox &&
      (c.sandbox.problem || !local.length) &&
      h.p(
        c.sandbox.problem ||
          "Add a GGUF to FACTORY_CODE_GGUF_DIR or install a compatible Ollama model.",
      ),
    h.div.class("ev-rule"),
    h.div.class("ev-line").children(
      "Root AGENTS.md",
      Segmented(
        h,
        "Root AGENTS.md",
        policy.agentsFile ? "Include" : "Exclude",
        ["Exclude", "Include"],
        (v) =>
          Event.Policy({ policy: { ...policy, agentsFile: v === "Include" } }),
      ),
    ),
    h.div.class("ev-line").children(
      "Temperature",
      Segmented(
        h,
        "Temperature",
        policy.temperature,
        [0, 0.2, 0.7] as const,
        (temperature) => Event.Policy({ policy: { ...policy, temperature } }),
      ),
    ),
    h.div.class("ev-line").children(
      "Time per model response",
      Segmented(
        h,
        "Response timeout",
        policy.seconds,
        [30, 90, 180] as const,
        (seconds) => Event.Policy({ policy: { ...policy, seconds } }),
        (s) => s + "s",
      ),
    ),
    h.div.class("ev-rule"),
    h.h3("Benchmark tasks"),
    suite.tasks.some((t) => !t.examples) &&
      h.p(
        "Only tasks with automatic examples are available. Add examples in Check examples.",
      ),
    suite.tasks
      .filter((t) => t.examples)
      .map((t) =>
        option(
          h,
          m,
          "tasks",
          t.id,
          t.title,
          t.examples?.file + " · " + t.examples?.cases.length + " checks",
        ),
      ),
  );
}
