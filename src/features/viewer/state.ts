import { Schema as S } from "effect";
import { isMarkdown } from "../markdown/links.ts";

export const besideFiles = (m: {
  fileSplit: boolean;
  compact: boolean;
  section: string;
  preview: { open: boolean };
}) => m.fileSplit && m.section === "Files" && !m.compact && !m.preview.open;

export const FileLocation = S.Struct({ from: S.Int, to: S.Int, column: S.Int });

export type FileLocation = typeof FileLocation.Type;

export const fileScope = (id: string, path: string) =>
  "workspace-" + id + "-" + encodeURIComponent(path);

export const defaultPreview = (id: string, path: string) =>
  /\.html?$/i.test(path) ? fileScope(id, path) : "";

export const Viewer = S.Struct({
  scope: S.String,
  source: S.Boolean,
  wrap: S.Boolean,
  query: S.String,
  index: S.Int,
  filter: S.String,
  sort: S.Int,
  descending: S.Boolean,
  page: S.Int,
});

export type Viewer = typeof Viewer.Type;

export const initialViewer = (scope = ""): Viewer => ({
  scope,
  query: "",
  index: 0,
  source: false,
  wrap: false,
  filter: "",
  sort: -1,
  descending: false,
  page: 0,
});

export function format(path: string) {
  if (isMarkdown(path)) return "Markdown";

  if (/\.html?$/i.test(path)) return "HTML";

  if (/\.csv$/i.test(path)) return "CSV";

  if (/\.tsv$/i.test(path)) return "TSV";

  if (/\.json$/i.test(path)) return "JSON";

  return language(path) ? "Code" : "Text";
}

const extensions = new Map([
  ["js", "javascript"],
  ["jsx", "javascript"],
  ["cjs", "javascript"],
  ["mjs", "javascript"],
  ["ts", "typescript"],
  ["tsx", "typescript"],
  ["mts", "typescript"],
  ["cts", "typescript"],
  ["sh", "bash"],
  ["bash", "bash"],
  ["zsh", "bash"],
  ["py", "python"],
  ["pyi", "python"],
  ["xml", "xml"],
  ["svg", "xml"],
  ["vue", "vue"],
  ["html", "html"],
  ["htm", "html"],
  ["css", "css"],
  ["go", "go"],
  ["rs", "rust"],
  ["diff", "diff"],
  ["patch", "diff"],
  ["sql", "sql"],
  ["yaml", "yaml"],
  ["yml", "yaml"],
  ["json", "json"],
  ["jsonl", "json"],
  ["jsonc", "json"],
  ["ndjson", "json"],
]);

export function language(path: string) {
  if (isMarkdown(path)) return "markdown";

  return extensions.get(path.split(".").at(-1)?.toLowerCase() ?? "") ?? "";
}

// Keep the original lexemes, including integers outside JS's safe range,
// duplicate keys, escapes and exponential notation.
export function prettyJson(source: string) {
  try {
    JSON.parse(source);
  } catch {
    return null;
  }

  let indent = 0;
  let compact = false;
  let result = "";
  const line = () => "\n" + "  ".repeat(indent);

  for (const [part] of source.matchAll(
    /"(?:\\.|[^"\\])*"|[^\s,:[\]{}"]+|[{}[\],:]/g,
  )) {
    if (part === "{" || part === "[") {
      if (indent >= 60) return source;
      result += (compact ? line() : "") + part;
      compact = true;
      indent++;
    } else if (part === "}" || part === "]") {
      indent--;
      result += (compact ? "" : line()) + part;
      compact = false;
    } else {
      if (compact) result += line();

      if (part === ",") result += "," + line();
      else if (part === ":") result += ": ";
      else result += part;
      compact = false;
    }

    if (result.length > 524288) return source;
  }

  return result;
}
