import { agentEnvironment } from "../accounts.ts";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { Schema as S } from "effect";
import {
  describeSkill,
  skillName,
  type Skill,
} from "../../../shared/skills.ts";

// Codex also expands skill mentions inside quoted text and fenced code.
// Text handoffs must not invoke skills on behalf of previous turns.
export function quoteCodexSkills(text: string) {
  return text.replace(/\$(?=[a-zA-Z0-9])/g, "\\u0024");
}

const packet = S.Struct({
  id: S.Int,
  result: S.optionalKey(S.Unknown),
});

const response = S.Struct({
  data: S.Array(S.Struct({ cwd: S.String, skills: S.Array(S.Unknown) })),
});

const record = S.Struct({
  name: S.String,
  description: S.String,
  scope: S.String,
  enabled: S.Boolean,
  pluginId: S.optionalKey(S.NullOr(S.String)),
  interface: S.optionalKey(
    S.NullOr(
      S.Struct({
        shortDescription: S.optionalKey(S.NullOr(S.String)),
      }),
    ),
  ),
});

export function codexCatalog({ data }: typeof response.Type, cwd: string) {
  const items = data.find((item) => item.cwd === cwd);

  if (!items) throw Error("No matching skill catalog.");
  const found = new Map<string, Skill>();

  for (const raw of items.skills) {
    if (
      !S.is(record)(raw) ||
      !raw.enabled ||
      !skillName.test(raw.name) ||
      found.has(raw.name)
    )
      continue;
    const { name, scope, description, pluginId } = raw;
    found.set(name, {
      name,
      description: describeSkill(
        raw.interface?.shortDescription || description,
      ),
      scope: pluginId
        ? "plugin"
        : scope === "repo"
          ? "project"
          : scope === "user"
            ? "personal"
            : "system",
      manual: false,
    });

    if (found.size === 400) break;
  }

  return [...found.values()];
}

// Use the installed provider's own enabled list. No thread, model request,
// workspace tools or prompt text are involved in this connection.
export function codexSkills(cwd: string) {
  return codexRead("skills/list", { cwds: [cwd] }, (result) =>
    codexCatalog(S.decodeUnknownSync(response)(result), cwd),
  );
}

export function codexRead<T>(
  method: string,
  params: S.Json,
  parse: (result: S.Json) => T,
) {
  return new Promise<T>((resolve, reject) => {
    const child = spawn("codex", ["app-server"], {
      cwd: homedir(),
      env: agentEnvironment(),
      stdio: ["pipe", "pipe", "ignore"],
    });

    let closed = false;
    const timer = setTimeout(() => finish(), 6000);

    function finish(items?: T) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      child.stdin.end();
      child.kill();

      if (items) resolve(items);
      else
        reject(
          Error("Unable to read " + method + " from the installed Codex CLI."),
        );
    }

    function send(data: S.Json) {
      child.stdin.write(JSON.stringify(data) + "\n");
    }

    child.on("error", () => finish());
    child.stdin.on("error", () => finish());
    child.on("close", () => finish());
    child.stdout.setEncoding("utf8");

    let buffer = "",
      size = 0,
      ready = false;

    child.stdout.on("data", (chunk: string) => {
      size += chunk.length;

      if (size > 4_000_000) return finish();
      buffer += chunk;

      while (!closed && buffer.includes("\n")) {
        const line = buffer.slice(0, buffer.indexOf("\n"));
        buffer = buffer.slice(line.length + 1);

        try {
          const data: unknown = JSON.parse(line);

          if (!S.is(packet)(data)) continue;

          if (data.id === 1 && !ready && data.result) {
            ready = true;
            send({ method: "initialized" });
            send({ id: 2, method, params });
          } else if (data.id === 2 && ready)
            finish(parse(S.decodeUnknownSync(S.Json)(data.result)));
          else return finish();
        } catch {
          return finish();
        }
      }
    });
    send({
      id: 1,
      method: "initialize",
      params: {
        clientInfo: { name: "factory_code", version: "0.1.0" },
        ...(method.startsWith("account/")
          ? { capabilities: { experimentalApi: true } }
          : undefined),
      },
    });
  });
}
