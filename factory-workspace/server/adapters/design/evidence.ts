import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import postcss from "postcss";
import type { Designer, Research, System } from "../../../shared/design.ts";

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

// The model can cite files, never supply arbitrary paths to the reader.
async function sourceText(root: string, path: string) {
  if (
    !/\.(?:[cm]?[jt]sx?|css|less|scss|sass|astro|vue|svelte|html?|json|mdx|swift|dart|kt|rs|xml|styl|ex|heex|erb|twig|php|py|rb)$/i.test(
      path,
    ) ||
    path
      .split(/[\\/]/)
      .some((s) => s.startsWith(".") || s === "node_modules") ||
    isAbsolute(path)
  )
    return;

  try {
    const file = resolve(root, path);

    if ((await realpath(file)) !== file || !file.startsWith(root + sep)) return;
    const info = await stat(file);

    if (!info.isFile() || info.size > 1024 * 1024) return;

    return await readFile(file, "utf8");
  } catch {
    return;
  }
}

export async function inspectEvidence(
  cwd: string,
  provider: Designer,
  research: Research,
): Promise<System> {
  const root = await realpath(cwd);
  const files = new Map<string, string>();

  const queue = new Set(
    [...research.tokens, ...research.components, ...research.patterns].map(
      (item) => item.source,
    ),
  );

  const declarations = new Map<
    string,
    { source: string; value: string; line: number }[]
  >();

  let total = 0;

  for (const path of queue) {
    if (files.size >= 120 || total > 12 * 1024 * 1024) break;
    const text = await sourceText(root, path);

    if (!text) continue;
    total += text.length;
    files.set(path, text);

    if (!path.endsWith(".css")) continue;

    try {
      const css = postcss.parse(text, { from: undefined });
      css.walkAtRules("import", (rule) => {
        const local = /^["'](\.[^"']+\.css)["']/.exec(rule.params)?.[1];

        if (local && queue.size < 200)
          queue.add(relative(root, resolve(root, dirname(path), local)));
      });
      css.walkDecls(/^--/, (d) => {
        const list = declarations.get(d.prop) ?? [];
        list.push({
          source: path,
          value: d.value,
          line: d.source?.start?.line ?? 1,
        });
        declarations.set(d.prop, list);
      });
    } catch {
      /* Non-standard CSS remains usable as cited evidence. */
    }
  }

  function expand(
    value: string,
    seen: string[] = [],
    budget = { remaining: 64 },
  ): string {
    if (seen.length >= 10 || value.length > 600 || --budget.remaining < 0)
      return value.slice(0, 600);

    return value
      .replace(/var\(\s*(--[\w-]+)\s*\)/g, (ref: string, name: string) => {
        const all = declarations.get(name);

        if (
          !all ||
          seen.includes(name) ||
          all.some((d) => d.value !== all[0].value)
        )
          return ref;

        return expand(all[0].value, [...seen, name], budget);
      })
      .slice(0, 600);
  }

  function cited(item: { source: string; line: number }) {
    const text = files.get(item.source);

    return !!text && item.line <= text.split("\n").length;
  }

  const tokens = research.tokens.flatMap((token) => {
    const candidates =
      declarations.get(token.name)?.filter((d) => d.source === token.source) ??
      [];

    const declaration =
      candidates.find((d) => d.line === token.line) ??
      candidates.find((d) => d.value === token.value) ??
      (candidates.length === 1 ? candidates[0] : undefined);

    const exact =
      declaration?.value && declaration.value.length <= 600
        ? declaration
        : undefined;

    if (!exact && !cited(token)) return [];
    const value = exact?.value ?? token.value;

    return [
      {
        ...token,
        value,
        line: exact?.line ?? token.line,
        verified: !!exact,
        resolved: expand(value).trim(),
      },
    ];
  });

  if (research.tokens.length && !tokens.length)
    throw Error(
      "None of the token sources could be checked. Try researching the project again.",
    );

  return {
    ...research,
    provider,
    created: Date.now(),
    tokens,
    components: research.components.filter(cited),
    patterns: research.patterns.filter(cited),
    files: Array.from(files, ([path, text]) => ({ path, hash: digest(text) })),
  };
}

export async function changedSources(cwd: string, kit: System) {
  const root = await realpath(cwd);
  const changed: string[] = [];

  for (const file of kit.files) {
    const text = await sourceText(root, file.path);

    if (!text || digest(text) !== file.hash) changed.push(file.path);
  }

  return changed;
}
