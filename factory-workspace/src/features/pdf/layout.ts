export interface Size {
  width: number;
  height: number;
}

export interface Box extends Size {
  top: number;
  left: number;
  scale: number;
}

export interface Position {
  index: number;
  x: number;
  y: number;
  zoom: number;
}

const gutter = 14;

export function layout(sizes: readonly Size[], viewport: number, zoom: number) {
  const maxWidth = sizes.reduce((n, s) => Math.max(n, s.width), 1);
  const scale = zoom || Math.max(1, viewport - 2 * gutter) / maxWidth;

  const width = Math.max(
    viewport,
    Math.min(8192, maxWidth * scale) + 2 * gutter,
  );

  let top = gutter;

  const pages = sizes.map((size) => {
    const ratio = Math.min(
      scale,
      8192 / size.width,
      Math.min(12288, 30_000_000 / sizes.length - gutter) / size.height,
    );

    const w = ratio * size.width;
    const h = ratio * size.height;

    const page = {
      top,
      left: (width - w) / 2,
      width: w,
      height: h,
      scale: ratio,
    };

    top += h + gutter;

    return page;
  });

  return { pages, width, height: top };
}

export function pageAt(pages: readonly Box[], y: number) {
  let low = 0;
  let high = pages.length;

  while (low < high) {
    const mid = (low + high) >>> 1;

    if (pages[mid].top + pages[mid].height + gutter / 2 < y) low = mid + 1;
    else high = mid;
  }

  return Math.min(pages.length - 1, low);
}

export function anchor(
  pages: readonly Box[],
  zoom: number,
  left: number,
  top: number,
): Position {
  const index = pageAt(pages, top);
  const page = pages[index];

  return {
    index,
    zoom,
    x: (left - page.left) / page.width,
    y: (top - page.top) / page.height,
  };
}

export function project(pages: readonly Box[], spot: Position) {
  const page = pages[Math.min(spot.index, pages.length - 1)];

  return {
    left: page.left + spot.x * page.width,
    top: page.top + spot.y * page.height,
  };
}

export function density(box: Size, dpr: number) {
  return Math.min(
    Math.max(1, dpr),
    2,
    Math.sqrt(6000000 / (box.width * box.height)),
    8192 / box.height,
    8192 / box.width,
  );
}
