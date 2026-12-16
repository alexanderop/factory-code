import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { browseFolders } from "../server/adapters/projects/browse.ts";
import {
  completion,
  matchingProjects,
} from "../src/features/projects/state.ts";

it("ranks project names ahead of path matches and only uses the current project to break ties", () => {
  const projects = [
    { id: "1", name: "toolkit", path: "/work/toolkit" },
    { id: "2", name: "tools", path: "/other/tools" },
    { id: "3", name: "dashboard", path: "/tools/dashboard" },
    { id: "4", name: "tool", path: "/work/tool" },
  ];

  const ids = (query: string) =>
    matchingProjects(projects, "2", query).map((p) => p.id);

  expect(ids("TOOL")).toEqual(["4", "2", "1", "3"]);
  expect(ids("work tkt")).toEqual(["1"]);
  expect(ids("tshd")).toEqual([]);
  expect(ids("")[0]).toBe("2");
  expect(matchingProjects(projects, "2", "", ["4"]).map((p) => p.id)).toEqual([
    "2",
    "4",
    "1",
    "3",
  ]);
  expect(
    matchingProjects(projects, "2", "tool", ["3"]).map((p) => p.id),
  ).toEqual(["4", "2", "1", "3"]);
});

it("completes folders relative to the project and home and finds siblings without scanning descendants", async () => {
  const home = await mkdtemp(join(tmpdir(), "factory-browse-"));

  try {
    const path = join(home, "team", "work");
    await mkdir(path, { recursive: true });

    for (const dir of ["App-one", "App-two", ".secret"])
      await mkdir(join(path, dir));
    await mkdir(join(home, "team", "orchard"));
    await writeFile(join(path, "App-file"), "");

    const browse = (input: string) =>
      browseFolders(
        { input, project: "current" },
        [{ id: "current", path }],
        home,
      );

    expect((await browse("~")).entries).toEqual([
      { name: "team", path: "~/team" },
    ]);
    expect((await browse(".")).entries.map((e) => e.name)).toEqual([
      "App-one",
      "App-two",
    ]);
    expect((await browse("./.s")).entries[0]?.name).toBe(".secret");
    expect(completion(await browse("./ap"))).toBe("./App-");
    expect(completion(await browse("./app-t"))).toBe("./App-two/");
    expect(completion(await browse("../och"))).toBe("../orchard/");
    expect((await browse("orch")).entries[0]?.name).toBe("orchard");
    expect((await browse("App-one")).entries).toEqual([]);
    expect((await browse("~/missing/")).problem).toContain("unavailable");
    expect(
      (await browseFolders({ input: "../", project: "unknown" }, [], home))
        .problem,
    ).toContain("Select a project");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

it("does not complete from truncated suggestions", async () => {
  const home = await mkdtemp(join(tmpdir(), "factory-browse-limit-"));

  try {
    await Promise.all(
      Array.from({ length: 82 }, (_, i) => mkdir(join(home, "project-" + i))),
    );

    const listing = await browseFolders(
      { input: "~/p", project: "" },
      [],
      home,
    );

    expect(listing.entries).toHaveLength(80);
    expect(listing.more).toBe(true);
    expect(completion(listing)).toBe("");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
