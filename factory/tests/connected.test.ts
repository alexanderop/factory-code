import { it, expect, vi } from "@effect/vitest";
import { WebSocket, WebSocketServer } from "ws";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { Predicate, Deferred, Effect, Fiber } from "effect";
import { Connected } from "../shared/connected.ts";
import { Run } from "../shared/contracts.ts";
import { factoryClient } from "../shared/client.ts";
import { chatFactory } from "../server/domain/chatFactory.ts";
import { relay } from "../server/adapters/http/relay.ts";
import { previewResource, tunnels } from "../server/adapters/http/tunnels.ts";
import { quota } from "../server/adapters/connected.ts";
import { importPrices, turnTotals } from "../src/features/usage/state.ts";

const sample = Run.make({
  id: "work",
  project: "test",
  title: "Test",
  provider: "codex",
  model: "model-a",
  branch: "topic",
  cwd: "private",
  base: "",
  status: "completed",
  stage: "",
  diff: "private diff",
  created: 1,
  updated: 2,
  archived: false,
  factory: chatFactory("codex"),
  entries: [
    { kind: "request", stage: "", text: "hello", time: 1, duration: 1 },
    { kind: "log", stage: "", text: "private", time: 1, duration: 1 },
  ],
});

it("requires a one-use pairing link, redacts guest snapshots and revokes devices", async () => {
  const workspace = createServer((req, res) => {
    res.end(
      JSON.stringify({
        cookie: !!req.headers.cookie,
        origin: req.headers.origin,
      }),
    );
  });

  const sockets = new WebSocketServer({ server: workspace });
  const origin = "https://paired.example";
  const gateway = relay(workspace, { get: () => sample }, origin, 0)!;
  workspace.listen(0, "127.0.0.1");

  try {
    await once(gateway.server, "listening");
    const address = gateway.server.address();

    if (!address || Predicate.isString(address)) throw Error();
    const port = address.port;

    function read(path: string, cookie = "", body = "", source = origin) {
      return new Promise<{
        text: string;
        status: number | undefined;
        cookie: string;
      }>((ok, fail) => {
        const req = request(
          {
            agent: false,
            hostname: "127.0.0.1",
            port,
            path,
            method: body ? "POST" : "GET",
            headers: { host: "paired.example", origin: source, cookie },
          },
          (res) => {
            let text = "";
            res.on("data", (chunk) => {
              text += String(chunk);
            });
            res.on("end", () =>
              ok({
                status: res.statusCode,
                text,
                cookie: res.headers["set-cookie"]?.[0]?.split(";")[0] ?? "",
              }),
            );
          },
        );

        req.once("error", fail);
        req.end(body);
      });
    }

    const pair = new URL(
      gateway.issue(Connected.cases.Pair.make({}))[0].link!,
    ).hash.slice(1);

    expect((await read("/")).status).toBe(403);
    expect(
      (await read("/pair", "", pair, "https://outside.example")).status,
    ).toBe(403);

    const raced = await Promise.all([
      read("/pair", "", pair),
      read("/pair", "", pair),
    ]);

    expect(raced.map((r) => r.status).sort()).toEqual([200, 403]);
    const paired = raced.find((r) => r.status === 200)!;
    expect(paired.cookie).toMatch(/^__Host-factory=/);
    expect((await read("/pair", "", pair)).status).toBe(403);
    const forwarded = await read("/", paired.cookie);
    expect(forwarded.status).toBe(200);
    expect(forwarded.text).toContain('"cookie":false');
    expect(forwarded.text).toContain("http://127.0.0.1:");
    expect(
      (await read("/", paired.cookie, "", "https://outside.example")).status,
    ).toBe(403);

    const link = new URL(
      gateway.issue(Connected.cases.Share.make({ id: "work" }))[0].link!,
    ).pathname;

    expect((await read(link)).text).toBe("request\nhello");

    const terminal = new WebSocket("ws://127.0.0.1:" + port + "/api/terminal", {
      origin,
      headers: { Host: "paired.example", Cookie: paired.cookie },
    });

    await once(terminal, "open");
    const disconnected = once(terminal, "close");
    gateway.issue(Connected.cases.Revoke.make({}));
    await disconnected;
    expect((await read(link)).status).toBe(403);
    expect((await read("/", paired.cookie)).status).toBe(403);

    const expired = new URL(
      gateway.issue(Connected.cases.Pair.make({}))[0].link!,
    ).hash.slice(1);

    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 300001);

    try {
      expect((await read("/pair", "", expired)).status).toBe(403);
    } finally {
      clock.mockRestore();
    }
  } finally {
    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
    workspace.close();
    workspace.closeAllConnections();
  }
});

it("restricts preview forwarding to explicitly allowed loopback ports", async () => {
  const source = createServer((req, res) => res.end("preview " + req.url));
  source.listen(0, "127.0.0.1");

  const service = tunnels(async (id, port, path) =>
    previewResource(port, path, String(port)),
  );

  try {
    await once(source, "listening");
    const addr = source.address();

    if (!addr || Predicate.isString(addr)) throw Error();
    const port = addr.port;
    await expect(previewResource(port, "/", "")).rejects.toThrow("allowed");
    await expect(
      previewResource(port, "//example.org", String(port)),
    ).rejects.toThrow("Invalid");
    await service.manage(Connected.cases.Tunnel.make({ id: "r", port }));
    const [url] = service.urls("r");
    expect(await (await fetch(url + "/example")).text()).toBe(
      "preview /example",
    );
    expect((await fetch(url, { method: "POST" })).status).toBe(403);
    await service.manage(Connected.cases.CloseTunnel.make({ id: "r" }));
    expect(service.urls("r")).toEqual([]);
  } finally {
    service.stop();
    source.close();
    source.closeAllConnections();
  }
});

it("validates quotas and combines premium pricing with the catalog", () => {
  expect(() => factoryClient("https://example.com")).toThrow();
  expect(
    quota({
      rateLimits: {
        primary: { usedPercent: 35, resetsAt: 1900000000 },
        credits: { balance: "8", unlimited: false },
      },
    }),
  ).toMatchObject([
    { detail: expect.stringContaining("35% used") },
    { detail: "8" },
  ]);

  const rates = {
    provider: "codex",
    model: "m",
    input: 2,
    write: 0,
    read: 0,
    output: 0,
    premium: 50,
  };

  const prices = importPrices([], JSON.stringify([rates, rates]));
  expect(
    quota({
      rateLimits: {},
      rateLimitResetCredits: { availableCount: 3, credits: null },
    }),
  ).toEqual([{ title: "Reset credits", detail: "3 available" }]);
  expect(prices).toHaveLength(1);
  expect(() =>
    importPrices([], JSON.stringify([{ ...rates, input: -1 }])),
  ).toThrow();

  const run = Run.make({
    ...sample,
    usage: [
      {
        time: 1,
        request: 0,
        worker: "w",
        provider: "codex",
        project: "test",
        limits: [],
        models: [{ model: "m", input: 1000000, write: 0, read: 0, output: 0 }],
      },
    ],
  });

  expect(turnTotals(run, prices).get(0)?.cost).toBe(3);
});

it("closes every listener when the same tunnel opens concurrently", async () => {
  const service = tunnels(async () => ({
    status: 200,
    mime: "text/plain",
    body: "b2s=",
  }));

  const request = Connected.cases.Tunnel.make({ id: "work", port: 8080 });

  try {
    const results = await Promise.all([
      service.manage(request),
      service.manage(request),
    ]);

    const urls = results.map(
      ([row]) => new URL(row.detail.match(/http:\/\/127.0.0.1:\d+/u)![0]),
    );

    expect((await fetch(urls[1])).status).toBe(200);
    service.stop();

    for (const url of urls) await expect(fetch(url)).rejects.toThrow();
  } finally {
    service.stop();
  }
});

it.effect(
  "does not reopen a tunnel closed while the runner probe is pending",
  () =>
    Effect.gen(function* () {
      const started = yield* Deferred.make<void>();
      const proceed = yield* Deferred.make<void>();

      const service = tunnels(async () => {
        await Effect.runPromise(Deferred.succeed(started, undefined));
        await Effect.runPromise(Deferred.await(proceed));

        return { status: 200, body: "", mime: "text/plain" };
      });

      yield* Effect.addFinalizer(() => Effect.sync(() => service.stop()));

      const open = yield* Effect.tryPromise(() =>
        service.manage(Connected.cases.Tunnel.make({ id: "work", port: 8080 })),
      ).pipe(Effect.result, Effect.forkChild);

      yield* Deferred.await(started);
      yield* Effect.promise(() =>
        service.manage(Connected.cases.CloseTunnel.make({ id: "work" })),
      );
      yield* Deferred.succeed(proceed, undefined);
      const result = yield* Fiber.join(open);
      expect(result._tag).toBe("Failure");
      expect(service.urls("work")).toEqual([]);
    }),
);
