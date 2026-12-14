import { Schema } from "effect";
import { BrowserReply, type BrowserAction } from "../../../shared/browser.ts";

const decode = Schema.decodeUnknownSync(BrowserReply);

export async function preview(
  id: string,
  action: BrowserAction,
  signal: AbortSignal,
) {
  const res = await fetch("/api/browser", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Factory-Code": "1" },
    body: JSON.stringify({ id, action }),
    signal,
  });

  const reply: unknown = await res.json();

  if (!res.ok) throw Error(String(reply));

  return decode(reply);
}

export function download(href: string, extension: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = "preview-" + Date.now() + "." + extension;
  a.click();
}
