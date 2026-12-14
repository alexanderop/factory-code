import { shellEnvironment } from "../server/adapters/terminal.ts";
import {
  activeGroup,
  arrange,
  initialLayout,
  removeSlot,
  resize,
  selectSlot,
  validLayout,
  nextSlot,
  layoutOf,
} from "../src/features/terminal/layout.ts";
import { initial } from "../src/app/model.ts";

import { it, expect } from "vitest";
import { terminalLinks } from "../src/features/terminal/links.ts";

const find = (line: string) => terminalLinks(line, "/test repo");

it("keeps local server links and file locations separate at the printed offsets", () => {
  const line =
    "🍐 (src/one.ts:9:4), http://localhost:3000/page.txt ./lib/two.js#L3-L7.";

  expect(find(line)).toEqual([
    {
      index: line.indexOf("src"),
      text: "src/one.ts:9:4",
      path: "src/one.ts",
      location: { from: 9, to: 9, column: 4 },
    },
    {
      index: line.indexOf("http"),
      text: "http://localhost:3000/page.txt",
      url: "http://localhost:3000/page.txt",
    },
    {
      index: line.indexOf("./lib"),
      text: "./lib/two.js#L3-L7",
      path: "lib/two.js",
      location: { from: 3, to: 7, column: 0 },
    },
  ]);
});

it("resolves absolute paths and local file URLs only inside the checkout", () => {
  const path = "src/guide.ts";

  for (const line of [
    "at run (/test repo/src/guide.ts:12:8)",
    "file:///test%20repo/src/guide.ts#L12C8",
    "file://localhost/test%20repo/src/guide.ts:12:8",
  ]) {
    expect(find(line)).toMatchObject([
      { path, location: { from: 12, to: 12, column: 8 } },
    ]);
  }

  for (const line of [
    "../private.key",
    "docs/../other.js",
    "/test repo2/file.ts",
    "/test repo/../key.txt",
    "~/.ssh/id.pub",
    ".git/config:3",
    "file://remote/test%20repo/src/a.ts",
    "file:///test%20repo/%2e%2e/a.ts",
    "file:///test%20repo/%ZZ.ts",
    "https://example.com/docs/index.ts",
    "Node.js README.md 127.0.0.1:8080",
    "\\\\host\\share\\app.ts",
  ]) {
    expect(find(line), line).toEqual([]);
  }
});

it("understands diagnostic formats and preserves spaces in quoted names", () => {
  for (const [text, path, column] of [
    ['  File "data (1).py", line 7, in main', "data (1).py", 0],
    ['"docs/new file.md":7:9', "docs/new file.md", 9],
    ["'docs/notes [draft].md:7-7'", "docs/notes [draft].md", 0],
    ["run.sh: line 7: error", "run.sh", 0],
    ["src/start.ts(7,11): error", "src/start.ts", 11],
    ["Error at ./frontend/見本.ts:7", "frontend/見本.ts", 0],
  ] as const) {
    expect(find(text), text).toMatchObject([
      { path, location: { from: 7, to: 7, column } },
    ]);
  }
});

it("normalizes separators inside a Windows checkout", () => {
  for (const text of [
    "src\\test.ts:5",
    "C:\\Code Space\\src\\test.ts:5",
    "C:/Code Space/src/test.ts:5",
    "file:///C:/Code%20Space/src/test.ts:5",
  ]) {
    expect(terminalLinks(text, "C:\\Code Space")).toMatchObject([
      { path: "src/test.ts", location: { from: 5, to: 5, column: 0 } },
    ]);
  }

  expect(terminalLinks("D:\\other\\test.ts:5", "C:\\root")).toEqual([]);
});

it("splits beside the focused shell, rotates and detaches without reusing a slot", () => {
  const two = arrange(initialLayout(), "Horizontal");
  const three = arrange(selectSlot(two, "1"), "Vertical");
  expect(activeGroup(three)).toEqual({
    slots: ["1", "3", "2"],
    vertical: true,
    dividers: [333, 667],
  });
  const four = arrange(three, "Horizontal");
  expect(activeGroup(four).slots).toEqual(["1", "3", "4", "2"]);
  expect(arrange(four, "Horizontal")).toEqual(four);
  const rotated = arrange(four, "Rotate");
  expect(activeGroup(rotated).vertical).toBe(true);
  const separate = arrange(rotated, "Detach");
  expect(separate.groups.map((g) => g.slots)).toEqual([["1", "3", "2"], ["4"]]);
  expect(nextSlot(separate)).toBe("5");
  expect(removeSlot(separate, "4")?.active).toBe("1");
  expect(removeSlot(initialLayout(), "1")).toBeUndefined();
});

it("clamps neighboring dividers and rejects inconsistent stored groups", () => {
  const layout = arrange(arrange(initialLayout(), "Horizontal"), "Horizontal");
  const left = resize(layout, 0, 1000);
  expect(activeGroup(left).dividers).toEqual([547, 667]);
  expect(activeGroup(resize(left, 1, -1)).dividers).toEqual([547, 667]);
  expect(activeGroup(resize(left, 0, null)).dividers).toEqual([334, 667]);
  expect(validLayout(left)).toBe(true);
  expect(
    validLayout({ ...layout, groups: [...layout.groups, ...layout.groups] }),
  ).toBe(false);
  expect(validLayout({ ...layout, active: "5" })).toBe(false);
  expect(
    validLayout({
      ...layout,
      groups: [{ ...activeGroup(layout), dividers: [-120, 500] }],
    }),
  ).toBe(false);
});

it("recovers live shells in a new browser and ignores layouts from old checkouts", () => {
  const state = {
    ...initial,
    thread: "one",
    terminals: { one: initialLayout("moved") },
    runningShells: [
      { id: "one", slot: "4" },
      { id: "two", slot: "1" },
      { id: "one", slot: "6" },
    ],
  } as const;

  const layout = layoutOf(state);
  expect(layout.active).toBe("4");
  expect(layout.groups.map((g) => g.slots)).toEqual([["4"], ["6"]]);
  expect(arrange(layout, "New").active).toBe("1");
  expect(layoutOf({ ...state, thread: "other" })).toEqual(initialLayout());
});

it("never collides with existing slots across the server's 24 shell limit", () => {
  let layout = initialLayout();

  for (let i = 1; i < 24; i++) layout = arrange(layout, "New");
  expect(layout.groups.length).toBe(24);
  expect(validLayout(layout)).toBe(true);
  expect(arrange(layout, "New")).toBe(layout);
  expect(arrange(layout, "Horizontal")).toBe(layout);
  expect(nextSlot(removeSlot(layout, "18")!)).toBe("18");
});

it("limits fish startup flags to the terminal and respects explicit feature choices", () => {
  const env = { fish_features: "qmark-noglob" };
  expect(shellEnvironment("sh", env)).toBe(env);
  expect(shellEnvironment("/usr/bin/fish", env).fish_features).toBe(
    "qmark-noglob,no-query-term",
  );
  expect(env.fish_features).toBe("qmark-noglob");
  expect(shellEnvironment("fish", {}).fish_features).toBe("no-query-term");

  for (const choice of ["query-term", "other,no-query-term"]) {
    expect(
      shellEnvironment("fish", { fish_features: choice }).fish_features,
    ).toBe(choice);
  }
});
