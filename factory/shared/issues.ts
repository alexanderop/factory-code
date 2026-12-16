import { Schema as S } from "effect";

const text = (limit: number) => S.String.check(S.isMaxLength(limit));

export const IssueRef = S.Struct({
  tracker: S.Literals(["Jira", "GitHub", "Linear"]),
  scope: text(180),
  key: text(80),
  url: text(512),
});

export type IssueRef = typeof IssueRef.Type;

export const IssueSnapshot = S.Struct({
  title: text(512),
  status: S.optionalKey(text(100)),
  assignee: S.optionalKey(text(200)),
  priority: S.optionalKey(text(100)),
  description: S.optionalKey(text(64000)),
  comments: S.optionalKey(
    S.Array(S.Struct({ author: text(100), body: text(4000) })).check(
      S.isMaxLength(20),
    ),
  ),
});

export type IssueSnapshot = typeof IssueSnapshot.Type;

export const AgentIssue = S.Struct({
  url: text(2048),
  snapshot: S.optionalKey(IssueSnapshot),
});

export type AgentIssue = typeof AgentIssue.Type;

export const LinkedIssue = S.Struct({
  ...IssueRef.fields,
  source: S.Literals(["manual", "detected", "agent"]),
  title: S.optionalKey(IssueSnapshot.fields.title),
  status: IssueSnapshot.fields.status,
  captured: S.optionalKey(S.Int),
  via: S.optionalKey(S.Literals(["agent", "GitHub"])),
});

export type LinkedIssue = typeof LinkedIssue.Type;

// Primary first. A dismissed URL stays suppressed until explicitly linked again.
export const IssueLinks = S.Struct({
  items: S.Array(LinkedIssue),
  dismissed: S.Array(S.String),
});

export type IssueRequest = typeof IssueRequest.Type;

export const IssueRequest = S.Struct({
  id: S.String,
  url: text(512),
  refresh: S.Boolean,
});

// Only canonical tracker URLs cross the boundary. Drop slugs, fragments and
// query parameters (which can include private sharing tokens).
export function parseIssue(input: string): IssueRef | undefined {
  const raw = input.trim();

  if (
    raw.length > 2048 ||
    !/^https:\/\//i.test(raw) ||
    /[\s\\]/.test(raw) ||
    !URL.canParse(raw)
  )
    return;
  const u = new URL(raw);

  if (u.username || u.password || u.port) return;
  const host = u.hostname;

  if (host === "github.com") {
    const match =
      /^\/([a-z0-9][a-z0-9-]{0,38}\/[\w.-]{1,100})\/issues\/([1-9]\d{0,8})\/?$/i.exec(
        u.pathname,
      );

    if (!match || /\/\.{1,2}$/.test(match[1])) return;
    const scope = match[1].toLowerCase();

    return {
      tracker: "GitHub",
      scope,
      key: "#" + match[2],
      url: "https://github.com/" + scope + "/issues/" + match[2],
    };
  }

  if (host === "linear.app") {
    const match =
      /^\/([\w-]{1,100})\/issue\/([a-z][a-z0-9_]{0,39}-[1-9]\d{0,12})(?:\/[^/]*)?\/?$/i.exec(
        u.pathname,
      );

    if (!match) return;

    const scope = match[1].toLowerCase(),
      key = match[2].toUpperCase();

    return {
      tracker: "Linear",
      scope,
      key,
      url: "https://linear.app/" + scope + "/issue/" + key,
    };
  }

  if (/^[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net$/.test(host)) {
    const match =
      /^\/(?:browse|jira\/(?:software\/)?projects\/[\w-]+\/issues)\/([a-z][a-z0-9_]{0,39}-[1-9]\d{0,12})\/?$/i.exec(
        u.pathname,
      );

    const key = (
      match?.[1] ??
      (/^\/jira\/.*\/boards\/\d+\/?$/.test(u.pathname)
        ? u.searchParams.get("selectedIssue")
        : null)
    )?.toUpperCase();

    if (key && /^[A-Z][A-Z0-9_]{0,39}-[1-9]\d{0,12}$/.test(key))
      return {
        tracker: "Jira",
        scope: host,
        key,
        url: "https://" + host + "/browse/" + key,
      };
  }

  return;
}

export function issueLabel(issue: IssueRef) {
  return issue.tracker === "GitHub" ? issue.scope + issue.key : issue.key;
}
