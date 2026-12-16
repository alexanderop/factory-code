import { Component, Mount } from "@effect/ui";
import { Effect, Schema as S } from "effect";
import { WorkspaceDocument } from "../../../shared/documents.ts";
import { mediaKind } from "../../../shared/media.ts";
import { download, fetchDocument } from "../viewer/binary.ts";
import { control } from "../../components/mountedButton.ts";
import { animationControl, downloadPng, pictureTools } from "./picture.ts";

async function load(
  node: HTMLElement,
  source: WorkspaceDocument,
  alt: string,
  signal: AbortSignal,
) {
  const name = source.path.split("/").at(-1) ?? source.path;
  const kind = mediaKind(name);

  if (!kind) return;
  const label = alt || name;
  const bar = document.createElement("span");
  bar.className = "md-bar";
  const caption = document.createElement("span");
  caption.textContent = label;
  bar.append(caption);
  node.replaceChildren(bar);
  const status = document.createElement("small");
  status.textContent = "Loading…";
  node.append(status);

  try {
    const file = await fetchDocument(source, signal, "Media");

    if (signal.aborted) return;
    // SVG only ever reaches an image decoder, never the application's DOM.
    const svg = /\.svg$/i.test(name);

    const url = URL.createObjectURL(
      svg ? file.slice(0, file.size, "image/svg+xml") : file,
    );

    signal.addEventListener("abort", () => URL.revokeObjectURL(url));
    const element = document.createElement(kind);
    element.setAttribute("aria-label", label);
    element.onerror = () => {
      element.replaceWith(status);
      status.textContent = "Unsupported or damaged media.";
    };

    if (element instanceof HTMLImageElement) {
      element.alt = label;
      element.src = url;
      await element.decode();

      if (signal.aborted) return;
      pictureTools(element, bar, signal);

      if (/\.gif$/i.test(name)) bar.append(animationControl(element));
    } else {
      element.controls = true;
      element.src = url;
      signal.addEventListener("abort", () => {
        element.pause();
        element.removeAttribute("src");
        element.load();
      });
    }

    bar.append(
      svg && element instanceof HTMLImageElement
        ? downloadPng(element, name.slice(0, -4))
        : control("Download", () => download(file, name)),
    );
    status.replaceWith(element);
  } catch {
    status.textContent =
      "Preview unavailable. Check the file and the 64 MiB limit.";
  }
}

export const embed = Mount.make(
  "MarkdownMedia",
  {
    args: { source: WorkspaceDocument, alt: S.String },
  },
  (node: HTMLElement, { source, alt }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const controller = new AbortController();
        const start = () => void load(node, source, alt, controller.signal);
        const kind = mediaKind(source.path);

        if (kind === "img") {
          const observer = new IntersectionObserver(
            (entries) => {
              if (!entries.some((entry) => entry.isIntersecting)) return;
              observer.disconnect();
              start();
            },
            { rootMargin: "300px" },
          );

          observer.observe(node);
          controller.signal.addEventListener("abort", () =>
            observer.disconnect(),
          );
          node.textContent = alt || source.path;
        } else {
          node.replaceChildren(
            control("Load " + kind + " · " + (alt || source.path), start),
          );
        }

        return controller;
      }),
      (controller) => Effect.sync(() => controller.abort()),
    ).pipe(Effect.as(Component.noop)),
);

export const externalMedia = Mount.make(
  "ExternalMedia",
  {
    args: { url: S.String, alt: S.String },
  },
  (node: HTMLElement, { url, alt }) =>
    Effect.sync(() => {
      const target = new URL(url);
      const kind = mediaKind(target.pathname) ?? "img";
      const label = alt || target.hostname;

      const button = control(
        "Load " +
          (kind === "img" ? "image" : kind) +
          " from " +
          target.host +
          " · " +
          label,
        () => {
          const frame = document.createElement("iframe");
          frame.title = label;
          frame.className = "external-" + kind;
          frame.setAttribute("sandbox", "");
          frame.referrerPolicy = "no-referrer";
          frame.src = "/api/external-media?url=" + encodeURIComponent(url);
          node.replaceChildren(frame);
        },
      );

      button.title = url;
      node.replaceChildren(button);

      return Component.noop;
    }),
);
