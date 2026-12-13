import type { HtmlCard, Proposal } from "../../../shared/contracts.ts";
import { setupSkill } from "./harness.ts";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { checked } from "../../domain/cards.ts";
import { documentFor, policy, readHtml } from "../http/html.ts";

const [root, output, target, scope] = process.argv.slice(2);

if (!root || !output || !target || (scope !== "project" && scope !== "global"))
  throw Error("Start this tool through Factory Code.");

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

    attach(card);

    return {
      content: [
        { type: "text", text: "Attached " + card.title + " to this thread." },
      ],
    };
  },
);

function attach(card: HtmlCard | Proposal) {
  if (count >= 5) throw Error("Limit of five attachments per stage.");
  const file = join(output, String(count) + ".json");
  writeFileSync(file + ".tmp", JSON.stringify(card), {
    flag: "wx",
    mode: 0o600,
  });
  renameSync(file + ".tmp", file);
  count++;
}

server.registerTool(
  "factory_inspect",
  {
    description:
      "Read the " +
      scope +
      " factory definition and available worker IDs. If absent, get a complete starter to customize. Use before factory_propose. No files are modified.",
    inputSchema: {},
  },
  async () => {
    const { inspectTarget } = await import("../projects/studio.ts");
    const { factory, revision } = inspectTarget(target);

    const info = {
      scope,
      setupInstructions:
        scope === "project" ? setupSkill.instructions : undefined,
      revision,
      creating: revision === "new",
      path: factory.path,
      source: factory.source,
      workers: factory.workers.map((w) => ({
        id: w.id,
        role: w.role,
        provider: w.provider,
        model: w.model,
      })),
      rules:
        "Open Factory Spec 0.1. Use repositories: [] and workerDefaults.harness with type codex or claude-code and model (empty for CLI default). Preserve blueprint.worker. Use named flat stages with worker, inline prompt and to. Routes are target strings or ordered lists of {stage, when}, first match wins. Start must target a stage. Allow rework loops and disconnected stages, with a path from start to end. Preserve route order and x- extensions. One optional gates.approval per stage with prompt and outputs describing approval. No external servers, secrets, setup or nested workflows. New factories install the starter workers automatically.",
    };

    return { content: [{ type: "text", text: JSON.stringify(info) }] };
  },
);

server.registerTool(
  "factory_propose",
  {
    description:
      "Validate a complete " +
      scope +
      " factory.yaml against its workers, schema and routes. Attach it to the conversation for the user to review and save in Studio. This never saves or enables a factory.",
    inputSchema: {
      revision: z.string().max(64),
      source: z.string().min(1).max(262144),
      summary: z.string().trim().min(1).max(400),
    },
  },
  async (input) => {
    const { validateDraft } = await import("../projects/studio.ts");
    const current = validateDraft(target, input.revision, input.source);

    if (input.revision !== "new" && current.source === input.source)
      throw Error("No changes to propose.");
    attach({ ...input, scope });

    return {
      content: [
        {
          type: "text",
          text:
            "Validated " +
            scope +
            " factory proposal. The user must review and save it in Factory Studio.",
        },
      ],
    };
  },
);

await server.connect(new StdioServerTransport());
