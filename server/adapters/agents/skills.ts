import { ensureCommands } from "./discovery.ts";
import { withAccount, accountId } from "../accounts.ts";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { scratchId, type State } from "../../../shared/contracts.ts";
import type { Skill, SkillProvider } from "../../../shared/skills.ts";
import { git } from "../workspace.ts";
import { claudeSkills } from "./claudeSkills.ts";
import { codexSkills } from "./codexSkills.ts";

// New Git runs start at HEAD. Stage only regular skill definitions in a
// private directory. Never run checkout hooks or include dirty project files.
async function snapshot(
  repo: string,
  destination: string,
  provider: SkillProvider,
) {
  const roots =
    provider === "codex"
      ? [".agents/skills", ".codex/skills"]
      : [".claude/skills", ".claude/commands", ".claude/settings.json"];

  const tree = git(repo, "ls-tree", "-rlz", "HEAD", "--", ...roots);
  const items: { hash: string; path: string; size: number }[] = [];
  let bytes = 0;

  for (const entry of tree.split("\0")) {
    const row =
      /^100(?:644|755) blob ([a-f0-9]+) +(\d+)\t((?:\.[\w-]+\/)(?:[\w-][\w.-]*\/)*(?:SKILL\.md|[\w-][\w.-]*\.md|settings\.json))$/.exec(
        entry,
      );

    if (
      !row ||
      !roots.some((root) => row[3] === root || row[3].startsWith(root + "/"))
    )
      continue;

    if (
      !row[3].endsWith("/SKILL.md") &&
      !row[3].startsWith(".claude/commands/") &&
      row[3] !== ".claude/settings.json"
    )
      continue;
    const size = Number(row[2]);

    if (size > 256 * 1024) continue;
    bytes += size;

    if (bytes > 8_000_000 || items.length >= 400) break;
    items.push({ hash: row[1], path: join(destination, row[3]), size });
  }

  if (!items.length) return;

  const blobs = execFileSync("git", ["cat-file", "--batch"], {
    cwd: repo,
    input: items.map((item) => item.hash + "\n").join(""),
    maxBuffer: 9_000_000,
    timeout: 5000,
    stdio: "pipe",
  });

  let offset = 0;

  for (const item of items) {
    const header = Buffer.from(item.hash + " blob " + item.size + "\n");

    if (!blobs.subarray(offset, offset + header.length).equals(header))
      throw Error("Skill definition changed.");
    offset += header.length;
    await mkdir(dirname(item.path), { recursive: true });
    await writeFile(item.path, blobs.subarray(offset, offset + item.size), {
      flag: "wx",
      mode: 0o600,
    });
    offset += item.size + 1;
  }
}

const pending = new Map<string, Promise<Skill[]>>();

export async function listSkills(
  state: Pick<State, "runs" | "projects" | "providers">,
  project: string,
  id: string,
  provider: SkillProvider,
  home?: string,
): Promise<Skill[]> {
  if (home)
    return withAccount(home, provider, async () => {
      if (provider === "claude-code" && state.providers.includes(provider))
        await ensureCommands();

      return listSkills(state, project, id, provider);
    });
  const run = id ? state.runs.find((r) => r.id === id) : undefined;
  const p = state.projects.find((item) => item.id === project);

  if (!state.providers.includes(provider)) throw Error("Provider unavailable.");

  if (
    (!p && project !== scratchId) ||
    (id &&
      (!run?.cwd ||
        run.project !== project ||
        run.cloud ||
        run.remote ||
        run.missing ||
        run.archived))
  )
    throw Error("Choose an available workspace.");
  const live = run?.cwd ?? (p?.folder ? p.path : "");
  const key = JSON.stringify([accountId(), provider, project, id, live]);
  const active = pending.get(key);

  if (active) return active;

  if (pending.size >= 6) throw Error("Wait for skill discovery to finish.");
  const discover = provider === "codex" ? codexSkills : claudeSkills;

  async function lookup() {
    if (live) return discover(await realpath(live));
    const temp = await mkdtemp(join(tmpdir(), "factory-code-skills-"));

    try {
      if (p) await snapshot(p.path, temp, provider);

      return await discover(await realpath(temp));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }

  const task = lookup();
  pending.set(key, task);

  try {
    return await task;
  } catch {
    throw Error(
      "Could not discover skills. Check the workspace and provider installation.",
    );
  } finally {
    pending.delete(key);
  }
}
