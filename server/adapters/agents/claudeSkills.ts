import { accountCommands } from "./discovery.ts";
import { agentEnvironment } from "../accounts.ts";
import { constants } from "node:fs";
import { open, readdir, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { parse } from "yaml";
import { Schema as S } from "effect";
import {
  describeSkill,
  skillName,
  type Skill,
} from "../../../shared/skills.ts";
import { literalLine } from "../../../shared/context.ts";

const flag = S.optionalKey(S.Union([S.Boolean, S.String]));

const header = S.Struct({
  description: S.optionalKey(S.String),
  "disable-model-invocation": flag,
  "user-invocable": flag,
});

const settings = S.Struct({
  enabledPlugins: S.optionalKey(S.Record(S.String, S.Boolean)),
  skillOverrides: S.optionalKey(S.Record(S.String, S.String)),
});

const installs = S.Struct({
  plugins: S.Record(
    S.String,
    S.Array(
      S.Struct({
        scope: S.String,
        installPath: S.String,
        projectPath: S.optionalKey(S.String),
      }),
    ),
  ),
});

async function read(path: string, max = 32 * 1024) {
  try {
    if ((await realpath(path)) !== path) return;

    const file = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );

    try {
      const info = await file.stat();

      if (!info.isFile() || info.nlink !== 1) return;
      const buffer = Buffer.alloc(Math.min(max, info.size));
      const { bytesRead } = await file.read(buffer);

      return buffer.toString("utf8", 0, bytesRead);
    } finally {
      await file.close();
    }
  } catch {
    return;
  }
}

async function json(path: string) {
  try {
    const value: unknown = JSON.parse((await read(path, 1024 * 1024)) ?? "");

    return value;
  } catch {
    return;
  }
}

function metadata(text: string) {
  if (!/^---[ \t]*\r?\n/.test(text)) return {};
  const content = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m.exec(text)?.[1];

  if (!content) return;

  try {
    const data: unknown = parse(content, {
      maxAliasCount: 0,
      logLevel: "silent",
    });

    if (S.is(header)(data)) return data;
  } catch {
    return;
  }
}

export async function claudeSkills(
  cwd: string,
  config = agentEnvironment().CLAUDE_CONFIG_DIR || join(homedir(), ".claude"),
) {
  const managed =
    process.env.FACTORY_CODE_CLAUDE_MANAGED_DIR ??
    (process.platform === "darwin"
      ? "/Library/Application Support/ClaudeCode"
      : "/etc/claude-code");

  const personal = await realpath(config).catch(() => resolve(config));
  const root = await realpath(cwd);
  const project = join(root, ".claude");
  const plugins = new Map<string, boolean>();
  const overrides = new Map<string, string>();

  for (const path of [
    join(personal, "settings.json"),
    join(project, "settings.json"),
    join(project, "settings.local.json"),
    join(managed, "managed-settings.json"),
  ]) {
    const data = await json(path);

    if (!S.is(settings)(data)) continue;

    for (const [key, value] of Object.entries(data.enabledPlugins ?? {}))
      plugins.set(key, value);

    for (const [key, value] of Object.entries(data.skillOverrides ?? {}))
      overrides.set(key, value);
  }

  const catalog = new Map<string, Skill>();
  let budget = 800;

  async function scan(
    dir: string,
    scope: Skill["scope"],
    prefix = "",
    commands = false,
    depth = 0,
  ) {
    if (depth > 4 || budget <= 0 || catalog.size >= 400) return;

    if ((await realpath(dir).catch(() => "")) !== dir) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);

    for (const entry of entries) {
      if (--budget < 0 || catalog.size >= 400) break;

      if (commands && entry.isDirectory() && skillName.test(entry.name)) {
        await scan(
          join(dir, entry.name),
          scope,
          prefix + entry.name + ":",
          true,
          depth + 1,
        );
        continue;
      }

      if (
        commands
          ? !entry.isFile() || !entry.name.endsWith(".md")
          : !entry.isDirectory()
      )
        continue;
      const name = prefix + (commands ? entry.name.slice(0, -3) : entry.name);
      const override = overrides.get(name);

      if (!skillName.test(name) || catalog.has(name) || override === "off")
        continue;
      const path = join(dir, entry.name);
      const text = await read(commands ? path : join(path, "SKILL.md"));

      if (text === undefined) continue;
      const info = metadata(text);

      if (!info || /^(?:false|off|no|0)$/i.test(String(info["user-invocable"])))
        continue;
      catalog.set(name, {
        name,
        scope,
        description: describeSkill(info.description ?? ""),
        manual:
          override === "user-invocable-only" ||
          /^(?:true|on|yes|1)$/i.test(String(info["disable-model-invocation"])),
      });
    }
  }

  await scan(join(managed, "skills"), "system");
  await scan(join(managed, "commands"), "system", "", true);
  await scan(join(personal, "skills"), "personal");
  await scan(join(project, "skills"), "project");
  await scan(join(personal, "commands"), "personal", "", true);
  await scan(join(project, "commands"), "project", "", true);

  for (const path of [
    join(managed, "plugins", "installed_plugins.json"),
    join(personal, "plugins", "installed_plugins.json"),
    join(personal, "plugins", "synced_plugins.json"),
  ]) {
    const registry = await json(path);

    if (S.is(installs)(registry)) {
      for (const [key, locations] of Object.entries(registry.plugins).slice(
        0,
        200,
      )) {
        if (!plugins.get(key)) continue;

        const plugin = locations.find(
          (item) =>
            ["user", "managed", "synced"].includes(item.scope) ||
            item.projectPath === root,
        );

        if (!plugin) continue;
        const prefix = key.split("@")[0] + ":";
        await scan(join(plugin.installPath, "skills"), "plugin", prefix);
        await scan(
          join(plugin.installPath, "commands"),
          "plugin",
          prefix,
          true,
        );
      }
    }
  }

  for (const skill of accountCommands())
    if (
      !catalog.has(skill.name) &&
      overrides.get(skill.name) !== "off" &&
      catalog.size < 400
    )
      catalog.set(skill.name, skill);

  return [...catalog.values()];
}

// Match only explicit mentions in the current request, never history, quoted
// reviews, code examples or the worker's own instructions.
export async function claudeInvocation(cwd: string, text: string) {
  if (!text.includes("$")) return;
  const mentions: { name: string; end: number }[] = [];

  let offset = 0,
    block = "";

  for (const line of text.split("\n")) {
    const fence = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);

    if (fence && !block) block = fence[1];
    else if (fence && block && fence[1].startsWith(block) && !fence[2].trim())
      block = "";
    else if (!block && !literalLine.test(line)) {
      const plain = line.replace(
        /\x60+[^\x60\n]*(?:\x60+|$)|@(?:review|file|project)\("(?:\\.|[^"\\])*"\)/g,
        (span) => " ".repeat(span.length),
      );

      for (const match of plain.matchAll(
        /(?:^|[\s([{])\$([a-zA-Z0-9][\w.:-]{0,99})(?=\s|$|[,!?;)])/g,
      )) {
        mentions.push({
          name: match[1],
          end: offset + match.index + match[0].length,
        });
      }
    }

    offset += line.length + 1;
  }

  if (!mentions.length) return;
  const skills = await claudeSkills(cwd);
  const names = new Set(skills.map((skill) => skill.name));
  const active = mentions.filter((item) => names.has(item.name));
  const last = active.at(-1);

  if (!last) return;

  const manual = skills.filter(
    (skill) => skill.manual && active.some((item) => item.name === skill.name),
  );

  if (
    manual.length > 1 ||
    (manual.length === 1 && last.name !== manual[0].name)
  )
    throw Error(
      "Send one manual Claude skill per message, as the final skill.",
    );

  return "/" + last.name + " " + text.slice(last.end).trimStart();
}
