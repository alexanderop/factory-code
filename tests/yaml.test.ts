import { describe, expect, it } from "vitest";
import { readFactory } from "../server/adapters/projects/factory.ts";
import { completeYaml } from "../src/features/studio/yaml/completion.ts";
import { tokensFor } from "../src/features/studio/yaml/tokens.ts";

const example = readFactory("tests/fixtures/example")!;
const starter = readFactory("starter")!;

function at(source: string, explicit = true, workers = example.workers) {
  const pos = source.indexOf("¦");

  return completeYaml(source.replace("¦", ""), pos, explicit, workers);
}

function labels(source: string, explicit = true, workers = example.workers) {
  return (
    at(source, explicit, workers)?.options.map((option) => option.label) ?? []
  );
}

function apply(source: string, label: string) {
  const result = at(source)!;
  const option = result.options.find((option) => option.label === label)!;
  const text = source.replace("¦", "");

  return (
    text.slice(0, result.from) + String(option.apply) + text.slice(result.to)
  );
}

describe("factory YAML suggestions", () => {
  it("suggests project runner settings inside the extension", () => {
    expect(labels("x-factory-code:\n  environments:\n    ¦")).toEqual(
      expect.arrayContaining(["allow", "recommend"]),
    );
    expect(labels("x-factory-code:\n  github:\n    ¦")).toEqual(
      expect.arrayContaining(["workflow", "input"]),
    );
  });
  it("offers hook sources in the factory and worker defaults", () => {
    expect(labels("hooks:\n  - ¦")).toEqual(
      expect.arrayContaining(["format", "path", "repository", "strict"]),
    );
    expect(labels("workerDefaults:\n  hooks:\n    - format: ¦")).toEqual([
      "factory-code",
    ]);
    expect(labels("hooks:\n  - repository: {¦}")).toContain("owner");
  });
  it("uses the current scope's workers and the local harnesses", () => {
    const worker = "blueprint:\n  stages:\n    build:\n      worker: ¦";
    expect(labels(worker)).toContain("investigator");
    expect(labels(worker, true, starter.workers)).not.toContain("investigator");
    expect(labels("blueprint:\n  worker: ¦")).toEqual(["foreman"]);
    expect(labels("workerDefaults: {harness: {type: ¦}}")).toEqual([
      "codex",
      "claude-code",
    ]);
    expect(labels("schemaVersion: ¦")).toEqual(["0.2.0"]);
  });
  it("looks up stages after the cursor and reserves end for outgoing routes", () => {
    const draft = example.source.replace("    verify:", "    check_docs:");
    expect(labels(draft.replace("to: reproduce", "to: ¦"))).toEqual([
      "reproduce",
      "fix",
      "review",
      "check_docs",
    ]);
    expect(
      labels(draft.replace("to: verify", "to: [{stage: ¦, when: Ready}]")),
    ).toEqual(["reproduce", "fix", "review", "check_docs", "end"]);
    expect(
      apply("blueprint:\n  start: {to: ¦}\n  stages:\n    'true': {}", "true"),
    ).toContain('to: "true"');
  });
  it("offers a starter and missing fields, including fields defined after the cursor", () => {
    expect(labels("¦")).toContain("factory");
    expect(labels("na¦", false)).toContain("name");
    const names = labels('schemaVersion: "0.2.0"\nwo¦\nname: Test');
    expect(names).toContain("workerDefaults");

    for (const key of ["factory", "name", "schemaVersion", "alias"])
      expect(names).not.toContain(key);
  });
  it("preserves values, existing quotes, whitespace and partial suffixes", () => {
    expect(apply("sche¦ma: '0.2.0' # v", "schemaVersion")).toBe(
      "schemaVersion: '0.2.0' # v",
    );
    expect(apply("schemaVersion: ¦", "0.2.0")).toBe('schemaVersion: "0.2.0"');
    expect(apply("schemaVersion:¦", "0.2.0")).toBe('schemaVersion: "0.2.0"');
    expect(apply("schemaVersion: '0.¦'", "0.2.0")).toBe(
      "schemaVersion: '0.2.0'",
    );
    expect(apply('schemaVersion: "0.¦', "0.2.0")).toBe(
      'schemaVersion: "0.2.0"',
    );
    expect(apply("repositories: [{owner: org, de¦}]", "deferred")).toBe(
      "repositories: [{owner: org, deferred: }]",
    );
  });
  it("resolves list items, variants, references, booleans and examples", () => {
    expect(labels("repositories:\n  - na¦")).toContain("owner");
    expect(labels("repositories:\n  - deferred: ¦", false)).toEqual([
      "true",
      "false",
    ]);
    expect(labels("codeForges:\n  - gi¦")).toContain("github");
    expect(labels("codeForges: [github, git¦]")).toContain("gitlab");
    expect(
      labels("codeForges: [gitlab]\nrepositories: [{codeForge: ¦}]"),
    ).toEqual(["gitlab"]);
    expect(labels("workerDefaults: {harness: {type: ¦}}")).toContain("codex");
    expect(
      labels("workerDefaults:\n  harness:\n    auth:\n      source: ¦"),
    ).toEqual(["secret", "environment"]);
    expect(
      labels(
        "secrets: [TOOLS]\nworkerDefaults: {harness: {auth: {secretName: ¦}}}",
      ),
    ).toEqual(["TOOLS"]);
    expect(
      labels("blueprint:\n  stages:\n    build:\n      prompt:\n        fi¦"),
    ).toEqual(["file"]);
  });
  it("filters conflicts and repeated fields", () => {
    expect(labels("workerDefaults:\n  model: test\n  ¦")).not.toContain(
      "harness",
    );
    expect(
      labels("workerDefaults: {harness: {auth: {source: environment, ¦}}}"),
    ).toEqual([]);
    expect(labels("mcpServers:\n  local:\n    command: test\n    ¦")).toEqual([
      "args",
      "env",
    ]);

    const stage = labels(
      "blueprint:\n  stages:\n    foo:\n      ¦\n      prompt: Test",
    );

    expect(stage).toContain("gates");

    for (const k of ["prompt", "stages", "start"])
      expect(stage).not.toContain(k);
  });
  it("does not interrupt typing prompts, comments, indentation or arbitrary data", () => {
    for (const text of [
      "# sc¦",
      "name: Test # wo¦",
      "description: |\n  worker¦",
      "description: hello ¦",
      "x-custom: {worker: ¦}",
      "mcpServers: {envtest: {env: {worker: ¦}}}",
      "blueprint:\n  stages:\n    test:\n      prompt: >\n        to: ¦",
    ])
      expect(labels(text), text).toEqual([]);
    expect(labels("workerDefaults:\n  ¦", false)).toEqual([]);
    expect(labels("schemaVersion:¦", false)).toEqual([]);
  });
});

describe("factory YAML highlighting and help", () => {
  it("recognizes fields in the starter and the fixture and links targets to definitions", () => {
    for (const { source } of [starter, example]) {
      const tokens = tokensFor(source);
      expect(tokens.filter((t) => t.kind === "unknown")).toEqual([]);
      expect(
        tokens.find((t) => t.help.path === "schemaVersion")?.help.status,
      ).toBe("Required");
      expect(tokens.find((t) => t.kind === "worker")?.help.path).toBe(
        "blueprint.worker",
      );

      for (const token of tokens.filter((t) => t.kind === "reference")) {
        const label = source.slice(token.from, token.to);
        expect(source.slice(token.help.target!.pos)).toMatch(
          new RegExp("^" + label + ":"),
        );
      }
    }
  });
  it("handles incomplete documents, unknown keys and extension values", () => {
    const source =
      "name: test\nx-custom: {worker: xxx}\nconstructor: value\nworkerDefaults: {harness: ";

    const tokens = tokensFor(source);
    expect(tokens.find((t) => t.help.name === "constructor")?.kind).toBe(
      "unknown",
    );
    expect(
      tokens.find((t) => t.help.path === "x-custom.worker")?.help.status,
    ).toBe("Extension");
    expect(tokens.find((t) => t.help.name === "harness")?.help.status).toBe(
      "Conditional",
    );
  });
});
