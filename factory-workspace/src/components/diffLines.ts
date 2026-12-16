export interface DiffLine {
  text: string;
  before: string;
  after: string;
}

export function numberLines(lines: readonly string[]) {
  let before = 0,
    after = 0,
    inside = false;

  return lines.map((text) => {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);

    if (hunk) {
      before = Number(hunk[1]);
      after = Number(hunk[2]);
      inside = true;
    }

    return {
      text,
      before: inside && /^[- ]/.test(text) ? String(before++) : "",
      after: inside && /^[+ ]/.test(text) ? String(after++) : "",
    };
  });
}

// Pair consecutive removal/addition blocks. Context lines always align.
export function splitLines(lines: readonly DiffLine[]) {
  const pairs: { left?: DiffLine; right?: DiffLine }[] = [];
  let start = 0;

  for (const line of lines) {
    if (line.text.startsWith("-")) pairs.push({ left: line });
    else if (line.text.startsWith("+")) {
      if (start < pairs.length) pairs[start].right = line;
      else pairs.push({ right: line });
      start++;
    } else {
      pairs.push({ left: line, right: line });
      start = pairs.length;
    }
  }

  return pairs;
}

export function matches(text: string, query: string) {
  const found: number[] = [];

  if (!query) return found;
  const term = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  for (const match of text.matchAll(new RegExp(term, "giu")))
    found.push(match.index);

  return found;
}
