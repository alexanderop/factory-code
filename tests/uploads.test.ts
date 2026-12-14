import { it, expect, afterEach } from "vitest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  readdirSync,
} from "node:fs";
import { uploads } from "../server/adapters/uploads.ts";
import {
  attachmentProblem,
  imageLimit,
  uploadLimit,
} from "../shared/uploads.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const home = mkdtempSync(join(tmpdir(), "factory-code-uploads-"));
  roots.push(home);

  return { home, storage: uploads(home) };
}

async function* bytes(text: string) {
  yield Buffer.from(text);
}

it("validates names, size, content, claimed metadata and the stored file", async () => {
  const { storage, home } = fixture();
  await expect(storage.save(bytes("x"), "../other", 1)).rejects.toThrow(/name/);
  await expect(
    storage.save(bytes("x"), "too-large", uploadLimit + 1),
  ).rejects.toThrow(/2 GiB/);
  await expect(storage.save(bytes("x"), "short", 2)).rejects.toThrow(
    /Incomplete/,
  );
  await expect(storage.save(bytes("xyz"), "long", 1)).rejects.toThrow(
    /declared length/,
  );
  expect(readdirSync(join(home, "uploads"))).toEqual([]);
  const file = await storage.save(bytes("<b>test</b>"), "résumé.png", 11);
  expect(file.type).toBe("text/plain");
  const [path] = storage.verify([file]);
  expect(readFileSync(path, "utf8")).toBe("<b>test</b>");
  expect(() => storage.verify([{ ...file, name: "renamed" }])).toThrow(
    /details changed/,
  );
  expect(() => storage.verify([{ ...file, id: "../credentials" }])).toThrow(
    /identifier/,
  );
  unlinkSync(path);
  symlinkSync(join(home, "outside"), path);
  expect(() => storage.verify([file])).toThrow(/unavailable/);
});

it("enforces 100 files, 10 MiB per image and 80 MiB of images per turn", () => {
  const files = Array.from({ length: 101 }, (_, index) => ({
    id: String(index),
    name: "file",
    type: "image/png",
    size: imageLimit,
  }));

  expect(attachmentProblem(files)).toMatch(/100/);
  expect(attachmentProblem(files.slice(0, 8))).toBe("");
  expect(attachmentProblem(files.slice(0, 9))).toMatch(/80 MiB/);
  expect(attachmentProblem([{ ...files[0], size: imageLimit + 1 }])).toMatch(
    /10 MiB/,
  );
});

it("prunes abandoned uploads after a day", async () => {
  const { storage } = fixture();
  const file = await storage.save(bytes(""), "empty", 0);
  storage.prune([]);
  expect(storage.read(file.id).file).toEqual(file);
  storage.prune([], Date.now() + 25 * 3600000);
  expect(() => storage.read(file.id)).toThrow(/expired/);
});
