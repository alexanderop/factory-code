import { Action, scratchId, type Run } from "../../../shared/contracts.ts";
import {
  MoveTarget,
  sharedRoot,
  movable,
  canCheckFolder,
  workspaceStamp,
  destination,
} from "../../../shared/relocation.ts";
import { Msg, choose, set, send, type Model } from "../../app/model.ts";
import { focus, TextInput, type H } from "../../app/ui.ts";
import { Button, Property, Actions, Icon } from "../../components/controls.ts";

function root(m: Model, r: Run) {
  return m.data.projects.find((p) => sharedRoot(r, p));
}

export function openMove(m: Model, id: string, project = "", folder = false) {
  const r = m.data.runs.find((run) => run.id === id);

  if (!r || !movable(r) || m.busy || !m.online) return m;

  if (
    project &&
    (project === scratchId
      ? r.project === scratchId && !r.missing
      : !m.data.projects.some((p) => p.id === project && destination(r, p)))
  )
    return m;

  return {
    ...(id === m.thread ? m : choose(m, id)),
    query: "",
    path: "",
    error: "",
    moveStamp: workspaceStamp(r),
    moveProject: project,
    modal: folder
      ? root(m, r)
        ? "Change project folder"
        : "Choose folder"
      : project === scratchId
        ? "Continue without project"
        : "Move to project",
  };
}

export function moveButton(h: H, r: Run) {
  return (
    movable(r) &&
    Button(h, {
      label: "Move to project",
      icon: "Folder",
      variant: "plain",
      onClick: Msg.OpenMove({ id: r.id }),
    })
  );
}

export function recovery(h: H, m: Model, r: Run) {
  if (!r.missing || !canCheckFolder(r)) return;
  const shared = root(m, r);

  return h.div.class("pr-card").children(
    h.h3("Workspace folder unavailable"),
    h.p(
      r.remote
        ? "Restore the folder on " + r.remote.name + " and check again."
        : r.sideChat
          ? "Restore this folder or move the parent to continue."
          : "Sending is paused. Restore this folder or choose where the next message should run.",
    ),
    !r.remote && Property(h, "Missing folder", r.cwd),
    Actions(h).children(
      Button(h, {
        label: "Check again",
        disabled: m.busy || !m.online,
        icon: "RefreshCw",
        onClick: send(
          Action.cases.CheckFolder.make({
            id: r.id,
            expected: workspaceStamp(r),
          }),
        ),
      }),
      !r.remote &&
        !r.sideChat &&
        !shared?.example &&
        Button(h, {
          label: shared ? "Change project folder" : "Choose folder",
          icon: "Folder",
          onClick: Msg.OpenMove({ id: r.id, folder: true }),
        }),
      moveButton(h, r),
      !r.remote &&
        !r.sideChat &&
        Button(h, {
          label: "Continue without project",
          variant: "plain",
          onClick: Msg.OpenMove({ id: r.id, project: scratchId }),
        }),
    ),
  );
}

export function movePanel(h: H, m: Model, r: Run) {
  if (!movable(r) || workspaceStamp(r) !== m.moveStamp)
    return h.p(
      "The thread changed. Reopen this dialog to review its workspace.",
    );

  const folder =
    m.modal === "Choose folder" || m.modal === "Change project folder";

  const shared = folder && !!root(m, r);

  const affected = shared
    ? m.data.runs.filter((run) => sharedRoot(run, root(m, r)))
    : m.data.runs.filter(
        (run) => run.id === r.id || run.sideChat?.parent === r.id,
      );

  const dirty = m.documents.filter(
    (d) => d.text !== d.draft && affected.some((run) => run.id === d.id),
  );

  const projects = m.data.projects.filter(
    (p) => !p.profile?.archived && destination(r, p),
  );

  const q = m.query.trim().toLowerCase();

  const matches = projects.filter((p) =>
    (p.name + " " + p.path).toLowerCase().includes(q),
  );

  const p = projects.find((p) => p.id === m.moveProject);
  const scratch = m.moveProject === scratchId;

  const target = folder
    ? MoveTarget.cases.Folder.make({ path: m.path, shared })
    : scratch
      ? MoveTarget.cases.Scratch.make({})
      : p
        ? MoveTarget.cases.Project.make({
            id: p.id,
            path: p.path,
            revision: p.revision,
          })
        : null;

  const action = target
    ? send(
        Action.cases.MoveThread.make({
          id: r.id,
          expected: m.moveStamp,
          target,
        }),
      )
    : Msg.Close();

  return h.div(
    h.strong(r.title),
    Property(h, "Current folder", r.cwd),
    folder
      ? h.div(
          h.p(
            shared
              ? "Update the project path for all " +
                  affected.length +
                  " threads using its root. Separate worktrees keep their paths."
              : "Only this thread will use the replacement folder.",
          ),
          TextInput(h, "path", "Replacement folder", m.path).onMount(focus({})),
          m.desktop &&
            Button(h, {
              label: "Browse folders",
              icon: "Folder",
              onClick: Msg.Native({ id: "", terminal: false }),
            }),
        )
      : m.modal === "Move to project" &&
          h.div(
            TextInput(
              h,
              "query",
              "Search projects by name or path",
              m.query,
            ).onMount(focus({})),
            h.div.class("move-projects scroll").children(
              matches.map((item) =>
                h.button
                  .class("command-item")
                  .attr("aria-pressed", String(item.id === p?.id))
                  .on("click", set("moveProject", item.id))
                  .children(
                    Icon(h, item.id === p?.id ? "CircleCheck" : "Folder", 15),
                    h.span.class("truncate").children(item.name),
                    h.small.class("truncate").children(item.path),
                  ),
              ),
              !matches.length &&
                h.p(
                  "No matching projects. Add a project to make it available here.",
                ),
              (r.project !== scratchId || r.missing) &&
                "no project".includes(q) &&
                Button(h, {
                  label: "No project",
                  selected: scratch,
                  onClick: set("moveProject", scratchId),
                }),
            ),
          ),
    scratch
      ? h.p("Continue in a new, empty scratch folder.")
      : p && Property(h, "Destination", p.path),
    h.p(
      "Keep this conversation and its link. Files stay where they are. The next message uses a direct agent in the destination folder with its instructions.",
    ),
    h.p
      .class("muted")
      .children(
        "Open terminals will close. Queued messages pause and PR watches stop.",
      ),
    !!dirty.length &&
      h.p
        .class("red")
        .children(
          r.missing
            ? "Copy your unsaved edits before discarding them, or restore the original folder."
            : "Save or discard edits in the affected threads before moving.",
        ),
    r.missing &&
      dirty.map((d) =>
        h.div(
          h.strong(d.path),
          h.pre.class("move-projects scroll").children(d.draft),
          Button(h, {
            label: "Discard edits to " + d.path,
            className: "danger",
            onClick: Msg.DiscardFile({
              id: d.id,
              path: d.path,
              revision: d.revision,
            }),
          }),
        ),
      ),
    Actions(h).children(
      Button(h, { label: "Cancel", onClick: Msg.Close() }),
      Button(h, {
        label: folder
          ? "Use folder"
          : scratch
            ? "Create scratch folder"
            : "Move thread",
        variant: "primary",
        disabled:
          dirty.length > 0 ||
          !target ||
          m.busy ||
          !m.online ||
          (folder && !m.path.trim()),
        onClick: action,
      }),
    ),
  );
}
