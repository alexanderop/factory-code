import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize, sep } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const sources = ["shared", "server", "src"].flatMap((root) =>
  readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts"))
    .map((file) => root + "/" + file.split(sep).join("/")),
);

function forbidden(file: string, target: string) {
  if (file.startsWith("shared/"))
    return !target.startsWith("shared/") && target !== "effect";

  if (file.startsWith("server/")) {
    if (target.startsWith("src/")) return true;

    if (
      file.startsWith("server/adapters/") ||
      ["server/engine.ts", "server/main.ts", "server/runner.ts"].includes(file)
    )
      return false;

    return (
      target.startsWith("server/adapters/") ||
      /^server\/(engine|main|runner)\.ts$/.test(target) ||
      (target.startsWith("node:") && target !== "node:crypto")
    );
  }

  if (target.startsWith("server/") || target.startsWith("node:")) return true;

  if (file.startsWith("src/components/"))
    return target.startsWith("src/") && !target.startsWith("src/components/");

  if (file === "src/main.ts" || file.startsWith("src/adapters/")) return false;

  return target.startsWith("src/adapters/") || target === "src/main.ts";
}

it("keeps contracts, feature logic and reusable controls independent of concrete adapters", () => {
  const errors: string[] = [];

  for (const file of sources) {
    const source = readFileSync(file, "utf8");

    for (const { fileName } of ts.preProcessFile(source, true, true)
      .importedFiles) {
      const target = fileName.startsWith(".")
        ? normalize(join(dirname(file), fileName))
            .split(sep)
            .join("/")
        : fileName;

      if (forbidden(file, target)) errors.push(file + " imports " + target);
    }
  }

  expect(errors).toEqual([]);
});

it("keeps Elm state transitions independent of browser and network globals", () => {
  const errors: string[] = [];

  const globals = new Set([
    "window",
    "document",
    "localStorage",
    "navigator",
    "fetch",
    "EventSource",
    "sessionStorage",
  ]);

  for (const file of sources) {
    if (
      !file.startsWith("src/") ||
      !/\/(model|update|actionResult|commands|shortcuts|edit|setup)\.ts$/.test(
        file,
      )
    )
      continue;

    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
    );

    function check(node: ts.Node) {
      if (ts.isIdentifier(node) && globals.has(node.text))
        errors.push(file + " reads " + node.text);
      ts.forEachChild(node, check);
    }

    check(source);
  }

  expect(errors).toEqual([]);
});

it("keeps component corners responsive to the selected theme", () => {
  const fixed: string[] = [];

  for (const path of readdirSync("src", {
    recursive: true,
    encoding: "utf8",
  })) {
    if (!/\.(css|ts)$/.test(path)) continue;
    const source = readFileSync(join("src", path), "utf8");

    const pattern = path.endsWith(".css")
      ? /border-radius:\s*\d+(?:\.\d+)?px/
      : /tw:rounded-\[\d+px\]/;

    if (pattern.test(source)) fixed.push(path);
  }

  expect(fixed).toEqual([]);
});
