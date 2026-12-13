import { Approval } from "../../components/Approval.ts";
import { Button, Icon } from "../../components/controls.ts";
import { Patch, DiffStats } from "../../components/Patch.ts";
import { Msg, set, send, type Model } from "../../app/model.ts";
import type { diffFiles } from "./diff.ts";
import { Action, type Run, label } from "../../../shared/contracts.ts";
import { cloudCard } from "../cloud/view.ts";
import { preview } from "./preview.ts";
import { type H, stageIcon, follow } from "../../app/ui.ts";

const eventIcons = {
  error: "CircleAlert",
  answer: "UserRound",
  log: "Terminal",
  gate: "GitBranch",
  proposal: "GitBranch",
  html: "GitBranch",
  route: "GitBranch",
} as const;

const clock = (time: number) =>
  new Date(time).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });

export function Transcript(
  h: H,
  m: Model,
  r: Run,
  files: ReturnType<typeof diffFiles>,
) {
  const lastResult = r.entries.findLastIndex((e) => e.kind === "result");
  const lastGate = r.entries.findLastIndex((e) => e.kind === "gate");
  const latest = r.entries.findLastIndex((e) => e.kind !== "log");

  const events = r.entries.map((e, i) => {
    if (e.proposal) {
      const proposal = e.proposal;

      return h.article
        .key(String(i))
        .class("proposal")
        .children(
          h.div
            .class("line")
            .children(
              Icon(h, "Workflow"),
              h.strong(
                (proposal.scope === "global" ? "Global" : "Project") +
                  " factory proposal",
              ),
              h.small(proposal.revision === "new" ? "Create" : "Update"),
            ),
          h.p(proposal.summary),
          Button(h, {
            label: "Open proposal in Studio",
            onClick: Msg.OpenProposal({ proposal }),
            icon: "Pencil",
          }),
        );
    }

    if (e.card) return preview(h, m, r, i, e.card);

    if (e.kind === "route" && e.decision) {
      const choice = e.decision;

      return h.button
        .key(String(i))
        .class("decision-event")
        .attr("title", "View blueprint")
        .on("click", set("section", "Blueprint"))
        .children(
          Icon(h, "GitBranch", 15),
          h.strong(e.stage || "Start"),
          Icon(h, "ArrowRight", 13),
          h.strong(choice.to),
          h.span("Route " + (choice.index + 1) + " · " + choice.when),
        );
    }

    if (e.kind === "request")
      return h.div
        .key(String(i))
        .class("request")
        .children(h.div.class("bubble").children(e.text));
    const s = r.factory.steps.find((s) => s.id === e.stage);

    if (e.kind === "running" && (i !== latest || r.status !== "running"))
      return false;

    if (e.kind === "gate" && i === lastGate && r.status === "waiting")
      return false;

    if (e.kind === "result" || e.kind === "running") {
      const [summary, ...rest] = e.text.split("\n");

      return h.article
        .key(String(i))
        .class("report", e.stage)
        .children(
          h.div.class("content").children(
            h.div
              .class("report-title line")
              .children(
                Icon(h, stageIcon(e.stage), 14),
                h.strong(label(s?.worker ?? "Agent")),
                h.span.class("tag").children(s?.label ?? ""),
                h.time(clock(e.time)),
              ),
            e.kind === "running"
              ? h.p.class("line").children(Icon(h, "LoaderCircle"), "Working…")
              : h.div(
                  h.p(summary),
                  rest.length > 0 &&
                    h.pre.class("report-text").children(rest.join("\n").trim()),
                ),
            i === lastResult &&
              files.length > 0 &&
              h.button
                .class("patch-link")
                .attr("aria-label", "Open diff")
                .on("click", set("section", "Changes"))
                .children(
                  h.span.class("apart").children(
                    h.span.class("line").children(
                      h.strong(
                        files.length +
                          (files.length === 1
                            ? " changed file"
                            : " changed files"),
                      ),
                      DiffStats(
                        h,
                        files.reduce((n, f) => n + f.added, 0),
                        files.reduce((n, f) => n + f.removed, 0),
                      ),
                    ),
                    h.span
                      .class("line")
                      .children(Icon(h, "FileDiff", 14), "Open diff"),
                  ),
                  files
                    .slice(0, 3)
                    .map((file) =>
                      h.span
                        .class("file-line")
                        .children(
                          Icon(h, "FileCode2", 14),
                          h.span
                            .class("tw:mr-auto tw:truncate")
                            .children(file.file),
                          DiffStats(h, file.added, file.removed),
                        ),
                    ),
                ),
          ),
        );
    }

    return h.div
      .key(String(i))
      .class("event", e.kind === "error" && "error")
      .children(Icon(h, eventIcons[e.kind], 14), h.span(e.text));
  });

  return h.div
    .class("feed scroll")
    .onMount(follow({ entries: r.entries.length }))
    .key(r.id)
    .children(
      h.div.class("stream").children(
        r.design &&
          h.div
            .class("design-note line")
            .children(
              Icon(h, "Workflow", 14),
              r.design === "global"
                ? "Designing the global factory"
                : "Designing a project factory",
              h.small("Review before saving"),
            ),
        r.remote &&
          h.div.class("remote-line line").children(
            Icon(h, "Server"),
            h.strong(r.remote.name),
            " · " + r.remote.project,
            r.remote.notice && h.span(r.remote.notice),
            Button(h, {
              label: "Refresh status",
              onClick: send(Action.cases.RefreshRunner.make({ id: r.id })),
              icon: "RefreshCw",
              variant: "plain",
              disabled: m.busy || !m.online,
            }),
          ),
        events,
        r.cloud && cloudCard(h, m, r),
        !r.cloud &&
          r.status === "completed" &&
          h.div
            .class("endline line")
            .children(Icon(h, "CircleCheck", 15), "Run completed"),
        r.status === "waiting" &&
          Approval(h, {
            key: r.id + ":" + r.updated,
            props: {
              question: r.entries[lastGate]?.text ?? "Continue?",
              description:
                r.provider === "example"
                  ? "Run the three local tests in this worktree."
                  : (r.factory.steps.find((s) => s.id === r.stage)?.gate
                      ?.answers ?? ""),
              disabled: m.busy || !m.online,
            },
            onEmit: {
              Decided: ({ approve }) =>
                send(
                  Action.cases.Answer.make({
                    id: r.id,
                    approve,
                    note: m.note,
                    version: r.updated,
                  }),
                ),
            },
          }),
      ),
    );
}

export function Changes(h: H, r: Run, files: ReturnType<typeof diffFiles>) {
  return h.div.class("scroll diff").children(
    h.div.class("stream").children(
      h.div.class("line").children(Icon(h, "GitBranch"), h.code(r.branch)),
      !files.length && h.p("No recorded changes yet."),
      files.map((f) =>
        Patch(h, {
          key: r.id + ":" + f.file,
          props: {
            file: f.file,
            lines: f.body,
            added: f.added,
            removed: f.removed,
          },
        }),
      ),
    ),
  );
}
