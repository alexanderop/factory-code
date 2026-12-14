import mermaid from "mermaid";
import DOMPurify from "dompurify";
import { Cache, Effect } from "effect";

let serial = 0;

async function render(key: string) {
  const source = key.slice(1);

  // Keep author configuration and remote resources out of the layout pass.
  if (
    /^\s*---|%%\s*\{|url\s*\(|@import|<\s*(?:img|image|style)|\bimg\s*:/i.test(
      source,
    )
  )
    throw Error("Unsupported diagram settings.");

  const id = "fcDiagram" + ++serial;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    suppressErrorRendering: true,
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    maxEdges: 500,
    theme: key[0] === "d" ? "dark" : "default",
  });

  try {
    const { svg } = await mermaid.render(id, source);

    const clean = DOMPurify.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: [
        "image",
        "foreignObject",
        "a",
        "use",
        "script",
        "animate",
        "set",
      ],
      FORBID_ATTR: ["href", "xlink:href", "src"],
    });

    const root = new DOMParser().parseFromString(
      clean,
      "image/svg+xml",
    ).documentElement;

    if (!(root instanceof SVGSVGElement)) throw Error("Invalid diagram.");
    const { width, height } = root.viewBox.baseVal;

    if (width && height) {
      root.setAttribute("width", String(Math.ceil(width)));
      root.setAttribute("height", String(Math.ceil(height)));
    }

    return new Blob([new XMLSerializer().serializeToString(root)], {
      type: "image/svg+xml",
    });
  } finally {
    document.getElementById("d" + id)?.remove();
  }
}

// Mermaid has one global theme. Serialize initialization and layout across replies.
let tail = Promise.resolve();

const diagrams = Effect.runSync(
  Cache.make({
    capacity: 24,
    lookup: (key: string) =>
      Effect.tryPromise(() => {
        const result = tail.then(() => render(key));
        tail = result.then(
          () => undefined,
          () => undefined,
        );

        return result;
      }),
  }),
);

export function diagram(text: string, dark: boolean) {
  return Effect.runPromise(Cache.get(diagrams, (dark ? "d" : "l") + text));
}
