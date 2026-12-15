import type { Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";

export const minimum = 208;
const defaultWidth = 256;

export function maximum(viewport: number) {
  return Math.max(minimum, viewport - 640);
}

export function clampWidth(width: number, viewport: number) {
  return Math.round(Math.max(minimum, Math.min(maximum(viewport), width)));
}

export function toggleSidebar(m: Model): Model {
  return m.narrow
    ? { ...m, mobileSidebar: !m.mobileSidebar }
    : { ...m, side: !m.side };
}

export function sidebarWidth(m: Model) {
  if (m.narrow) return m.mobileSidebar ? defaultWidth : 0;

  if (m.sidebarPreview === 0 || (m.sidebarPreview === null && !m.side))
    return 0;

  return clampWidth(
    m.sidebarPreview ?? (m.layout.width || defaultWidth),
    m.viewport,
  );
}

export function resizeHandle(h: H, m: Model, width: number) {
  return h.div
    .key("sidebar-edge")
    .class(
      "sidebar-edge",
      !width && "collapsed-edge",
      m.sidebarPreview !== null && "dragging",
    )
    .attrs({
      role: "separator",
      tabindex: "0",
      "aria-label": "Resize sidebar",
      "aria-orientation": "vertical",
      "aria-valuemin": "0",
      "aria-valuemax": String(maximum(m.viewport)),
      "aria-valuenow": String(width),
      "aria-valuetext": width ? width + " pixels" : "Hidden",
      title: width
        ? "Drag to resize · Double-click to reset · Enter to hide"
        : "Show sidebar · Click, drag or press Enter",
    })
    .attr("aria-controls", width ? "thread-sidebar" : undefined)
    .attr("inert", m.modal ? "" : undefined);
}
