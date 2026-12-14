import { Schema as S } from "effect";

import { Skills, SkillTarget } from "./skills.ts";

export const ContextRequest = S.Struct({
  project: S.String,
  thread: S.String,
  source: S.Literals(["files", "pulls", "read", "skills"]),
  path: S.String,
  target: S.optionalKey(SkillTarget),
});

export type ContextRequest = typeof ContextRequest.Type;

export const Pull = S.Struct({
  number: S.Int,
  title: S.String,
  state: S.String,
  repo: S.String,
});

export type Pull = typeof Pull.Type;

export const ContextResult = S.Struct({
  skills: S.optionalKey(Skills),
  paths: S.Array(S.String),
  pulls: S.Array(Pull),
  text: S.String,
});

export type ContextResult = typeof ContextResult.Type;

export const ThreadAccess = S.optionalKey(S.Array(S.String));

export const Transcript = S.Struct({
  id: S.String,
  title: S.String,
  text: S.String,
});

export type Transcript = typeof Transcript.Type;

export const Reference = S.Struct({
  kind: S.Literals(["thread", "model", "file", "project", "pull", "review"]),
  value: S.String,
});

export type Reference = typeof Reference.Type;

export function referenceText({ kind, value }: Reference) {
  if (kind === "pull") return value;

  return (
    "@" +
    kind +
    "(" +
    (kind === "review" || kind === "project" || kind === "file"
      ? JSON.stringify(value)
      : value) +
    ")"
  );
}

// Keep the wire text useful in plain editors, clipboard copies, queues and prompts.
// A pasted code sample must never grant access to another conversation.
const pattern =
  /(?:^|[\s([{])(?:@(thread|model)\(([\w.:/-]+)\)|@(file|project|review)\(("(?:[^"\\\n]|\\.)*")\)|(https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*))/g;

export const literalLine = /^(?: {4}|\t| {0,3}>)/;
const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/;

const quotedKind = S.decodeUnknownSync(
  S.Literals(["review", "project", "file"]),
);

const quoted = S.decodeSync(S.fromJsonString(S.String));

export function references(text: string) {
  const found: { ref: Reference; from: number; to: number }[] = [];

  if (!text.includes("@") && !text.includes("github.com/")) return found;
  let start = 0;
  let block = "";

  for (const line of text.split("\n")) {
    const parts = fence.exec(line);

    if (parts || block) {
      if (parts && !block) block = parts[1];
      else if (parts && parts[1].startsWith(block) && !parts[2].trim())
        block = "";
    } else if (!literalLine.test(line)) {
      const masked = line.replace(/`+[^`\n]*`+/g, (span) =>
        " ".repeat(span.length),
      );

      for (const match of line.matchAll(pattern)) {
        const to = start + match.index + match[0].length;
        const from = start + match.index + match[0].search(/[@h]/);

        if (masked[from - start] !== line[from - start]) continue;
        let ref: Reference;

        if (match[5]) ref = { kind: "pull", value: match[5] };
        else if (match[4]) {
          try {
            ref = {
              kind: quotedKind(match[3]),
              value: quoted(match[4]),
            };
          } catch {
            continue;
          }
        } else
          ref = {
            kind: match[1] === "thread" ? "thread" : "model",
            value: match[2],
          };
        found.push({ ref, from, to });
      }
    }

    start += line.length + 1;
  }

  return found;
}

export function threadIds(text: string) {
  return Array.from(
    new Set(
      references(text).flatMap(({ ref }) =>
        ref.kind === "thread" ? [ref.value] : [],
      ),
    ),
  );
}

export function accessFields(text: string) {
  const threadAccess = threadIds(text);

  return threadAccess.length ? { threadAccess } : {};
}

export function chipLabel(ref: Reference, title?: string) {
  if (ref.kind === "review") {
    const [location, ...rest] = ref.value.split("\n");

    const element = location.startsWith("Review Browser ")
      ? rest[0]?.slice(2, 102)
      : "";

    return [location, element, rest.at(-1)].filter(Boolean).join(" · ");
  }

  if (ref.kind === "pull") return "#" + ref.value.split("/").at(-1);

  if (ref.kind === "thread")
    return "@" + (title ?? "Thread " + ref.value.slice(0, 8));

  return "@" + (ref.kind === "model" ? ref.value : ref.value.split("/").at(-1));
}

export function promptSummary(text: string) {
  return replaceRefs(text, (ref) => chipLabel(ref));
}

export function expandReviews(text: string) {
  return replaceRefs(text, (ref, raw) =>
    ref.kind === "review" ? ref.value : raw,
  );
}

function replaceRefs(
  text: string,
  format: (ref: Reference, raw: string) => string,
) {
  const parts: string[] = [];
  let start = 0;

  for (const { ref, from, to } of references(text)) {
    parts.push(text.slice(start, from), format(ref, text.slice(from, to)));
    start = to;
  }

  return parts.join("") + text.slice(start);
}
