import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { resolve, relative, isAbsolute, sep } from "node:path";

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

// Standalone previews keep the default palette. In a sandboxed thread card,
// the parent supplies the current display colors without reloading the document.
export const policy =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

export function documentFor(
  html: string,
  appearance: "light" | "dark" = "dark",
) {
  return (
    `<!doctype html><html data-appearance="${appearance}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>:root{color-scheme:dark;--background:#101010;--foreground:#eee;--muted:#242424;--muted-foreground:#a6a6a6;--card:#1b1b1b;--border:#333;--accent:#4478ff;--primary:#84aaff;--success:#42c797;--warning:#f3bb35;--destructive:#ed7874;--chart-1:#88acff;--chart-2:#52d4ad;--chart-3:#f7bd4c;--chart-4:#c49bff;--chart-5:#ff8686;--chart-6:#64cde5;--radius:10px;--font-sans:system-ui,sans-serif;--font-mono:monospace;font:14px/1.5 var(--font-sans);color:var(--foreground);background:var(--background)}
:root[data-appearance="light"]{color-scheme:light;--background:#fff;--foreground:#161616;--muted:#f2f2f2;--muted-foreground:#626262;--card:#fafafa;--border:#ddd;--accent:#2458dd;--primary:#2154c3;--success:#097246;--warning:#924400;--destructive:#b52f3f;--chart-1:#2154c3;--chart-2:#097246;--chart-3:#924400;--chart-4:#7042a6;--chart-5:#b52f3f;--chart-6:#06696c}
*{box-sizing:border-box}body{margin:0;padding:8px}button,input,select{font:inherit}</style>
<script>
if (window.parent !== window) {
  addEventListener("message", ({source, data}) => {
    if (source !== window.parent || data?.type !== "factory-colors" || !data.colors) return
    const root = document.documentElement
    const shade = data.shade === "light" ? "light" : "dark"
    root.style.colorScheme = shade
    root.dataset.appearance = shade
    for (const [key, color] of Object.entries(data.colors)) {
      if (/^[a-z0-9-]+$/.test(key) && /^#[a-f0-9]{6}$/i.test(color)) root.style.setProperty("--" + key, color)
    }
  })
  parent.postMessage({type:"factory-colors-ready"}, "*")
  addEventListener("DOMContentLoaded", () => {
    const measure = () => Math.ceil(document.body.getBoundingClientRect().height)
    let requested, width, viewport, echo
    // Applying a height can itself resize viewport-relative content (100vh
    // plus the body gutter). Ignore that measurement, but allow later edits.
    addEventListener("resize", () => {
      const height = measure()
      const growing = innerHeight > viewport && height > requested
      echo = innerWidth === width && innerHeight === requested && growing ? height : undefined
    })
    const observer = new ResizeObserver(() => {
      const height = measure()
      if (height === echo) return
      echo = undefined
      width = innerWidth
      viewport = innerHeight
      requested = height
      parent.postMessage({type:"factory-size",height},"*")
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
