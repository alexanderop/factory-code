import { localLinks } from "../../../shared/terminal.ts";
import type { FileLocation } from "../viewer/state.ts";

export interface FileTarget {
  path: string;
  location: FileLocation | null;
}

type Candidate = { index: number; text: string } & (
  FileTarget | { url: string }
);

// Match a whole diagnostic suffix so a column is never mistaken for a line.
const position =
  /(?:[:#]L?([1-9]\d{0,6})(?:[:C]([1-9]\d{0,6})|-L?([1-9]\d{0,6}))?|\(([1-9]\d{0,6}),([1-9]\d{0,6})\))$/i;

const diagnostic = /^(?:: line |, line )([1-9]\d{0,6})\b/;
const boundary = /[\s"'’“”«»<>\x60({[=]/u;
const quote = /["'\x60]/;

function resolve(
  token: string,
  root: string,
  quoted: boolean,
  after: string,
): FileTarget | undefined {
  const suffix = quoted
    ? /^:\d{1,7}(?::\d{1,7})?\b/.exec(after)?.[0]
    : undefined;

  const match = position.exec(token + (suffix ?? ""));
  const line = Number(match?.[1] ?? match?.[4] ?? diagnostic.exec(after)?.[1]);

  const location = line
    ? {
        from: line,
        to: Math.max(line, Number(match?.[3] ?? line)),
        column: Number(match?.[2] ?? match?.[5] ?? 0),
      }
    : null;

  let path = token.slice(0, match?.index);

  if (/^file:\/\//i.test(path)) {
    if (!/^file:\/\/(?:localhost)?\//i.test(path)) return;

    try {
      path = decodeURIComponent(path.replace(/^file:\/\/(?:localhost)?/i, ""));
    } catch {
      return;
    }
  }

  path = path.replaceAll("\\", "/");

  if (/^\/[a-z]:\//i.test(path)) path = path.slice(1);

  if (path.startsWith("/") || /^[a-z]:\//i.test(path)) {
    if (!path.startsWith(root + "/")) return;
    path = path.slice(root.length + 1);
    quoted = true;
  }

  if (
    !path ||
    path.startsWith("~") ||
    path.endsWith("/") ||
    /[?#:\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(path)
  )
    return;
  const segments = path.split("/");

  if (segments.some((s) => !s || s === ".." || s === ".git")) return;
  const name = segments.at(-1)!;

  if (name === "." || (!location && !/\.[\p{L}\d_-]+$/u.test(name))) return;

  if (!location && !quoted && segments.length === 1) return;

  if (
    !quoted &&
    segments.length === 1 &&
    (!name.includes(".") || /^[\d.]+$/.test(name))
  )
    return;

  return { path: segments.filter((s) => s !== ".").join("/"), location };
}

export function terminalLinks(
  line: string,
  cwd: string,
  directory?: string,
): Candidate[] {
  const links: Candidate[] = localLinks(line);

  if (!cwd) return links;
  const root = cwd.replaceAll("\\", "/").replace(/\/$/, "");
  const prefix = cwd.replace(/[\\/]$/, "");

  for (let i = 0; i < line.length && links.length < 128;) {
    const c = line[i];
    const quoted = quote.test(c);

    if (!quoted && boundary.test(c)) {
      i++;
      continue;
    }

    const start = quoted ? i + 1 : i;
    const close = quoted ? line.indexOf(c, start) : -1;

    if (quoted && close < 0) {
      i++;
      continue;
    }

    let end = close;

    if (!quoted) {
      // Keep spaces in the checkout prefix together, including on a sibling
      // whose name starts the same way. resolve checks the folder boundary.
      const matchesPrefix =
        line.startsWith(prefix, start) || line.startsWith(root, start);

      end = matchesPrefix ? start + prefix.length : start;

      while (end < line.length && !/[\s"“”«»<>\x60]/.test(line[end])) end++;
    }

    const raw = line.slice(start, end);

    let text = quoted ? raw : raw.replace(/[.,;:!?'’\]。…}*]+$/u, "");

    if (!quoted && text.endsWith(")") && !position.test(text))
      text = text.slice(0, -1);

    const after = line.slice(quoted ? end + 1 : start + text.length, end + 32);
    const absolute = /^(?:file:\/\/|\/|[a-z]:[\\/])/i.test(text);

    const contextual =
      directory &&
      !absolute &&
      directory !== cwd &&
      /^(?:\.\.?\/|[^:]+\.\w+)/.test(text);

    let file = resolve(text, root, quoted, after);

    if (directory && (absolute || contextual)) {
      const full = absolute ? text : directory + "/" + text;
      const resolved = resolve(full, root, true, after);

      if (resolved) file = resolved;
      else if (full.startsWith("/") && !full.startsWith(root + "/")) {
        const target = resolve(full, "", true, after);

        if (target) file = { ...target, path: "/" + target.path };
      }
    }

    if (
      file &&
      !links.some(
        (l) => l.index < start + text.length && l.index + l.text.length > start,
      )
    ) {
      links.push({ index: start, text, ...file });
    }

    i = quoted ? end + 1 : Math.max(i + 1, end);
  }

  return links.sort((a, b) => a.index - b.index);
}
