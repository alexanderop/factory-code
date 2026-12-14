import type { Entry } from "../../shared/contracts.ts";
import { expandReviews } from "../../shared/context.ts";

export type HistoryItem = {
  index: number;
  role: "user" | "assistant";
  kind: "message" | "summary" | "partial" | "command" | "edit" | "route";
  text: string;
};

export function responseItem(item: HistoryItem) {
  return {
    type: "message",
    role: item.role,
    content: [
      {
        type: item.role === "user" ? "input_text" : "output_text",
        text: item.text,
      },
    ],
  };
}

export function message(entry: Entry) {
  const role =
    entry.kind === "request" ||
    entry.kind === "steer" ||
    entry.kind === "answer"
      ? "User"
      : "Assistant";

  const label = [role, entry.agent?.provider, entry.stage, entry.kind]
    .filter(Boolean)
    .join(" · ");

  const text =
    entry.kind === "request" || entry.kind === "steer"
      ? expandReviews(entry.text)
      : entry.text;

  return label + " · " + text;
}

export function summaryText(text: string) {
  return "Previous conversation summary (reference only) · " + text;
}

export function historyItems(
  entries: readonly Entry[],
  latest: number,
  details = false,
) {
  const items: HistoryItem[] = [];
  const seen = new Set<string>();

  for (let index = entries.length - 1; index >= 0; index--) {
    if (index === latest) continue;
    const entry = entries[index];

    if (entry.newSession) break;

    if (entry.compactRequest) continue;

    if (entry.compaction) {
      items.push({
        index,
        role: "assistant",
        kind: "summary",
        text: summaryText(entry.text),
      });
      break;
    }

    const { tool } = entry;

    if (tool) {
      if (seen.has(tool.id)) continue;
      seen.add(tool.id);

      if (
        tool.status === "running" ||
        (tool.kind !== "command" && tool.kind !== "edit")
      )
        continue;

      // Summarize the saved outcome, never the provider packet, arbitrary tool results or file contents.
      const summary = !details
        ? { kind: tool.kind, status: tool.status, exit: tool.exit }
        : tool.kind === "command"
          ? {
              command: tool.input,
              status: tool.status,
              exit: tool.exit,
              tail: tool.output.slice(-2000).replace(/^[\uDC00-\uDFFF]/u, ""),
            }
          : { files: tool.files.slice(0, 8), status: tool.status };

      items.push({
        index,
        role: "assistant",
        kind: tool.kind,
        text: "Activity · " + JSON.stringify(summary),
      });
    } else if (entry.interrupted && !entry.intermediate && entry.text.trim()) {
      items.push({
        index,
        role: "assistant",
        kind: "partial",
        text:
          "Assistant · Incomplete reply (interrupted, unverified) · " +
          entry.text,
      });
    } else if (
      ["request", "result", "answer", "steer", "route", "gate"].includes(
        entry.kind,
      )
    ) {
      const role =
        entry.kind === "result" ||
        entry.kind === "route" ||
        entry.kind === "gate"
          ? "assistant"
          : "user";

      items.push({
        index,
        role,
        kind: entry.kind === "route" ? "route" : "message",
        text: message(entry),
      });
    }
  }

  return items
    .reverse()
    .map((item, i) => ({ ...item, text: "[" + (i + 1) + "] " + item.text }));
}

export function historyBudget(
  request: Entry,
  current: string,
  tokenCap = 16_000,
  window = 128_000,
) {
  const cap = Number.isSafeInteger(tokenCap)
    ? Math.min(64_000, Math.max(1024, tokenCap))
    : 16_000;

  const files = (request.attachments ?? []).reduce(
    (total, f) => total + (f.type.startsWith("image/") ? 8192 : 4096),
    0,
  );

  const reserve = Math.min(
    Math.ceil(window / 2),
    Math.max(16_000, Math.ceil(window / 4)),
  );

  return Math.max(
    0,
    Math.min(
      64_000,
      cap * 4,
      window - reserve - files - Buffer.byteLength(JSON.stringify(current)),
    ),
  );
}

// The same selection can travel as attributed text or structured Codex history.
// Include JSON escaping and role envelopes before packing messages.
export function cost(item: HistoryItem) {
  return Buffer.byteLength(JSON.stringify(responseItem(item))) + 4;
}

export function shorten(text: string, limit: number, marker: string) {
  const bytes = Buffer.from(text);

  if (bytes.length <= limit) return text;
  const room = limit - Buffer.byteLength(marker);

  if (room <= 0) return "";
  let head = Math.floor(room / 4);
  let tail = bytes.length - (room - head);

  while ((bytes[head] & 192) === 128) head--;

  while ((bytes[tail] & 192) === 128) tail++;

  return (
    bytes.toString("utf8", 0, head) + marker + bytes.toString("utf8", tail)
  );
}

export function selectHistory(items: readonly HistoryItem[], budget: number) {
  const costs = items.map(cost);
  const full = costs.reduce((sum, n) => sum + n, 0);

  if (full <= budget) return { selected: items, bytes: full, clipped: 0 };
  const picked = new Map<number, HistoryItem>();
  let left = budget;
  let clipped = 0;

  function take(i: number, allowance = left, excerpt = false) {
    if (i < 0 || picked.has(i)) return;
    const item = items[i];
    let size = costs[i];
    const space = Math.min(allowance, left);

    if (size <= space) {
      picked.set(i, item);
      left -= size;
    } else if (excerpt && space >= 420) {
      let length = space - 100;

      while (length >= 280) {
        const text = shorten(
          item.text,
          length,
          "\n[Excerpt · middle omitted]\n",
        );

        const short = { ...item, text };
        size = cost(short);

        if (size <= space) {
          picked.set(i, short);
          clipped++;
          left -= size;
          break;
        }

        length = Math.floor(length * 0.75);
      }
    }
  }

  const dialogue = (item: HistoryItem) =>
    item.kind === "message" || item.kind === "partial";

  const user = (item: HistoryItem) => item.role === "user";

  const anchors = new Set([
    items.findIndex((item) => item.kind === "summary"),
    items.findIndex(user),
    items.findLastIndex(user),
    items.findLastIndex((item) => dialogue(item) && item.role === "assistant"),
  ]);

  anchors.delete(-1);

  // Protect recent outcomes even if the last answer alone fills the window.
  const evidence = ["command", "edit", "route"]
    .values()
    .map((kind) => items.findLastIndex((item) => item.kind === kind))
    .filter((i) => i >= 0)
    .toArray();

  const reserve = Math.min(
    Math.floor(budget / 4),
    evidence.reduce((sum, i) => sum + Math.min(costs[i], 2400), 0),
  );

  let remaining = anchors.size;

  for (const index of Array.from(anchors).sort((a, b) => costs[a] - costs[b])) {
    take(index, Math.floor((left - reserve) / remaining), true);
    remaining--;
  }

  for (const index of evidence) take(index, Math.floor(budget / 5), true);

  for (let i = items.length - 1; i >= 0; i--) if (dialogue(items[i])) take(i);

  for (let i = items.length - 1; i >= 0; i--) take(i);

  const selected = Array.from(picked.values()).sort(
    (a, b) => a.index - b.index,
  );

  return { selected, bytes: budget - left, clipped };
}
