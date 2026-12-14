import type { PDFDocumentProxy } from "pdfjs-dist";
import { type Hit, scan } from "./search.ts";

const maxHits = 2000;
const maxChars = 12_000_000;

export function indexer(doc: PDFDocumentProxy) {
  const cache = new Map<number, string>();
  let total = 0;
  let timer: number | undefined;
  let generation = 0;

  async function search(
    query: string,
    version: number,
    progress: (page: number) => void,
  ) {
    const hits: Hit[] = [];

    for (let i = 0; i < doc.numPages; i++) {
      let text = cache.get(i);

      if (text === undefined) {
        const page = await doc.getPage(i + 1);

        if (version !== generation) return;
        const content = await page.getTextContent();

        if (version !== generation) return;
        text = content.items
          .map((item) => ("str" in item ? item.str : ""))
          .join("");
        total += text.length;

        if (total > maxChars) return { hits, limited: true };
        cache.set(i, text);
      }

      hits.push(...scan(text, query, i, maxHits - hits.length));

      if (hits.length === maxHits) return { hits, limited: true };

      if (i % 20 === 19) {
        progress(i + 1);
        await new Promise((resolve) => setTimeout(resolve, 0));

        if (version !== generation) return;
      }
    }

    return { hits, limited: false };
  }

  function cancel() {
    generation++;
    window.clearTimeout(timer);
  }

  return {
    cancel,
    find(
      query: string,
      progress: (page: number) => void,
      complete: (hits: Hit[], limited: boolean) => void,
    ) {
      cancel();

      if (!query.trim()) return;
      const version = generation;
      timer = window.setTimeout(() => {
        void search(query, version, progress).then(
          (result) => {
            if (result && version === generation)
              complete(result.hits, result.limited);
          },
          () => {
            if (version === generation) complete([], true);
          },
        );
      }, 160);
    },
  };
}
