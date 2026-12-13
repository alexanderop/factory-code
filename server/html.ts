import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { resolve, relative, isAbsolute, sep } from "node:path";
import type { HtmlCard } from "../src/contracts.ts";

export function readHtml(root: string, path: string) {
  const file = realpathSync(resolve(root, path));
  const rel = relative(realpathSync(root), file);
  if (
    isAbsolute(rel) ||
    rel === ".." ||
    rel.startsWith(".." + sep) ||
    !/[.]html?$/i.test(file)
  )
    throw Error("Choose an HTML file inside this worktree.");
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 262144)
    throw Error("Expected an HTML file up to 256 KiB.");
  return readFileSync(file, "utf8");
}

export function checked(card: HtmlCard): HtmlCard {
  if (!card.title.trim() || card.title.length > 100)
    throw Error("Enter a title up to 100 characters.");
  if (!card.html.trim() || Buffer.byteLength(card.html) > 262144)
    throw Error("Enter HTML up to 256 KiB.");
  if (!Number.isInteger(card.height) || card.height < 80 || card.height > 2000)
    throw Error("Height must be 80 to 2000 pixels.");
  return card;
}

// Preview and thread use the same isolated document and theme.
export const policy =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
export function documentFor(html: string) {
  return (
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>:root{color-scheme:dark;--background:#101010;--foreground:#eee;--muted:#a6a6a6;--muted-foreground:#a6a6a6;--card:#1b1b1b;--border:#333;--accent:#4478ff;--primary:#84aaff;--success:#42c797;--warning:#f3bb35;--destructive:#ed7874;--chart-1:#88acff;--chart-2:#52d4ad;--chart-3:#f7bd4c;--chart-4:#c49bff;--chart-5:#ff8686;--chart-6:#64cde5;--radius:10px;--font-sans:system-ui,sans-serif;--font-mono:monospace;font:14px/1.5 var(--font-sans);color:var(--foreground);background:var(--background)}*{box-sizing:border-box}body{margin:0;padding:8px}button,input,select{font:inherit}</style>
<script>
if (window.parent !== window) {
  addEventListener("DOMContentLoaded", () => {
    const observer = new ResizeObserver(() => {
      parent.postMessage({type:"factory-size",height:Math.ceil(document.body.getBoundingClientRect().height)},"*")
    })
    observer.observe(document.body)
  })
  addEventListener("keydown", event => {
    if (event.key === "Escape") parent.postMessage({type:"factory-collapse"},"*")
  })
}
</script>` + html
  );
}
