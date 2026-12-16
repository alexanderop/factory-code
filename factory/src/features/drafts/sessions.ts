import { groupKey } from "../../../shared/sidebar.ts";
import { workspaces } from "../../../shared/contracts.ts";
import {
  activeDraft,
  currentDrafts,
  draftMode,
  draftAddress,
  draftId,
  fresh,
  type Model,
  type ComposerDraft,
} from "../../app/model.ts";

function groupName(m: Model, group: string) {
  return (
    group &&
    m.data.runs.find((r) => !r.archived && groupKey(r) === group)?.organization
      ?.group
  );
}

// Use the saved list until the next navigation. The first keystroke in a new
// draft must not renumber the sidebar targets under a keyboard user.
export function visibleDrafts(m: Model) {
  if (m.filter !== "Threads" || m.arranging) return [];
  const projects = new Map(workspaces(m.data).map((p) => [p.id, p]));
  const active = activeDraft(m);

  return Object.entries(m.drafts)
    .flatMap(([key, saved]) => {
      const address = draftAddress(key);

      if (!address || (m.projectFilter && address.project !== m.projectFilter))
        return [];
      const project = projects.get(address.project);

      if (!project) return [];
      const current = key === active;
      const files = current ? m.attachments : saved.attachments;
      const text = current ? m.draft : saved.text;

      if (!files?.length && !text.trim()) return [];

      return [
        {
          key,
          current,
          project: project.name,
          profile: project.profile,
          image: project.image,
          group: groupName(m, address.group),
          text,
          files,
          title:
            text.trim().slice(0, 100).replace(/\s+/g, " ") ||
            files?.[0]?.name ||
            "Attachment",
          count: files?.length ?? 0,
          created: saved.created ?? 0,
        },
      ];
    })
    .sort((a, b) => b.created - a.created);
}

export function openDraft(m: Model, key: string) {
  const address = draftAddress(key);

  if (
    !address ||
    !m.drafts[key] ||
    !workspaces(m.data).some((p) => p.id === address.project)
  )
    return m;
  const { project, group, slot } = address;
  const next = fresh(m, project, group, slot);

  if (!group || groupName(m, group)) return next;
  const drafts = { ...next.drafts };
  delete drafts[key];

  return {
    ...next,
    drafts,
    draftSlot: crypto.randomUUID(),
    draftGroup: "",
    error: "This group was removed. Recovered your draft outside the group.",
  };
}

export function blankDraft(m: Model, project: string, group = ""): Model {
  const slot =
    activeDraft(m) === draftId(project, group) ||
    m.drafts[draftId(project, group)]
      ? crypto.randomUUID()
      : "";

  const next = fresh(m, project, group, slot);

  if (
    m.project !== project ||
    m.runner !== "local" ||
    m.thread ||
    next.workflow !== m.workflow
  )
    return next;

  return {
    ...next,
    provider: m.provider,
    model: m.model,
    effort: m.effort,
    speed: m.speed,
    workflow: m.workflow,
    comparisons: m.comparisons,
  };
}

export function newThread(m: Model, project: string) {
  return !m.thread &&
    !m.draftGroup &&
    m.project === project &&
    (m.draft ||
      m.attachments.length ||
      m.uploads.some((u) => u.owner === activeDraft(m)))
    ? blankDraft(m, project)
    : fresh(m, project);
}

export function discard(m: Model, key: string, now = Date.now()): Model {
  const active = key === activeDraft(m);

  if (m.busy || (!active && !draftAddress(key))) return m;
  const uploads = m.uploads.filter((u) => u.owner !== key);
  const drafts = { ...m.drafts };
  const draft = active ? currentDrafts(m)[key] : drafts[key];

  if (!draft || (!draft.text && !draft.attachments?.length))
    return { ...m, uploads, modal: "" };
  delete drafts[key];

  const discards = [
    ...m.discards.filter((d) => d.expires > now && d.key !== key),
    { key, draft, token: crypto.randomUUID(), expires: now + 5000 },
  ];

  const base = {
    ...m,
    uploads,
    drafts,
    discards,
    receipts: [],
    error: "",
    modal: "",
  };

  return active
    ? {
        ...base,
        draft: "",
        attachments: [],
        recall: -1,
        draftEpoch: m.draftEpoch + 1,
        draftCreated: now,
        draftPermission: null,
      }
    : base;
}

export function undoDrafts(m: Model, now = Date.now()): Model {
  if (m.busy) return m;
  const drafts = currentDrafts(m);
  const key = activeDraft(m);
  const next = { ...m, drafts: { ...m.drafts }, modal: "", error: "" };

  for (const item of m.discards) {
    if (item.expires <= now) continue;
    const id = item.key;
    const existing = drafts[id];
    const draft = item.draft;
    const address = draftAddress(id);

    if (!address && !m.data.runs.some((r) => r.id === id && !r.archived))
      continue;

    if (
      existing?.text ||
      existing?.attachments?.length ||
      m.uploads.some((u) => u.owner === id)
    ) {
      next.error = "Kept newer edits. A draft could not be restored.";
      continue;
    }

    const restored = {
      ...draft,
      note: existing?.note ?? "",
      commit: existing?.commit ?? "",
    };

    next.drafts[id] = restored;

    if (key === id)
      Object.assign(next, {
        draft: draft.text,
        attachments: draft.attachments ?? [],
        draftCreated: draft.created ?? now,
        draftPermission: draft.permission ?? null,
        recall: -1,
        draftEpoch: next.draftEpoch + 1,
      });
  }

  return { ...next, discards: [] };
}

export function syncDraft(
  m: Model,
  key: string,
  draft: ComposerDraft | null,
  conflict: boolean,
): Model {
  const address = draftAddress(key);

  if (!address) return m;
  const active = activeDraft(m) === key;
  const drafts = { ...m.drafts };
  const local = currentDrafts(m)[key];

  if (draft) drafts[key] = draft;
  else delete drafts[key];
  const pending = m.uploads.some((u) => u.owner === key);

  if (
    (conflict && local) ||
    pending ||
    (active && (m.busy || m.modal || m.runner !== "local"))
  ) {
    const slot = crypto.randomUUID();
    const copy = draftId(address.project, address.group, slot);

    if (local) drafts[copy] = local;

    return {
      ...m,
      drafts,
      draftSlot: active ? slot : m.draftSlot,
      uploads: m.uploads.map((u) =>
        u.owner === key ? { ...u, owner: copy } : u,
      ),
      error:
        "Another tab changed this draft. Kept your work in a separate draft.",
    };
  }

  if (!active) return { ...m, drafts };

  if (!local && draft) return { ...m, drafts, draftSlot: crypto.randomUUID() };

  return {
    ...m,
    drafts,
    ...draftMode(m, m.project, draft ?? undefined),
    draft: draft?.text ?? "",
    attachments: draft?.attachments ?? [],
    draftCreated: draft?.created ?? Date.now(),
    draftPermission: draft?.permission ?? null,
    draftEpoch: m.draftEpoch + 1,
    recall: -1,
  };
}
