import { mkdir } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Browser, BrowserContext, Page } from "playwright";

// The demo verifies its example with a separate node --test process. The
// runner marker would turn that child into a nested reporter without stdout.
delete process.env.NODE_TEST_CONTEXT;

const trace = !!process.env.CI || process.env.FACTORY_CODE_TRACE === "1";

export async function traceJourney(page: Page, snapshots = true) {
  if (trace)
    await page.context().tracing.start({ screenshots: true, snapshots });
}

export async function captureFailure(browser: Browser | BrowserContext) {
  const path = join("test-results", basename(process.argv[1], ".ts"));

  try {
    await mkdir(path, { recursive: true });
    const contexts = "contexts" in browser ? browser.contexts() : [browser];

    for (const [index, context] of contexts.entries()) {
      for (const [n, page] of context.pages().entries())
        await page
          .screenshot({
            path: join(path, index + "-" + n + ".png"),
            timeout: 3000,
          })
          .catch(() => {});

      if (trace && index === 0)
        await context.tracing.stop({ path: join(path, "trace.zip") });
    }
  } catch (error) {
    console.warn("Could not save journey artifacts", error);
  }
}
