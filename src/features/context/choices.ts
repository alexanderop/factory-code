import { workspaces } from "../../../shared/contracts.ts";
import { linkedPulls, pullUrl } from "../../../shared/linkedPulls.ts";
import { catalog } from "../models/catalog.ts";
import type { Reference } from "../../../shared/context.ts";
import type { Model } from "../../app/model.ts";

type Choice = { ref: Reference; label: string; detail: string };

function pulls(m: Model, word: string) {
  const rows = new Map<string, Choice>();

  for (const run of m.data.runs) {
    if (run.project !== m.project) continue;

    for (const pull of linkedPulls(run)) {
      const value = pullUrl(pull);
      rows.set(value, {
        ref: { kind: "pull", value },
        label: "#" + pull.number + " " + (pull.title ?? run.title),
        detail: pull.repo + " · Linked",
      });
    }
  }

  for (const pull of m.context.result?.pulls ?? []) {
    const value = "https://github.com/" + pull.repo + "/pull/" + pull.number;
    rows.set(value, {
      ref: { kind: "pull", value },
      label: "#" + pull.number + " " + pull.title,
      detail:
        pull.repo + " · " + pull.state + (rows.has(value) ? " · Linked" : ""),
    });
  }

  return [...rows.values()].filter(({ label }) =>
    /^\d+$/.test(word)
      ? label.startsWith("#" + word)
      : label.toLowerCase().includes(word),
  );
}

export function choices(m: Model): Choice[] {
  const raw = m.context.trigger?.raw ?? "";
  const word = raw.slice(1).toLowerCase();

  if (raw.startsWith("#")) return pulls(m, word);

  const groups: Choice[][] = [[], [], [], []];
  const [files, threads, projects, models] = groups;

  for (const { model, name, provider } of catalog(m)) {
    if (!model || !/^[\w.:/-]+$/.test(model)) continue;
    models.push({
      ref: { kind: "model", value: model + ":" + provider },
      label: name || model,
      detail: name ? provider + " · " + model : provider,
    });
  }

  for (const run of m.data.runs) {
    if (
      run.id !== m.thread &&
      !run.cloud &&
      !run.remote &&
      (!run.sideChat ||
        (!run.archived &&
          run.sideChat.parent === m.thread &&
          run.status !== "ready"))
    )
      threads.push({
        ref: { kind: "thread", value: run.id },
        label: run.title,
        detail: run.sideChat
          ? "Side chat"
          : (workspaces(m.data).find((p) => p.id === run.project)?.name ?? ""),
      });
  }

  for (const p of m.data.projects) {
    if (p.path)
      projects.push({
        ref: { kind: "project", value: p.path },
        label: p.name,
        detail: p.path,
      });
  }

  for (const path of m.context.result?.paths ?? []) {
    if (word && !path.toLowerCase().includes(word)) continue;
    files.push({
      ref: { kind: "file", value: path },
      label: path.split("/").at(-1) ?? path,
      detail: path,
    });

    if (!word && files.length >= 30) break;
  }

  if (!word)
    return Array.from({ length: 30 }, (_, i) =>
      groups.flatMap((g) => g.slice(i, i + 1)),
    ).flat();
  const ranked: Choice[][] = [[], [], []];

  for (const row of groups.flat()) {
    const label = row.label.toLowerCase();

    if (label.startsWith(word)) ranked[0].push(row);
    else if (label.includes(word)) ranked[1].push(row);
    else if (row.ref.value.toLowerCase().includes(word)) ranked[2].push(row);
  }

  return ranked.flat().slice(0, 100);
}
