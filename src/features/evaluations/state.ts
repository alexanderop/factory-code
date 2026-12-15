import { Mount, UiSchema } from "@effect/ui";
import { Effect, Schema as S, Stream } from "effect";
import {
  Catalog,
  EvalAction,
  EvalModel,
  OfflinePolicy,
  modelLabel,
  noAgent,
  type Evaluation,
  type Suite,
  type Trial,
  delta,
} from "../../../shared/evaluations.ts";

export const Props = S.Struct({
  project: S.String,
  name: S.String,
  draft: S.String,
  prompt: S.String,
  base: S.String,
  title: S.String,
  capture: S.Boolean,
  target: S.optionalKey(S.String),
});

export type Props = typeof Props.Type;

const fields = [
  "suite",
  "run",
  "task",
  "filter",
  "tab",
  "reps",
  "budget",
  "title",
  "prompt",
  "criteria",
  "slug",
  "target",
  "model",
  "file",
  "functionName",
  "base",
] as const;

const values = {
  suite: "",
  run: "",
  task: "",
  filter: "All",
  tab: "Evidence",
  reps: "1",
  budget: "",
  title: "",
  prompt: "",
  criteria: "",
  slug: "",
  target: "",
  model: "",
  file: "",
  functionName: "",
  base: "",
};

export const Panel = S.Struct({
  catalog: S.NullOr(Catalog),
  view: S.Literals([
    "Results",
    "Setup",
    "Capture",
    "Calibrate",
    "EditExamples",
  ]),
  cases: S.Array(S.Struct({ args: S.String, expected: S.String })),
  fields: S.Struct({
    suite: S.String,
    run: S.String,
    task: S.String,
    filter: S.String,
    tab: S.String,
    reps: S.String,
    budget: S.String,
    title: S.String,
    prompt: S.String,
    criteria: S.String,
    slug: S.String,
    target: S.String,
    model: S.String,
    file: S.String,
    functionName: S.String,
    base: S.String,
  }),
  variants: S.Array(S.String),
  tasks: S.Array(S.String),
  offline: S.Boolean,
  policy: OfflinePolicy,
  localIds: S.Array(S.String),
  omitSkills: S.Boolean,
  models: S.Array(EvalModel),
  provider: S.Literals(["codex", "claude-code"]),
  simulation: S.Boolean,
  confirmed: S.Boolean,
  attempt: S.Int,
  request: S.NullOr(EvalAction),
  error: S.String,
  notice: S.String,
});

export type Panel = typeof Panel.Type;

export const Event = UiSchema.TaggedEnum({
  Field: { name: S.Literals(fields), value: S.String },
  Internet: { offline: S.Boolean },
  Policy: { policy: OfflinePolicy },
  OmitSkills: { omit: S.Boolean },
  Provider: { provider: S.Literals(["codex", "claude-code"]) },
  AddModel: { choice: EvalModel },
  RemoveModel: { name: S.String },
  Toggle: {
    kind: S.Literals(["variants", "tasks", "localIds"]),
    value: S.String,
  },
  Mode: { simulation: S.Boolean },
  Confirm: {},
  Setup: { task: S.String },
  Calibrate: {},
  EditExamples: { task: S.String },
  AddExample: {},
  RemoveExample: { index: S.Int },
  EditExample: {
    index: S.Int,
    name: S.Literals(["args", "expected"]),
    value: S.String,
  },
  Back: {},
  Capture: {},
  Request: { action: EvalAction },
  Loaded: { catalog: Catalog, attempt: S.Int },
  Failed: { message: S.String, attempt: S.Int },
  Improve: { idea: S.String },
  Close: {},
  Open: { id: S.String },
});

export type Event = typeof Event.Type;

export const Output = UiSchema.TaggedEnum({
  Improve: { idea: S.String },
  Close: {},
  Open: { id: S.String },
});

export const load = Mount.makeStream(
  "Evaluations",
  {
    args: {
      action: EvalAction,
      project: S.String,
      attempt: S.Int,
      delay: S.Boolean,
    },
  },
  (_node: HTMLElement, { action, project, attempt, delay }) =>
    Stream.fromEffect(
      Effect.tryPromise({
        try: async (signal) => {
          const response = await fetch("/api/evaluations", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Factory-Code": "1",
            },
            body: JSON.stringify({ action, project }),
            signal,
          });

          const data: unknown = await response.json();

          if (!response.ok) throw Error(S.decodeUnknownSync(S.String)(data));

          return S.decodeUnknownSync(Catalog)(data);
        },
        catch: (e) =>
          e instanceof Error
            ? e.message
            : "Cannot reach the evaluation service.",
      }).pipe(
        Effect.delay(delay ? 900 : 0),
        Effect.match({
          onSuccess: (catalog) => Event.Loaded({ catalog, attempt }),
          onFailure: (message) => Event.Failed({ message, attempt }),
        }),
      ),
    ),
);

export function initial(p: Props): Panel {
  return {
    catalog: null,
    cases: [],
    view: p.capture ? "Capture" : "Results",
    fields: {
      ...values,
      title: p.title,
      prompt: p.prompt,
      base: p.base,
      slug: slugify(p.title),
    },
    variants: [],
    tasks: [],
    offline: false,
    policy: { agentsFile: false, seconds: 90, temperature: 0 },
    localIds: [],
    omitSkills: false,
    models: [],
    provider: "codex",
    simulation: false,
    confirmed: false,
    attempt: 1,
    request: EvalAction.cases.List.make({}),
    error: "",
    notice: "",
  };
}

export function slugify(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 70)
    .replace(/^-|-$/g, "");
}

export function current(m: Panel) {
  const suite =
    m.catalog?.suites.find((s) => s.id === m.fields.suite) ??
    m.catalog?.suites[0];

  const runs = m.catalog?.runs.filter((r) => r.suite.id === suite?.id) ?? [];
  const run = runs.find((r) => r.id === m.fields.run) ?? runs[0];

  return { suite, runs, run };
}

export function groups(run: Evaluation) {
  const rows = new Map<string, Trial[]>();

  for (const t of run.trials) {
    const k = JSON.stringify([t.task, t.variant]);
    const group = rows.get(k) ?? [];
    group.push(t);
    rows.set(k, group);
  }

  return run.suite.tasks.map((task) => {
    const trials = run.suite.variants.map(
      (v) => rows.get(JSON.stringify([task.id, v.name])) ?? [],
    );

    return { task, trials, change: delta(trials) };
  });
}

export function choices(suite: Suite, p: Props, c: Catalog) {
  return p.draft && !c.sketchcast
    ? [
        ...suite.variants,
        {
          name: "Studio draft",
          description: "Compare unsaved YAML against the saved workflow",
        },
      ]
    : suite.variants;
}

function picked(list: readonly string[], value: string) {
  return list.includes(value)
    ? list.filter((x) => x !== value)
    : [...list, value];
}

function selection(r: Evaluation | undefined) {
  const rows = r ? groups(r) : [];
  const changed = rows.find((x) => x.change && x.change !== "Unchanged");

  return {
    task: changed?.task.id ?? rows[0]?.task.id ?? "",
    tab: "Evidence",
    filter: changed && r?.source !== "Calibration" ? "Changed" : "All",
  };
}

function groupsForFilter(m: Panel, id: string) {
  const r = current(m).run;
  const change = r && groups(r).find((row) => row.task.id === id)?.change;

  return m.fields.filter === "Changed"
    ? !!change && change !== "Unchanged"
    : change === m.fields.filter;
}

export function update(m: Panel, e: Event, p: Props): Panel {
  const { suite, runs, run } = current(m);
  const f = m.fields;

  return Event.match(e, {
    Request: (e) => {
      return {
        ...m,
        request: e.action,
        error: "",
        notice: "",
        attempt: m.attempt + 1,
      };
    },
    Failed: (e) => {
      return m.attempt !== e.attempt
        ? m
        : { ...m, request: null, error: e.message };
    },
    Loaded: (e) => {
      if (m.attempt !== e.attempt) return m;
      const catalog = e.catalog;
      const edited = m.request && EvalAction.guards.EditExamples(m.request);
      const captured = m.request && EvalAction.guards.Capture(m.request);

      const launched =
        m.request &&
        EvalAction.isAnyOf(["Start", "Calibrate", "Sandbox"])(m.request);

      const target =
        !m.catalog && !p.capture
          ? catalog.runs.find((r) => r.id === (p.target || catalog.active))
          : undefined;

      const id =
        target?.suite.id ||
        (captured ? f.target : f.suite) ||
        catalog.suites[0]?.id ||
        "";

      const run =
        target ??
        catalog.runs.find(
          (r) => r.suite.id === id && (launched || !f.run || r.id === f.run),
        );

      return {
        ...m,
        catalog,
        request: catalog.active ? EvalAction.cases.List.make({}) : null,
        attempt: m.attempt + 1,
        error: "",
        view: edited
          ? ("Calibrate" as const)
          : captured || launched
            ? "Results"
            : m.view,
        notice: edited
          ? "Examples saved. Run them again to check the change."
          : captured
            ? "Saved the benchmark task in your project. Review the YAML before committing."
            : m.notice,
        fields: {
          ...f,
          suite: id,
          target: f.target || id || "regressions",
          base: f.base || catalog.head,
          run: run?.id ?? "",
          ...(launched ||
          captured ||
          !m.catalog ||
          (m.catalog.active && !catalog.active)
            ? selection(run)
            : undefined),
        },
      };
    },
    Field: (e) => {
      if (e.name === "suite" || e.name === "run") {
        const r =
          e.name === "suite"
            ? m.catalog?.runs.find((r) => r.suite.id === e.value)
            : runs.find((r) => r.id === e.value);

        return {
          ...m,
          fields: {
            ...f,
            [e.name]: e.value,
            run: r?.id ?? "",
            ...selection(r),
          },
          notice: "",
        };
      }

      return {
        ...m,
        confirmed: false,
        fields: {
          ...f,
          [e.name]: e.value,
          ...(e.name === "task"
            ? {
                tab: "Evidence",
                filter:
                  f.filter === "All" || groupsForFilter(m, e.value)
                    ? f.filter
                    : "All",
              }
            : undefined),
        },
      };
    },
    Internet: ({ offline }) => ({
      ...m,
      offline,
      confirmed: false,
      error: "",
    }),
    Policy: ({ policy }) => ({ ...m, policy, confirmed: false }),
    OmitSkills: ({ omit }) => ({ ...m, omitSkills: omit, confirmed: false }),
    Provider: ({ provider }) => ({ ...m, provider, confirmed: false }),
    AddModel: ({ choice }) => ({
      ...m,
      models: [...m.models, choice],
      variants: [...m.variants, modelLabel(choice)],
      confirmed: false,
      fields: { ...f, model: "" },
    }),
    RemoveModel: ({ name }) => ({
      ...m,
      models: m.models.filter((c) => modelLabel(c) !== name),
      variants: m.variants.filter((n) => n !== name),
      confirmed: false,
    }),
    Setup: (e) => {
      if (!suite || !m.catalog) return m;
      const options = choices(suite, p, m.catalog);
      const draft = options.length > suite.variants.length;
      const previous = e.task ? run : undefined;

      const selected = previous?.suite.variants.flatMap((v) =>
        v.localId ? [v.localId] : [],
      );

      const models =
        previous?.suite.variants.flatMap((v) => (v.model ? [v.model] : [])) ??
        [];

      const names = previous?.suite.variants
        .filter((v) => v.model || options.some((x) => x.name === v.name))
        .map((v) => v.name);

      return {
        ...m,
        view: "Setup" as const,
        confirmed: false,
        notice: "",
        error: "",
        simulation: m.catalog.sketchcast,
        offline: previous?.source === "Sandbox",
        localIds: selected?.length ? selected : [noAgent],
        policy: previous?.sandbox ?? {
          agentsFile: false,
          seconds: 90,
          temperature: 0,
        },
        omitSkills: previous?.omitSkills ?? false,
        models,
        fields: {
          ...f,
          model: "",
          reps: previous
            ? String(Math.max(1, ...previous.trials.map((t) => t.repetition)))
            : "1",
        },
        variants: names?.length
          ? names
          : draft
            ? [options[0].name, "Studio draft"]
            : options.slice(0, 2).map((v) => v.name),
        tasks: e.task ? [e.task] : suite.tasks.map((t) => t.id),
      };
    },
    EditExamples: ({ task }) => {
      const item = suite?.tasks.find((t) => t.id === task);

      if (!item || !suite) return m;
      const ex = item.examples;

      return {
        ...m,
        view: "EditExamples" as const,
        error: "",
        notice: "",
        fields: {
          ...f,
          slug: item.id,
          file: ex?.file ?? "",
          functionName: ex?.export ?? "",
        },
        cases: ex
          ? ex.cases.map((c) => ({
              args: JSON.stringify(c.args),
              expected: JSON.stringify(c.expected),
            }))
          : [{ args: "", expected: "" }],
      };
    },
    Calibrate: () => ({
      ...m,
      view: "Calibrate" as const,
      notice: "",
      error: "",
    }),
    AddExample: () => ({
      ...m,
      cases: [...m.cases, { args: "", expected: "" }],
    }),
    RemoveExample: ({ index }) => ({
      ...m,
      cases: m.cases.filter((_, i) => i !== index),
    }),
    EditExample: ({ index, name, value }) => ({
      ...m,
      cases: m.cases.with(index, { ...m.cases[index], [name]: value }),
    }),
    Capture: () => {
      return {
        ...m,
        view: "Capture" as const,
        error: "",
        notice: "",
        cases: [],
        fields: {
          ...f,
          target: f.suite || "regressions",
          file: "",
          functionName: "",
          slug: slugify(p.title),
          title: p.title,
          prompt: p.prompt,
          base: p.base || m.catalog?.head || "",
          criteria: "",
        },
      };
    },
    Toggle: (e) => {
      return { ...m, [e.kind]: picked(m[e.kind], e.value), confirmed: false };
    },
    Mode: (e) => {
      return { ...m, simulation: e.simulation, confirmed: false };
    },
    Confirm: () => {
      return { ...m, confirmed: !m.confirmed };
    },
    Back: () => {
      return { ...m, view: "Results" as const, error: "", confirmed: false };
    },
    Improve: () => m,
    Open: () => m,
    Close: () => m,
  });
}
