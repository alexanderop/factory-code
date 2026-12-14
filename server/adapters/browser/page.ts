import type { Page } from "playwright";
import { BrowserAction, type BrowserInfo } from "../../../shared/browser.ts";

export function address(input: string, origin: string) {
  const value = input.trim();

  if (!value || value.length > 4096) throw Error("Enter a page address.");

  const url = new URL(
    /^(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(value)
      ? "http://" + value
      : /^[a-z][a-z0-9+.-]*:/i.test(value)
        ? value
        : "https://" + value,
  );

  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw Error("Use an HTTP or HTTPS address without embedded credentials.");

  if (url.origin === origin)
    throw Error("The workspace cannot preview itself.");

  return url.href;
}

export interface BrowserTab {
  page: Page;
  logs: string[];
  appearance: BrowserInfo["appearance"];
}

export function browserTab(page: Page): BrowserTab {
  const logs: string[] = [];

  const log = (text: string) => {
    logs.push(text.slice(0, 600));

    if (logs.length > 60) logs.shift();
  };

  page.setDefaultTimeout(4000);
  page.setDefaultNavigationTimeout(12000);
  page.on("console", (message) => log(message.type() + " · " + message.text()));
  page.on("pageerror", (error) => log("error · " + error.message));
  page.on("dialog", (dialog) => {
    log("dialog · " + dialog.message());
    void dialog.dismiss().catch(() => {});
  });

  return { page, logs, appearance: "system" };
}

export async function interact(
  tab: BrowserTab,
  action: BrowserAction,
  origin: string,
) {
  const { page } = tab;
  const size = page.viewportSize();

  if (
    "x" in action &&
    (!size ||
      !Number.isFinite(action.x) ||
      !Number.isFinite(action.y) ||
      action.x < 0 ||
      action.y < 0 ||
      action.x >= size.width ||
      action.y >= size.height)
  )
    throw Error("Choose a point inside the page.");

  const nav = { waitUntil: "domcontentloaded" } as const;
  let text = "";
  let image = "";
  await BrowserAction.matchOrElse(
    action,
    {
      Zoom: async ({ percent }) => {
        if (percent < 50 || percent > 200)
          throw Error("Choose zoom from 50 to 200 percent.");
        await page.evaluate((value) => {
          document.documentElement.style.zoom = value + "%";
        }, percent);
      },
      Navigate: async (a) => {
        await page.goto(address(a.url, origin), nav);
      },
      Back: async () => {
        await page.goBack(nav);
      },
      Forward: async () => {
        await page.goForward(nav);
      },
      Reload: async () => {
        await page.reload(nav);
      },
      Viewport: async ({ width, height }) => {
        if (width < 240 || height < 240 || width > 2048 || height > 2048)
          throw Error("Choose dimensions between 240 and 2048 pixels.");
        await page.setViewportSize({ width, height });
      },
      Theme: async ({ appearance }) => {
        await page.emulateMedia({
          colorScheme: appearance === "system" ? null : appearance,
        });
        tab.appearance = appearance;
      },
      Click: ({ x, y }) => page.mouse.click(x, y),
      Move: ({ x, y }) => page.mouse.move(x, y),
      Scroll: async ({ x, y, dx, dy }) => {
        await page.mouse.move(x, y);
        await page.mouse.wheel(dx, dy);
      },
      Type: async (a) => {
        if (a.text.length > 32000)
          throw Error("Insert up to 32,000 characters at once.");
        await page.keyboard.insertText(a.text);
      },
      Press: async ({ key }) => {
        if (key.length > 64) throw Error("Invalid key.");
        await page.keyboard.press(key);
      },
      Locate: async ({ role, name, value }) => {
        const locator = role
          ? page.getByRole(role, { name, exact: true })
          : page.getByText(name, { exact: true });

        if (value === undefined) await locator.click();
        else await locator.fill(value);
      },
      Find: async (a) => {
        const found = await page.evaluate(
          ({ term, reverse }) => window.find(term, false, reverse, true),
          { term: a.text, reverse: a.backwards },
        );

        text = found ? "Match selected" : "No match";
      },
      Pick: async ({ x, y }) => {
        text = await page.evaluate(
          ({ x, y }) => {
            const el = document.elementFromPoint(x, y);

            if (!el) return "";
            const box = el.getBoundingClientRect();

            const label =
              el.getAttribute("aria-label") ||
              el.getAttribute("placeholder") ||
              el.textContent?.trim().replace(/\s+/g, " ").slice(0, 200);

            const selector =
              el.localName +
              (el.id
                ? "#" + CSS.escape(el.id)
                : Array.from(el.classList)
                    .slice(0, 3)
                    .map((c) => "." + CSS.escape(c))
                    .join(""));

            return [
              selector,
              label,
              Math.round(box.width) +
                "×" +
                Math.round(box.height) +
                " at " +
                Math.round(box.left) +
                ", " +
                Math.round(box.top),
            ]
              .filter(Boolean)
              .join(" · ")
              .slice(0, 500);
          },
          { x, y },
        );

        if (!text) throw Error("No element at this location.");
      },
      Snapshot: async () => {
        text = (await page.locator("body").ariaSnapshot()).slice(0, 48000);
      },
      Capture: async () => {
        image = (
          await page.screenshot({ type: "png", timeout: 6000 })
        ).toString("base64");
      },
      Frame: async () => {
        image = (
          await page.screenshot({ type: "jpeg", quality: 78, timeout: 3000 })
        ).toString("base64");
      },
      ClearLog: async () => {
        tab.logs.length = 0;
      },
    },
    () => {
      throw Error("Unsupported browser action.");
    },
  );

  return { text, image };
}
