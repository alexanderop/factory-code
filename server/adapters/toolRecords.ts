import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Run } from "../../shared/contracts.ts";
import type { Agent } from "../ports.ts";
import { checkpointDir, repository, snapshot } from "./checkpoints.ts";
import { toolPackets } from "./agents/activity.ts";

type Progress = Parameters<Agent>[4];

function location(home: string, id: string, tool: string) {
  if (!/^[a-f0-9-]{36}$/.test(tool)) throw Error("Invalid tool record.");

  return join(checkpointDir(home, id), "tools", tool + ".json");
}

export function readTool(home: string, run: Run, id: string) {
  const index = run.entries.findIndex(
    (e) => e.tool?.id === id && e.tool.inspection,
  );

  if (run.remote || run.cloud || index < 0)
    throw Error("No saved tool record.");

  const request = run.entries
    .slice(0, index)
    .findLastIndex((e) => e.kind === "request");

  const owner =
    run.checkpoints?.find((point) => point.index === request)?.owner ?? run.id;

  return readFileSync(location(home, owner, id), "utf8");
}

export function recordTools(
  home: string,
  run: Run,
  progress: Progress,
): Progress {
  if (
    run.paired ||
    run.remote ||
    run.cloud ||
    process.env.FACTORY_CODE_TOOL_DETAILS === "0"
  )
    return progress;
  let previous = run.checkpoints?.at(-1)?.before;
  const packets = new Map<string, unknown[]>();
  const started = new Map<string, typeof previous>();

  return (line, card, proposal, pull, detail, issue) => {
    const tool = detail?.tool;

    if (!tool) return progress(line, card, proposal, pull, detail, issue);
    const packet = toolPackets.get(tool);
    const events = packets.get(tool.id) ?? [];

    if (packet) {
      events.push(packet);
      packets.set(tool.id, events);
    }

    const edit = tool.kind === "edit" && !run.folder;
    let inspection = false;

    try {
      if (tool.status === "running") {
        if (edit && !started.has(tool.id))
          started.set(tool.id, snapshot(home, run));
      } else if (edit || events.length) {
        const before = started.get(tool.id) ?? previous;
        let after: typeof previous;
        let patch = "";

        try {
          if (edit) after = snapshot(home, run);

          if (after) {
            previous = after;

            if (before)
              patch = repository(home, run).call(
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--no-color",
                before.tree,
                after.tree,
                "--",
                ...tool.files,
              );
          }
        } catch {
          patch = "Git snapshot unavailable for this edit.";
        }

        mkdirSync(join(checkpointDir(home, run.id), "tools"), {
          recursive: true,
          mode: 0o700,
        });
        writeFileSync(
          location(home, run.id, tool.id),
          JSON.stringify(
            {
              events,
              ...(edit
                ? { before: before?.tree, after: after?.tree, patch }
                : undefined),
            },
            null,
            2,
          ),
          { flag: "wx", mode: 0o600 },
        );
        inspection = true;
      }
    } catch {
      /* Losing an inspection record must never stop the provider. */
    }

    if (tool.status !== "running") {
      packets.delete(tool.id);
      started.delete(tool.id);
    }

    progress(
      line,
      card,
      proposal,
      pull,
      inspection ? { ...detail, tool: { ...tool, inspection: true } } : detail,
    );
  };
}
