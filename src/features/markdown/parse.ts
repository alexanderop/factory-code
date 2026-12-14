import { delimited } from "../viewer/delimited.ts";
import MarkdownIt, { type Token } from "markdown-it";
import footnote from "markdown-it-footnote";
import { math } from "./math.ts";

export interface Part {
  readonly token: Token;
  readonly children: Part[];
}

function parser(renderMath: boolean) {
  const md = new MarkdownIt({ html: false, linkify: true, maxNesting: 32 }).use(
    footnote,
  );

  if (renderMath) md.inline.ruler.before("escape", "math", math);

  return md;
}

const standard = parser(false);
const formulas = parser(true);

function tree(tokens: Token[], budget: { left: number }, depth = 0): Part[] {
  const root: Part[] = [];
  const stack = [root];

  for (const token of tokens) {
    if (--budget.left < 0 || depth + stack.length > 72) throw new RangeError();

    if (token.nesting === -1) {
      stack.pop();
      continue;
    }

    const children = token.children
      ? tree(token.children, budget, depth + stack.length)
      : [];

    stack[stack.length - 1].push({ token, children });

    if (token.nesting === 1) stack.push(children);
  }

  return root;
}

// The workspace re-renders on every keystroke. Keep a bounded set of recent parses.
const cache = new Map<string, { parts: Part[] | null; cost: number }>();
let total = 0;

export function parse(text: string, renderMath: boolean) {
  if (text.length > 262144) return null;
  const key = Number(renderMath) + text;
  const hit = cache.get(key);

  if (hit) {
    cache.delete(key);
    cache.set(key, hit);

    return hit.parts;
  }

  const budget = { left: 18000 };
  let parts: Part[] | null;

  try {
    parts = tree((renderMath ? formulas : standard).parse(text, {}), budget);
  } catch {
    parts = null;
  }

  const cost = key.length + (parts ? (18000 - budget.left) * 32 : 0);
  cache.set(key, { parts, cost });
  total += cost;

  while (total > 2000000 || cache.size > 256) {
    const first = cache.entries().next().value;

    if (!first) break;
    total -= first[1].cost;
    cache.delete(first[0]);
  }

  return parts;
}

function plain({ token, children }: Part): string {
  if (token.type.endsWith("_math")) return token.info;

  if (token.type.endsWith("break")) return " ";

  return children.length ? children.map(plain).join("") : token.content;
}

export function tableText(table: Part, separator: "," | "\t") {
  const rows = table.children
    .flatMap((group) => group.children)
    .map((row) => row.children.map(plain));

  return delimited(rows, separator);
}
