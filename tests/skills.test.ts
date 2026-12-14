import { expect, it, vi, afterEach } from "vitest";
import {
  mkdirSync,
  writeFileSync,
  symlinkSync,
  realpathSync,
  rmSync,
  mkdtempSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { handoff } from "../server/domain/handoff.ts";
import { entry } from "../server/features/runs/events.ts";
import {
  codexCatalog,
  quoteCodexSkills,
} from "../server/adapters/agents/codexSkills.ts";
import {
  claudeInvocation,
  claudeSkills,
} from "../server/adapters/agents/claudeSkills.ts";
import { listSkills } from "../server/adapters/agents/skills.ts";
import { triggerAt } from "../src/features/context/state.ts";

const roots: string[] = [];

function fixture() {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "factory-code-skills-test-")),
  );

  roots.push(root);

  const cwd = join(root, "repo"),
    config = join(root, "personal");

  vi.stubEnv("CLAUDE_CONFIG_DIR", config);

  function put(path: string, text: string) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }

  const skill = (base: string, name: string, header: string) =>
    put(
      join(base, "skills", name, "SKILL.md"),
      "---\n" + header + "\n---\nBody secret",
    );

  const project = join(cwd, ".claude");

  return { cwd, config, put, project, skill };
}

afterEach(() => {
  vi.unstubAllEnvs();

  for (const path of roots.splice(0))
    rmSync(path, { recursive: true, force: true });
});

it("keeps earlier skills inert in Codex text handoffs while retaining the latest request", () => {
  const entries = [
    entry("", "request", "$earlier"),
    entry("", "result", "Try $suggestion"),
    entry("", "request", "Do $current now"),
  ];

  const result = handoff({ entries, id: "id", title: "skills" }, [], {
    quoteHistory: quoteCodexSkills,
  });

  expect(result.context).not.toMatch(/\$earlier|\$suggestion/);
  expect(result.context).toContain("\\u0024earlier");
  expect(result.context).toContain("$current");
  expect(entries[0].text).toBe("$earlier");
});

it("limits Codex results to enabled skills in the requested workspace", () => {
  const entry = {
    scope: "repo",
    description: "Secret\nbody",
    name: "docs",
    path: "/private",
    enabled: true,
  };

  const items = codexCatalog(
    {
      data: [
        { cwd: "one", skills: [{ ...entry, name: "other" }] },
        {
          cwd: "two",
          skills: [
            {
              ...entry,
              interface: { shortDescription: "Scan \n documentation" },
            },
            { ...entry, name: "hidden", enabled: false },
            entry,
            { ...entry, name: "../bad" },
            null,
          ],
        },
      ],
    },
    "two",
  );

  expect(items).toEqual([
    {
      name: "docs",
      description: "Scan documentation",
      scope: "project",
      manual: false,
    },
  ]);
});

it("reads personal, project, plugin and command metadata without exposing bodies", async () => {
  const { cwd, config, put, project, skill } = fixture();
  skill(config, "review", "description: Personal");
  skill(project, "review", "description: Project");
  skill(
    project,
    "write",
    "description: >\n  Generate\n  examples\ndisable-model-invocation: true",
  );
  skill(project, "off", "description: Disabled");
  skill(project, "hidden", "user-invocable: false");
  skill(project, "bad", "description: [broken");
  const plugin = join(config, "plugins", "cache", "inspector");
  skill(plugin, "docs", "description: Documentation");
  put(
    join(config, "plugins", "installed_plugins.json"),
    JSON.stringify({
      plugins: {
        "inspector@example": [{ scope: "user", installPath: plugin }],
      },
    }),
  );
  put(
    join(config, "settings.json"),
    JSON.stringify({
      enabledPlugins: { "inspector@example": true },
      skillOverrides: { off: "off" },
    }),
  );
  put(join(project, "commands", "db", "check.md"), "Body secret");
  symlinkSync(
    join(config, "skills", "review"),
    join(project, "skills", "escaped"),
  );
  const catalog = await claudeSkills(cwd);
  expect(catalog.map((s) => s.name).sort()).toEqual([
    "db:check",
    "inspector:docs",
    "review",
    "write",
  ]);
  expect(catalog.find((s) => s.name === "review")?.description).toBe(
    "Personal",
  );
  expect(catalog.find((s) => s.name === "write")).toMatchObject({
    description: "Generate examples",
    manual: true,
  });
  expect(JSON.stringify(catalog)).not.toMatch(/Body secret|\/private/);
});

it("loads administrator commands and enabled synced plugin commands", async () => {
  const { config, cwd, skill, put } = fixture();
  mkdirSync(cwd);
  const managed = join(config, "admin");
  vi.stubEnv("FACTORY_CODE_CLAUDE_MANAGED_DIR", managed);
  const plugin = join(config, "synced");
  skill(plugin, "docs", "description: Check docs");
  put(join(managed, "commands", "policy.md"), "Policy body");
  put(
    join(managed, "managed-settings.json"),
    JSON.stringify({ enabledPlugins: { "extras@source": true } }),
  );
  put(
    join(config, "plugins", "synced_plugins.json"),
    JSON.stringify({
      plugins: { "extras@source": [{ scope: "synced", installPath: plugin }] },
    }),
  );
  const rows = await claudeSkills(cwd);
  expect(rows.map((skill) => skill.name).sort()).toEqual([
    "extras:docs",
    "policy",
  ]);
});

it("expands current Claude requests only, leaving literal examples and variables alone", async () => {
  const { cwd, project, skill } = fixture();
  skill(project, "docs", "disable-model-invocation: true");
  skill(project, "next", "disable-model-invocation: true");

  for (const text of [
    "~~~\n$docs\n~~~",
    "\x60$docs\x60",
    "> $docs",
    "\\$docs",
    "$UNKNOWN",
    '@review("see $docs here")',
    "    $docs",
    "$docs/path",
  ]) {
    expect(await claudeInvocation(cwd, text)).toBeUndefined();
  }

  expect(await claudeInvocation(cwd, "Review this\n$docs my files")).toBe(
    "/docs my files",
  );
  await expect(claudeInvocation(cwd, "$docs $next")).rejects.toThrow(
    "one manual",
  );
});

it("ignores commands in URLs, quotations, source code and path suffixes", () => {
  for (const text of [
    "https://docs",
    "/tmp/file",
    "~~~\n/test",
    "    /model",
    "> $test",
    "\x60$test",
  ]) {
    expect(triggerAt("a", text, text.length)).toBeNull();
  }

  expect(triggerAt("a", "try $plugin:docs", 16)?.raw).toBe("$plugin:docs");
  expect(triggerAt("a", "next\n/mod", 9)?.from).toBe(5);
});

it("rejects unregistered workspaces and mismatched threads before discovery", async () => {
  const state = { runs: [], projects: [], providers: ["claude-code"] };
  await expect(listSkills(state, "unknown", "", "claude-code")).rejects.toThrow(
    "workspace",
  );
  await expect(
    listSkills(state, "scratch", "missing", "claude-code"),
  ).rejects.toThrow("workspace");
  await expect(listSkills(state, "scratch", "", "codex")).rejects.toThrow(
    "unavailable",
  );
});
