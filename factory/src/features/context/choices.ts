import { workspaces } from "../../../shared/contracts.ts";
import { linkedPulls, pullUrl } from "../../../shared/linkedPulls.ts";
import { matchRank } from "../../../shared/projectPicker.ts";
import { catalog } from "../models/catalog.ts";
import { referenceText, type Reference } from "../../../shared/context.ts";
import type { Model } from "../../app/model.ts";
import { commands } from "./commands.ts";
import type { Trigger } from "./state.ts";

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

  const word = raw
    .slice(1)
    .toLowerCase()
    .replace(/^\.?\//, "");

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
    if (word && !Number.isFinite(matchRank(path, word))) continue;
    files.push({
      ref: { kind: "file", value: path },
      label: path.slice(path.lastIndexOf("/") + 1),
      detail: path,
    });

    if (!word && files.length >= 30) break;
  }

  if (!word)
    return Array.from({ length: 30 }, (_, i) =>
      groups.flatMap((g) => g.slice(i, i + 1)),
    ).flat();
  const ranked: Choice[][] = [[], [], [], [], [], []];

  for (const row of groups.flat()) {
    const name = matchRank(row.label, word);
    const value = row.ref.value.toLowerCase();

    if (value === word) ranked[0].push(row);
    else if (name < 3) ranked[name + 1].push(row);
    else if (value.includes(word)) ranked[4].push(row);
    else if (name === 3 || row.ref.kind === "file") ranked[5].push(row);
  }

  return ranked.flat().slice(0, 100);
}

export function suggestions(m: Model, trigger: Trigger) {
  if (/^[$/]/.test(trigger.raw))
    return commands(m, trigger, trigger.owner.startsWith("queue/"));

  return choices(m).map(({ ref, label, detail }) => ({
    value: referenceText(ref),
    label,
    detail,
    kind: ref.kind,
    open: false,
  }));
}
