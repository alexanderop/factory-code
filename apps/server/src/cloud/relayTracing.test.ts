import { assert, it } from "@effect/vitest";
import type { ManagedPolicyDocument } from "@t3tools/contracts";
import * as RelayTracing from "@t3tools/shared/relayTracing";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { FetchHttpClient } from "effect/http";

import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import { resolveRelayClientTracingConfig } from "./publicConfig.ts";
import { allowedFor, relayLayer } from "./relayTracing.ts";

const tracesTo = (policy?: ManagedPolicyDocument) =>
  Effect.service(RelayTracing.RelayClientTracer).pipe(
    Effect.provide(
      relayLayer(
        { serviceName: "t3code-server", runtime: "node", client: "environment-server" },
        { tracesUrl: "https://traces.example.com", tracesDataset: "relay", tracesToken: "token" },
      ).pipe(Layer.provide(ManagedPolicy.layerTest(policy)), Layer.provide(FetchHttpClient.layer)),
    ),
    Effect.map(Option.isSome),
  );

it.effect("a policy with telemetry off stops relay tracing to T3 Connect", () =>
  Effect.gen(function* () {
    assert.isTrue(yield* tracesTo());
    assert.isFalse(
      yield* tracesTo({
        schemaVersion: 1,
        organization: "Example Corp",
        limits: { telemetry: false },
      }),
    );
  }),
);

it("reports the server's relay tracing policy to clients", () => {
  assert.isFalse(allowedFor({}, undefined));
  assert.isTrue(allowedFor({ T3CODE_TELEMETRY_ENABLED: "true" }, undefined));
  assert.isFalse(allowedFor({ T3CODE_TELEMETRY_ENABLED: "false" }, undefined));
  assert.isFalse(allowedFor({ CI: "true" }, undefined));
  assert.isTrue(allowedFor({ CI: "true", T3CODE_TELEMETRY_ENABLED: "true" }, undefined));
  assert.isFalse(
    allowedFor(
      { T3CODE_TELEMETRY_ENABLED: "true" },
      { organization: "Example Corp", lockedSettings: [], limits: { telemetry: false } },
    ),
  );
});

it("keeps the relay exporter dormant until the desktop shell confirms an opt-in", () => {
  const env: Record<string, string> = {
    T3CODE_RELAY_CLIENT_OTLP_TRACES_URL: "https://traces.example.com",
    T3CODE_RELAY_CLIENT_OTLP_TRACES_DATASET: "relay",
    T3CODE_RELAY_CLIENT_OTLP_TRACES_TOKEN: "token",
  };
  assert.isNull(resolveRelayClientTracingConfig(env));
  env.T3CODE_DESKTOP_SHELL_DISCOVERY_PENDING = "1";
  assert.isNotNull(resolveRelayClientTracingConfig(env));
  env.T3CODE_TELEMETRY_ENABLED = "true";
  assert.isFalse(allowedFor(env, undefined));
  delete env.T3CODE_DESKTOP_SHELL_DISCOVERY_PENDING;
  assert.isTrue(allowedFor(env, undefined));
});
