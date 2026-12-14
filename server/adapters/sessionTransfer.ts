import { homedir } from "node:os";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  lstatSync,
  writeFileSync,
  realpathSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { Schema as S } from "effect";
import { canTransferSession } from "../../shared/sessions.ts";
import { checkChoice } from "../../shared/models.ts";
import { SessionArchive } from "../../shared/sessionTransfer.ts";
import type { Run } from "../../shared/contracts.ts";
import { withAccount, accountId, agentEnvironment } from "./accounts.ts";

function root(provider: string) {
  const env = agentEnvironment();

  return provider === "codex"
    ? env.CODEX_HOME || join(homedir(), ".codex")
    : env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

export function importedRollout(id: string) {
  const dir = join(root("codex"), "sessions");

  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;

  return transcript(dir, id, 3);
}

function transcript(
  dir: string,
  id: string,
  depth: number,
): string | undefined {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);

    if (
      item.isFile() &&
      (item.name === id + ".jsonl" || item.name.endsWith("-" + id + ".jsonl"))
    )
      return path;

    if (depth > 0 && item.isDirectory()) {
      const match = transcript(path, id, depth - 1);

      if (match) return match;
    }
  }
}

const codexHeader = S.is(
  S.Struct({
    type: S.Literal("session_meta"),
    payload: S.Struct({ id: S.String }),
  }),
);

const claudeLine = S.is(S.Struct({ sessionId: S.String }));

function validate(archive: SessionArchive) {
  const { data, provider, session } = archive;
  checkChoice(archive);

  if (
    !data.trim() ||
    Buffer.byteLength(data) > 16 * 1024 * 1024 ||
    archive.messages.reduce(
      (total, m) => total + Buffer.byteLength(m.text),
      0,
    ) >
      16 * 1024 * 1024 ||
    !archive.messages.some((m) => m.kind === "request")
  )
    throw Error("Choose a native conversation up to 16 MiB.");

  const decode = S.decodeUnknownSync(S.fromJsonString(S.Json));
  let rows: S.Json[];

  try {
    rows = data
      .trim()
      .split("\n")
      .map((line) => decode(line));
  } catch {
    throw Error("Invalid native transcript.");
  }

  if (provider === "codex") {
    const first = rows[0];

    if (!codexHeader(first) || first.payload.id !== session)
      throw Error("Unexpected Codex transcript.");
  } else if (!rows.some((row) => claudeLine(row) && row.sessionId === session))
    throw Error("Unexpected Claude transcript.");

  return rows;
}

export function exportSession(home: string, run: Run): SessionArchive {
  const saved = run.nativeSession;

  if (!saved || run.remote || !canTransferSession(run))
    throw Error("Finish a compatible native session first.");

  return withAccount(home, saved.provider, () => {
    if (accountId() !== (saved.account ?? ""))
      throw Error("Switch to the original provider account first.");
    const codex = saved.provider === "codex";

    const file = transcript(
      join(root(saved.provider), codex ? "sessions" : "projects"),
      saved.id,
      codex ? 3 : 1,
    );

    if (!file || lstatSync(file).size > 16 * 1024 * 1024)
      throw Error("The native transcript is missing or larger than 16 MiB.");

    const messages = run.entries
      .slice(run.entries.findLastIndex((e) => e.newSession || e.compaction) + 1)
      .flatMap(({ kind, time, text }) =>
        kind === "request" || kind === "result" ? [{ kind, time, text }] : [],
      );

    const archive = SessionArchive.make({
      provider: saved.provider,
      model: run.model,
      title: run.title,
      session: saved.id,
      messages,
      data: readFileSync(file, "utf8"),
    });

    validate(archive);

    return archive;
  });
}

export function prepareSession(home: string, archive: SessionArchive) {
  const rows = validate(archive);

  return (run: Run) =>
    withAccount(home, archive.provider, () => {
      const id = crypto.randomUUID();
      const codex = archive.provider === "codex";

      const date = new Date().toISOString().slice(0, 19);

      const dir = codex
        ? join("sessions", ...date.slice(0, 10).split("-"))
        : join("projects", run.cwd.replace(/[^a-zA-Z0-9]/g, "-"));

      const base = root(archive.provider);
      mkdirSync(base, { recursive: true, mode: 0o700 });
      const path = resolve(realpathSync(base), dir);
      mkdirSync(path, { recursive: true, mode: 0o700 });

      if (realpathSync(path) !== path)
        throw Error("Choose a provider home without linked session folders.");

      const data =
        rows
          .map((row, index) => {
            if (codex && index === 0 && codexHeader(row))
              return JSON.stringify(
                Object.assign({}, row, {
                  payload: { ...row.payload, id, cwd: run.cwd },
                }),
              );

            if (!codex && claudeLine(row))
              return JSON.stringify(
                Object.assign({}, row, { sessionId: id, cwd: run.cwd }),
              );

            return JSON.stringify(row);
          })
          .join("\n") + "\n";

      const name = codex
        ? "rollout-" + date.replaceAll(":", "-") + "-" + id
        : id;

      writeFileSync(join(path, name + ".jsonl"), data, {
        flag: "wx",
        mode: 0o600,
      });

      return {
        ...run,
        nativeSession: {
          id,
          provider: archive.provider,
          account: accountId(),
          imported: true,
          permission: run.permission ?? "standard",
          project: run.project,
          owner: run.id,
          workspace: run.workspaceVersion ?? "",
          request: run.entries.findLastIndex((e) => e.kind === "request"),
          goalToken: "",
        },
      };
    });
}
