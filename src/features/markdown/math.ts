import type { StateInline } from "markdown-it";

const delimiters = [
  ["$$", "$$"],
  ["\\[", "\\]"],
  ["\\(", "\\)"],
  ["$", "$"],
] as const;

function escaped(text: string, index: number) {
  let n = 0;

  while (text[--index] === "\\") n++;

  return n % 2 !== 0;
}

export function math(state: StateInline, silent: boolean) {
  const { src, pos, posMax } = state;

  if (src[pos] !== "$" && src[pos] !== "\\") return false;
  const pair = delimiters.find(([open]) => src.startsWith(open, pos));

  if (!pair) return false;
  const [open, close] = pair;
  const start = pos + open.length;
  const display = open === "$$" || open === "\\[";

  if (open === "$" && (/\s/.test(src[start] ?? "") || src[pos - 1] === "$"))
    return false;

  // Bound the lookahead even for long sequences of unmatched delimiters.
  const limit = Math.min(posMax, start + (display ? 8192 : 1024));

  for (let i = start; i + close.length <= limit; i++) {
    if (src[i] === "`" || (!display && src[i] === "\n")) return false;

    if (!src.startsWith(close, i) || escaped(src, i)) continue;

    if (
      open === "$" &&
      (/\s/.test(src[i - 1]) || /[\d$]/.test(src[i + 1] ?? ""))
    )
      return false;
    const value = src.slice(start, i).trim();

    if (!value) return false;

    if (!silent) {
      const tok = state.push(display ? "display_math" : "inline_math", "", 0);
      tok.content = value;
      tok.markup = open;
      tok.info = src.slice(pos, i + close.length);
    }

    state.pos = i + close.length;

    return true;
  }

  return false;
}
