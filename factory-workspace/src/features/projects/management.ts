import { Schema as S } from "effect";
import {
  Action,
  FactoryPreference,
  type Project,
  localFactoryReady,
} from "../../../shared/contracts.ts";
import { selectFactory } from "../../../shared/factorySelection.ts";
import {
  ProjectProfile,
  defaultProfile,
  projectImpact,
} from "../../../shared/projectManagement.ts";
import { sharedRoot } from "../../../shared/relocation.ts";
import { Msg, send, set, type Model } from "../../app/model.ts";
import { TextInput, type H } from "../../app/ui.ts";
import {
  Actions,
  Button,
  Icon,
  Property,
  inputStyle,
} from "../../components/controls.ts";
import { ProjectMark } from "../../components/ThreadItem.ts";
import { Select } from "../../components/Select.ts";
import "./management.css";

function workflow(h: H, m: Model, p: Project) {
  const d = m.data.defaults;

  const labels = {
    project: "Project factory",
    global: "Global factory",
    pstack: "Built-in PStack",
    direct: "Direct agent",
  };

  return h.label.class("project-field").children(
    "Default workflow",
    Select(h, {
      key: "project-workflow",
      props: {
        label: "Default workflow",
        framed: true,
        disabled: m.busy || !m.online,
        value: d.factories?.[p.id] ?? "",
        options: [
          { label: "Use global preference", value: "" },
          ...FactoryPreference.literals.map((value) => ({
            value,
            label: labels[value],
            disabled:
              value !== "direct" &&
              !localFactoryReady(selectFactory(p, d, m.data.pstack, value)),
          })),
        ],
      },
      onEmit: {
        Changed: ({ value }) =>
          send(
            Action.cases.ProjectWorkflow.make({
              project: p.id,
              choice: value
                ? S.decodeUnknownSync(FactoryPreference)(value)
                : null,
              revision: d.revision,
            }),
          ),
      },
    }),
  );
}

function identity(h: H, m: Model, p: Project) {
  const profile = m.projectDraft;

  const change = (patch: Partial<ProjectProfile>) =>
    Msg.ProjectDraft({ profile: { ...profile, ...patch } });

  const original = m.originalProfile;
  const name = profile.alias || p.path.split("/").at(-1) || p.name;

  const dirty =
    profile.alias !== original.alias ||
    profile.color !== original.color ||
    profile.icon !== original.icon;

  const disabled =
    !dirty || m.busy || !m.online || (!!profile.alias && !profile.alias.trim());

  const save = send(
    Action.cases.UpdateProject.make({
      id: p.id,
      expected: original,
      profile: { ...profile, alias: profile.alias.trim() },
    }),
  );

  return h.form
    .class("project-identity")
    .on("submit", () => (disabled ? undefined : save), { preventDefault: true })
    .children(
      h.label.class("project-field").children(
        "Display name",
        h.input
          .class(inputStyle)
          .attrs({
            "aria-label": "Display name",
            placeholder: p.path.split("/").at(-1) || p.name,
            maxlength: "100",
          })
          .value(profile.alias)
          .on("input", (e) => change({ alias: e.value })),
      ),
      h.div.class("project-symbols").children(
        ProjectProfile.fields.icon.literals.map((icon) =>
          Button(h, {
            label: icon || "Automatic icon",
            icon: icon || "RotateCcw",
            variant: "icon",
            selected: icon === profile.icon,
            onClick: change({ icon }),
          }),
        ),
        h.span.class("project-divider"),
        ProjectProfile.fields.color.literals.map((color) =>
          h.button
            .key(color || "auto")
            .attrs({
              type: "button",
              "aria-label": color || "Automatic color",
              title: color || "Automatic color",
              "aria-pressed": String(color === profile.color),
            })
            .class("project-swatch")
            .on("click", change({ color }))
            .children(
              color
                ? ProjectMark(h, " ", { ...profile, icon: "", color })
                : Icon(h, "RotateCcw", 14),
            ),
        ),
      ),
      h.div.class("project-preview").children(
        ProjectMark(h, name, profile, p.image),
        h.strong.class("truncate").children(name),
        Button(h, {
          label: "Reset",
          variant: "plain",
          onClick: change({ ...defaultProfile, archived: profile.archived }),
        }),
        Button(h, {
          label: "Save changes",
          variant: "primary",
          disabled,
          onClick: save,
        }),
      ),
    );
}

export function projectPanel(h: H, m: Model, p: Project | undefined) {
  const add = Button(h, {
    label: "Add project",
    icon: "FolderPlus",
    onClick: set("modal", "Add project"),
  });

  if (!p)
    return h.div(
      h.p(
        m.managedProject
          ? "This project is no longer available."
          : "Add a project to manage its settings.",
      ),
      add,
    );
  const { id, path } = p;

  const open = (page: Extract<Msg, { _tag: "ManageProject" }>["page"]) =>
    Msg.ManageProject({ id, page });

  const profile = p.profile ?? defaultProfile;
  const blocked = m.busy || !m.online;
  const pinned = !!m.layout.pinnedProjects?.includes(id);

  const pin = Button(h, {
    label: pinned ? "Unpin project" : "Pin project",
    variant: "plain",
    icon: "Pin",
    onClick: Msg.PinProject({ id }),
  });

  const archive = Button(h, {
    label: profile.archived
      ? "Restore project"
      : m.modal === "Remove project"
        ? "Archive instead"
        : "Archive project",
    icon: "Archive",
    variant: "plain",
    disabled: blocked,
    onClick: send(
      Action.cases.UpdateProject.make({
        id,
        expected: profile,
        profile: { ...profile, archived: !profile.archived },
      }),
    ),
  });

  const folder =
    m.desktop &&
    Button(h, {
      label: "Open folder",
      variant: "plain",
      icon: "Folder",
      onClick: Msg.Native({ id, terminal: false }),
    });

  const copy = Button(h, {
    label: m.copiedText === "project/" + id ? "Path copied" : "Copy path",
    variant: "plain",
    icon: "Copy",
    onClick: Msg.CopyText({ key: "project/" + id, text: path }),
  });

  const title = h.div
    .class("project-title")
    .children(
      ProjectMark(h, p.name, profile, p.image),
      h.strong.class("truncate").children(p.name),
    );

  if (m.modal === "Project menu")
    return h.div.class("project-commands").children(
      title,
      h.code(path),
      !profile.archived &&
        Button(h, {
          label: "New thread",
          variant: "plain",
          icon: "Plus",
          onClick: Msg.PickProject({ id }),
        }),
      folder,
      copy,
      !profile.archived && pin,
      Button(h, {
        label: "Project settings",
        variant: "plain",
        icon: "Settings2",
        onClick: open("Projects"),
      }),
      archive,
    );

  if (m.modal === "Remove project" || m.modal === "Reassign folder") {
    const impact = projectImpact(m.data, id);

    const warning =
      impact.active &&
      h.p
        .class("error")
        .children("Stop running threads and resolve pending approvals first.");

    const removing = m.modal === "Remove project";
    const changed = impact.expected !== m.projectReview;
    const roots = m.data.runs.filter((r) => sharedRoot(r, p)).length;
    const expected = m.projectReview;

    return h.div.class("project-confirm").children(
      title,
      h.code(path),
      removing
        ? h.div(
            h.p(
              "Permanently delete this project from Factory Code? This cannot be undone.",
            ),
            Property(h, "Threads", String(impact.threads)),
            Property(h, "Archived threads", String(impact.archived)),
            Property(h, "Automations", String(impact.jobs)),
            h.p(
              "Local threads, drafts on this device, designs, automations, saved actions and project settings will be deleted. Files, repositories and worktrees will stay on disk.",
            ),
          )
        : h.div(
            h.p(
              "Choose an existing " +
                (p.folder ? "folder" : "Git repository") +
                " for this project. No files will move.",
            ),
            TextInput(
              h,
              "path",
              "Replacement folder",
              m.path,
              "Absolute path or ~/Projects/…",
            ),
            m.desktop &&
              Button(h, {
                label: "Browse folders",
                icon: "Folder",
                onClick: Msg.Native({ id: "", terminal: false }),
              }),
            h.p(
              "This updates " +
                roots +
                " root threads, including archived conversations. They switch to direct chat with the new instructions. Queues pause and PR watches stop. Separate worktrees keep their paths.",
            ),
            h.p(
              "Saved actions and permissions carry over. Review them before running commands. Scheduled automations will pause.",
            ),
          ),
      warning,
      changed &&
        h.p
          .class("error")
          .children("The project changed. Go back and review it again."),
      Actions(h).children(
        Button(h, { label: "Cancel", onClick: open("Projects") }),
        removing && !profile.archived && archive,
        Button(h, {
          label: removing ? "Remove project" : "Confirm folder change",
          icon: removing ? "Trash2" : "Folder",
          className: removing ? "danger" : "",
          disabled:
            changed ||
            blocked ||
            impact.active ||
            (!removing && (!m.path.trim() || m.path.trim() === path)),
          onClick: send(
            removing
              ? Action.cases.Remove.make({ id, expected })
              : Action.cases.RelocateProject.make({
                  id,
                  expected,
                  path: m.path,
                }),
          ),
        }),
      ),
    );
  }

  const choices = m.data.projects;
  const archived = choices.filter((item) => item.profile?.archived);
  const visible = choices.filter((item) => !item.profile?.archived);

  return h.div
    .key(id)
    .class("project-management")
    .children(
      h.div.class("project-selector").children(
        Select(h, {
          key: "managed-project",
          props: {
            label: "Manage project",
            framed: true,
            value: id,
            options: [...visible, ...archived].map((item) => ({
              value: item.id,
              label: item.name + (item.profile?.archived ? " · Archived" : ""),
            })),
          },
          onEmit: {
            Changed: ({ value }) =>
              Msg.ManageProject({ id: value, page: "Projects" }),
          },
        }),
        add,
      ),
      h.div.class("project-title").children(title, !profile.archived && pin),
      identity(h, m, p),
      h.h4(p.folder ? "Folder" : "Repository"),
      h.code.class("project-path").children(path),
      Actions(h).children(
        folder,
        copy,
        !p.folder &&
          Button(h, {
            label: "Refresh project",
            variant: "plain",
            icon: "RefreshCw",
            disabled: blocked,
            onClick: send(Action.cases.Refresh.make({ id })),
          }),
        !p.example &&
          Button(h, {
            label: "Change project folder",
            variant: "plain",
            icon: "Folder",
            onClick: open("Reassign folder"),
          }),
      ),
      h.h4("Defaults and actions"),
      !p.folder && workflow(h, m, p),
      Actions(h).children(
        !p.folder &&
          Button(h, {
            label: "Project factory",
            icon: "Workflow",
            onClick: open("Studio"),
          }),
        Button(h, {
          label: "Project actions",
          icon: "Play",
          onClick: Msg.OpenActions({ project: id }),
        }),
        Button(h, {
          label: "Models and reasoning",
          icon: "Box",
          onClick: open("Models"),
        }),
        Button(h, {
          label: "Permissions",
          icon: "ShieldCheck",
          onClick: open("Threads"),
        }),
        !p.folder &&
          Button(h, {
            label: "Worktree settings",
            icon: "GitBranch",
            onClick: open("Worktrees"),
          }),
      ),
      h.h4("Archive"),
      h.p(
        "Hide this project from new thread pickers. History and settings stay available. Scheduled automations keep running.",
      ),
      archive,
      archived.length > 0 &&
        h.div.class("project-archive").children(
          h.h4("Archived projects"),
          archived.map((item) =>
            h.button
              .key(item.id)
              .class("plain")
              .on("click", Msg.ManageProject({ id: item.id, page: "Projects" }))
              .children(
                ProjectMark(h, item.name, item.profile, item.image),
                h.span.class("truncate").children(item.name),
                Icon(h, "ChevronRight", 14),
              ),
          ),
        ),
      h.h4("Danger zone"),
      h.p("Delete local project data and history. Your files stay on disk."),
      Button(h, {
        label: "Remove project",
        className: "danger",
        icon: "Trash2",
        onClick: open("Remove project"),
      }),
    );
}
