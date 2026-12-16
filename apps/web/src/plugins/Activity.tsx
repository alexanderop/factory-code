import type { WebHost } from "@factory-code/plugin-host/web";
import { T } from "gt-react";
import { CircleDotIcon, WorkflowIcon } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { WorkflowRowStatus, WorkflowScopeToggle } from "../components/workflows/WorkflowControls";
import { useNowMinute } from "../hooks/useNowMinute";

export default function Activity({ items, onOpen }: ComponentProps<WebHost["Activity"]>) {
  const [scope, setScope] = useState(() =>
    items.some((item) => item.attention) ? "queue" : "all",
  );
  const nowMs = Date.parse(`${useNowMinute()}:00.000Z`);
  const rows = scope === "queue" ? items.filter((item) => item.attention) : items;
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">
          <T>Agent activity</T>
        </h2>
        <WorkflowScopeToggle queue={scope === "queue"} switchView={setScope} />
      </div>
      <div className="max-h-64 overflow-y-auto rounded-lg border py-1">
        {rows.map((item) => (
          <button
            key={item.id}
            type="button"
            className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none"
            onClick={() => onOpen(item.id)}
          >
            {item.attention ? (
              <CircleDotIcon className="size-3.5 shrink-0 text-warning-foreground" />
            ) : (
              <WorkflowIcon className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1 truncate">
              {item.label}
              <span className="block truncate text-xs text-muted-foreground">{item.project}</span>
            </span>
            <WorkflowRowStatus
              failed={item.status === "failed"}
              waiting={item.attention}
              label={item.status}
              updatedAt={new Date(item.updated).toISOString()}
              nowMs={nowMs}
            />
          </button>
        ))}
        {!rows.length && (
          <p role="status" className="p-3 text-sm text-muted-foreground">
            {scope === "queue" ? (
              <T>Nothing needs your attention.</T>
            ) : (
              <T>No factory runs yet. Choose a workflow in the composer to start one.</T>
            )}
          </p>
        )}
      </div>
    </section>
  );
}
