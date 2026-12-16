import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  FactoryIcon,
  FlaskConicalIcon,
  GitForkIcon,
  Settings2Icon,
} from "lucide-react";
import { createContext, use, useRef, useState, type ReactNode } from "react";
import { Button } from "../components/ui/button";
import { useProjects } from "../state/entities";
import { usePrimaryEnvironmentId } from "../state/environments";

const Status = Schema.Struct({
  type: Schema.Literal("factory.status"),
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      label: Schema.String,
      status: Schema.String,
      task: Schema.Boolean,
    }),
  ),
  projects: Schema.Array(Schema.Struct({ path: Schema.String, name: Schema.String })),
});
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
  | "pstack"
  | "thread"
  | "task";
type Navigate = (
  page: Destination,
  options?: { path?: string; prompt?: string; id?: string },
) => void;
const Host = createContext<{ status: Status | null; navigate: Navigate } | null>(null);

export function FactoryEntry() {
  const host = use(Host);
  if (!host) return null;
  const count = host.status?.items.length ?? 0;
  return (
    <div className="flex items-center justify-between gap-1 px-1 pb-1">
      <Button variant="ghost" size="sm" onClick={() => host.navigate("library")}>
        <FactoryIcon />
        <T>Factories</T>
      </Button>
      {count > 0 && (
        <Button variant="outline" size="xs" onClick={() => host.navigate("library")}>
          <span aria-live="polite">
            <T>Agent activity</T> · {count}
          </span>
        </Button>
      )}
    </div>
  );
}

export function FactoryDraft({ path, readPrompt }: { path: string; readPrompt: () => string }) {
  const host = use(Host);
  const gt = useGT();
  if (!host) return null;
  const name = host.status?.projects.find((project) => project.path === path)?.name;
  return (
    <div className="flex items-center gap-2 px-2 pt-1">
      <Button
        variant="ghost"
        size="xs"
        disabled={!host.status}
        title={gt`Copy the prompt text to a new local factory draft for review`}
        onClick={() => host.navigate("draft", { path, prompt: readPrompt() })}
      >
        <FactoryIcon />
        <T>Open factory draft</T>
      </Button>
      {name && <span className="truncate text-xs text-muted-foreground">{name}</span>}
    </div>
  );
}

function Library({ status, navigate }: { status: Status; navigate: Navigate }) {
  const primary = usePrimaryEnvironmentId();
  const projects = useProjects().filter(
    (project) => project.environmentId === primary && !project.archivedAt && !project.isScratch,
  );
  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
      <div className="mx-auto flex max-w-3xl flex-col gap-7 px-6 py-10">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            <T>Factories</T>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            <T>Choose a project to review its workflow, use built-in PStack or design a factory.</T>
          </p>
        </div>
        {status.items.length > 0 && (
          <section>
            <h2 className="mb-2 text-sm font-medium">
              <T>Agent activity</T>
            </h2>
            {status.items.map((item) => (
              <div className="flex items-center justify-between gap-2 border-b py-2" key={item.id}>
                <span className="truncate text-sm">{item.label}</span>
                <span className="ml-auto text-xs text-muted-foreground">{item.status}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate(item.task ? "task" : "thread", { id: item.id })}
                >
                  <T>Inspect</T>
                </Button>
              </div>
            ))}
          </section>
        )}
        <section>
          <h2 className="mb-2 text-sm font-medium">
            <T>Local projects</T>
          </h2>
          {projects.map((project) => {
            const path = project.repositoryIdentity?.rootPath ?? project.workspaceRoot;
            const name = status.projects.find((p) => p.path === path)?.name;
            return (
              <div key={project.id} className="flex flex-wrap items-center gap-3 border-b py-3">
                <div className="min-w-40 flex-1">
                  <div className="truncate font-medium">{project.title}</div>
                  <div className="truncate text-xs text-muted-foreground">{path}</div>
                </div>
                {name && (
                  <span className="max-w-40 truncate text-xs text-muted-foreground">{name}</span>
                )}
                {name !== "PStack" && (
                  <Button variant="ghost" size="sm" onClick={() => navigate("pstack", { path })}>
                    <GitForkIcon />
                    {/* oxlint-disable-next-line t3code/no-untranslated-copy -- built-in factory name */}
                    {"PStack"}
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => navigate("draft", { path })}>
                  <T>Open factory draft</T>
                </Button>
              </div>
            );
          })}
          {!projects.length && (
            <p className="text-sm text-muted-foreground">
              <T>Open a local Git project or explore the example workspace.</T>
            </p>
          )}
        </section>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => navigate("resume")}>
            <FactoryIcon />
            <T>Factory workspace</T>
          </Button>
          <Button size="sm" variant="outline" onClick={() => navigate("global")}>
            <GitForkIcon />
            <T>Global Studio</T>
          </Button>
          <Button size="sm" variant="outline" onClick={() => navigate("defaults")}>
            <Settings2Icon />
            <T>Global defaults</T>
          </Button>
        </div>
      </div>
    </div>
  );
}

function LocalWorkspace({ children, origin }: { children: ReactNode; origin: string }) {
  const gt = useGT();
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [library, setLibrary] = useState(true);
  const [status, setStatus] = useState<Status | null>(null);
  const navigate: Navigate = (page, options = {}) => {
    dialog.current?.showModal();
    setLibrary(page === "library");
    if (page === "library" || page === "resume" || !status) return;
    frame.current?.contentWindow?.postMessage(
      {
        type: "factory.navigate",
        page,
        path: "",
        prompt: "",
        id: "",
        ...options,
      },
      origin,
    );
    frame.current?.focus();
  };
  const [attach] = useState(() => (node: HTMLDialogElement | null) => {
    if (!node) return;
    dialog.current = node;
    function receive(event: MessageEvent<unknown>) {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return;
      if (isStatus(event.data)) setStatus(event.data);
      if (isOffline(event.data)) setStatus(null);
    }
    window.addEventListener("message", receive);
    return () => {
      dialog.current = null;
      window.removeEventListener("message", receive);
    };
  });
  return (
    <Host value={{ status, navigate }}>
      {children}
      <dialog
        ref={attach}
        aria-label={gt`Factories`}
        className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-background p-0 text-foreground"
      >
        <div className="flex h-full flex-col">
          <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b p-2 pl-(--workspace-titlebar-content-left)">
            <Button size="sm" variant="ghost" onClick={() => dialog.current?.close()}>
              <ArrowLeftIcon />
              <T>Back to chat</T>
            </Button>
            {!library && (
              <>
                <Button size="sm" variant="ghost" onClick={() => navigate("library")}>
                  <FactoryIcon />
                  <T>Factories</T>
                </Button>
                <Button size="sm" variant="ghost" onClick={() => navigate("studio")}>
                  <GitForkIcon />
                  <T>Factory Studio</T>
                </Button>
                <Button size="sm" variant="ghost" onClick={() => navigate("evaluations")}>
                  <FlaskConicalIcon />
                  <T>Evaluations</T>
                </Button>
                <Button size="sm" variant="ghost" onClick={() => navigate("defaults")}>
                  <Settings2Icon />
                  <T>Global defaults</T>
                </Button>
              </>
            )}
          </div>
          {!status && (
            <div role="status" className="m-auto p-6 text-sm">
              <T>Connecting to the local factory workspace…</T>
            </div>
          )}
          {library && status && <Library status={status} navigate={navigate} />}
          <iframe
            // oxlint-disable-next-line react/iframe-missing-sandbox -- The separate loopback origin needs its own storage and authenticated same-origin requests.
            sandbox="allow-scripts allow-same-origin allow-downloads allow-modals allow-popups allow-forms"
            ref={frame}
            title={gt`Factory workspace`}
            src={origin}
            hidden={library || !status}
            className="min-h-0 w-full flex-1 border-0"
          />
        </div>
      </dialog>
    </Host>
  );
}

export function FactoryWorkspace({ children }: { children: ReactNode }) {
  const origin = import.meta.env.VITE_FACTORY_ORIGIN;
  return origin &&
    origin !== window.location.origin &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) &&
    window.location.origin === import.meta.env.VITE_FACTORY_PARENT ? (
    <LocalWorkspace origin={origin}>{children}</LocalWorkspace>
  ) : (
    children
  );
}
