import { Schema as S } from "effect";
import {
  PullAction,
  PullSummary,
  PullDetails,
  PullFilter,
  PullSort,
  MergeMethod,
  Verdict,
  LineNote,
} from "../../../shared/pulls.ts";

export const tab = S.Literals([
  "Overview",
  "Code",
  "Discussion",
  "Commits",
  "Checks",
  "Review",
]);

export function reviewLink(template: string, repo: string, p: PullDetails) {
  try {
    const url = new URL(
      template
        .replaceAll("{repo}", repo)
        .replaceAll("{number}", String(p.number))
        .replaceAll("{head}", p.head),
    );

    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}

export const View = S.Struct({
  name: S.String,
  query: S.String,
  filter: PullFilter,
  sort: PullSort,
});

export const Draft = S.Struct({
  head: S.String,
  base: S.String,
  target: S.String,
  body: S.String,
  event: Verdict,
  comments: S.Array(LineNote),
});

export type Draft = typeof Draft.Type;

export const PullStorage = S.Struct({
  reviewURL: S.optionalKey(S.String),
  drafts: S.Record(S.String, Draft),
  views: S.Array(View),
});

export type PullStorage = typeof PullStorage.Type;

export const emptyStorage: PullStorage = { drafts: {}, views: [] };

export const PullState = S.Struct({
  project: S.String,
  prompt: S.String,
  repo: S.String,
  items: S.Array(PullSummary),
  item: S.NullOr(PullDetails),
  page: S.Int,
  more: S.Boolean,
  loading: S.Boolean,
  error: S.String,
  notice: S.String,
  offline: S.optionalKey(S.Boolean),
  changed: S.Boolean,
  number: S.Int,
  tab,
  filter: PullFilter,
  sort: PullSort,
  query: S.String,
  viewName: S.String,
  note: S.NullOr(LineNote),
  edit: S.Int,
  reviewers: S.String,
  method: MergeMethod,
  useFactory: S.Boolean,
});

export type PullState = typeof PullState.Type;

export const initialPulls: PullState = {
  project: "",
  prompt: "",
  repo: "",
  items: [],
  item: null,
  page: 0,
  more: false,
  number: 0,
  loading: false,
  error: "",
  notice: "",
  changed: false,
  tab: "Overview",
  filter: "open",
  sort: "updated",
  query: "",
  viewName: "",
  note: null,
  edit: -1,
  reviewers: "",
  method: "merge",
  useFactory: false,
};

export const PullEdit = S.Struct({
  prompt: S.optionalKey(S.String),
  tab: S.optionalKey(tab),
  query: S.optionalKey(S.String),
  viewName: S.optionalKey(S.String),
  note: S.optionalKey(S.NullOr(LineNote)),
  edit: S.optionalKey(S.Int),
  reviewers: S.optionalKey(S.String),
  method: S.optionalKey(MergeMethod),
  useFactory: S.optionalKey(S.Boolean),
});

export const listAction = (
  view: Pick<PullState, "filter" | "sort"> = initialPulls,
  page = 1,
) => PullAction.cases.List.make({ filter: view.filter, sort: view.sort, page });

// Read common checkout snippets as text. Never send a command to a shell.
export function pullNumber(input: string, repo: string) {
  const match =
    /^gh[ \t]+pr[ \t]+checkout[ \t]+(\S+)(?:[ \t]+(?:-R|--repo)[ \t]+([\w.-]+\/[\w.-]+))?$/.exec(
      input.trim(),
    );

  const token = match?.[1] ?? input.trim();

  const url =
    /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/([1-9]\d{0,8})(?:\/[^\s?#]*)?(?:[?#]\S*)?$/i.exec(
      token,
    );

  if (
    [match?.[2], url?.[1]].some(
      (name) => name && name.toLowerCase() !== repo.toLowerCase(),
    )
  )
    return undefined;
  const number = url?.[2] ?? /^#?([1-9]\d{0,8})$/.exec(token)?.[1];

  return number ? Number(number) : undefined;
}

export function draftKey(repo: string, number: number) {
  return repo.toLowerCase() + "#" + number;
}

export function draftFor(
  storage: PullStorage,
  repo: string,
  p: PullDetails,
): Draft {
  return (
    storage.drafts[draftKey(repo, p.number)] ?? {
      head: p.head,
      base: p.base,
      target: p.target,
      body: "",
      event: "COMMENT",
      comments: [],
    }
  );
}

export function amended(
  storage: PullStorage,
  key: string,
  draft: Draft | null,
): PullStorage {
  const drafts = { ...storage.drafts };

  if (
    !draft ||
    (!draft.body && !draft.comments.length && draft.event === "COMMENT")
  )
    delete drafts[key];
  else drafts[key] = draft;

  return { ...storage, drafts };
}

export function rangeLabel(note: typeof LineNote.Type) {
  return note.start ? note.start + "–" + note.line : String(note.line);
}

export function carryOver(p: PullDetails, draft: Draft): Draft {
  const notes = draft.comments.map(
    (n) =>
      n.path +
      ":" +
      rangeLabel(n) +
      " (" +
      n.side +
      ", previous revision)\n" +
      n.body,
  );

  return {
    head: p.head,
    base: p.base,
    target: p.target,
    event: "COMMENT",
    comments: [],
    body: [draft.body, ...notes].filter(Boolean).join("\n\n"),
  };
}
