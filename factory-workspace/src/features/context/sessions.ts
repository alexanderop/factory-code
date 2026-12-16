import {
  Action,
  providerName,
  type Run,
  type Entry,
} from "../../../shared/contracts.ts";
import {
  canRestartSession,
  canTransferSession,
  canClear,
  compactCommand,
} from "../../../shared/sessions.ts";
import { Msg, send, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Actions, Button, Property } from "../../components/controls.ts";
import { uploading } from "../attachments/update.ts";

const fmt = new Intl.NumberFormat("en-US");

type Summary = NonNullable<Entry["compaction"]>;

export function compacted(h: H, info: Summary, text: string) {
  const { before, after, provider, model, items, omitted, clipped } = info;

  return h.details
    .class("history-receipt")
    .children(
      h.summary(
        "Context compacted · " +
          fmt.format(before) +
          " → " +
          fmt.format(after) +
          " bytes",
      ),
      h.div(
        h.strong(providerName(provider) + (model ? " · " + model : "")),
        h.span(
          items -
            omitted +
            " of " +
            items +
            " items summarized" +
            (clipped ? " · " + clipped + " shortened" : ""),
        ),
        h.span(
          "History size includes message formatting. Model token counts can differ.",
        ),
        h.pre.class("branch-quote scroll").children(text),
      ),
    );
}

function lastInput(h: H, m: Model, run: Run, start: number) {
  const request = run.entries.findLastIndex(
    (e) => e.kind === "request" && !e.compactRequest,
  );

  if (request < start)
    return h.p("No agent request since the last session change.");

  const reading = run.usage?.findLast(
    (row) => row.request === request && row.worker !== "compact",
  );

  const live = m.streaming[run.id]?.context;
  const latest = live ?? reading?.context;

  if (!reading && !live)
    return h.p("The latest turn has no reported context usage.");

  const tokens =
    reading?.models.find(
      (row) => !!latest?.model && row.model === latest.model,
    ) ??
    (!latest?.model && reading?.models.length === 1
      ? reading.models[0]
      : undefined);

  const worker = run.factory.steps.find((s) => s.id === run.stage)?.worker;

  const provider =
    run.provider === "factory"
      ? (run.factory.workers.find((w) => w.id === worker)?.provider ??
        run.provider)
      : run.provider;

  const model = latest?.model || tokens?.model || reading?.selectedModel;
  const capacity = latest?.contextWindow ?? tokens?.contextWindow;
  const fraction = latest && capacity ? latest.input / capacity : undefined;

  return h.div(
    Property(
      h,
      live ? "Active agent" : "Last agent",
      providerName(live ? provider : (reading?.provider ?? provider)) +
        (model ? " · " + model : ""),
    ),
    !!capacity &&
      Property(h, "Context window", fmt.format(capacity) + " tokens"),
    latest
      ? Property(h, "Latest input", fmt.format(latest.input) + " tokens")
      : h.p(
          "The provider reported turn totals without a separate input size for the latest model call.",
        ),
    fraction !== undefined &&
      h.div
        .class("usage-line")
        .children(
          h.span(Math.round(fraction * 100) + "% of window"),
          h.div
            .class("usage-meter")
            .children(
              h.div.style({ width: Math.min(100, fraction * 100) + "%" }),
            ),
        ),
    latest &&
      h.p
        .class("muted")
        .children(
          "Includes cached input. The next request can use a different amount.",
        ),
  );
}

export function sessionPanel(h: H, m: Model, run: Run) {
  const start =
    run.entries.findLastIndex((e) => e.newSession || !!e.compaction) + 1;

  const boundary = run.entries[start - 1];

  const count = run.entries
    .slice(start)
    .filter((e) => e.kind === "request" && !e.compactRequest).length;

  const busy = m.busy || !m.online || uploading(m);
  const active = run.status === "running" || run.status === "waiting";
  const review = m.modal === "Compact context";
  const blocked = !canClear(run) || !!run.pendingMerge;
  const draft = !!(m.draft || m.attachments.length);

  const agent =
    m.provider === "factory"
      ? run.factory.workers.find((w) => w.role === "foreman")
      : m;

  return h.div(
    !review && lastInput(h, m, run, start),
    !review &&
      !run.cloud &&
      !run.design &&
      ["codex", "claude-code"].includes(m.provider) &&
      Property(
        h,
        "Direct follow-ups",
        (run.paired ?? m.data.models).nativeSessions
          ? "Reopen compatible provider sessions"
          : "Portable history except Codex goals",
      ),
    !review &&
      canTransferSession(run) &&
      h.details.children(
        h.summary("Hand off native session"),
        h.p(
          "Copy this provider’s full transcript, including tool data and potentially sensitive content, to a trusted destination. A new thread starts there with Factory default permissions at its project HEAD. Files and credentials stay here.",
        ),
        Actions(h).children(
          run.remote &&
            Button(h, {
              label: "Copy session to Local",
              disabled: busy || !m.data.models.nativeSessions,
              onClick: send(
                Action.cases.TransferSession.make({
                  id: run.id,
                  version: run.updated,
                  environment: "local",
                }),
              ),
            }),
          m.data.environments.map(
            (env) =>
              env.id !== run.remote?.environment &&
              env.projects[run.project] &&
              Button(h, {
                label: "Copy session to " + env.name,
                disabled: busy,
                onClick: send(
                  Action.cases.TransferSession.make({
                    id: run.id,
                    version: run.updated,
                    environment: env.id,
                  }),
                ),
              }),
          ),
        ),
        !m.data.environments.length &&
          h.small("Connect a runner for this project first."),
      ),
    run.nativeSession?.forkAt &&
      h.p(
        "The next compatible turn will fork the provider session at the retained reply.",
      ),
    run.nativeSession?.interrupted &&
      h.p(
        "The previous turn was interrupted. Send a follow-up to reopen its compatible session.",
      ),
    m.data.daily?.nativeCompact &&
      h.p(
        "Compatible saved Codex and Claude sessions compact in the provider. Other sessions use a portable summary. The transcript remains available.",
      ),
    Property(h, "Requests since last summary or reset", String(count)),
    !review &&
      canRestartSession(run) &&
      h.div(
        h.p(
          "Restart to reload skills and tools on your next request. The new session will use saved history. This does not start a turn.",
        ),
        Button(h, {
          label: "Restart agent session",
          disabled: busy,
          icon: "RotateCw",
          onClick: send(
            Action.cases.RestartSession.make({
              id: run.id,
              entries: run.entries.length,
            }),
          ),
        }),
      ),
    boundary?.compaction && compacted(h, boundary.compaction, boundary.text),
    review &&
      agent &&
      Property(
        h,
        "Summarize with",
        providerName(agent.provider) + " · " + (agent.model || "Default model"),
      ),
    review && run.remote && Property(h, "Runner", run.remote.name),
    h.p(
      "Compacting asks the selected provider to summarize the active history for future turns. This uses a model request and may incur charges. Long histories may be shortened before summarizing.",
    ),
    m.data.threadSettings.handoffDetails &&
      !run.remote &&
      h.p(
        "The summary may include commands, output excerpts and edited paths.",
      ),
    h.p(
      "Earlier messages and files stay in place. Use /clear to start fresh without a summary.",
    ),
    blocked &&
      h.p(
        "Resolve pending fork context or refresh an updated runner before changing sessions.",
      ),
    !review &&
      draft &&
      h.p("Stash your draft before inserting /clear or /compact."),
    review &&
      run.queue?.paused &&
      !!run.queue.items.length &&
      !active &&
      h.p("Compacting resumes your paused queue."),
    Actions(h).children(
      Button(h, { label: "Cancel", onClick: Msg.Close() }),
      !review &&
        Button(h, {
          label: "Insert /clear",
          disabled: busy || blocked || draft,
          onClick: Msg.PrepareSession({ command: "/clear" }),
        }),
      review
        ? Button(h, {
            label: active ? "Queue compaction" : "Compact now",
            variant: "primary",
            disabled:
              busy ||
              blocked ||
              !!m.attachments.length ||
              !compactCommand(m.draft),
            onClick: active
              ? Msg.Enqueue({ mode: "Queue" })
              : Msg.Submit({ background: false }),
          })
        : Button(h, {
            label: "Review compaction",
            variant: "primary",
            disabled: busy || blocked || draft || !count,
            onClick: Msg.PrepareSession({ command: "/compact" }),
          }),
    ),
  );
}
