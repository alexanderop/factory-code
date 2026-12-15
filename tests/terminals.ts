import { traceJourney, captureFailure } from "./journeyArtifacts.ts";
import { chromium, type Locator } from "playwright";
import { join } from "node:path";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { Schema as S } from "effect";
import {
  TerminalAction,
  TerminalReply,
  terminalProtocol,
} from "../shared/terminal.ts";

const home = mkdtempSync(join(tmpdir(), "factory-code-panes-"));

const server = spawn(process.execPath, ["tests/fixtureServer.ts"], {
  env: {
    ...process.env,
    FACTORY_CODE_PORT: "0",
    FACTORY_CODE_HOME: home,
    FACTORY_CODE_TERMINAL_SHELL: "/bin/sh",
  },
  stdio: ["ignore", "pipe", "inherit"],
});

const browser = await chromium.launch();

const context = await browser.newContext({
  viewport: { width: 1480, height: 940 },
});

const page = await context.newPage();

await traceJourney(page);

const errors: string[] = [];

page.on("pageerror", (error) => errors.push(error.message));

page.setDefaultTimeout(5800);

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });

const click = (name: string) => button(name).click();

const pane = (slot: number) =>
  page.getByRole("region", { name: "Terminal " + slot, exact: true });

const ready = async (slot: number) =>
  pane(slot).locator(".shell-screen[data-connected=true]").waitFor();

const item = (name: string) =>
  page.getByRole("menuitem", { name, exact: true });

const active = async (slot: number) => {
  await ready(slot);
  await pane(slot)
    .locator(".xterm-helper-textarea:focus")
    .waitFor({ state: "attached" });
  await page
    .getByRole("button", { name: "Shell " + slot, exact: true, pressed: true })
    .waitFor();
};

const command = async (slot: number, text: string, result: string) => {
  await active(slot);
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await pane(slot)
    .locator(".xterm-rows")
    .getByText(result, { exact: true })
    .last()
    .waitFor();
};

const box = async (target: Locator) => {
  const bounds = await target.boundingBox();
  assert(bounds);

  return bounds;
};

const drag = async (target: Locator, dx: number, dy: number) => {
  const rect = await box(target);

  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
};

const screenshot = async (name: string) => {
  if (process.env.PANE_SHOTS)
    await page.screenshot({
      path: join(process.env.PANE_SHOTS, name + ".png"),
    });
};

try {
  const [message] = await once(server.stdout, "data");
  const url = String(message).trim().split(" ").at(-1)!;
  const socketUrl = url.replace("http:", "ws:") + "/api/terminal";

  const denied = new WebSocket(socketUrl, terminalProtocol, {
    origin: "http://other.example",
  });

  await once(denied, "error");

  await page.goto(url);
  await click("Approve & continue");
  await page.getByText("Run completed", { exact: true }).waitFor();
  await click("Toggle terminal");
  const mac = await page.evaluate(() => navigator.platform.startsWith("Mac"));
  const mod = mac ? "Meta" : "Control";
  await command(1, "export LABEL=one; echo pane-$LABEL", "pane-one");

  await command(
    1,
    `node -e 'require("http").createServer().listen(0,"127.0.0.1",()=>console.log("server-"+123))'`,
    "server-123",
  );
  await click("Toggle thread details");
  await page
    .getByRole("button", { name: /localhost:\d+ Terminal 1/ })
    .waitFor({ timeout: 10000 });
  await click("Toggle thread details");
  await click("Running servers");
  await page.getByRole("button", { name: /^Stop server on port / }).click();
  await page.getByText("No listening servers").waitFor();
  await click("Refresh servers");
  await page.getByText("No listening servers").waitFor();
  await click("Running servers");
  await pane(1).locator(".xterm-helper-textarea").focus();
  await command(
    1,
    `node -e 'require("http").createServer((req,res)=>res.end("panel preview")).listen(0,"127.0.0.1",()=>console.log("panel-"+123))'`,
    "panel-123",
  );
  await click("Hide terminal");

  await click("Toggle thread details");

  const serverRow = page.getByRole("button", {
    name: /localhost:\d+ Terminal 1/,
  });

  await serverRow.waitFor({ timeout: 10000 });
  const port = (await serverRow.innerText()).match(/localhost:(\d+)/)?.[1];
  assert(port);
  await serverRow.click();
  const address = page.getByRole("textbox", { name: "Browser address" });
  await address.waitFor();
  await page.waitForFunction(
    (port) =>
      document
        .querySelector<HTMLInputElement>('[aria-label="Browser address"]')
        ?.value.includes(":" + port),
    port,
  );
  await click("Hide browser");
  await click("Toggle thread details");
  await page
    .getByRole("button", { name: new RegExp("^Stop .* on port " + port + "$") })
    .click();
  await page.getByText("No running servers", { exact: true }).waitFor();
  await button("Refresh workspace servers").click();
  await page.getByText("No running servers", { exact: true }).waitFor();
  await click("Toggle terminal");
  await pane(1).locator(".xterm-helper-textarea").focus();

  const id = await page
    .locator('[data-sidebar-id][aria-current="true"]')
    .getAttribute("data-sidebar-id");

  assert(id);
  const target = { id, slot: "1" as const, cols: 70, rows: 18 };
  const decode = S.decodeSync(S.fromJsonString(TerminalReply));
  const stale = new WebSocket(socketUrl, terminalProtocol, { origin: url });
  await once(stale, "open");
  stale.send(
    JSON.stringify(
      TerminalAction.cases.Attach.make({ ...target, workspace: "old" }),
    ),
  );
  const [rejected] = await once(stale, "message");
  assert(TerminalReply.guards.Failed(decode(String(rejected))));
  stale.close();
  const socket = new WebSocket(socketUrl, terminalProtocol, { origin: url });
  await once(socket, "open");
  socket.send(
    JSON.stringify(
      TerminalAction.cases.Attach.make({ ...target, workspace: "" }),
    ),
  );
  const [reply] = await once(socket, "message");
  const live = decode(String(reply));
  assert(TerminalReply.guards.Ready(live));

  const response = new Promise<string>((resolve, reject) => {
    socket.on("message", (data, binary) => {
      if (!binary) resolve(data.toString());
    });
    socket.once("close", () => reject(Error("No refusal received")));
  });

  socket.send(
    JSON.stringify(
      TerminalAction.cases.Resize.make({
        ...target,
        slot: "2",
        session: live.session,
      }),
    ),
  );
  assert(TerminalReply.guards.Failed(decode(await response)));
  socket.close();
  await page.keyboard.press(mod + "+d");
  await command(2, "export LABEL=two; echo pane-$LABEL", "pane-two");

  // Keep the host clipboard untouched and exercise both success and denial.
  await page.evaluate(() => {
    let text = "echo pasted-$LABEL";
    Object.defineProperty(navigator, "clipboard", {
      value: {
        readText: async () => {
          if (!text) throw new DOMException("Permission denied");

          const result = text;
          text = "";

          return result;
        },
        writeText: async (value: string) => {
          text = value;
        },
      },
    });
  });
  await pane(1).locator(".xterm-screen").click({ button: "right" });
  assert(await item("Copy").isDisabled());
  await item("Paste").click();
  await active(1);
  await pane(1)
    .locator(".xterm-rows")
    .getByText("echo pasted-$LABEL")
    .last()
    .waitFor();
  await page.keyboard.press("Enter");
  await pane(1).getByText("pasted-one", { exact: true }).last().waitFor();
  await page.keyboard.press("Shift+F10");
  await item("Paste").click();
  await pane(1)
    .getByText("Clipboard unavailable. Use the paste shortcut.")
    .waitFor();
  await page.keyboard.press("Shift+F10");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await active(1);
  await pane(1).locator(".xterm-screen").click({ button: "right" });
  await item("Copy").click();
  await pane(1).getByText("Copied selection").waitFor();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /pasted-one/);
  assert.doesNotMatch(copied, /pane-two/);
  await page.keyboard.press("Shift+F10");
  await page.keyboard.press("Escape");
  await active(1);

  // Returning to the original pane must not revive a delayed paste.
  await page.evaluate(() => {
    navigator.clipboard.readText = () =>
      new Promise<string>((resolve) => {
        window.addEventListener("permit-paste", () => resolve("echo delayed"), {
          once: true,
        });
      });
  });
  await page.keyboard.press("Shift+F10");
  await item("Paste").click();
  await click("Shell 2");
  await active(2);
  await click("Shell 1");
  await active(1);
  await page.evaluate(() => window.dispatchEvent(new Event("permit-paste")));
  await command(1, "echo still-$LABEL", "still-one");

  await command(1, "seq 1 90; echo latest-$LABEL", "latest-one");
  await page.keyboard.press("Shift+PageUp");
  await click("Jump to latest");
  await button("Jump to latest").waitFor({ state: "hidden" });
  await pane(1).getByText("latest-one", { exact: true }).last().waitFor();
  await click("Shell 2");
  await active(2);

  const left = await box(pane(1)),
    right = await box(pane(2));

  assert(left.x + left.width <= right.x && left.y === right.y);

  const divider = page.getByRole("separator", {
    name: "Resize shells 1 and 2",
  });

  await drag(divider, 85, 0);
  assert((await box(pane(1))).width > left.width + 60);
  await divider.press("ArrowLeft");
  assert((await box(pane(1))).width < left.width + 72);
  await divider.dblclick();
  assert(Math.abs((await box(pane(1))).width - left.width) < 3);
  const edge = page.getByRole("separator", { name: "Resize terminal" });
  await drag(edge, 0, -94);
  assert((await box(pane(2))).height > right.height + 72);
  await screenshot("split");
  await click("Shell 1");
  await command(1, "echo first-$LABEL", "first-one");
  await page.keyboard.press(mod + "+Shift+d");
  await command(3, "export LABEL=three; echo pane-$LABEL", "pane-three");
  assert((await box(pane(3))).y > (await box(pane(1))).y);
  assert((await box(pane(2))).y > (await box(pane(3))).y);
  await click("Split terminal vertically");
  await command(4, "export LABEL=four; echo pane-$LABEL", "pane-four");
  assert(await button("Split terminal horizontally").isDisabled());
  assert(await button("Split terminal vertically").isDisabled());
  await click("Expand terminal");
  await active(4);
  await screenshot("four");
  await page.keyboard.press(mac ? "Meta+Shift+]" : "Control+Alt+]");
  await command(2, "echo still-$LABEL", "still-two");
  await page.keyboard.press(mod + "+n");
  await command(5, "export LABEL=five; echo pane-$LABEL", "pane-five");
  await pane(1).waitFor({ state: "hidden" });
  await click("Shell 4");

  for (const n of [1, 2, 3, 4]) await ready(n);
  await command(4, "echo back-$LABEL", "back-four");
  await click("Rotate terminal split");
  assert((await box(pane(2))).x > (await box(pane(4))).x);
  await click("Restore terminal");
  await click("Hide terminal");
  await page.reload();
  await click("Toggle terminal");

  for (const n of [1, 2, 3, 4]) await ready(n);
  await command(4, "echo restored-$LABEL", "restored-four");
  assert((await box(pane(2))).height > right.height + 72);

  const second = await context.newPage();
  await second.goto(url);
  await second
    .getByRole("button", { name: "Toggle terminal", exact: true })
    .click();
  await second.locator('[data-slot="3"] [data-connected=true]').waitFor();
  await command(4, "echo shared-$LABEL", "shared-four");
  await second
    .locator('[data-slot="4"] .xterm-rows')
    .getByText("shared-four", { exact: true })
    .last()
    .waitFor();
  await second.close();
  const fresh = await browser.newPage();
  fresh.setDefaultTimeout(5800);
  await fresh.goto(url);
  await fresh
    .getByRole("button", { name: "Toggle terminal", exact: true })
    .click();
  await fresh.getByRole("button", { name: "Shell 5", exact: true }).click();
  await fresh
    .locator('[data-slot="5"] .xterm-rows')
    .getByText("pane-five", { exact: true })
    .last()
    .waitFor();
  await fresh.close();
  await page.bringToFront();

  await click("Move shell to separate group");
  await pane(1).waitFor({ state: "hidden" });
  await command(4, "echo detached-$LABEL", "detached-four");
  await page.keyboard.press(mod + "+w");
  await pane(4).waitFor({ state: "hidden" });
  await click("Shell 3");
  await command(3, "echo after-$LABEL", "after-three");
  await click("Kill terminal");
  await pane(3).getByRole("button", { name: "Reconnect" }).waitFor();
  await pane(3).locator(".xterm-screen").click({ button: "right" });
  assert(await item("Paste").isDisabled());
  await item("Select all").click();
  await click("Close shell 3");
  await pane(3).waitFor({ state: "hidden" });
  await command(1, "echo kept-$LABEL", "kept-one");
  await click("Rotate terminal split");
  await page.setViewportSize({ width: 390, height: 820 });
  await click("Shell 2");
  await command(2, "echo phone-$LABEL", "phone-two");
  await screenshot("mobile");
  assert((await box(pane(2))).y > (await box(pane(1))).y);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await click("Hide terminal");
  assert.deepEqual(errors, []);
  console.log(
    "Terminal menus, clipboard, scrollback, splits, resizing, four live PTYs, two tabs, focus, shortcuts, detach, reload and mobile layout passed.",
  );
} catch (error) {
  await captureFailure(browser);
  console.error(errors, (await page.locator("body").innerText()).slice(-900));
  await screenshot("failed");
  throw error;
} finally {
  await browser.close();

  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }

  rmSync(home, { force: true, recursive: true });
}
