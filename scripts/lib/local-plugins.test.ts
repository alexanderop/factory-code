import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { localServices } from "@factory-code/plugin-host/local";
import { startServices, type LocalService } from "@factory-code/plugin-host/service";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";

const parent = "http://127.0.0.1:5733";
const origin = "http://127.0.0.1:25000";

it.effect("only the launching loopback page gets a separate local plugin origin", () =>
  Effect.sync(() => {
    const config = (url: string) => `{"parent":"${parent}","services":{"factory":"${url}"}}`;
    assert.equal(localServices(config(origin), parent).get("factory"), origin);
    assert.equal(localServices(config(origin), "http://127.0.0.1:5734").size, 0);
    for (const url of [parent, "https://example.org", "http://127.0.0.1:25000@example.org"]) {
      assert.equal(localServices(config(url), parent).size, 0);
    }
    assert.equal(localServices("bad config", parent).size, 0);
  }),
);

it.effect(
  "a failed plugin releases its resources without stopping the host or other services",
  () =>
    Effect.gen(function* () {
      const stopped = yield* Deferred.make<void>();
      const cleaned = yield* Deferred.make<void>();
      const started: string[] = [];
      const released: string[] = [];
      const service = (id: string): LocalService => ({
        id,
        name: id,
        start: () =>
          Effect.gen(function* () {
            started.push(id);
            yield* Effect.addFinalizer(() =>
              Effect.gen(function* () {
                released.push(id);
                if (id === "active") yield* Deferred.succeed(cleaned, undefined);
              }),
            );
            if (id === "failed")
              return yield* Effect.fail({ _tag: "StartupFailed", message: "startup failed" });
            return { origin, exit: Deferred.await(stopped).pipe(Effect.as(1)) };
          }),
      });
      const config = yield* startServices(
        [service("disabled"), service("failed"), service("active")],
        parent,
        "/unused",
        "disabled",
      );
      assert.deepEqual(started, ["failed", "active"]);
      assert.deepEqual(released, ["failed"]);
      assert.deepEqual([...localServices(config, parent)], [["active", origin]]);
      yield* Deferred.succeed(stopped, undefined);
      yield* Deferred.await(cleaned);
      assert.deepEqual(released, ["failed", "active"]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
