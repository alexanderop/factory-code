import { it, expect } from "vitest";
import { address } from "../server/adapters/browser/page.ts";
import { browserHost } from "../server/adapters/browser/host.ts";
import { localLinks } from "../shared/terminal.ts";
import { BrowserAction } from "../shared/browser.ts";

it("links local development URLs while excluding invalid ports and misleading hosts", () => {
  expect(
    localLinks("→ http://localhost:5173/demo?abc=5, http://0.0.0.0:4000/").map(
      (link) => link.url,
    ),
  ).toEqual(["http://localhost:5173/demo?abc=5", "http://127.0.0.1:4000/"]);
  expect(
    localLinks(
      "http://localhost:0 http://localhost:80000 https://localhost:3000@example.com http://127.0.0.1:9999.example",
    ),
  ).toEqual([]);
});

const origin = "http://127.0.0.1:4547";
const a = BrowserAction.cases;

it("normalizes dev URLs and excludes the workspace, credentials and non-web pages", () => {
  expect(address("localhost:5173", origin)).toBe("http://localhost:5173/");
  expect(address("[::1]:8000", origin)).toBe("http://[::1]:8000/");
  expect(address("example.org", origin)).toBe("https://example.org/");

  for (const url of [
    origin,
    "127.0.0.1:4547/api/events",
    "data:text/plain,abc",
    "file:///tmp/test",
    "https://user@example.com",
    "javascript:void(0)",
  ]) {
    expect(() => address(url, origin)).toThrow();
  }
});

it("binds browser control to one invocation and drops it on removal or shutdown", async () => {
  const host = browserHost();
  host.start(origin);
  const status = a.Status.make({});
  expect(host.grant("a")).toBeUndefined();
  await host.handle("a", a.Access.make({ enabled: true }));
  expect(host.grant("b")).toBeUndefined();
  const first = host.grant("a")!;
  expect(host.identify(first.token)).toBe("a");
  await expect(host.handle("b", status, [], first.token)).rejects.toThrow(
    /unavailable/,
  );
  await expect(
    host.handle("a", a.Access.make({ enabled: true }), [], first.token),
  ).rejects.toThrow(/unavailable/);
  await expect(
    host.handle("a", a.Close.make({ tab: "unknown" })),
  ).rejects.toThrow(/Take control/);
  await host.handle("a", a.Control.make({ take: true }));
  expect(host.grant("a")).toBeUndefined();
  first.release();
  expect(host.identify(first.token)).toBeUndefined();
  expect((await host.handle("a", status)).info.taken).toBe(false);
  const second = host.grant("a")!;
  first.release();
  expect(host.identify(second.token)).toBe("a");
  host.forgetMissing(new Set(["b"]));
  expect(host.identify(second.token)).toBeUndefined();
  expect(host.grant("a")).toBeUndefined();
  await host.close();
  await expect(host.handle("b", status)).rejects.toThrow(/closed/);
});
