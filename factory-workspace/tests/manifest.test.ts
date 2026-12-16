import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { readFactory } from "../server/adapters/projects/factory.ts";
import factorySchema from "../vendor/open-factory-spec/schemas/factory.schema.json" with { type: "json" };

const supported = factorySchema.properties.schemaVersion.const;
const source = readFileSync("starter/factory.yaml", "utf8");

it("explains a newer manifest before reporting any unfamiliar fields", () => {
  const draft = "futureField: true\n" + source.replace(supported, "0.10.0");
  expect(() => readFactory("starter", draft)).toThrow(
    `factory.yaml:2 · This project uses schemaVersion "0.10.0". This build supports "${supported}". Update Factory Code and reopen the project.`,
  );
});

it("directs older manifests to the supported spec", () => {
  expect(() =>
    readFactory("starter", source.replace(supported, "0.0.1")),
  ).toThrow(
    `schemaVersion "0.0.1". This build supports "${supported}". Update the manifest to Open Factory Spec ${supported}.`,
  );
});

it("explains where to add a missing version", () => {
  expect(() => readFactory("starter", "name: example")).toThrow(
    `Missing schemaVersion. Add 'schemaVersion: "${supported}"' at the top level.`,
  );
});

it("points to the unknown key even when its value starts on the next line", () => {
  const draft = source.replace(
    "workerDefaults:",
    "workerDefaults:\n  hookz:\n    - private-value",
  );

  expect(() => readFactory("starter", draft)).toThrow(
    /^factory.yaml:5 · Unknown field "workerDefaults.hookz". Check the spelling and placement\.$/,
  );
});

it("locates unknown root fields and missing nested fields", () => {
  expect(() => readFactory("starter", "hookz: []\n" + source)).toThrow(
    'factory.yaml:1 · Unknown field "hookz".',
  );
  expect(() =>
    readFactory("starter", source.replace("worker: developer", "")),
  ).toThrow('Missing required field "blueprint.stages.plan.worker".');
});
