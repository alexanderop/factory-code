import { useWebHost } from "@factory-code/plugin-host/web";
import * as S from "effect/Schema";
import { T, useGT } from "gt-react";
import {
  ArrowDownIcon,
  ChevronRightIcon,
  FilePenIcon,
  SearchIcon,
  TerminalIcon,
  WrenchIcon,
} from "lucide-react";
import { Suspense, useRef, useState, type RefObject } from "react";
import { Rules, VisitRow, type Snapshot, type Visit } from "./RunInspector.tsx";

const Tool = S.Struct({
  kind: S.Literals(["command", "edit", "search", "tool"]),
  input: S.String,
  files: S.Array(S.String),
  status: S.String,
  exit: S.NullOr(S.Int),
  output: S.String,
  clipped: S.Boolean,
});
const EventRow = S.Struct({ index: S.Int, kind: S.String, text: S.String, tool: S.NullOr(Tool) });
const address = { key: S.String, position: S.Int };
const isDetail = S.is(
  S.Struct({ ...address, type: S.Literal("factory.detail"), events: S.Array(EventRow) }),
);
const isPreview = S.is(
  S.Struct({ ...address, type: S.Literal("factory.preview"), text: S.String }),
);
type Row = typeof EventRow.Type;

function ActivityRow({ event }: { event: Row }) {
  const { ConversationMessage } = useWebHost();
  const { tool, text, kind } = event;
  const [expanded, setExpanded] = useState(false);
  if (!tool) {
    if (kind === "progress" || kind === "result") return <ConversationMessage text={text} />;
    return (
      <p
        className={`whitespace-pre-wrap wrap-anywhere ${kind === "error" ? "text-destructive" : "text-muted-foreground"}`}
      >
        {text}
      </p>
    );
  }
  const Icon = { command: TerminalIcon, search: SearchIcon, edit: FilePenIcon, tool: WrenchIcon }[
    tool.kind
  ];
  return (
    <details
      className="group space-y-2"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 text-muted-foreground hover:text-foreground">
        <Icon className="size-4 shrink-0" />
        <span className="shrink-0">{text}</span>
        <span className="min-w-0 truncate font-mono text-xs">
          {tool.input || tool.files.join(", ")}
        </span>
        <span
          className={`ml-auto shrink-0 text-xs ${tool.status === "failed" ? "text-destructive" : ""}`}
        >
          {tool.status}
          {tool.exit !== null && " · " + tool.exit}
        </span>
        <ChevronRightIcon className="size-3 shrink-0 group-open:rotate-90" />
      </summary>
      {expanded && (
        <>
          {tool.input && (
            <pre className="text-xs whitespace-pre-wrap wrap-anywhere">{tool.input}</pre>
          )}
          {tool.files.map((file) => (
            <p className="font-mono text-xs wrap-anywhere" key={file}>
              {file}
            </p>
          ))}
          {tool.output && <ConversationMessage text={tool.output} format="terminal" />}
          {tool.clipped && (
            <p className="text-xs text-muted-foreground">
              <T>Output truncated</T>
            </p>
          )}
        </>
      )}
    </details>
  );
}

function Activity({
  events,
  preview,
  live,
}: {
  events: readonly Row[];
  preview: string;
  live: boolean;
}) {
  const { Button, ConversationMessage } = useWebHost();
  const viewport = useRef<HTMLDivElement>(null);
  const follow = useRef(live);
  const [away, setAway] = useState(false);
  const [observe] = useState(() => (node: HTMLElement | null) => {
    if (!node) return;
    const resize = new ResizeObserver(() => {
      const view = viewport.current;
      if (view && follow.current) view.scrollTop = view.scrollHeight;
    });
    resize.observe(node);
    if (viewport.current) resize.observe(viewport.current);
    return () => resize.disconnect();
  });
  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={viewport}
        className="h-full overflow-y-auto scrollbar-gutter-both"
        onScroll={(e) => {
          const view = e.currentTarget;
          follow.current = view.scrollHeight - view.scrollTop - view.clientHeight < 32;
          setAway(!follow.current);
        }}
      >
        <div ref={observe} className="mx-auto max-w-3xl space-y-4 p-5 pb-12 text-sm">
          {events.map((event) => (
            <ActivityRow key={event.index} event={event} />
          ))}
          {preview && <ConversationMessage text={preview} streaming />}
          {!events.length && !preview && (
            <p className="text-muted-foreground">
              {live ? <T>Waiting for worker activity…</T> : <T>No activity recorded</T>}
            </p>
          )}
        </div>
      </div>
      {away && live && (
        <div className="absolute inset-x-0 bottom-2 mx-auto w-fit rounded-md bg-background">
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              const view = viewport.current;
              if (view) view.scrollTop = view.scrollHeight;
              follow.current = true;
              setAway(false);
            }}
          >
            <ArrowDownIcon />
            <T>Jump to latest</T>
          </Button>
        </div>
      )}
    </div>
  );
}

export function Overview({ run, select }: { run: Snapshot; select: (position: number) => void }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
      <div className="mx-auto max-w-3xl space-y-6 p-5 text-sm">
        <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-muted px-4 py-2 whitespace-pre-wrap wrap-anywhere">
          {run.request}
        </p>
        <div>
          <h2 className="mb-2 flex items-center justify-between gap-2 px-2 font-medium">
            {run.name}
            <span className="text-xs text-muted-foreground">{run.status}</span>
          </h2>
          {run.trail.map((visit) => (
            <VisitRow key={visit.position} run={run} visit={visit} select={select} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function StageConversation({
  run,
  visit,
  frame,
  origin,
  select,
  changes,
  conversation,
}: {
  run: Snapshot;
  visit: Visit;
  frame: RefObject<HTMLIFrameElement | null>;
  origin: string;
  select: (position: number) => void;
  changes: () => void;
  conversation: () => void;
}) {
  const gt = useGT();
  const { Switcher, Button, LiveDuration } = useWebHost();
  const [tab, setTab] = useState<"activity" | "result" | "definition">("activity");
  const [events, setEvents] = useState<readonly Row[]>([]);
  const [preview, setPreview] = useState("");
  const [attach] = useState(() => (node: HTMLElement | null) => {
    const target = frame.current?.contentWindow;
    if (!node || !target) return;
    const receive = (event: MessageEvent<unknown>) => {
      if (event.origin !== origin || event.source !== target) return;
      const data = event.data;
      if (isPreview(data) && data.key === run.key && data.position === visit.position)
        setPreview(data.text);
      else if (isDetail(data) && data.key === run.key && data.position === visit.position)
        setEvents(data.events);
    };
    window.addEventListener("message", receive);
    const watch = (position: number | null) =>
      target.postMessage({ type: "factory.watch", key: run.key, position }, origin);
    watch(visit.position);
    return () => {
      window.removeEventListener("message", receive);
      watch(null);
    };
  });
  const stage = run.stages.find((s) => s.id === visit.stage);
  const latest = run.trail.at(-1);
  const live = visit.state === "running";
  const results = events.filter(
    (e) =>
      e.kind === "result" || e.kind === "error" || e.kind === "answer" || e.tool?.kind === "edit",
  );
  return (
    <section
      aria-label={(stage?.name ?? visit.stage) + " · #" + visit.attempt}
      ref={attach}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="mx-auto w-full max-w-3xl space-y-2 border-b px-5 py-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <h2 className="font-medium">
            {stage?.name ?? visit.stage} · #{visit.attempt}
          </h2>
          <span className="text-muted-foreground">
            {visit.state}
            {(live || visit.duration) && " · "}
            {live ? <LiveDuration started={visit.started} /> : visit.duration}
          </span>
          {latest && latest !== visit && (
            <Button variant="ghost" size="xs" onClick={() => select(latest.position)}>
              <T>Latest stage</T> · {run.stage}
            </Button>
          )}
        </div>
        <p className="text-xs wrap-anywhere text-muted-foreground">
          {[stage?.worker, visit.provider, visit.model].filter(Boolean).join(" · ")}
          {visit.tokens !== null && (
            <>
              {" "}
              · {visit.tokens.toLocaleString()} <T>tokens</T>
            </>
          )}
        </p>
        <Switcher
          label={gt`Stage view`}
          items={[
            { label: gt`Activity`, active: tab === "activity", run: () => setTab("activity") },
            { label: gt`Result`, active: tab === "result", run: () => setTab("result") },
            {
              label: gt`Definition`,
              active: tab === "definition",
              run: () => setTab("definition"),
            },
          ]}
        />
      </div>
      <Suspense fallback={null}>
        {tab === "activity" ? (
          <Activity events={events} preview={live ? preview : ""} live={live} />
        ) : (
          <div key={tab} className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
            <div className="mx-auto max-w-3xl space-y-4 p-5 text-sm wrap-anywhere">
              {tab === "result" ? (
                <>
                  {results.map((event) => (
                    <ActivityRow key={event.index} event={event} />
                  ))}
                  {visit.artifacts.length > 0 && (
                    <div className="space-y-1">
                      <h3 className="font-medium">
                        <T>Artifacts</T>
                      </h3>
                      {visit.artifacts.map((name) => (
                        <p key={name}>{name}</p>
                      ))}
                      <Button size="xs" variant="outline" onClick={conversation}>
                        <T>Open in conversation</T>
                      </Button>
                    </div>
                  )}
                  {!results.length && !visit.artifacts.length && (
                    <p className="text-muted-foreground">
                      <T>No result yet</T>
                    </p>
                  )}
                  {visit.route && (
                    <p>
                      {visit.rule !== null && "#" + visit.rule + " · "}
                      {visit.route}
                    </p>
                  )}
                  <Button size="sm" variant="outline" disabled={run.disabled} onClick={changes}>
                    <T>All run changes</T> · {run.changes.length}
                  </Button>
                </>
              ) : (
                stage && (
                  <>
                    {[
                      [gt`Stage prompt`, stage.prompt],
                      [gt`Worker instructions`, stage.instructions],
                      [gt`Inputs`, stage.inputs],
                      [gt`Expected output`, stage.outputs],
                      [gt`Hooks`, stage.hooks.join("\n")],
                      [
                        gt`Approval`,
                        [stage.condition, stage.gate, stage.answers].filter(Boolean).join("\n"),
                      ],
                    ].map(
                      ([label, body]) =>
                        body && (
                          <div key={label}>
                            <h3 className="mb-1 font-medium">{label}</h3>
                            <p className="whitespace-pre-wrap text-muted-foreground">{body}</p>
                          </div>
                        ),
                    )}
                    {!!stage.routes.length && (
                      <div>
                        <h3 className="mb-1 font-medium">
                          <T>Routes</T>
                        </h3>
                        <Rules edges={stage.routes} />
                      </div>
                    )}
                  </>
                )
              )}
            </div>
          </div>
        )}
      </Suspense>
    </section>
  );
}
