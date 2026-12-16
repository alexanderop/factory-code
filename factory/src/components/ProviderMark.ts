import type { Html } from "@effect/ui/html";
import type { Provider } from "../../shared/contracts.ts";
import { Icon } from "./Icon.ts";

export function ProviderMark<M>(h: Html.H<M>, provider: Provider, size = 16) {
  if (provider === "opencode")
    return h.svg
      .attrs({
        width: String(size),
        height: String(size),
        viewBox: "0 0 24 24",
        "aria-hidden": "true",
        fill: "currentColor",
      })
      .children(
        h.path.attrs({
          d: "M3 2h18v20H3z M7 6v12h10V6z",
          "fill-rule": "evenodd",
        }),
        h.path.attrs({ d: "M7 10h10v8H7z", opacity: "0.42" }),
      );

  if (provider === "copilot")
    return h.svg
      .attrs({
        width: String(size),
        height: String(size),
        viewBox: "0 0 24 24",
        "aria-hidden": "true",
        stroke: "currentColor",
        fill: "none",
        "stroke-width": "1.8",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      })
      .children(
        h.path.attr(
          "d",
          "M4 10V7Q4 3 9 3Q12 3 12 6Q12 11 7 11Q4 11 4 9 M20 10V7Q20 3 15 3Q12 3 12 6Q12 11 17 11Q20 11 20 9 M4 10V17Q12 24 20 17V10 M2 12V16 M22 12V16 M9 14V16 M15 14V16",
        ),
      );

  if (provider === "claude-code") {
    return h.svg
      .attrs({
        width: String(size),
        height: String(size),
        viewBox: "0 0 24 24",
        "aria-hidden": "true",
        stroke: "#d97757",
        "stroke-linecap": "round",
        "stroke-width": "2.2",
      })
      .children(
        Array.from({ length: 12 }, (_, i) =>
          h.path.attrs({
            d: "M12 12 L12 " + (i % 3 === 0 ? 2 : 3),
            transform: "rotate(" + (i * 30 + 6) + " 12 12)",
          }),
        ),
      );
  }

  if (provider === "codex")
    return h.svg
      .attrs({
        width: String(size),
        height: String(size),
        viewBox: "0 0 24 24",
        "aria-hidden": "true",
        stroke: "currentColor",
        fill: "none",
        "stroke-width": "1.9",
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
      })
      .children(
        h.path.attr(
          "d",
          "M7 3H17Q21 3 21 7L22 15Q22 20 17 20H7Q2 20 2 15L3 7Q3 3 7 3Z M7 8L10 11L7 14 M13 14H17",
        ),
      );

  if (provider === "factory") return Icon(h, "Workflow", size);

  return Icon(h, provider === "gemini" ? "Sparkle" : "Terminal", size);
}
