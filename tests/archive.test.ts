import { describe, it, expect } from "vitest";
import { packTar } from "modern-tar";
import {
  mkdtempSync,
  realpathSync,
  writeFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDocument } from "../server/adapters/files.ts";
import {
  archiveEntries,
  entryLimit,
  documentKind,
  headerMatches,
} from "../shared/documents.ts";
import { catalog, normalize, rows } from "../src/features/archive/catalog.ts";
import { decode, Locked } from "../src/features/archive/decode.ts";
import {
  compress,
  zipFixture,
  note,
  tarFixture,
  secret,
} from "./archiveFixture.ts";

describe("archive directories", () => {
  it("normalizes separators and confines every entry to a virtual path", () => {
    expect(normalize("/a//./b\\folder/")).toBe("a/b/folder");

    for (const path of [
      "../top",
      "not/../here",
      "a/..",
      "C:/system",
      "a\0.txt",
      "my\u202efile",
      "a/".repeat(65),
      "a".repeat(1025),
    ]) {
      expect(normalize(path)).toBe("");
    }
  });
  it("derives folders, filters recursively and keeps only the last copy", async () => {
    const files = catalog();

    for (const name of [
      "b",
      "a/c/10.txt",
      "a/c/2.txt",
      "a/c/2.txt",
      "d/z",
      "../outside",
    ]) {
      files.count();
      files.add(
        name,
        name.length,
        undefined,
        false,
        async () => new Blob([name]),
      );
    }

    const { items, skipped } = files.list();
    expect(skipped).toBe(1);
    expect(rows(items, "", "").map((f) => f.path)).toEqual(["a", "d", "b"]);
    expect(rows(items, "a/", "").map((f) => f.path)).toEqual(["a/c"]);
    expect(rows(items, "a/", "TXT").map((f) => f.path)).toEqual([
      "a/c/2.txt",
      "a/c/10.txt",
    ]);
    expect(rows(items, "d/", "TXT")).toHaveLength(0);
    await expect(files.read("../outside", "")).rejects.toThrow("unavailable");
  });
  it("checks entry counts before trusting directory data", () => {
    const files = catalog();

    for (let i = 0; i < archiveEntries; i++) files.count();
    expect(() => files.count()).toThrow("2,048");
  });
});

describe("read-only archive members", () => {
  it("opens JAR, regular, AES and legacy ZIP entries without extracting them", async () => {
    const bytes = await zipFixture();
    const files = await decode("demo.JAR", new Blob([bytes]));
    expect(await (await files.read("docs/guide.txt", "")).text()).toBe(note);

    for (const path of ["private.txt", "legacy.txt"]) {
      await expect(files.read(path, "")).rejects.toBeInstanceOf(Locked);
      await expect(files.read(path, "wrong")).rejects.toThrow();
      expect((await files.read(path, secret)).size).toBeGreaterThan(0);
    }

    await expect(files.read("empty", "")).rejects.toThrow("unavailable");
    await expect(
      decode("a.zip", new Blob([bytes.subarray(0, 12)])),
    ).rejects.toThrow();
  });
  it("resolves TAR hard links inside the archive and ignores symlinks", async () => {
    const tar = await tarFixture();

    for (const [name, blob] of [
      ["notes.tar", tar],
      ["notes.tgz", await compress(tar)],
      ["notes.gz", await compress(tar)],
    ] as const) {
      const files = await decode(name, blob);
      expect(files.list().skipped).toBe(1);
      expect(await (await files.read("backup", "")).text()).toBe(note);
      await expect(files.read("shortcut", "")).rejects.toThrow("unavailable");
    }
  });
  it("skips oversized TAR bodies and retains later entries", async () => {
    const large = new Uint8Array(entryLimit + 1);

    const tar = await packTar([
      { header: { name: "big", size: large.length }, body: large },
      { header: { name: "small", size: 2 }, body: "ok" },
    ]);

    const files = await decode("items.tar", new Blob([tar]));
    await expect(files.read("big", "")).rejects.toThrow("10 MiB");
    expect(await (await files.read("small", "")).text()).toBe("ok");
    tar[2] ^= 1;
    await expect(decode("invalid.tar", new Blob([tar]))).rejects.toThrow(
      "header",
    );
  });
  it("bounds actual gzip output, validates integrity and reads concatenated members", async () => {
    const part = await compress(new Blob(["hello"]));
    const files = await decode("dir/readme.txt.gz", new Blob([part, part]));
    expect(await (await files.read("readme.txt", "")).text()).toBe(
      "hellohello",
    );
    const truncated = part.slice(0, part.size - 6);
    await expect(decode("broken.gz", truncated)).rejects.toThrow();
    const large = await compress(new Blob([new Uint8Array(2 * 1024 * 1024)]));
    await expect(decode("large.gz", large)).rejects.toThrow("expansion limit");
  });
  it("keeps the original path and signature checks for workspace files", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-archive-")));

    try {
      const data = await zipFixture();
      writeFileSync(join(root, "test.zip"), data);
      writeFileSync(join(root, "other.tar"), data);
      symlinkSync("test.zip", join(root, "link.zip"));
      expect(documentKind("test.TAR.GZ")).toBe("gzip");
      expect(headerMatches("zip", data)).toBe(true);
      expect(() => openDocument(root, "other.tar", true)).toThrow("header");
      expect(() => openDocument(root, "link.zip", true)).toThrow();
      expect(() => openDocument(root, "../test.zip", true)).toThrow();
      const { stream, type } = openDocument(root, "test.zip", true);
      expect(type).toBe("application/octet-stream");
      const chunks: Buffer[] = [];

      for await (const chunk of stream) chunks.push(chunk);
      expect(Buffer.concat(chunks)).toEqual(data);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
