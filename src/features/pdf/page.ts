import { TextLayer, type PDFPageProxy, type RenderTask } from "pdfjs-dist";
import { density, type Box } from "./layout.ts";
import { paint, type Hit } from "./search.ts";

export function viewport(page: PDFPageProxy, rotation: number, scale = 1) {
  const view = page.getViewport({
    scale,
    rotation: (page.rotate + rotation) % 360,
  });

  if (
    !Number.isFinite(view.width + view.height) ||
    view.width <= 0 ||
    view.height <= 0
  )
    throw Error("Invalid page size.");

  return view;
}

export function sheet(index: number, box: Box, rotation: number) {
  const node = document.createElement("div");
  node.className = "pdf-page";
  node.style.width = box.width + "px";
  node.style.height = box.height + "px";
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-label", "Page " + (index + 1));
  const text = document.createElement("div");
  text.className = "pdf-text";
  node.append(canvas, text);

  let task: RenderTask | undefined;
  let layer: TextLayer | undefined;
  let stopped = false;
  let spans: readonly HTMLElement[] = [];

  return {
    node,
    scale: box.scale,
    async draw(page: PDFPageProxy) {
      if (stopped) return;
      const view = viewport(page, rotation, box.scale);
      const ratio = density(view, window.devicePixelRatio);
      canvas.width = Math.max(1, Math.ceil(view.width * ratio));
      canvas.height = Math.max(1, Math.ceil(view.height * ratio));
      text.style.setProperty(
        "--total-scale-factor",
        String(view.scale * page.userUnit),
      );
      task = page.render({
        canvas,
        viewport: view,
        transform: [ratio, 0, 0, ratio, 0, 0],
      });
      layer = new TextLayer({
        container: text,
        viewport: view,
        textContentSource: page.streamTextContent(),
      });
      await Promise.all([task.promise, layer.render()]);
      spans = layer.textDivs;

      if (!stopped) node.dataset.rendered = "";
    },
    highlight(hits: readonly Hit[], selected: Hit | undefined) {
      return paint(spans, hits, selected);
    },
    remove() {
      stopped = true;
      task?.cancel();
      layer?.cancel();
      node.remove();
      canvas.width = canvas.height = 0;
    },
  };
}
