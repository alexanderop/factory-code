import { control } from "../../components/mountedButton.ts";
import { download } from "../viewer/binary.ts";

function snapshot(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");

  const scale = Math.min(
    2,
    4096 / Math.max(image.naturalWidth, image.naturalHeight),
  );

  canvas.width = Math.max(1, image.naturalWidth * scale);
  canvas.height = Math.max(1, image.naturalHeight * scale);
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);

  return canvas;
}

function expand(image: HTMLImageElement, signal: AbortSignal) {
  const dialog = document.createElement("dialog");
  dialog.className = "picture-dialog";
  dialog.setAttribute("aria-label", image.alt);
  const viewport = document.createElement("div");
  viewport.className = "picture-scroll scroll";
  const picture = new Image();
  picture.alt = image.alt;
  picture.src = image.src;
  const bar = document.createElement("div");
  bar.className = "md-bar";
  const title = document.createElement("span");
  title.textContent = image.alt;
  let zoom = 1;

  function resize(value: number) {
    zoom = Math.min(10, Math.max(1, value));

    const fit = Math.min(
      viewport.clientWidth / image.naturalWidth,
      viewport.clientHeight / image.naturalHeight,
    );

    picture.style.width = image.naturalWidth * fit * zoom + "px";
    viewport.scrollLeft = (picture.clientWidth - viewport.clientWidth) / 2;
    viewport.scrollTop = (picture.clientHeight - viewport.clientHeight) / 2;
  }

  bar.append(
    title,
    control("Zoom out", () => resize(zoom / 1.5)),
    control("Fit", () => resize(1)),
    control("Zoom in", () => resize(zoom * 1.5)),
    control("Close", () => dialog.close()),
  );
  let x = 0;
  let y = 0;
  picture.draggable = false;
  viewport.onpointerdown = (event) => {
    if (event.pointerType !== "mouse") return;
    viewport.setPointerCapture(event.pointerId);
    x = event.clientX + viewport.scrollLeft;
    y = event.clientY + viewport.scrollTop;
  };

  viewport.onpointermove = (event) => {
    if (
      !viewport.hasPointerCapture(event.pointerId) ||
      event.pointerType !== "mouse"
    )
      return;
    viewport.scrollTo(x - event.clientX, y - event.clientY);
  };

  viewport.append(picture);
  dialog.append(bar, viewport);
  document.body.append(dialog);
  const observer = new ResizeObserver(() => resize(zoom));
  const close = () => dialog.close();
  signal.addEventListener("abort", close);
  dialog.onclose = () => {
    observer.disconnect();
    signal.removeEventListener("abort", close);
    dialog.remove();
  };

  dialog.showModal();
  observer.observe(viewport);
  resize(1);
}

export function pictureTools(
  image: HTMLImageElement,
  bar: HTMLElement,
  signal: AbortSignal,
) {
  const open = () => expand(image, signal);

  const fullscreen = control("Expand", open);
  image.onclick = open;
  bar.append(fullscreen);
}

export function downloadPng(image: HTMLImageElement, name: string) {
  return control("Download PNG", () => {
    snapshot(image).toBlob((blob) => {
      if (blob) download(blob, name + ".png");
    });
  });
}

export function animationControl(image: HTMLImageElement) {
  const original = image.src;

  const toggle = control("Pause animation", () => {
    if (image.src === original) {
      image.src = snapshot(image).toDataURL();
      toggle.textContent = "Play animation";
    } else {
      image.src = original;
      toggle.textContent = "Pause animation";
    }
  });

  if (matchMedia("(prefers-reduced-motion: reduce)").matches) toggle.click();

  return toggle;
}
