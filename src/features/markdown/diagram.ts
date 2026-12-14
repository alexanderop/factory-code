import { Component, Mount } from "@effect/ui";
import { Effect, Schema as S } from "effect";
import { control } from "../../components/mountedButton.ts";
import { downloadPng, pictureTools } from "../media/picture.ts";
import { download } from "../viewer/binary.ts";

async function draw(
  host: HTMLElement,
  text: string,
  dark: boolean,
  signal: AbortSignal,
) {
  const source = document.createElement("pre");
  source.className = "scroll";
  source.textContent = text;
  const status = document.createElement("small");
  status.textContent = "Drawing diagram…";
  host.replaceChildren(status, source);

  try {
    if (text.length > 32000) throw Error();
    const { diagram } = await import("./mermaid.ts");

    if (signal.aborted) return;
    const blob = await diagram(text, dark);

    if (signal.aborted) return;
    const url = URL.createObjectURL(blob);
    signal.addEventListener("abort", () => URL.revokeObjectURL(url));
    const image = new Image();
    image.alt = "Mermaid diagram";
    image.src = url;
    await image.decode();

    if (signal.aborted) return;
    const bar = document.createElement("div");
    bar.className = "md-bar";

    const toggle = control("Source", () => {
      source.hidden = !source.hidden;
      image.hidden = !source.hidden;
      toggle.textContent = source.hidden ? "Source" : "Diagram";
    });

    source.hidden = true;
    bar.append(toggle);
    pictureTools(image, bar, signal);
    bar.append(
      control("Download SVG", () => download(blob, "diagram.svg")),
      downloadPng(image, "diagram"),
    );
    host.replaceChildren(bar, image, source);
  } catch {
    status.textContent = "Could not render diagram. Showing source.";
  }
}

export const diagramView = Mount.make(
  "MarkdownDiagram",
  {
    args: { text: S.String, dark: S.Boolean },
  },
  (host: HTMLElement, { text, dark }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const controller = new AbortController();
        void draw(host, text, dark, controller.signal);

        return controller;
      }),
      (controller) => Effect.sync(() => controller.abort()),
    ).pipe(Effect.as(Component.noop)),
);
