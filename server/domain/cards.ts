import type { HtmlCard } from "../../shared/contracts.ts";

export function checked(card: HtmlCard): HtmlCard {
  if (!card.title.trim() || card.title.length > 100)
    throw Error("Enter a title up to 100 characters.");

  if (
    !card.html.trim() ||
    new TextEncoder().encode(card.html).byteLength > 262144
  )
    throw Error("Enter HTML up to 256 KiB.");

  if (!Number.isInteger(card.height) || card.height < 80 || card.height > 2000)
    throw Error("Height must be 80 to 2000 pixels.");

  return card;
}
