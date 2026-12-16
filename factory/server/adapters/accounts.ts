import { AsyncLocalStorage } from "node:async_hooks";
import { spawn, type ChildProcess } from "node:child_process";
import { stripVTControlCharacters } from "node:util";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { join } from "node:path";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { Schema as S } from "effect";
import {
  AccountChange,
  AccountProvider,
  Integration,
  type AccountView,
} from "../../shared/accounts.ts";

const Profile = S.Struct({
  id: S.String.check(S.isUUID()),
  provider: AccountProvider,
  name: S.String,
  active: S.Boolean,
  secrets: S.Record(S.String, S.String),
  servers: S.Array(Integration),
});

type Profile = typeof Profile.Type;

const decode = S.decodeUnknownSync(S.fromJsonString(S.Array(Profile)));
const sessions = new Map<string, { status: string; child?: ChildProcess }>();
const folder = (home: string, id: string) => join(home, "accounts", id);
const file = (home: string) => join(home, "accounts", "profiles.enc");

function read(home: string): readonly Profile[] {
  if (!existsSync(file(home))) return [];
  const data = readFileSync(file(home));

  const cipher = createDecipheriv(
    "aes-256-gcm",
    readFileSync(join(home, "accounts", "key")),
    data.subarray(0, 12),
  );

  cipher.setAuthTag(data.subarray(12, 28));

  return decode(
    Buffer.concat([
      cipher.update(data.subarray(28)),
      cipher.final(),
    ]).toString(),
  );
}

function write(home: string, list: readonly Profile[]) {
  const key = join(home, "accounts", "key");

  if (!existsSync(key))
    writeFileSync(key, randomBytes(32), { flag: "wx", mode: 0o600 });
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", readFileSync(key), iv);

  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(list)),
    cipher.final(),
  ]);

  const tmp = file(home) + "." + randomUUID();
  writeFileSync(tmp, Buffer.concat([iv, cipher.getAuthTag(), encrypted]), {
    flag: "wx",
    mode: 0o600,
  });
  renameSync(tmp, file(home));
}

function environment(home: string, account: Profile) {
  const env = { ...process.env };
  const codex = account.provider === "codex";

  for (const key of [
    "OPENAI_API_KEY",
    "CODEX_API_KEY",
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN",
  ])
    delete env[key];
  env[codex ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"] = folder(home, account.id);

  return { ...env, ...account.secrets };
}

const current = new AsyncLocalStorage<{
  id: string;
  env: NodeJS.ProcessEnv;
  servers: readonly Integration[];
}>();

export const accountId = () => current.getStore()?.id ?? "";
export const agentEnvironment = () => current.getStore()?.env ?? process.env;

export function withAccount<T>(home: string, provider: string, work: () => T) {
  const account = read(home).find((a) => a.provider === provider && a.active);

  if (!account) return work();
  const servers = account.servers.filter((s) => s.enabled);

  if (servers.some((s) => s.secrets.some((k) => !account.secrets[k])))
    throw Error("Set missing MCP secrets in Providers before running.");

  return current.run(
    { id: account.id, env: environment(home, account), servers },
    work,
  );
}

export async function accountQuotas<T>(
  home: string,
  query: (label: string, active: boolean) => Promise<T>,
) {
  const profiles = read(home).filter((p) => p.provider === "codex");
  const results: T[] = [];

  if (!profiles.some((p) => p.active))
    results.push(await query("CLI default", true));

  for (const p of [...profiles].sort(
    (a, b) => Number(b.active) - Number(a.active),
  )) {
    results.push(
      await current.run(
        { id: p.id, env: environment(home, p), servers: [] },
        () => query(p.name, p.active),
      ),
    );
  }

  return results;
}

export function serverFlags(provider: string) {
  const servers = current.getStore()?.servers ?? [];

  if (!servers.length) return [];

  if (provider === "codex")
    return servers.flatMap((s) => {
      const path = "mcp_servers." + s.name;

      return [
        "-c",
        path + ".command=" + JSON.stringify(s.command),
        "-c",
        path + ".args=" + JSON.stringify(s.args),
        "-c",
        path + ".env_vars=" + JSON.stringify(s.secrets),
      ];
    });

  return [
    "--mcp-config",
    JSON.stringify({
      mcpServers: Object.fromEntries(
        servers.map((s) => [
          s.name,
          {
            command: s.command,
            args: s.args,
            env: Object.fromEntries(
              s.secrets.map((k) => [k, "$" + "{" + k + "}"]),
            ),
          },
        ]),
      ),
    }),
  ];
}

function auth(home: string, account: Profile, logout: boolean) {
  const { id, provider } = account;

  if (sessions.get(id)?.child) throw Error("Finish sign-in first.");
  const codex = provider === "codex";
  const env = environment(home, account);
  const apiKey = codex ? env.OPENAI_API_KEY : undefined;

  const args = codex
    ? [
        "-c",
        'cli_auth_credentials_store="file"',
        ...(logout
          ? ["logout"]
          : ["login", apiKey ? "--with-api-key" : "--device-auth"]),
      ]
    : ["auth", logout ? "logout" : "login"];

  const child = spawn(codex ? "codex" : "claude", args, {
    env,
    cwd: folder(home, id),
    timeout: 300000,
    stdio: "pipe",
  });

  const job = {
    child,
    status: logout ? "Signing out…" : "Waiting for provider sign-in…",
  };

  sessions.set(id, job);
  let output = "";

  const update = (data: Buffer) => {
    output = stripVTControlCharacters(output + data.toString()).slice(-8000);

    const link = output.match(
      /https:\/\/(?:auth\.openai\.com|claude\.ai|platform\.claude\.com|console\.anthropic\.com)\/[^\s]+/,
    )?.[0];

    const code = output.match(/\b[A-Z0-9]{4,6}-[A-Z0-9]{4,6}\b/)?.[0];

    if (link)
      job.status =
        "Complete sign-in in your browser. " +
        link +
        (code ? " · " + code : "");
  };

  child.stdout.on("data", update);
  child.stderr.on("data", update);
  child.stdin.on("error", () => undefined);
  child.stdin.end(!logout && apiKey ? apiKey : undefined);

  function finish(success: boolean) {
    if (sessions.get(id) !== job) return;
    sessions.set(id, {
      status: success
        ? logout
          ? "CLI signed out. Saved API keys remain active until removed."
          : "Signed in"
        : "Authentication failed. Check the CLI and try again.",
    });
  }

  child.once("error", () => finish(false));
  child.once("close", (code) => finish(code === 0));
}

export function stopLogins() {
  for (const job of sessions.values()) job.child?.kill();
  sessions.clear();
}

function validKey(name: string) {
  return (
    /^(?:ANTHROPIC_API_KEY|OPENAI_API_KEY|[A-Z][A-Z0-9_]{0,62}_(?:KEY|TOKEN|PASSWORD|SECRET))$/.test(
      name,
    ) && !name.startsWith("FACTORY_CODE_")
  );
}

export function accounts(home: string, a: AccountChange): AccountView {
  let list = read(home);

  const change = (p: Profile) => {
    list = list.map((item) => (item.id === p.id ? p : item));
  };

  const save = () => write(home, list);

  if (AccountChange.guards.Add(a)) {
    const name = a.name.trim();

    if (
      !name ||
      name.length > 60 ||
      list.some(
        (p) =>
          p.name.toLowerCase() === name.toLowerCase() &&
          p.provider === a.provider,
      )
    )
      throw Error("Choose a unique account name up to 60 characters.");
    const id = randomUUID();
    mkdirSync(folder(home, id), { recursive: true, mode: 0o700 });
    list = [
      ...list,
      {
        id,
        provider: a.provider,
        name,
        active: false,
        secrets: {},
        servers: [],
      },
    ];
    save();
  } else if (AccountChange.guards.Activate(a)) {
    if (a.id && !list.some((p) => p.provider === a.provider && p.id === a.id))
      throw Error("Unknown account.");
    list = list.map((p) =>
      p.provider === a.provider ? { ...p, active: p.id === a.id } : p,
    );
    save();
  } else if (!AccountChange.guards.List(a)) {
    const p = list.find((p) => p.id === a.id);

    if (!p) throw Error("Unknown account.");
    const job = sessions.get(p.id);

    if (AccountChange.guards.Cancel(a)) {
      job?.child?.kill();
      sessions.delete(p.id);
    } else if (
      AccountChange.guards.Login(a) ||
      AccountChange.guards.Logout(a)
    ) {
      auth(home, p, AccountChange.guards.Logout(a));
    } else {
      if (job?.child) throw Error("Finish sign-in first.");

      if (AccountChange.guards.Remove(a)) {
        if (p.active)
          throw Error("Switch away from the account before deleting it.");
        list = list.filter((item) => item.id !== p.id);
        sessions.delete(p.id);
        save();
        rmSync(folder(home, p.id), { recursive: true, force: true });
      } else if (
        AccountChange.guards.Secret(a) ||
        AccountChange.guards.Forget(a)
      ) {
        if (!validKey(a.name))
          throw Error(
            "Use an uppercase environment name ending in _KEY, _TOKEN, _PASSWORD or _SECRET.",
          );
        const secrets = { ...p.secrets };

        if (AccountChange.guards.Secret(a)) {
          if (
            !a.value.trim() ||
            a.value.length > 16384 ||
            a.value.includes("\0")
          )
            throw Error("Enter a secret value.");

          if (
            ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"].includes(a.name) &&
            list.some(
              (item) =>
                item.provider === p.provider &&
                item.id !== p.id &&
                item.secrets[a.name] === a.value,
            )
          )
            throw Error(
              "This provider key already belongs to another account.",
            );
          secrets[a.name] = a.value;
        } else delete secrets[a.name];
        change({ ...p, secrets });
        save();
      } else {
        const name = AccountChange.guards.Server(a) ? a.server.name : a.name;
        const servers = p.servers.filter((s) => s.name !== name);

        if (AccountChange.guards.Server(a)) {
          const s = a.server;

          if (
            !/^[a-zA-Z][\w-]{0,60}$/.test(name) ||
            name === "factory_code" ||
            !s.command.trim() ||
            s.command.length > 512 ||
            s.args.length > 128 ||
            [s.command, ...s.args].some(
              (arg) => arg.includes("\0") || arg.length > 4096,
            ) ||
            s.secrets.some((k) => !validKey(k) || !p.secrets[k])
          )
            throw Error(
              "Check the MCP name, executable, arguments and saved secret names.",
            );
          servers.push(s);
        }

        change({ ...p, servers });
        save();
      }
    }
  }

  return list.map((p) => ({
    id: p.id,
    name: p.name,
    provider: p.provider,
    active: p.active,
    secrets: Object.keys(p.secrets),
    servers: p.servers,
    status: sessions.get(p.id)?.status ?? "CLI profile",
    busy: !!sessions.get(p.id)?.child,
  }));
}
