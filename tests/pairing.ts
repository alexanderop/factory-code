import { once } from "node:events";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { Predicate } from "effect";
import { relay } from "../server/adapters/http/relay.ts";
import { Connected } from "../shared/connected.ts";
import { traceJourney, captureFailure } from "./journeyArtifacts.ts";

const origin = "https://paired.example";
const workspace = createServer((_, res) => res.end("Device connected"));

const gateway = relay(
  workspace,
  {
    get: () => {
      throw Error("Unexpected thread access");
    },
  },
  origin,
  0,
)!;

const browser = await chromium.launch();

try {
  workspace.listen(0, "127.0.0.1");
  await once(gateway.server, "listening");
  const address = gateway.server.address();
  assert(address && !Predicate.isString(address));
  const page = await browser.newPage();
  await traceJourney(page);
  page.setDefaultTimeout(7500);
  const attempts: string[] = [];
  // Emulate the reverse proxy locally. Chromium still handles the HTTPS origin,
  // the secure cookie and the actual relay's CSP and confirmation document.
  await page.route(origin + "/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === "/pair") attempts.push(req.method());

    const response = await page.request.fetch(
      "http://127.0.0.1:" + address.port + path,
      {
        method: req.method(),
        headers: { ...(await req.allHeaders()), host: new URL(origin).host },
        data: req.postDataBuffer() ?? undefined,
      },
    );

    await route.fulfill({ response });
  });
  const link = gateway.issue(Connected.cases.Pair.make({}))[0].link!;

  const connect = page.getByRole("button", {
    name: "Connect this device to Factory Code",
  });

  await page.goto(link);
  await connect.waitFor();
  assert.equal(page.url(), origin + "/join");
  assert.deepEqual(attempts, []);
  await connect.click();
  await page.getByText("Device connected").waitFor();
  assert.deepEqual(attempts, ["POST"]);
  await page.goto(link);
  await connect.click();
  await page.getByText("Pairing expired. Request a new link.").waitFor();
  console.log(
    "Pairing waited for consent, removed the fragment and refused link reuse.",
  );
} catch (error) {
  await captureFailure(browser);
  throw error;
} finally {
  await browser.close();
  workspace.close();
  workspace.closeAllConnections();
}
