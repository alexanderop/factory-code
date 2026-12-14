import type { Run } from "../../../shared/contracts.ts";

export function diffFiles(run: Pick<Run, "diff">) {
  return run.diff
    .split(/^diff --git /m)
    .slice(1)
    .map((block) => {
      const [header, ...lines] = block.replace(/\n$/, "").split("\n");

      const hunk = lines.findIndex((line) => line.startsWith("@@"));

      const metadata = lines.slice(0, hunk < 0 ? lines.length : hunk);

      const name =
        metadata.find((l) => l.startsWith("+++ b/")) ??
        metadata.find((l) => l.startsWith("--- a/"));

      const body = lines.filter(
        (l, i) =>
          (hunk >= 0 && i >= hunk) ||
          (!l.startsWith("index ") &&
            !l.startsWith("--- ") &&
            !l.startsWith("+++ ")),
      );

      return {
        file:
          name?.slice(6).replace(/\t$/, "") ??
          header.split(" b/").at(-1) ??
          header,
        body,
        added: body.filter((l) => l.startsWith("+")).length,
        removed: body.filter((l) => l.startsWith("-")).length,
      };
    });
}

type FilePatch = ReturnType<typeof diffFiles>[number];

// Keep context for alignment when just part of a hunk has whitespace edits.
export function hideWhitespace(files: FilePatch[]) {
  return files.flatMap((file) => {
    const hunks: string[][] = [[]];

    let removed = 0,
      added = 0;

    const { body } = file;

    for (let i = 0; i < body.length;) {
      const text = body[i];

      if (text.startsWith("@@")) hunks.push([]);
      const hunk = hunks.at(-1)!;

      if (!text.startsWith("-") || hunks.length === 1) {
        hunk.push(text);

        if (text.startsWith("+")) added++;
        i++;
        continue;
      }

      const start = i;

      while (body[i]?.startsWith("-")) i++;
      const middle = i;

      while (body[i]?.startsWith("+")) i++;

      let first = start,
        last = middle,
        from = middle,
        to = i;

      const same = (a: number, b: number) =>
        body[a].slice(1).replace(/\s/g, "") ===
        body[b].slice(1).replace(/\s/g, "");

      while (first < last && from < to && same(first, from)) {
        hunk.push(" " + body[from++].slice(1));
        first++;
      }

      while (first < last && from < to && same(last - 1, to - 1)) {
        last--;
        to--;
      }

      removed += last - first;
      added += to - from;
      hunk.push(...body.slice(first, last), ...body.slice(from, to));

      for (let j = to; j < i; j++) hunk.push(" " + body[j].slice(1));
    }

    const visible = hunks
      .filter((h, i) => !i || h.some((l) => /^[+-]/.test(l)))
      .flat();

    return visible.length ? [{ ...file, body: visible, added, removed }] : [];
  });
}
