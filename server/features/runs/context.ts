import type { Run } from "../../../shared/contracts.ts";
import { threadIds, type Transcript } from "../../../shared/context.ts";

export function referencedRuns(
  runs: readonly Run[],
  current: string,
  text: string,
  access: readonly string[] = [],
) {
  if (!access.length) return [];
  const allowed = new Set(threadIds(text));

  const parent =
    runs.find((r) => r.id === current)?.sideChat?.parent ?? current;

  if (access.length > 10 || access.length !== new Set(access).size)
    throw Error("Reference up to 10 different threads per request.");

  return access.map((id) => {
    const row = runs.find((r) => r.id === id);

    if (
      !allowed.has(id) ||
      id === current ||
      !row ||
      row.cloud ||
      row.remote ||
      (row.sideChat && row.sideChat.parent !== parent)
    )
      throw Error("Remove the unavailable thread reference before sending.");

    return row;
  });
}

export function transcripts(runs: readonly Run[], run: Run): Transcript[] {
  const request = run.entries.findLast((e) => e.kind === "request");

  if (!request?.threadAccess?.length) return [];

  return referencedRuns(runs, run.id, request.text, request.threadAccess).map(
    ({ id, title, entries, sideChat }) => {
      const rowStart = sideChat?.start;
      const parts: string[] = [];
      let left = 512 * 1024;

      for (let i = entries.length - 1; i >= (rowStart ?? 0) && left > 0; i--) {
        const entry = entries[i];

        if (!["request", "result", "steer", "answer"].includes(entry.kind))
          continue;
        const text = entry.kind + "\n" + entry.text;
        parts.push(text.slice(-left));
        left -= text.length;
      }

      return {
        id,
        title,
        text: parts
          .reverse()
          .join("\n\n")
          .slice(-512 * 1024),
      };
    },
  );
}
