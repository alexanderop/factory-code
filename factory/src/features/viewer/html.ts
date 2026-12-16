import { Component, Mount } from "@effect/ui";
import { Effect, Schema as S } from "effect";

const elements = new Set(
  "a abbr address article aside b bdi bdo blockquote br button caption cite code col colgroup data dd del details dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup hr i img ins kbd li main mark nav ol p pre progress q rp rt ruby s samp section small span strong style sub summary sup table tbody td tfoot th thead time tr u ul var wbr".split(
    " ",
  ),
);

const attributes = new Set(
  "alt aria-label class colspan dir height hidden id lang open reversed rowspan scope start style title width".split(
    " ",
  ),
);

const policy =
  "default-src 'none'; base-uri 'none'; form-action 'none'; img-src data:; style-src 'unsafe-inline'";

// Parse in inert template content. Only the filtered tree is serialized
// into the opaque frame. Never attach the source nodes to the application.
function preview(source: string) {
  const template = document.createElement("template");
  template.innerHTML = source;

  for (const element of template.content.querySelectorAll("*")) {
    if (
      element.namespaceURI !== "http://www.w3.org/1999/xhtml" ||
      !elements.has(element.localName)
    ) {
      element.remove();
      continue;
    }

    for (const attr of Array.from(element.attributes)) {
      if (attributes.has(attr.name)) continue;

      if (
        element.localName === "img" &&
        attr.name === "src" &&
        /^data:image\/(?:gif|png|jpe?g|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(
          attr.value,
        )
      )
        continue;
      element.removeAttribute(attr.name);
    }
  }

  return (
    '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><meta name="referrer" content="no-referrer"><style>html{background:white;color:black}img{max-width:100%}body{overflow-wrap:anywhere}</style>' +
    template.innerHTML
  );
}

export const frame = Mount.make(
  "StaticDocument",
  { args: { source: S.String } },
  (node: HTMLIFrameElement, { source }) =>
    Effect.sync(() => {
      node.srcdoc = preview(source);

      return Component.noop;
    }),
);
