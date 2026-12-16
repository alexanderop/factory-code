import type { Browser } from "playwright";
import { documentFor, policy } from "./html.ts";

export async function renderHtml(
  browser: Browser,
  html: string,
  width: number,
  appearance: "light" | "dark",
  logs: string[],
) {
  const page = await browser.newPage({
    viewport: { width, height: 80 },
    colorScheme: appearance,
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
  await page.context().route("**/*", (route) =>
    route.request().url() === url
      ? route.fulfill({
          contentType: "text/html; charset=utf-8",
          headers: { "Content-Security-Policy": policy },
          body: documentFor(html, appearance),
        })
      : route.abort(),
  );
  await page.goto(url);

  return page;
}
