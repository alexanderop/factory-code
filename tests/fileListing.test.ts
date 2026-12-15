import { expect, it } from "vitest";
import {
  fileListing,
  folderOf,
  matchOffsets,
} from "../src/features/files/listing.ts";

it("keeps the active directory and its child folders when search is cleared", () => {
  const paths = [
    "ui/docs/button.md",
    "ui/docs/text.md",
    "ui/button.ts",
    "app.ts",
  ];

  expect(fileListing(paths, "ui/", "  ").rows).toEqual([
    "ui/docs/",
    "ui/button.ts",
  ]);
  expect(folderOf("ui/docs/button.md")).toBe("ui/docs/");
  expect(folderOf("app.ts")).toBe("");
});

it("ranks filenames before directory hits and supports pasted paths, abbreviated queries and spaces", () => {
  const paths = [
    "README/lib.ts",
    "docs/longREADME.md",
    "docs/readme.md",
    "README.md",
    "src/TestFile.ts",
  ];

  expect(fileListing(paths, "ui/", "readme.md").rows).toEqual([
    "README.md",
    "docs/readme.md",
    "docs/longREADME.md",
  ]);
  expect(fileListing(paths, "", "READme").rows).toEqual([
    "docs/readme.md",
    "README.md",
    "docs/longREADME.md",
    "README/lib.ts",
  ]);
  expect(fileListing(paths, "", "  ./src/TestFile.ts ").rows).toEqual([
    "src/TestFile.ts",
  ]);
  expect(fileListing(paths, "", "@/src tsfl").rows).toEqual([
    "src/TestFile.ts",
  ]);
  expect([...matchOffsets("src/TestFile.ts", "tsfl")]).toEqual([4, 6, 8, 10]);
  expect([...matchOffsets("src/TestFile.ts", "srctsfl")]).toEqual([
    0, 1, 2, 4, 6, 8, 10,
  ]);
  expect([...matchOffsets("docs/docs.md", "docs")]).toEqual([5, 6, 7, 8]);
});

it("ranks all matches before limiting large directories", () => {
  const paths = [
    ...Array.from({ length: 210 }, (_, i) => "search/" + i + ".ts"),
    "src/search.ts",
  ];

  const results = fileListing(paths, "", "search");
  expect(results.count).toBe(211);
  expect(results.rows).toHaveLength(200);
  expect(results.rows[0]).toBe("src/search.ts");
});

it("prefers literal filenames with spaces and keeps the open file visible in large folders", () => {
  const paths = ["doc.txt", "do c.txt", "docs/do c.txt"];
  expect(fileListing(paths, "", "do c.txt").rows[0]).toBe("do c.txt");
  const files = Array.from({ length: 220 }, (_, i) => "src/file" + i + ".ts");
  const listing = fileListing(files, "src/", "", files[219]);
  expect(listing.rows).toHaveLength(200);
  expect(listing.rows).toContain(files[219]);
});
