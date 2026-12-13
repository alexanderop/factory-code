import { bindings, chord } from "./shortcuts.ts";
import { Command, UiSchema } from "@effect/ui";
import { Effect, Queue, Schema as S, Stream } from "effect";
import {
  Action,
  CloudPlan,
  RemotePlan,
  localFactoryReady,
  projectFactory,
  permitted,
  Provider,
  Reply,
  State,
  Mode,
  Defaults,
  DesignScope,
  Proposal,
  type Run,
} from "./contracts.ts";

export const fields = [
  "project",
  "thread",
  "draft",
  "path",
  "query",
  "modal",
  "section",
  "detail",
  "model",
  "title",
  "error",
  "filter",
  "note",
  "projectFilter",
  "runner",
  "workflow",
  "envName",
  "envUrl",
  "envToken",
  "envAlias",
  "envId",
  "studioTab",
  "idea",
  "designer",
  "scope",
  "insertName",
  "insertFrom",
  "zoom",
  "editStage",
  "globalText",
  "defaultsRevision",
  "recording",
  "html",
  "expanded",
  "codeIndex",
] as const;
const values = {
  project: "",
  thread: "",
  draft: "",
  path: "",
  query: "",
  modal: "",
  section: "Activity",
  detail: "",
  model: "",
  title: "",
  error: "",
  filter: "Threads",
  projectFilter: "",
  runner: "local",
  workflow: "factory",
  envName: "",
  envUrl: "",
  envToken: "",
  envAlias: "",
  envId: "",
  studioTab: "Stages",
  idea: "",
  designer: "",
  scope: "project",
  insertName: "",
  insertFrom: "",
  zoom: "100",
  editStage: "",
  globalText: "",
  defaultsRevision: "",
  recording: "",
  html: "",
  expanded: "",
  codeIndex: "",
  note: "",
};
export const Model = S.Struct({
  ...(Object.fromEntries(fields.map((k) => [k, S.String])) as Record<
    (typeof fields)[number],
    typeof S.String
  >),
  cloudPlan: S.NullOr(CloudPlan),
  remotePlan: S.NullOr(RemotePlan),
  trail: S.Array(S.Number),
  edits: S.Array(
    S.Struct({
      id: S.String,
      revision: S.String,
      original: S.String,
      source: S.String,
    }),
  ),
  drafts: S.Record(S.String, S.Struct({ text: S.String, note: S.String })),
  keys: S.Record(S.String, S.String),
  data: State,
  globalMode: Mode,
  globalEnabled: S.Boolean,
  loaded: S.Boolean,
  online: S.Boolean,
  busy: S.Boolean,
  side: S.Boolean,
  panel: S.Boolean,
  provider: Provider,
});
export type Model = typeof Model.Type;
export const initial: Model = {
  ...values,
  cloudPlan: null,
  remotePlan: null,
  drafts: {},
  keys: bindings(),
  trail: [],
  edits: [],
  globalMode: "off",
  globalEnabled: false,
  data: {
    starter: null,
    environments: [],
    projects: [],
    runs: [],
    database: "",
    providers: [],
    defaults: {
      root: "",
      text: "",
      textProblem: "",
      problem: "",
      enabled: false,
      mode: "off",
      revision: "",
      factoryRevision: "",
      factory: null,
    },
  },
  loaded: false,
  online: false,
  busy: false,
  side: window.innerWidth > 860,
  panel: window.innerWidth > 1060,
  provider: "factory",
};
export const Msg = UiSchema.TaggedEnum({
  Set: { key: S.Literals(fields), value: S.String },
  Provider: { provider: Provider },
  Target: { id: S.String },
  Workflow: { value: S.String },
  Configure: { id: S.String },
  Live: { state: State },
  Lost: {},
  Toggle: { key: S.Literals(["side", "panel"]) },
  Native: { id: S.String, terminal: S.Boolean },
  Filter: { project: S.String, filter: S.String },
  Edit: {},
  EditLocal: {},
  EditGlobal: {},
  OpenProposal: { proposal: Proposal },
  Design: { scope: DesignScope },
  Trace: { trail: S.Array(S.Number) },
  Insert: { from: S.String },
  Shortcut: { command: S.String },
  Key: { chord: S.String },
  ResetKeys: {},
  Mode: { mode: Mode },
  ToggleInstructions: {},
  ChangeSource: { source: S.String, stage: S.optionalKey(S.String) },
  ResetSource: {},
  Select: { id: S.String },
  New: { id: S.String, github: S.optionalKey(S.Boolean) },
  Submit: {},
  Send: { action: Action },
  Done: {
    action: Action,
    id: S.String,
    defaults: Defaults,
    plan: S.NullOr(CloudPlan),
    remotePlan: S.NullOr(RemotePlan),
  },
  Error: { message: S.String },
  Close: {},
});
export type Msg = typeof Msg.Type;
export const set = (key: (typeof fields)[number], value: string) =>
  Msg.Set({ key, value });
export const send = (action: Action) => Msg.Send({ action });
export const live = Stream.callback<Msg>((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const stream = new EventSource("/api/events");
      stream.onmessage = (e) => {
        try {
          Queue.offerUnsafe(
            queue,
            Msg.Live({ state: S.decodeUnknownSync(State)(JSON.parse(e.data)) }),
          );
        } catch {
          Queue.offerUnsafe(
            queue,
            Msg.Error({ message: "Invalid workspace snapshot." }),
          );
        }
      };
      stream.onerror = () => Queue.offerUnsafe(queue, Msg.Lost());
      function key(e: KeyboardEvent) {
        if (e.isComposing || e.defaultPrevented) return;
        if (e.key === "Escape") {
          Queue.offerUnsafe(queue, Msg.Close());
          return;
        }
        const palette = document.querySelector(".palette");
        if (palette && ["ArrowUp", "ArrowDown", "Enter"].includes(e.key)) {
          const options = Array.from(palette.querySelectorAll("button"));
          const i = options.findIndex(
            (item) => item === document.activeElement,
          );
          if (e.key === "Enter" && i >= 0) return;
          if (!palette.contains(document.activeElement)) return;
          e.preventDefault();
          if (e.key === "Enter") options[0]?.click();
          else
            options[
              e.key === "ArrowDown"
                ? (i + 1) % options.length
                : i < 1
                  ? options.length - 1
                  : i - 1
            ]?.focus();
          return;
        }
        const key = chord(e);
        if (!key) return;
        const recording = !!document.querySelector("[data-recording]");
        if (
          !recording &&
          !Object.values(bindings()).includes(key) &&
          !/^mod\+[1-9]$/.test(key)
        )
          return;
        if (
          e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,[contenteditable=true]") &&
          !recording &&
          ["mod+a", "mod+c", "mod+v", "mod+x", "mod+z", "mod+shift+z"].includes(
            key,
          )
        )
          return;
        e.preventDefault();
        if (!e.repeat) Queue.offerUnsafe(queue, Msg.Key({ chord: key }));
      }
      function frameEvent(e: MessageEvent) {
        if (e.origin !== "null" || !e.data || typeof e.data !== "object")
          return;
        const frame = Array.from(
          document.querySelectorAll<HTMLIFrameElement>(".html-preview iframe"),
        ).find((f) => f.contentWindow === e.source);
        if (!frame) return;
        if (e.data.type === "factory-collapse" && frame.closest(".expanded"))
          Queue.offerUnsafe(queue, set("expanded", ""));
        if (
          e.data.type === "factory-size" &&
          Number.isInteger(e.data.height) &&
          e.data.height > 0 &&
          !frame.closest(".expanded")
        )
          frame.height = String(Math.min(2000, Math.max(80, e.data.height)));
      }
      window.addEventListener("message", frameEvent);
      window.addEventListener("keydown", key);
      return () => {
        stream.close();
        window.removeEventListener("keydown", key);
        window.removeEventListener("message", frameEvent);
      };
    }),
    (release) => Effect.sync(release),
  ),
);

export class Request extends Command.Service<Request>()("FactoryCode.action", {
  args: { action: Action },
  success: Msg,
  mode: "queue",
}) {
  static layer = this.toLayer(
    Effect.succeed(({ action }) =>
      Effect.tryPromise({
        try: async (signal) => {
          const res = await fetch("/api/action", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Factory-Code": "1",
            },
            body: JSON.stringify(action),
            signal,
          });
          const data: unknown = await res.json();
          if (!res.ok) throw Error(String(data));
          const reply = S.decodeUnknownSync(Reply)(data);
          return Msg.Done({
            action,
            id: reply.id,
            defaults: reply.state.defaults,
            plan: reply.plan ?? null,
            remotePlan: reply.remotePlan ?? null,
          });
        },
        catch: (e) =>
          Msg.Error({ message: e instanceof Error ? e.message : String(e) }),
      }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
    ),
  );
}
export const selected = (m: Model) =>
  m.data.runs.find((r) => r.id === m.thread);
export const projectOf = (m: Model) =>
  m.data.projects.find((p) => p.id === (selected(m)?.project || m.project)) ??
  m.data.projects[0];
export function studioTarget(m: Model) {
  const p = projectOf(m),
    d = m.data.defaults;
  const global = m.section === "Global Studio";
  const factory = global ? d.factory : p.inherited ? p.localFactory : p.factory;
  return {
    id: global ? "global" : p.id,
    name: global ? "Global defaults" : p.name,
    factory: factory ?? m.data.starter,
    revision: !factory
      ? "new"
      : global
        ? d.factoryRevision
        : (p.factoryRevision ?? p.revision),
  };
}
export function defaultsForm(d: typeof Defaults.Type) {
  return {
    globalMode: d.mode,
    globalEnabled: d.enabled,
    globalText: d.text,
    defaultsRevision: d.revision,
  };
}
export function choose(m: Model, id: string, newProject = m.project) {
  const run = m.data.runs.find((r) => r.id === id);
  const drafts = { ...m.drafts };
  const previous = m.thread || "new/" + m.project;
  if (m.draft || m.note) drafts[previous] = { text: m.draft, note: m.note };
  else delete drafts[previous];
  const pending = drafts[id || "new/" + newProject];
  return {
    ...m,
    runner: "local",
    cloudPlan: null,
    remotePlan: null,
    thread: id,
    expanded: "",
    codeIndex: "",
    html: "",
    recording: "",
    project: run?.project ?? m.project,
    modal: "",
    drafts,
    draft: pending?.text ?? "",
    note: pending?.note ?? "",
    detail: "",
    query: "",
    error: "",
    section: "Activity",
    side: window.innerWidth <= 860 ? false : m.side,
  };
}
export function fresh(m: Model, id: string): Model {
  const p = m.data.projects.find((p) => p.id === id) ?? m.data.projects[0];
  return {
    ...choose(m, "", id || p?.id || ""),
    project: id || p?.id || "",
    ...modeFor(m, !!p && localFactoryReady(p)),
    model: "",
    filter: "Threads",
  };
}
export function diffFiles(run: Run) {
  return run.diff
    .split(/^diff --git /m)
    .slice(1)
    .map((block) => {
      const [header, ...lines] = block.trimEnd().split("\n");
      const body = lines.filter(
        (l) =>
          !l.startsWith("index ") &&
          !l.startsWith("--- ") &&
          !l.startsWith("+++ "),
      );
      return {
        file: header.split(" b/").at(-1) ?? header,
        body,
        added: body.filter((l) => l.startsWith("+")).length,
        removed: body.filter((l) => l.startsWith("-")).length,
      };
    });
}

export class Native extends Command.Service<Native>()("FactoryCode.native", {
  args: { id: S.String, terminal: S.Boolean },
  success: Msg,
}) {
  static layer = this.toLayer(
    Effect.succeed(({ id, terminal }) =>
      Effect.tryPromise({
        try: async () => {
          const desktop = window.factoryCodeDesktop;
          if (!desktop) throw Error("This action requires the desktop app.");
          if (!id) return set("path", await desktop.pick());
          await desktop.open(id, terminal);
          return Msg.Close();
        },
        catch: (e) =>
          Msg.Error({ message: e instanceof Error ? e.message : String(e) }),
      }).pipe(Effect.catch((msg) => Effect.succeed(msg))),
    ),
  );
}

export function modeFor(
  m: Model,
  factory: boolean,
  providers: readonly string[] = m.data.providers,
): Pick<Model, "workflow" | "provider" | "model"> {
  return {
    workflow: factory ? "factory" : "direct",
    provider: factory
      ? "factory"
      : providers.includes("codex") || !providers.length
        ? "codex"
        : "claude-code",
    model: "",
  };
}
export const githubAvailable = (p: ReturnType<typeof projectOf>) =>
  !!p.actionsRepo && permitted(projectFactory(p), "github");
export function environmentOf(m: Model) {
  return m.data.environments.find((e) => e.id === m.runner);
}
export function usesDirect(m: Model) {
  const p = projectOf(m);
  return (
    !m.thread &&
    m.runner !== "github" &&
    (m.workflow === "direct" ||
      (m.runner === "local" ? !localFactoryReady(p) : !projectFactory(p)))
  );
}
