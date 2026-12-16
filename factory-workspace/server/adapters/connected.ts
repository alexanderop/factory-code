import { Schema as S } from "effect";
import { Connected, type Row } from "../../shared/connected.ts";
import type { RunService } from "../features/runs/service.ts";
import { discover } from "./agents/discovery.ts";
import { codexRead } from "./agents/codexSkills.ts";
import { withAccount, accountQuotas, accountId } from "./accounts.ts";
import { git } from "./workspace.ts";
import { githubRepo, githubRequest } from "./github.ts";

const issue = S.Struct({
  number: S.Int,
  title: S.String,
  state: S.String,
  html_url: S.String,
  pull_request: S.optionalKey(S.Unknown),
});

const gitlab = S.Struct({
  title: S.String,
  iid: S.Int,
  state: S.String,
  web_url: S.String,
});

async function search(path: string, query: string): Promise<Row[]> {
  const origin = git(path, "remote", "get-url", "origin").trim();
  const repo = githubRepo(origin);

  if (repo) {
    const q = query.trim().replace(/[:"]/g, " ").trim();

    const data = await githubRequest(
      "search/issues?q=" +
        encodeURIComponent("repo:" + repo + " " + q) +
        "&per_page=50",
    );

    const response = S.decodeUnknownSync(S.Struct({ items: S.Array(issue) }))(
      data,
    );

    return response.items.flatMap((i) => {
      const url =
        "https://github.com/" +
        repo +
        (i.pull_request ? "/pull/" : "/issues/") +
        i.number;

      if (i.html_url.toLowerCase() !== url.toLowerCase()) return [];

      return [
        {
          title: "#" + i.number + " " + i.title,
          detail: i.state,
          link: url,
          ...(i.pull_request ? { repo, pull: i.number } : undefined),
        },
      ];
    });
  }

  const project =
    /^(?:https:\/\/gitlab.com\/|git@gitlab.com:|ssh:\/\/git@gitlab.com\/)([\w.-]+(?:\/[\w.-]+)+?)(?:\.git)?$/.exec(
      origin,
    )?.[1];

  if (
    !project ||
    project.split("/").some((part) => part === ".." || part === ".")
  )
    throw Error("Choose a GitHub or GitLab.com project.");

  const results = await Promise.all(
    ["issues", "merge_requests"].map(async (kind) => {
      const response = await fetch(
        "https://gitlab.com/api/v4/projects/" +
          encodeURIComponent(project) +
          "/" +
          kind +
          "?search=" +
          encodeURIComponent(query) +
          "&per_page=30",
        { redirect: "error", signal: AbortSignal.timeout(12000) },
      );

      if (!response.ok)
        throw Error("Could not read the public GitLab project.");
      const rows = S.decodeUnknownSync(S.Array(gitlab))(await response.json());

      return rows.flatMap((i) =>
        i.web_url ===
        "https://gitlab.com/" + project + "/-/" + kind + "/" + i.iid
          ? [
              {
                title: i.title,
                detail: kind + " #" + i.iid + " · " + i.state,
                link: i.web_url,
              },
            ]
          : [],
      );
    }),
  );

  return results.flat();
}

const windowInfo = S.Struct({
  usedPercent: S.Number,
  resetsAt: S.optionalKey(S.NullOr(S.Number)),
});

const limits = S.Struct({
  primary: S.optionalKey(S.NullOr(windowInfo)),
  secondary: S.optionalKey(S.NullOr(windowInfo)),
  credits: S.optionalKey(
    S.NullOr(S.Struct({ balance: S.NullOr(S.String), unlimited: S.Boolean })),
  ),
});

const usage = S.Struct({
  accountId: S.optionalKey(S.NullOr(S.String)),
  rateLimits: limits,
  rateLimitResetCredits: S.optionalKey(
    S.NullOr(
      S.Struct({
        availableCount: S.Int,
        credits: S.NullOr(
          S.Array(
            S.Struct({
              id: S.String,
              status: S.String,
              title: S.NullOr(S.String),
              expiresAt: S.NullOr(S.Number),
            }),
          ),
        ),
      }),
    ),
  ),
});

const resets = new Map<
  string,
  { profile: string; account: string; creditId: string; expires: number }
>();

const readLimits = () =>
  codexRead("account/rateLimits/read", {}, (result) =>
    S.decodeUnknownSync(usage)(result),
  );

async function liveLimits(home: string) {
  const seen = new Set<string>();

  const rows = await accountQuotas(
    home,
    async (label, active): Promise<Row[]> => {
      try {
        const data = await readLimits();

        if (data.accountId && seen.has(data.accountId)) return [];

        if (data.accountId) seen.add(data.accountId);

        const list = quota(data).map((r) => ({
          ...r,
          title: label + " · " + r.title,
        }));

        if (active && data.accountId) {
          for (const [key, value] of resets)
            if (value.expires < Date.now() || resets.size > 100)
              resets.delete(key);

          for (const c of data.rateLimitResetCredits?.credits ?? []) {
            if (
              c.status !== "available" ||
              !c.id ||
              (c.expiresAt && c.expiresAt * 1000 < Date.now())
            )
              continue;
            const token = crypto.randomUUID();
            resets.set(token, {
              profile: accountId(),
              account: data.accountId,
              creditId: c.id,
              expires: Date.now() + 120000,
            });
            list.push({
              title: label + " · " + (c.title || "Reset credit"),
              detail: c.expiresAt
                ? "Expires " + new Date(c.expiresAt * 1000).toLocaleString()
                : "Available",
              token,
            });
          }
        }

        return list;
      } catch {
        return [
          {
            title: label,
            detail: "Quota unavailable. Check your CLI and subscription.",
          },
        ];
      }
    },
  );

  return rows.flat();
}

const redeeming = new Set<string>();
const uncertain = new Map<string, string>();

async function redeem(home: string, token: string) {
  const pending = resets.get(token);
  resets.delete(token);

  if (!pending || pending.expires < Date.now())
    throw Error("Refresh limits and review this credit again.");

  if (redeeming.has(pending.account))
    throw Error("A reset is already in progress for this account.");
  redeeming.add(pending.account);

  try {
    return await withAccount(home, "codex", async () => {
      const live = await readLimits();

      if (
        pending.profile !== accountId() ||
        pending.account !== live.accountId ||
        !live.rateLimitResetCredits?.credits?.some(
          (c) => c.id === pending.creditId && c.status === "available",
        )
      )
        throw Error("Credit or account changed. Read limits again.");

      // Confirmation tokens are single-use. The provider key survives ambiguous failures.
      const key = JSON.stringify([pending.account, pending.creditId]);
      const idempotencyKey = uncertain.get(key) ?? crypto.randomUUID();
      uncertain.set(key, idempotencyKey);

      const result = await codexRead(
        "account/rateLimitResetCredit/consume",
        { creditId: pending.creditId, idempotencyKey },
        (input) => S.decodeUnknownSync(S.Struct({ outcome: S.String }))(input),
      );

      uncertain.delete(key);

      for (const [id, other] of resets)
        if (
          other.account === pending.account &&
          other.creditId === pending.creditId
        )
          resets.delete(id);

      return [{ title: "Codex credit", detail: result.outcome }];
    });
  } finally {
    redeeming.delete(pending.account);
  }
}

export function quota(input: S.Json | typeof usage.Type) {
  const { rateLimits, rateLimitResetCredits } =
    S.decodeUnknownSync(usage)(input);

  const rows: Row[] = [];

  for (const key of ["primary", "secondary"] as const) {
    const w = rateLimits[key];

    if (w)
      rows.push({
        title: "Codex " + key,
        detail:
          w.usedPercent +
          "% used" +
          (w.resetsAt
            ? " · resets " + new Date(w.resetsAt * 1000).toLocaleString()
            : ""),
      });
  }

  const c = rateLimits.credits;

  if (c)
    rows.push({
      title: "Credits",
      detail: c.unlimited ? "Unlimited" : (c.balance ?? "Balance unavailable"),
    });

  if (rateLimitResetCredits)
    rows.push({
      title: "Reset credits",
      detail: String(rateLimitResetCredits.availableCount) + " available",
    });

  if (!rows.length)
    throw Error("The current provider did not return quota data.");

  return rows;
}

export async function report(
  request: Connected,
  engine: Pick<RunService, "store" | "runnerModels">,
  home?: string,
): Promise<Row[]> {
  const state = engine.store.state();

  if (Connected.guards.Diagnostics(request))
    return [
      {
        title: "Factory Code · Node " + process.version,
        detail:
          process.platform +
          " / " +
          process.arch +
          " · " +
          state.projects.length +
          " projects · " +
          state.runs.length +
          " threads",
      },
      {
        title: "Installed agents",
        detail: state.providers.join(", ") || "None detected",
      },
      {
        title: "Allowed permission modes",
        detail: state.managedModes?.join(", ") ?? "Default",
      },
      ...state.projects.map((p) => ({
        title: p.name,
        detail: p.problem || p.branch || "Folder",
      })),
      ...state.environments.map((e) => ({
        title: e.name,
        detail:
          (state.daily?.access?.[e.id] ?? "Full") +
          " · " +
          Object.keys(e.projects).length +
          " linked repositories",
      })),
    ];

  if (Connected.guards.Redeem(request) && home)
    return redeem(home, request.token);

  if (Connected.guards.Quota(request)) {
    if (home) return liveLimits(home);
    const read = () => codexRead("account/rateLimits/read", {}, quota);

    return read();
  }

  if (Connected.guards.Search(request)) {
    const project = state.projects.find((p) => p.id === request.project);

    if (!project) throw Error("Choose a project.");

    return search(project.path, request.query);
  }

  if (Connected.guards.Models(request)) {
    const hosts = [
      { name: "Local", load: () => discover(state.providers, true, home) },
      ...state.environments.flatMap((e) =>
        e.projects[request.project]
          ? [
              {
                name: e.name,
                load: () => engine.runnerModels(request.project, e.id, true),
              },
            ]
          : [],
      ),
    ];

    const lists = await Promise.all(
      hosts.map(async (host) => {
        try {
          const response = await host.load();

          return [
            ...response.models.map((m) => ({
              title: host.name + " · " + m.provider,
              detail: m.model,
            })),
            ...response.warnings.map((detail) => ({
              title: host.name,
              detail,
            })),
          ];
        } catch {
          return [
            {
              title: host.name,
              detail: "Unavailable. Check connection and policy.",
            },
          ];
        }
      }),
    );

    return lists.flat();
  }

  throw Error("Enable this service on the workspace host.");
}
