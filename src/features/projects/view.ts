import { pickerFrame, pickerFooter, movePicker } from "../../app/picker.ts";
import { Action, scratchId } from "../../../shared/contracts.ts";
import {
  matchRank,
  pathQuery,
  ProjectIntent,
} from "../../../shared/projectPicker.ts";
import { Msg, send, set, type Model } from "../../app/model.ts";
import { CloseButton, focus, type H } from "../../app/ui.ts";
import { pickerRow, type Row } from "./row.ts";
import { Button, Icon } from "../../components/controls.ts";
import { projectChoices } from "./choices.ts";
import { formatKey } from "../shortcuts/shortcuts.ts";
import {
  completion,
  folderPath,
  repositoryName,
  projectDestination,
} from "./state.ts";

function sourceRows(search: string): Row[] {
  const rows = [
    {
      label: "New project",
      detail: "Start a new Git repository from a name",
      icon: "FolderGit2",
      action: Msg.ReviewProject({
        intent: ProjectIntent.cases.Create.make({ name: "" }),
      }),
    },
    {
      label: "Local folder",
      detail: "Browse a folder on disk",
      icon: "FolderPlus",
      action: set("path", "~/"),
    },
    {
      label: "Git URL",
      detail: "Clone from a remote URL",
      icon: "Link2",
      action: Msg.ReviewProject({
        intent: ProjectIntent.cases.Clone.make({ name: "", source: "" }),
      }),
    },
  ] satisfies Row[];

  return rows.filter((row) =>
    Number.isFinite(matchRank(row.label + " " + row.detail, search)),
  );
}

function pickerRows(m: Model, choosing: boolean, browsing: boolean): Row[] {
  const query = m.path.trim();
  const rows: Row[] = [];

  if (!browsing && choosing) {
    for (const project of projectChoices(m)) {
      rows.push({
        ...project,
        ...(project.id === scratchId && { icon: "MessageSquareDashed" }),
        action: Msg.PickProject({ id: project.id }),
      });
    }
  }

  if (!browsing && !choosing) rows.push(...sourceRows(query));

  const listing = m.projectFolders;

  if (listing) {
    const known = new Set(m.data.projects.map((project) => project.path));

    for (const entry of listing.entries) {
      if (!browsing && known.has(entry.path)) continue;
      rows.push({
        folder: true,
        label: entry.name,
        detail: entry.path,
        icon: "Folder",
        action: set("path", folderPath(entry.path)),
      });
    }

    if (listing.parent)
      rows.push({
        label: "Parent folder",
        detail: listing.parent,
        icon: "ArrowUp",
        action: set("path", folderPath(listing.parent)),
      });
  }

  if (
    !browsing &&
    choosing &&
    (!query || rows.length || "add project".includes(query.toLowerCase()))
  )
    rows.push({
      label: "Add project",
      detail: "New project, local folder or Git URL",
      icon: "FolderPlus",
      shortcut: m.keys.add,
      action: set("modal", "Add project"),
    });

  if (!browsing && query && !rows.length) {
    const clone = /^(?:https:\/\/|git@)/i.test(query);

    const intent = clone
      ? ProjectIntent.cases.Clone.make({
          name: repositoryName(query).slice(0, 80),
          source: query,
        })
      : ProjectIntent.cases.Create.make({ name: query.slice(0, 80) });

    rows.push({
      label: clone ? "Clone repository" : "New project",
      detail: query,
      icon: clone ? "Link2" : "FolderGit2",
      action: Msg.ReviewProject({ intent }),
    });
  }

  return rows;
}

export function projectPicker(h: H, m: Model) {
  const choosing = m.modal === "New thread in";
  const browsing = pathQuery(m.path);
  const projects = choosing && !browsing;
  const listing = m.projectFolders;
  const target = listing?.target || (m.path === "~" ? "~/" : m.path);
  const rows = pickerRows(m, choosing, browsing);

  const active =
    m.pickerIndex < rows.length && m.pickerIndex >= 0
      ? m.pickerIndex
      : browsing || !rows.length
        ? -1
        : 0;

  const submit = listing?.missing
    ? Msg.ReviewProject({
        intent: ProjectIntent.cases.Create.make({ name: target }),
      })
    : send(Action.cases.Add.make({ path: target }));

  const disabled =
    m.busy ||
    !m.online ||
    (browsing && m.path.startsWith(".") && !listing?.target);

  const addLabel = listing?.missing ? "Create & Add" : "Add project";
  const command = m.modal === "Command palette";

  const label = command
    ? "Search commands and threads"
    : choosing
      ? "Search projects"
      : "~/Projects/my-app";

  const caption = browsing ? "Folders" : choosing ? "Projects" : "Add project";

  const back = browsing
    ? set("path", "")
    : m.pickerTrail.length
      ? Msg.BackPicker()
      : set("modal", choosing ? "Command palette" : "New thread in");

  return pickerFrame(h, projects ? "palette project-choices" : "").children(
    h.div.class("picker-search line").children(
      Button(h, {
        label: "Back",
        variant: "icon",
        icon: projects ? "ArrowLeft" : "ChevronLeft",
        onClick: back,
      }),
      !projects && Icon(h, browsing ? "Folder" : "Search", 18),
      h.input
        .key(m.modal + String(browsing))
        .onMount(focus({}))
        .attrs({
          "aria-label": label,
          "aria-controls": "project-options",
          autocomplete: "off",
          spellcheck: "false",
          placeholder: projects
            ? "Search..."
            : "Search or enter a path (e.g. ~/Projects/my-app)",
        })
        .attr("aria-autocomplete", "list")
        .attr(
          "aria-activedescendant",
          active >= 0 ? "project-option-" + active : undefined,
        )
        .value(m.path)
        .disabled(m.busy)
        .on("input", (e) => set("path", e.value))
        .on(
          "keydown",
          (e) => {
            if (e.composing || e.shift || e.alt || m.busy) return;

            if (
              e.key === "Enter" &&
              (e.ctrl || e.meta) &&
              browsing &&
              !disabled
            )
              return submit;

            if (e.ctrl || e.meta) return;

            if (e.key === "Backspace" && !m.path) return back;

            if ((e.key === "ArrowUp" || e.key === "ArrowDown") && rows.length)
              return Msg.FocusPicker({
                index: movePicker(active, rows.length, e.key === "ArrowUp"),
              });

            if (e.key === "Tab" && !browsing && rows[active]?.folder)
              return rows[active].action;

            if (e.key === "Tab" && browsing && m.online) {
              if (active >= 0) return rows[active].action;

              if (!listing) return Msg.CompleteFolder();
              const path = completion(listing);

              if (path) return set("path", path);
            }

            if (e.key === "Enter" && !disabled)
              return active >= 0
                ? rows[active].action
                : browsing
                  ? submit
                  : undefined;

            return;
          },
          { preventDefault: true },
        ),
      browsing &&
        h.button
          .class("picker-add")
          .attrs({ "aria-label": addLabel, title: addLabel })
          .disabled(disabled)
          .on("click", submit)
          .children(
            listing?.missing ? "Create & Add" : "Add",
            h.kbd(active >= 0 ? formatKey(m.mac, "mod+enter") : "Enter"),
          ),
      !browsing && !projects && CloseButton(h),
    ),
    h.div
      .class("picker-results scroll", projects && "palette-results")
      .attrs({ id: "project-options", role: "group", "aria-label": caption })
      .children(
        h.div.class("picker-caption").children(caption),
        rows.map((row, index) =>
          pickerRow(h, m, row, index, index === active, projects),
        ),
        browsing &&
          !listing &&
          h.small.class("picker-hint").children("Looking for folders…"),
        listing?.problem &&
          h.small.class("picker-hint").children(listing.problem),
        browsing &&
          listing &&
          !listing.entries.length &&
          !listing.problem &&
          h.small.class("picker-hint").children("No matching folders"),
        listing?.more &&
          h.small
            .class("picker-hint")
            .children("Type more to narrow the results."),
      ),
    projects
      ? pickerFooter(h, true)
      : h.div.class("picker-footer line").children(
          browsing
            ? h.span(h.kbd("Tab"), " Complete")
            : h.span(h.kbd("↑ ↓"), " Navigate"),
          h.span(h.kbd("↵"), browsing && active < 0 ? " Add" : " Select"),
          h.span.class("tool-spacer"),
          browsing &&
            !listing?.missing &&
            Button(h, {
              label: "Open plain folder",
              variant: "plain",
              icon: "Folder",
              disabled,
              onClick: send(
                Action.cases.Add.make({ path: target, folder: true }),
              ),
            }),
          m.desktop &&
            Button(h, {
              label: "Choose folder",
              variant: "plain",
              icon: "FolderPlus",
              onClick: Msg.Native({ id: "", terminal: false }),
            }),
        ),
  );
}

export function repositoryPicker(h: H, m: Model) {
  const clone = m.modal === "Clone repository";
  const inferred = clone ? repositoryName(m.repoUrl) : "";
  const destination = projectDestination(m.repoName.trim() || inferred);

  const disabled =
    m.busy || !m.online || !destination.name || (clone && !m.repoUrl.trim());

  const create = send(
    Action.cases.CreateProject.make({
      ...destination,
      source: clone ? m.repoUrl : null,
    }),
  );

  const back = m.pickerTrail.length
    ? Msg.BackPicker()
    : set("modal", "Add project");

  const submit = (e: { key: string; composing: boolean }) => {
    if (e.composing || m.busy) return;

    if (e.key === "Backspace" && !m.repoName && !m.repoUrl) return back;

    return e.key === "Enter" && !disabled ? create : undefined;
  };

  const name = h.input
    .attrs({
      "aria-label": "Project folder name",
      placeholder: inferred || "Project name or destination path",
      autocomplete: "off",
      spellcheck: "false",
    })
    .value(m.repoName)
    .disabled(m.busy)
    .on("input", (e) => set("repoName", e.value))
    .on("keydown", submit, { preventDefault: true });

  return pickerFrame(h).children(
    h.div.class("picker-search line").children(
      Button(h, {
        label: "Back",
        variant: "icon",
        icon: "ChevronLeft",
        onClick: back,
        disabled: m.busy,
      }),
      h.span.class("picker-crumb").children(clone ? "Git URL" : "New project"),
      clone
        ? h.input
            .key("clone-url")
            .onMount(focus({}))
            .attrs({
              "aria-label": "Repository URL",
              placeholder: "https://github.com/owner/project.git",
              autocomplete: "off",
              spellcheck: "false",
            })
            .value(m.repoUrl)
            .disabled(m.busy)
            .on("input", (e) => set("repoUrl", e.value))
            .on("keydown", submit, { preventDefault: true })
        : name.key("new-name").onMount(focus({})),
      h.button
        .class("picker-add")
        .attr("aria-label", clone ? "Clone and open" : "Create and open")
        .disabled(disabled)
        .on("click", create)
        .children(m.busy ? "Working…" : clone ? "Clone" : "Create", h.kbd("↵")),
    ),
    clone &&
      h.div.class("picker-search line").children(Icon(h, "Folder", 17), name),
    h.div
      .class("picker-summary")
      .children(
        Icon(h, "FolderGit2", 18),
        h.div
          .class("picker-text")
          .children(
            h.span
              .class("truncate")
              .children(
                clone
                  ? "Clone and open"
                  : "Initialize a Git repository on main",
              ),
            h.small
              .class("picker-destination")
              .children(
                destination.parent
                  ? destination.parent + destination.name
                  : "Factory Code data directory / projects / " +
                      (destination.name || "…"),
              ),
          ),
      ),
    h.div
      .class("picker-footer line")
      .children(
        h.span(
          clone
            ? "Uses local Git credentials"
            : "Includes an initial README commit",
        ),
        h.span.class("tool-spacer"),
        "Existing folders are preserved",
      ),
  );
}
