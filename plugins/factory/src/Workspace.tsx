import { Overview, StageConversation } from "./StageConversation.tsx";
import {
  Recovery,
  RunInspector,
  isSnapshot,
  isSnapshotClosed,
  type Snapshot,
} from "./RunInspector.tsx";
import { FactoryControls, isPanel, isPanelClosed, type Panel } from "./Controls.tsx";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  PanelRightIcon,
  FactoryIcon,
  FlaskConicalIcon,
  WorkflowIcon,
  CircleDotIcon,
  GitForkIcon,
  Settings2Icon,
} from "lucide-react";
import { FactoryQuestions, isClosed, isQuestions, type Questions } from "./Questions.tsx";
import { createContext, Suspense, use, useRef, useState, type ReactNode } from "react";
import {
  PluginSurface,
  useWebHost,
  type ComposerProps,
  type SidebarProps,
  type SettingsProps,
} from "@factory-code/plugin-host/web";

const Status = Schema.Struct({
  type: Schema.Literal("factory.status"),
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      label: Schema.String,
      status: Schema.String,
      task: Schema.Boolean,
      path: Schema.optionalKey(Schema.String),
      factory: Schema.optionalKey(Schema.String),
      project: Schema.String,
      updated: Schema.Number,
      attention: Schema.Boolean,
      active: Schema.Boolean,
    }),
  ),
  projects: Schema.Array(Schema.Struct({ path: Schema.String, name: Schema.String })),
});
const isStarted = Schema.is(
  Schema.Struct({
    type: Schema.Literal("factory.started"),
    key: Schema.String,
    id: Schema.String,
    error: Schema.String,
  }),
);
const isStatus = Schema.is(Status);
const isOffline = Schema.is(Schema.Struct({ type: Schema.Literal("factory.offline") }));
type Status = typeof Status.Type;
type Destination =
  | "library"
  | "resume"
  | "studio"
  | "global"
  | "defaults"
  | "evaluations"
  | "draft"
  | "thread"
  | "task";
type Navigate = (
  page: Destination,
  options?: {
    path?: string;
    prompt?: string;
    id?: string;
    source?: "project" | "global" | "pstack";
  },
) => void;
type Source = "project" | "global" | "pstack";
const Host = createContext<{
  status: Status | null;
  navigate: Navigate;
  current: string;
  start: (path: string, source: Source, prompt: string) => Promise<() => void>;
} | null>(null);

export function FactoryEntry({ paths, query, onNavigate }: SidebarProps) {
  const host = use(Host);
  const { SidebarButton, Button } = useWebHost();
  const [expanded, setExpanded] = useState(false);
  if (!host) return null;
  const items = host.status?.items ?? [];
  const count = items.filter((item) => item.active).length;
  const search = query.trim().toLocaleLowerCase();
  const runs = items.filter(
    (item) =>
      !item.task &&
      item.factory &&
      (!paths || (item.path && paths.includes(item.path))) &&
      (!search ||
        [item.label, item.project, item.factory, item.status]
          .join(" ")
          .toLocaleLowerCase()
          .includes(search)),
  );
  const show = (id?: string) => {
    onNavigate();
    if (id) host.navigate("thread", { id });
    else host.navigate("library");
  };
  const limit = expanded ? 10 : 3;
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1">
        <SidebarButton onClick={() => show()}>
          <FactoryIcon />
          <span>
            <T>Factories</T>
          </span>
        </SidebarButton>
        {count > 0 && (
          <Button variant="outline" size="xs" onClick={() => show()}>
            <span aria-live="polite">
              <T>Agent activity</T> · {count}
            </span>
          </Button>
        )}
      </div>
      {runs.slice(0, limit).map((run) => (
        <SidebarButton
          size="sm"
          key={run.id}
          isActive={run.id === host.current}
          tooltip={[run.project, run.factory, run.label, run.status].join(" · ")}
          onClick={() => show(run.id)}
        >
          {run.attention ? (
            <CircleDotIcon className="size-3 text-warning-foreground" />
          ) : (
            <WorkflowIcon className="size-3" />
          )}
          <span className="min-w-0 flex-1 truncate">{run.label}</span>
          <span className="max-w-20 truncate text-muted-foreground">{run.project}</span>
        </SidebarButton>
      ))}
      {runs.length > 3 && (
        <Button size="xs" variant="ghost" onClick={() => setExpanded(!expanded)}>
          {expanded ? <T>Show less</T> : <T>More runs</T>}
        </Button>
      )}
    </div>
  );
}

export function FactorySettings({ Section, Row, closeSettings }: SettingsProps) {
  const host = use(Host);
  const { Button } = useWebHost();
  const gt = useGT();
  if (!host) return null;
  return (
    <Section title={gt`Factories`}>
      <Row
        title={gt`Global defaults`}
        description={
          <T>Choose the default workflow for local projects. Project preferences take priority.</T>
        }
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={!host.status}
            onClick={() => {
              closeSettings();
              host.navigate("defaults");
            }}
          >
            <Settings2Icon />
            <T>Global defaults</T>
          </Button>
        }
      />
    </Section>
  );
}

export function FactoryDraft({ path, readPrompt, selected, select }: ComposerProps) {
  const { Actions } = useWebHost();
  const host = use(Host);
  const gt = useGT();
  if (!host) return null;
  const sources = [
    { id: "project", label: gt`Project factory` },
    { id: "pstack", label: "PStack" },
    { id: "global", label: gt`Global factory` },
  ] as const;
  const choice = sources.find((item) => item.id === selected);
  const direct = gt`Direct agent`;
  const name = choice?.label ?? direct;
  return (
    <Actions
      label={gt`Workflow · ${{ name }}`}
      trigger={
        <>
          <WorkflowIcon />
          {name}
        </>
      }
      disabled={!host.status && !choice}
      items={[
        { label: direct, checked: !choice, run: () => select(null) },
        ...sources.map(({ id, label }) => ({
          label,
          checked: id === selected,
          run: () =>
            select({
              id,
              description: <T>New local run · Factory worker and permission defaults</T>,
              start: (prompt) => host.start(path, id, prompt),
            }),
        })),
        {
          label: gt`Open factory draft`,
          run: () =>
            host.navigate("draft", {
              path,
              prompt: readPrompt(),
              ...(choice && { source: choice.id }),
            }),
        },
        { label: gt`Edit project blueprint`, run: () => host.navigate("studio", { path }) },
      ]}
    />
  );
}

type LibraryView = "runs" | "blueprints" | "templates";
function Library({
  status,
  navigate,
  view,
  change,
}: {
  status: Status;
  navigate: Navigate;
  view: LibraryView;
  change: (view: LibraryView) => void;
}) {
  const { Button, Projects, Activity, Switcher } = useWebHost();
  const gt = useGT();
  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight">
            <T>Factories</T>
          </h1>
          <Button size="sm" variant="ghost" onClick={() => navigate("defaults")}>
            <Settings2Icon />
            <T>Global defaults</T>
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Switcher
            label={gt`Factories`}
            items={[
              { label: gt`Runs`, active: view === "runs", run: () => change("runs") },
              {
                label: gt`Blueprints`,
                active: view === "blueprints",
                run: () => change("blueprints"),
              },
              {
                label: gt`Templates`,
                active: view === "templates",
                run: () => change("templates"),
              },
            ]}
          />
          <Button size="sm" variant="ghost" onClick={() => navigate("evaluations")}>
            <FlaskConicalIcon />
            <T>Evaluations</T>
          </Button>
        </div>
        {view === "runs" && (
          <Suspense fallback={null}>
            <Activity
              items={status.items}
              onOpen={(id) => {
                const item = status.items.find((row) => row.id === id);
                if (item) navigate(item.task ? "task" : "thread", { id });
              }}
            />
          </Suspense>
        )}
        <section>
          <h2 className="mb-1 text-sm font-medium">
            {view === "templates" ? "PStack" : <T>Local projects</T>}
          </h2>
          {view === "templates" && (
            <p className="mb-3 text-sm text-muted-foreground">
              <T>
                Try PStack in a project. Customize a copy in Studio to keep the built-in template
                intact.
              </T>
            </p>
          )}
          <Projects>
            {(projects) => (
              <>
                {projects.map(({ path, id, title }) => {
                  const name = status.projects.find((p) => p.path === path)?.name;
                  return (
                    <div key={id} className="flex flex-wrap items-center gap-3 border-b py-3">
                      <div className="min-w-40 flex-1">
                        <div className="truncate text-sm font-medium">{title}</div>
                        <div className="truncate text-xs text-muted-foreground">{path}</div>
                      </div>
                      {name && (
                        <span className="max-w-40 truncate text-xs text-muted-foreground">
                          {name}
                        </span>
                      )}
                      {view === "templates" ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => navigate("draft", { path, source: "pstack" })}
                        >
                          <GitForkIcon />
                          <T>Use PStack</T>
                        </Button>
                      ) : view === "blueprints" ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => navigate("studio", { path })}
                        >
                          <T>Open Studio</T>
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => navigate("draft", { path })}
                        >
                          <T>Open factory draft</T>
                        </Button>
                      )}
                    </div>
                  );
                })}
                {!projects.length && (
                  <p className="text-sm text-muted-foreground">
                    <T>Open a local Git project or explore the example workspace.</T>
                  </p>
                )}
              </>
            )}
          </Projects>
        </section>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => navigate("global")}>
            <GitForkIcon />
            <T>Global Studio</T>
          </Button>
          <Button size="sm" variant="ghost" onClick={() => navigate("resume")}>
            <FactoryIcon />
            <T>Factory workspace</T>
          </Button>
        </div>
      </div>
    </div>
  );
}

export function FactoryWorkspace({
  children,
  origin,
  routeKey,
}: {
  children: ReactNode;
  origin: string;
  routeKey: string;
}) {
  const gt = useGT();
  const { Button } = useWebHost();
  const serial = useRef(0);
  const connected = useRef(false);
  const [pending] = useState(() => new Map<string, (id: string, error: string) => void>());
  const [current, setCurrent] = useState("");
  const [view, change] = useState<LibraryView>("runs");
  const [route, setRoute] = useState(routeKey);
  const frame = useRef<HTMLIFrameElement>(null);
  const [open, setOpen] = useState(false);
  const [run, setRun] = useState<Snapshot | null>(null);
  const [viewing, setViewing] = useState<{ key: string; position: number | "conversation" } | null>(
    null,
  );
  const [inspect, setInspect] = useState(() => window.innerWidth >= 1050);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [questions, setQuestions] = useState<Questions | null>(null);
  const [library, setLibrary] = useState(true);
  const [status, setStatus] = useState<Status | null>(null);
  const [offline, setOffline] = useState(false);
  if (route !== routeKey) {
    setRoute(routeKey);
    if (route) setOpen(false);
  }
  const navigate: Navigate = (page, options = {}) => {
    setCurrent(options.id ?? "");
    if (page === "library") change("runs");
    setOpen(true);
    setLibrary(page === "library");
    if (page === "library" || page === "resume") return;
    frame.current?.contentWindow?.postMessage(
      {
        type: "factory.navigate",
        page,
        path: "",
        prompt: "",
        id: "",
        source: null,
        ...options,
      },
      origin,
    );
  };
  const start = (path: string, source: Source, prompt: string) =>
    new Promise<() => void>((resolve, reject) => {
      const target = frame.current?.contentWindow;
      if (!target || !connected.current) {
        reject(Error(gt`Factory disconnected`));
        return;
      }
      const key = String(++serial.current);
      const timeout = window.setTimeout(
        () => pending.get(key)?.("", gt`Check Agent activity before sending again.`),
        45000,
      );
      pending.set(key, (id, error) => {
        window.clearTimeout(timeout);
        pending.delete(key);
        if (!id) reject(Error(error));
        else resolve(() => navigate("thread", { id }));
      });
      target.postMessage({ type: "factory.start", key, path, source, prompt }, origin);
    });
  const [attach] = useState(() => (node: HTMLElement | null) => {
    if (!node) return;
    function command(event: Event) {
      if (!(event instanceof CustomEvent)) return;
      if (event.detail === "factory.runs" || event.detail === "factory.blueprints") {
        setOpen(true);
        setLibrary(true);
        setCurrent("");
        change(event.detail === "factory.runs" ? "runs" : "blueprints");
      }
    }
    function receive(event: MessageEvent<unknown>) {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return;
      if (isStarted(event.data)) {
        pending.get(event.data.key)?.(event.data.id, event.data.error);
      } else if (isStatus(event.data)) {
        connected.current = true;
        setOffline(false);
        setStatus(event.data);
      } else if (isSnapshot(event.data)) {
        setRun(event.data);
      } else if (isSnapshotClosed(event.data)) {
        const { key } = event.data;
        setRun((active) => (active?.key === key ? null : active));
      } else if (isPanel(event.data)) {
        setPanel(event.data);
      } else if (isPanelClosed(event.data)) {
        const { key } = event.data;
        setPanel((active) => (active?.key === key ? null : active));
      } else if (isQuestions(event.data)) {
        setQuestions(event.data);
      } else if (isClosed(event.data)) {
        const { key } = event.data;
        setQuestions((active) => (active?.key === key ? null : active));
      } else if (isOffline(event.data)) {
        connected.current = false;
        setOffline(true);
        setStatus(null);
      }
    }
    window.addEventListener("plugin.command", command);
    window.addEventListener("message", receive);
    return () => {
      connected.current = false;
      for (const finish of pending.values())
        finish("", gt`Check Agent activity before sending again.`);
      window.removeEventListener("plugin.command", command);
      window.removeEventListener("message", receive);
    };
  });
  const activeRun = open && !library && status ? run : null;
  const position = activeRun && viewing?.key === activeRun.key ? viewing.position : null;
  const visit = activeRun?.trail.find((row) => row.position === position);
  const select = (position: number) => {
    if (!activeRun) return;
    setViewing({ key: activeRun.key, position });
    if (window.innerWidth < 640) setInspect(false);
  };
  const display =
    activeRun &&
    activeRun.trail.length > 0 &&
    !activeRun.covered &&
    position !== "conversation" &&
    (activeRun.status !== "waiting" || panel?.panel._tag === "Decision" || !!questions);
  const inspectAction = (action: string) => {
    if (!activeRun) return;
    frame.current?.contentWindow?.postMessage(
      { type: "factory.inspect", key: activeRun.key, version: activeRun.version, action },
      origin,
    );
  };
  const content = (
    <section
      ref={attach}
      hidden={!open}
      aria-label={gt`Factories`}
      className="min-h-0 min-w-0 flex-1 bg-background text-foreground"
    >
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b p-2 pl-(--workspace-titlebar-content-left)">
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
            <ArrowLeftIcon />
            <T>Back to chat</T>
          </Button>
          {!library && (
            <Button size="sm" variant="ghost" onClick={() => navigate("library")}>
              <FactoryIcon />
              <T>Factories</T>
            </Button>
          )}
          {!library && status && panel?.panel._tag === "Studio" && (
            <FactoryControls
              key={panel.key}
              input={panel}
              send={(message) => frame.current?.contentWindow?.postMessage(message, origin)}
            />
          )}
          {activeRun && activeRun.trail.length > 0 && !activeRun.covered && (
            <>
              {visit && (
                <Button size="sm" variant="ghost" onClick={() => setViewing(null)}>
                  <ArrowLeftIcon />
                  <T>Back to run</T>
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setViewing(
                    position === "conversation"
                      ? null
                      : { key: activeRun.key, position: "conversation" },
                  )
                }
              >
                {position === "conversation" ? <T>Overview</T> : <T>Conversation</T>}
              </Button>
              {display && activeRun.running && !questions && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={activeRun.disabled || activeRun.stopping}
                  onClick={() => inspectAction("stop")}
                >
                  <T>Stop run</T>
                </Button>
              )}
            </>
          )}
          {activeRun && !activeRun.covered && (
            <div className="ml-auto">
              <Button size="sm" variant="ghost" onClick={() => setInspect(!inspect)}>
                <PanelRightIcon />
                {inspect ? <T>Hide factory</T> : <T>Show factory</T>}
              </Button>
            </div>
          )}
        </div>
        {!status && (
          <div role="status" className="m-auto p-6 text-sm">
            {offline ? (
              <T>
                Factory disconnected. Reconnecting automatically. If the service stopped, restart
                the local app.
              </T>
            ) : (
              <T>Connecting to the local factory workspace…</T>
            )}
          </div>
        )}
        {library && status && (
          <Library status={status} navigate={navigate} view={view} change={change} />
        )}
        <div className={library || !status ? "hidden" : "relative flex min-h-0 flex-1"}>
          <div className="flex min-w-0 flex-1 flex-col">
            {display &&
              activeRun &&
              (visit ? (
                <StageConversation
                  key={activeRun.key + ":" + visit.position}
                  run={activeRun}
                  visit={visit}
                  frame={frame}
                  origin={origin}
                  select={select}
                  changes={() => inspectAction("changes")}
                  conversation={() => setViewing({ key: activeRun.key, position: "conversation" })}
                />
              ) : (
                <Overview run={activeRun} select={select} />
              ))}
            {display &&
              activeRun?.retry &&
              !inspect &&
              (!visit || visit === activeRun.trail.at(-1)) && (
                <div className="mx-auto w-full max-w-3xl p-3">
                  <Recovery run={activeRun} retry={() => inspectAction("retry")} />
                </div>
              )}
            <iframe
              // oxlint-disable-next-line react/iframe-missing-sandbox -- The separate loopback origin needs its own storage and authenticated same-origin requests.
              sandbox="allow-scripts allow-same-origin allow-downloads allow-modals allow-popups allow-forms"
              ref={frame}
              title={gt`Factory workspace`}
              src={origin}
              hidden={library || !status || !!display}
              className="min-h-0 w-full flex-1 border-0"
            />
            {open && !library && status && panel && panel.panel._tag !== "Studio" && (
              <Suspense fallback={null}>
                <FactoryControls
                  key={panel.key}
                  input={panel}
                  send={(message) => frame.current?.contentWindow?.postMessage(message, origin)}
                />
              </Suspense>
            )}
            {open && !library && status && !panel && questions && (
              <Suspense fallback={null}>
                <FactoryQuestions
                  key={questions.key}
                  input={questions}
                  send={(message) => frame.current?.contentWindow?.postMessage(message, origin)}
                />
              </Suspense>
            )}
          </div>
          {activeRun && inspect && !activeRun.covered && (
            <div className="flex min-h-0 max-sm:absolute max-sm:inset-0">
              <RunInspector
                key={activeRun.key}
                run={activeRun}
                selected={visit?.position ?? null}
                select={select}
                send={(message) => frame.current?.contentWindow?.postMessage(message, origin)}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
  return (
    <Host value={{ status, navigate, start, current: activeRun?.id ?? (open ? current : "") }}>
      <PluginSurface value={{ open, content }}>{children}</PluginSurface>
    </Host>
  );
}
