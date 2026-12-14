import { describe, it, expect, afterEach } from "vitest";
import {
  linkSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDocument } from "../server/adapters/files.ts";
import { documentLimit } from "../shared/documents.ts";
import { git } from "../server/adapters/workspace.ts";
import {
  layout,
  density,
  anchor,
  project,
  pageAt,
} from "../src/features/pdf/layout.ts";
import { scan } from "../src/features/pdf/search.ts";
import { manual } from "./pdfFixture.ts";

describe("PDF access", () => {
  const dirs: string[] = [];

  function folder() {
    const dir = realpathSync(
      mkdtempSync(join(tmpdir(), "factory-code-pdf-test-")),
    );

    dirs.push(dir);

    return dir;
  }

  afterEach(() => {
    for (const root of dirs.splice(0))
      rmSync(root, { recursive: true, force: true });
  });

  it("streams a workspace PDF exactly and excludes ignored files and links", async () => {
    const root = folder();
    git(root, "init", "-b", "main");
    const pdf = manual();
    const file = join(root, "field guide.PDF");
    writeFileSync(file, pdf);
    const { size, stream, type } = openDocument(root, "field guide.PDF");
    const chunks: Buffer[] = [];

    for await (const chunk of stream) chunks.push(chunk);
    expect(type).toBe("application/pdf");
    expect(size).toBe(pdf.length);
    expect(Buffer.concat(chunks)).toEqual(pdf);
    writeFileSync(join(root, ".gitignore"), "blocked.pdf\n");
    writeFileSync(join(root, "blocked.pdf"), pdf);
    symlinkSync(file, join(root, "alias.pdf"));
    linkSync(file, join(root, "shared.pdf"));
    expect(() => openDocument(root, "blocked.pdf")).toThrow(/workspace/);
    expect(() => openDocument(root, "../field guide.PDF")).toThrow(/workspace/);
    expect(() => openDocument(root, "alias.pdf")).toThrow(/links/);
    expect(() => openDocument(root, "shared.pdf")).toThrow(/links/);
  });
  it("checks the format and size of plain folder PDFs before streaming", () => {
    const root = folder();
    const file = join(root, "guide.pdf");
    writeFileSync(file, "no");
    expect(() => openDocument(root, "guide.pdf", true)).toThrow(/not a PDF/);
    expect(() => openDocument(root, "guide.txt", true)).toThrow(/Choose a PDF/);
    writeFileSync(file, manual(1));
    truncateSync(file, documentLimit + 1);
    expect(() => openDocument(root, "guide.pdf", true)).toThrow(/64 MiB/);
  });
});

describe("PDF reader", () => {
  it("keeps the same page coordinates during zoom and centers narrow pages", () => {
    const sizes = [
      { width: 360, height: 720 },
      { width: 720, height: 540 },
    ];

    const fit = layout(sizes, 748, 0);
    expect(fit.pages[0].left).toBe(194);
    expect(fit.pages[1].width).toBe(720);
    const spot = anchor(fit.pages, 0, 194, fit.pages[1].top + 270);
    expect(spot).toMatchObject({ index: 1, x: 0.25, y: 0.5 });
    const zoom = layout(sizes, 748, 2);
    expect(project(zoom.pages, spot)).toEqual({
      left: 374,
      top: zoom.pages[1].top + 540,
    });
    expect(pageAt(zoom.pages, zoom.height + 50)).toBe(1);
    expect(pageAt(zoom.pages, -5)).toBe(0);
  });
  it("bounds pixel buffers and keeps the final page scrollable", () => {
    const size = { width: 4000, height: 5000 };

    const view = layout(
      Array.from({ length: 3000 }, () => size),
      800,
      6,
    );

    expect(view.height).toBeLessThanOrEqual(30_000_014);
    const box = view.pages[0];
    const dpr = density(box, 3);
    expect(box.width * box.height * dpr * dpr).toBeLessThanOrEqual(6000001);
    expect(box.width * dpr).toBeLessThanOrEqual(8192);
  });
  it("looks up literal terms with variable spacing, case and bounded results", () => {
    expect(scan("Price: $1.00  (US)", "$1.00 (us)", 3, 5)).toEqual([
      { page: 3, start: 7, end: 18 },
    ]);
    expect(scan(".*.*.*", ".*", 0, 2)).toHaveLength(2);
    expect(scan("  ", " ", 0, 2)).toEqual([]);
  });
});
