import { set, type Model, type Msg } from "../../app/model.ts";
import { movePicker, reveal } from "../../app/picker.ts";
import { focus, type H } from "../../app/ui.ts";
import { Button, Icon, inputStyle } from "../../components/controls.ts";
import { fileListing, folderOf, matchOffsets } from "./listing.ts";
import "./files.css";

function highlighted(h: H, text: string, offsets: Set<number>, start = 0) {
  if (!offsets.size) return text;
  const parts = [];
  let from = 0;

  for (let i = 1; i <= text.length; i++) {
    const matched = offsets.has(start + from);

    if (i < text.length && matched === offsets.has(start + i)) continue;
    const part = text.slice(from, i);
    parts.push(matched ? h.strong(part) : part);
    from = i;
  }

  return parts;
}

export function fileIndex(
  h: H,
  m: Model,
  options: {
    id: string;
    panel: boolean;
    unsaved: readonly string[];
    edited: ReadonlySet<string>;
    locked: boolean;
    refresh: Msg;
    read: (path: string) => Msg;
  },
) {
  const { id, panel, unsaved, edited, locked, refresh, read } = options;
  const pending = m.busy || !m.online;

  const { query, rows, count } = fileListing(
    [...unsaved, ...m.paths],
    m.folder,
    m.fileFilter,
    m.openPath,
  );

  const cursor = rows.indexOf(m.fileCursor);

  const selected =
    cursor >= 0 ? cursor : query && rows.length ? 0 : rows.indexOf(m.openPath);

  const listId = panel ? "panel-files" : "workspace-files";
  const up = set("folder", folderOf(m.folder.slice(0, -1)));

  function choose(path: string) {
    if (path.endsWith("/")) return set("folder", path);

    return edited.has(path) ? set("openPath", path) : read(path);
  }

  return h.div.class("file-index").children(
    h.div.class("line").children(
      h.input
        .class(inputStyle)
        .attrs({
          "aria-label": "Find file",
          placeholder: "Find file…",
          title:
            "↑ ↓ to navigate · Enter to open · Esc to clear · Backspace to go up",
          autocomplete: "off",
          spellcheck: "false",
          "aria-controls": listId,
          "aria-autocomplete": "list",
        })
        .attr(
          "aria-activedescendant",
          selected < 0 ? undefined : listId + "-" + selected,
        )
        .onMount(focus({}))
        .value(m.fileFilter)
        .on("input", (e) => set("fileFilter", e.value))
        .on(
          "keydown",
          (e) => {
            if (e.composing || e.ctrl || e.meta || e.alt || e.shift) return;

            if (e.key === "Escape" && m.fileFilter)
              return set("fileFilter", "");

            if (e.key === "Backspace" && !m.fileFilter && m.folder) return up;

            if (!rows.length) return;

            if (e.key === "ArrowUp" || e.key === "ArrowDown")
              return set(
                "fileCursor",
                rows[movePicker(selected, rows.length, e.key === "ArrowUp")],
              );

            if (e.key === "Enter" && selected >= 0 && !pending)
              return choose(rows[selected]);

            return;
          },
          { preventDefault: true },
        ),
      !!m.fileFilter &&
        h.button
          .class("icon-only")
          .attrs({
            type: "button",
            "aria-label": "Clear file search",
            title: "Clear file search (Esc)",
          })
          .on("mousedown", () => set("fileCursor", ""), {
            preventDefault: true,
          })
          .on("click", set("fileFilter", ""))
          .children(Icon(h, "X", 15)),
      Button(h, {
        label: "Refresh files",
        icon: "RefreshCw",
        variant: "icon",
        onClick: refresh,
        disabled: pending || m.listing === id,
      }),
    ),
    h.div.class("line").children(
      Button(h, {
        label: "Create file",
        icon: "Plus",
        variant: "plain",
        disabled: pending || locked,
        onClick: set("modal", "Create file"),
      }),
      Button(h, {
        label: "Open external file",
        icon: "Folder",
        variant: "icon",
        onClick: set("modal", "External file"),
      }),
    ),
    h.div
      .class("scroll")
      .attr("id", listId)
      .key(JSON.stringify([m.folder, query, m.fileIndex]))
      .children(
        !query &&
          m.folder &&
          h.button
            .class("file-path")
            .attrs({
              "aria-label": "Parent directory",
              title: m.folder + " · Backspace to go up",
            })
            .on("click", up)
            .children(
              Icon(h, "ArrowUp", 14),
              h.strong.class("truncate").children(m.folder),
            ),
        rows.map((path, index) => {
          const directory = path.endsWith("/");
          const folder = folderOf(path);

          const name = directory
            ? path.slice(m.folder.length, -1)
            : path.slice(folder.length);

          const offsets = matchOffsets(path, query);
          const current = m.openPath === path;
          const active = selected === index;

          return h.button
            .key(path)
            .class("file-path", current && "highlight", active && "file-cursor")
            .attrs({
              id: listId + "-" + index,
              "aria-label": (directory ? "Browse " : "Open ") + path,
              title: path,
            })
            .attr("aria-current", current ? "true" : undefined)
            .disabled(!directory && pending)
            .on("mousedown", () => set("fileCursor", path))
            .on("click", choose(path))
            .children(
              Icon(
                h,
                directory
                  ? "Folder"
                  : edited.has(path)
                    ? "Pencil"
                    : "FileCode2",
                14,
              ),
              h.span
                .class("file-path-text")
                .children(
                  h.span
                    .class("truncate")
                    .children(highlighted(h, name, offsets, folder.length)),
                  query &&
                    folder &&
                    h.small
                      .class("truncate")
                      .children(highlighted(h, folder, offsets)),
                ),
              active &&
                h.span
                  .class("file-enter")
                  .onMount(reveal({}))
                  .children(Icon(h, "ArrowUpRight", 13)),
            );
        }),
        count > rows.length &&
          h.small(
            "Showing " + rows.length + " of " + count + ". Refine your search.",
          ),
        !rows.length &&
          !m.busy &&
          h.small
            .attr("role", "status")
            .children(
              m.listing === id
                ? "Loading files…"
                : query
                  ? "No matching files"
                  : "No files in this folder",
            ),
      ),
  );
}
