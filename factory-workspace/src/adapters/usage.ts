import { Effect, Schema as S } from "effect";
import { Prices } from "../features/usage/state.ts";
import { SavePrices } from "../app/ports.ts";
import { Msg } from "../app/model.ts";

export const pricesKey = "factory-code.prices.v1";
const decode = S.decodeSync(S.fromJsonString(Prices));

export function readPrices(): Prices {
  try {
    return decode(localStorage.getItem(pricesKey) ?? "[]");
  } catch {
    return [];
  }
}

export const pricesLayer = SavePrices.toLayer(
  Effect.succeed(({ prices }) =>
    Effect.sync(() => {
      try {
        localStorage.setItem(pricesKey, JSON.stringify(prices));

        return Msg.PricesSaved({ prices, error: "" });
      } catch {
        return Msg.PricesSaved({
          prices,
          error: "Prices will reset on reload. Browser storage is unavailable.",
        });
      }
    }),
  ),
);
