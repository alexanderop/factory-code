import { describe, expect, it } from "vitest";
import { setupBrief, setupSuggestion } from "../src/features/studio/setup.ts";
import {
  harnessInstructions,
  setupSkill,
} from "../server/adapters/agents/harness.ts";

describe("local factory setup", () => {
  it.each([
    "Set up a local factory that checks my PRs",
    "setup a local factory",
    "Could you create a project factory for this repo?",
  ])("keeps the complete brief for %s", (message) => {
    expect(setupBrief(message)).toBe(message);
  });
  it.each([
    "Explain how to set up a local factory",
    "Build a local factory function",
    "Create a global factory",
    "Do not create a local factory",
    "/setup-factory-old",
    "Fix the factory tests",
  ])("leaves other messages alone: %s", (message) => {
    expect(setupBrief(message)).toBeUndefined();
  });
  it.each(["$", "/"])("supports %s as a prefix", (prefix) => {
    expect(setupSuggestion(prefix + "set")).toBe(prefix + "setup-factory");
    expect(setupBrief(prefix + "setup-factory")).toBe("");
    expect(setupBrief(prefix + "setup-factory\nFix bugs")).toBe("Fix bugs");
  });
  it("only advertises the project skill where it applies", () => {
    for (const cli of ["codex", "claude-code"]) {
      const guidance = harnessInstructions(cli);
      expect(guidance).toContain(setupSkill.summary);
      expect(guidance).not.toContain(setupSkill.instructions);
      expect(harnessInstructions(cli, "global")).not.toContain(
        setupSkill.summary,
      );
      expect(harnessInstructions(cli, "project")).toContain(
        "current local harness is " + cli,
      );
    }
  });
});
