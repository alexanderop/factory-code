import { describe, it, expect } from "vitest";
import { parseDocument, parse } from "yaml";
import {
  previewPath,
  updateRoutes,
  removeStage,
} from "../src/features/studio/routing.ts";

const fixture = `blueprint:
  start: {to: intake}
  stages:
    intake:
      to:
        - {stage: build, when: small, x-note: fast} # priority
        - {stage: build, when: standard}
        - {stage: end, when: Otherwise}
    build:
      to: [{stage: intake, when: rework}, {stage: end, when: pass}]
`;

describe("ordered routes", () => {
  it("tracks the selected rule even if two routes lead to the same stage", () => {
    const doc = parseDocument(fixture);
    expect(previewPath(doc, [1, 0, 0, 1]).steps.map((e) => e.when)).toEqual([
      "",
      "standard",
      "rework",
      "small",
      "pass",
    ]);
  });
  it("keeps rule metadata and comments on reorder, inserts before a fallback", () => {
    const moved = updateRoutes(parseDocument(fixture), "intake", "down", 0);
    expect(moved).toContain("# priority");
    const extra = updateRoutes(parseDocument(moved), "intake", "add");
    expect(parse(extra).blueprint.stages.intake.to).toEqual([
      { stage: "build", when: "standard" },
      { stage: "build", when: "small", "x-note": "fast" },
      { stage: "end", when: "" },
      { stage: "end", when: "Otherwise" },
    ]);
  });
  it("requires an explicit action to discard the last condition", () => {
    const one = parseDocument(
      updateRoutes(parseDocument(fixture), "build", "remove", 0),
    );

    expect(one.getIn(["blueprint", "stages", "build", "to", 0, "when"])).toBe(
      "pass",
    );
    expect(() => removeStage(one, ["intake", "build"], "build")).toThrow(
      /unconditional/,
    );
    expect(
      parse(updateRoutes(one, "build", "always")).blueprint.stages.build.to,
    ).toBe("end");
  });
  it("never follows an invalid entry point or empty condition", () => {
    for (const to of [
      "end",
      "missing",
      "[{stage: build, when: ''}]",
      "[{stage: end, when: pass}]",
    ]) {
      expect(
        previewPath(
          parseDocument(fixture.replace("to: intake", "to: " + to)),
          [0],
        ).steps,
      ).toEqual([]);
    }
  });
});
