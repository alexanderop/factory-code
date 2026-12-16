import { openSurface } from "../workspacePanel/state.ts";
import { levels } from "../../../shared/models.ts";
import { workspaces } from "../../../shared/contracts.ts";
import {
  choose,
  fresh,
  projectOf,
  selected,
  type Model,
  type Msg,
} from "../../app/model.ts";

import {
  linkedPulls,
  hasPull,
  parsePull,
} from "../../../shared/linkedPulls.ts";

type Link = Extract<Msg, { _tag: "CopyLink" }>;

export function linkFragment(m: Model, { kind, text }: Link) {
  const thread = kind === "thread" || kind === "threadDraft";

  if (thread && !m.thread) throw Error("Choose a thread.");

  if (kind !== "thread" && (!text.trim() || text.length > 8000))
    throw Error("Choose a prompt between 1 and 8,000 characters.");
  const params = new URLSearchParams();

  if (kind !== "thread") params.set("prompt", text);

  if (kind === "pull") {
    const run = selected(m);

    const pull = run && linkedPulls(run)[0];

    if (!pull) throw Error("Choose a thread with a pull request.");
    params.set("pr", pull.repo + "/" + pull.number);
  }

  if (kind === "project") {
    const repo = projectOf(m)?.githubRepo;

    if (!repo) throw Error("This project has no recognized GitHub repository.");
    params.set("repo", repo);
    params.set("provider", m.provider);

    if (m.model.trim()) params.set("model", m.model.trim());

    if (m.effort) params.set("effort", m.effort);
  }

  return (
    (thread ? "threads/" + m.thread : "new") +
    (params.size ? "?" + params.toString() : "")
  );
}

function repository(raw: string) {
  const match =
    /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)?(?:\.git)?\/?$/i.exec(
      raw,
    );

  if (
    !match?.[1] ||
    match[1].split("/").some((part) => part === "." || part === "..")
  )
    throw Error("Choose a GitHub repository in owner/name format.");

  return match[1];
}

export function readLink(value: string) {
  const url = new URL(value.trim());

  const imported =
    url.origin === "https://app.t3.codes" && url.pathname === "/new";

  const local =
    url.protocol === "http:" &&
    ["127.0.0.1", "localhost"].includes(url.hostname);

  if (!imported && !local)
    throw Error("Use a local Factory Code link or a T3 Code new prompt link.");
  const route = imported ? "new" + url.search : url.hash.slice(1);
  const match = /^(new|threads\/([\w-]+))(?:\?(.*))?$/.exec(route);

  if (!match) throw Error("This link does not contain a prompt or thread.");
  const thread = match[2] ?? "";
  const params = new URLSearchParams(match[3] ?? "");
  const raw = params.get("prompt") ?? "";

  if (raw.length > 8000)
    throw Error("Prompt links support up to 8,000 characters.");

  const text = raw.replace(
    /[\p{Cf}\u034F\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu,
    "",
  );

  let repo = params.has("repo") ? repository(params.get("repo") ?? "") : "";
  let pull = "";

  if (params.has("pr")) {
    const pr =
      /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+)\/(?:pull\/)?([1-9]\d*)\/?$/.exec(
        params.get("pr") ?? "",
      );

    if (!pr)
      throw Error("Use a GitHub pull request link or owner/name/number.");
    repo = repository(pr[1]);
    pull = "https://github.com/" + repo + "/pull/" + pr[2];
  }

  if (!thread && !text.trim() && !pull)
    throw Error("This link has an empty prompt.");
  const provider = params.get("provider") ?? "";

  return {
    thread,
    pull,
    repo,
    provider: provider === "claude" ? "claude-code" : provider,
    model: params.get("model") ?? "",
    effort:
      levels(provider === "claude" ? "claude-code" : provider).find(
        (v) => v === params.get("effort"),
      ) ?? "",
    prompt:
      pull && text.includes(pull)
        ? text
        : [text, pull].filter(Boolean).join("\n\n"),
    cleaned: raw !== text,
  };
}

export function openLink(m: Model, link: string): Model {
  try {
    const incoming = readLink(link);
    const run = m.data.runs.find((r) => r.id === incoming.thread);

    if (incoming.thread && !run)
      throw Error("This thread is not available in this workspace.");

    if (run && !incoming.prompt) {
      const next = choose(m, run.id);

      return {
        ...next,
        ...(m.desktop && link.endsWith("?float=1")
          ? {
              ...openSurface(next, "Browser"),
              preview: { ...next.preview, open: true, large: true },
            }
          : undefined),
        incoming: "",
        filter: run.archived ? "Archived" : "Threads",
        projectFilter: "",
      };
    }

    if (
      run &&
      (run.remote || run.cloud || run.provider === "example" || run.archived)
    )
      throw Error("This thread cannot receive a linked draft.");
    const targets = m.data.projects;

    const project = incoming.repo
      ? targets.find(
          (p) => p.githubRepo?.toLowerCase() === incoming.repo.toLowerCase(),
        )
      : projectOf(m);

    return {
      ...m,
      modal: "Review prompt link",
      incoming: link,
      linkProject: run?.project ?? project?.id ?? "",
      error: "",
    };
  } catch (e) {
    return {
      ...m,
      incoming: "",
      modal: m.modal === "Review prompt link" ? "" : m.modal,
      error: e instanceof Error ? e.message : "Invalid link.",
    };
  }
}

export function linkedThreads(m: Model, url: string) {
  const pull = parsePull(url);

  if (!pull) return [];

  return m.data.runs.filter(
    (run) =>
      !run.archived &&
      !run.remote &&
      !run.cloud &&
      run.provider !== "example" &&
      hasPull(run, pull),
  );
}

export function draftFromLink(m: Model, thread?: string) {
  const link = readLink(m.incoming);

  if (thread) {
    if (
      link.thread ||
      !link.pull ||
      !linkedThreads(m, link.pull).some((r) => r.id === thread)
    )
      return { ...m, error: "This linked thread is no longer available." };

    link.thread = thread;
  }

  const run = m.data.runs.find((r) => r.id === link.thread);

  if (
    link.thread &&
    (!run ||
      run.archived ||
      run.remote ||
      run.cloud ||
      run.provider === "example")
  )
    return { ...m, error: "This thread is no longer available for a draft." };

  if (!run && !workspaces(m.data).some((p) => p.id === m.linkProject))
    return { ...m, error: "Select a project." };

  const target = link.thread
    ? choose(m, link.thread)
    : !m.thread && m.project === m.linkProject
      ? fresh(m, m.linkProject, m.draftGroup, m.draftSlot)
      : fresh(m, m.linkProject);

  const provider = link.provider;

  const valid =
    (provider === "codex" ||
      provider === "claude-code" ||
      provider === "factory") &&
    (m.data.providers.includes(provider) ||
      (provider === "factory" && target.provider === "factory"));

  const validModel =
    !link.model || /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,99}$/.test(link.model);

  const apply =
    !link.thread &&
    valid &&
    validModel &&
    !projectOf(target)?.factory?.sketchcastRunner;

  return {
    ...target,
    incoming: "",
    projectFilter: "",
    filter: "Threads",
    draft: [target.draft, link.prompt].filter(Boolean).join("\n\n"),
    followUp: run?.status === "waiting",
    provider: apply ? provider : target.provider,
    model: apply ? link.model : target.model,
    speed: apply ? "" : target.speed,
    effort: apply ? link.effort : target.effort,
    comparisons: apply ? [] : target.comparisons,
    error:
      !apply && (provider || link.model)
        ? "The requested provider or model could not be applied. Check the composer settings before sending."
        : "",
  } satisfies Model;
}
