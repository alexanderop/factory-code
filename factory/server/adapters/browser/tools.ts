import { readFileSync } from "node:fs";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { Schema } from "effect";
import { z } from "zod";
import { BrowserAction, BrowserReply, roles } from "../../../shared/browser.ts";

export function registerBrowser(server: McpServer, path: string) {
  const { url, token } = z
    .object({
      url: z.string().regex(/^http:\/\/127\.0\.0\.1:\d+\/api\/agent-browser$/),
      token: z.string().uuid(),
    })
    .parse(JSON.parse(readFileSync(path, "utf8")));

  const actions = BrowserAction.cases;
  const tab = { tab: z.string().uuid() };
  const address = { url: z.string().min(1).max(4096) };

  const element = {
    ...tab,
    role: z.enum(roles),
    name: z.string().min(1).max(1000),
  };

  const point = { ...tab, x: z.number(), y: z.number() };
  const dimension = z.number().int().min(240).max(2048);

  async function send(action: BrowserAction): Promise<CallToolResult> {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(30000),
      headers: {
        authorization: "Bearer " + token,
        "Content-Type": "application/json",
        "X-Factory-Code": "1",
      },
      body: JSON.stringify(action),
    });

    const data: unknown = await response.json();

    if (!response.ok) throw Error(String(data));
    const { info, text, image } = Schema.decodeUnknownSync(BrowserReply)(data);

    const result: CallToolResult = {
      content: [{ type: "text", text: JSON.stringify({ info, text }) }],
    };

    if (image)
      result.content.push({
        type: "image",
        mimeType: "image/png",
        data: image,
      });

    return result;
  }

  server.registerTool(
    "preview_status",
    {
      description:
        "List this thread's tabs, current tab ID, viewport, console and local server links. Use the active ID for tab actions.",
      inputSchema: {},
    },
    () => send(actions.Status.make({})),
  );
  server.registerTool(
    "preview_open",
    { description: "Open an HTTP(S) page in a new tab.", inputSchema: address },
    (a) => send(actions.Open.make(a)),
  );
  server.registerTool(
    "preview_navigate",
    {
      description: "Navigate the current tab.",
      inputSchema: { ...tab, ...address },
    },
    (a) => send(actions.Navigate.make(a)),
  );
  server.registerTool(
    "preview_select",
    { description: "Activate a tab by ID.", inputSchema: tab },
    (a) => send(actions.Activate.make(a)),
  );
  server.registerTool(
    "preview_close",
    { description: "Close a tab by ID.", inputSchema: tab },
    (a) => send(actions.Close.make(a)),
  );
  server.registerTool(
    "preview_history",
    {
      description: "Go back, forward or reload.",
      inputSchema: { ...tab, direction: z.enum(["Back", "Forward", "Reload"]) },
    },
    ({ tab, direction }) => send(actions[direction].make({ tab })),
  );
  server.registerTool(
    "preview_snapshot",
    {
      description: "Read the current page’s accessibility tree.",
      inputSchema: tab,
    },
    (a) => send(actions.Snapshot.make(a)),
  );
  server.registerTool(
    "preview_screenshot",
    { description: "Capture the visible viewport.", inputSchema: tab },
    (a) => send(actions.Capture.make(a)),
  );
  server.registerTool(
    "preview_click",
    {
      description:
        "Click an exact accessible name by role. Use empty role for exact visible text.",
      inputSchema: element,
    },
    (a) => send(actions.Locate.make(a)),
  );
  server.registerTool(
    "preview_fill",
    {
      description: "Fill a field by role and exact accessible name.",
      inputSchema: { ...element, value: z.string().max(32000) },
    },
    (a) => send(actions.Locate.make(a)),
  );
  server.registerTool(
    "preview_press",
    {
      description: "Press a key such as Enter or Shift+Tab.",
      inputSchema: { ...tab, key: z.string() },
    },
    (a) => send(actions.Press.make(a)),
  );
  server.registerTool(
    "preview_type",
    {
      description: "Insert text at the current focus.",
      inputSchema: { ...tab, text: z.string().max(32000) },
    },
    (a) => send(actions.Type.make(a)),
  );
  server.registerTool(
    "preview_scroll",
    {
      description: "Scroll at viewport coordinates by dx and dy pixels.",
      inputSchema: { ...point, dx: z.number(), dy: z.number() },
    },
    (a) => send(actions.Scroll.make(a)),
  );
  server.registerTool(
    "preview_viewport",
    {
      description: "Resize the current page in pixels.",
      inputSchema: { ...tab, width: dimension, height: dimension },
    },
    (a) => send(actions.Viewport.make(a)),
  );
  server.registerTool(
    "preview_theme",
    {
      description: "Set preferred page color scheme.",
      inputSchema: { ...tab, appearance: z.enum(["system", "light", "dark"]) },
    },
    (a) => send(actions.Theme.make(a)),
  );
}
