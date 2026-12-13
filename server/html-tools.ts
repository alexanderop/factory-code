import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { checked, documentFor, policy, readHtml } from "./html.ts";

const [root, output] = process.argv.slice(2);
if (!root || !output) throw Error("Start this tool through Factory Code.");
const server = new McpServer({ name: "factory_code", version: "1.0.0" });
const source = { html: z.string().optional(), path: z.string().optional() };
function load(input: { html?: string | undefined; path?: string | undefined }) {
  if (Number(input.html !== undefined) + Number(input.path !== undefined) !== 1)
    throw Error("Provide either html or a worktree path.");
  return checked({
    title: "Preview",
    height: 300,
    html: input.html ?? readHtml(root, input.path!),
  }).html;
}
let last: { html: string; height: number } | undefined;
let count = 0;
server.registerTool(
  "html_preview",
  {
    description:
      "Check a self-contained HTML chart, diagram, or interactive mockup before showing it. Supply inline html or a worktree .html path. Returns a screenshot, height and console output. Inline JS and CSS only. Use fluid width, dark theme variables and content height.",
    inputSchema: {
      ...source,
      width: z.number().int().min(240).max(1600).default(728),
    },
  },
  async (input) => {
    const html = load(input),
      logs: string[] = [];
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({
      chromiumSandbox: true,
      timeout: 10000,
    });
    try {
      const page = await browser.newPage({
        viewport: { width: input.width, height: 80 },
        serviceWorkers: "block",
        acceptDownloads: false,
      });
      page.setDefaultTimeout(5000);
      page.on("console", (m) => {
        if (logs.length < 20) logs.push(m.text().slice(0, 320));
      });
      page.on("pageerror", (e) => {
        if (logs.length < 20) logs.push(e.message.slice(0, 320));
      });
      const url = "https://factory-preview.invalid/";
      await page.route("**/*", (route) =>
        route.request().url() === url
          ? route.fulfill({
              contentType: "text/html; charset=utf-8",
              headers: { "Content-Security-Policy": policy },
              body: documentFor(html),
            })
          : route.abort(),
      );
      await page.goto(url);
      const contentHeight = await page.evaluate(
        () => document.documentElement.scrollHeight,
      );
      const height = Math.min(2000, Math.max(80, contentHeight));
      await page.setViewportSize({ width: input.width, height });
      const png = await page.screenshot({
        type: "png",
        animations: "disabled",
      });
      last = { html, height };
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ contentHeight, height, console: logs }),
          },
          {
            type: "image",
            mimeType: "image/png",
            data: png.toString("base64"),
          },
        ],
      };
    } finally {
      await browser.close();
    }
  },
);
server.registerTool(
  "html_render",
  {
    description:
      "Add interactive HTML inline to this thread. After html_preview, supply just a title to reuse its contents, or pass html or a worktree .html path. Only inline scripts, styles and data images. Height 80–2000px.",
    inputSchema: {
      ...source,
      title: z.string().min(1).max(100),
      height: z.number().int().min(80).max(2000).optional(),
    },
  },
  async (input) => {
    if (count >= 5) throw Error("Limit of five visuals per stage.");
    const html =
      input.html !== undefined || input.path !== undefined
        ? load(input)
        : last?.html;
    if (!html) throw Error("Call html_preview or provide html or path.");
    const card = checked({
      html,
      title: input.title,
      height: input.height ?? (last?.html === html ? last.height : 360),
    });
    const file = join(output, String(count) + ".json");
    writeFileSync(file + ".tmp", JSON.stringify(card), {
      flag: "wx",
      mode: 0o600,
    });
    renameSync(file + ".tmp", file);
    count++;
    return {
      content: [
        { type: "text", text: "Attached " + card.title + " to this thread." },
      ],
    };
  },
);
await server.connect(new StdioServerTransport());
