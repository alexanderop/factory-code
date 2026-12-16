import * as Schema from "effect/Schema";

const Loopback = Schema.String.check(Schema.isPattern(/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/));
const Endpoints = Schema.Struct({
  parent: Loopback,
  services: Schema.Record(Schema.String, Loopback),
});
const configSchema = Schema.fromJsonString(Endpoints);
const decode = Schema.decodeUnknownOption(configSchema);
export const encodeServices = Schema.encodeEffect(configSchema);

export function localServices(config: string | undefined, origin: string) {
  const endpoints = decode(config);
  if (endpoints._tag === "None" || endpoints.value.parent !== origin)
    return new Map<string, string>();
  return new Map(Object.entries(endpoints.value.services).filter(([, url]) => url !== origin));
}

export function enabledPlugins<T extends { readonly id: string }>(
  plugins: readonly T[],
  disabled: string | undefined,
) {
  const excluded = new Set(disabled?.split(",").map((id) => id.trim()));
  return plugins.filter(({ id }) => !excluded.has(id));
}
