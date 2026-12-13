import { Schema as S } from "effect";
import { createHash } from "node:crypto";
import { Factory } from "../../../shared/contracts.ts";

export function fingerprint(factory: Factory | null | undefined) {
  if (!factory) return "";
  const { source, workers, steps } = S.decodeUnknownSync(Factory)(factory);

  return createHash("sha256")
    .update(
      JSON.stringify([
        source,
        [...workers].sort((a, b) => a.id.localeCompare(b.id)),
        steps,
      ]),
    )
    .digest("hex");
}

export function validAlias(value: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(value);
}
