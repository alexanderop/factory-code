import { Html } from "@effect/ui/html";
import { sizeLabel } from "../../../shared/uploads.ts";
import { Button, Icon, inputStyle } from "../../components/controls.ts";
import { focus } from "../../app/ui.ts";
import { Props } from "../viewer/binary.ts";
import { finder } from "../viewer/find.ts";
import { rows } from "./catalog.ts";
import { act, Events, Model, update, initial } from "./state.ts";
import { mount } from "./runtime.ts";

const date = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

const pageSize = 100;

function contents(h: Html.H<Events>, m: Model, workspace: boolean) {
  const entries = rows(m.items, m.folder, m.filter);
  const start = m.page * pageSize;
  const more = start + pageSize < entries.length;

  const parent = m.folder.slice(
    0,
    m.folder.lastIndexOf("/", m.folder.length - 2) + 1,
  );

  return h.div.class("archive-list").children(
    h.div.class("line viewer-bar").children(
      Button(h, {
        label: "Parent folder",
        icon: "ArrowUp",
        variant: "icon",
        className: "archive-parent",
        disabled: !m.folder,
        onClick: Events.Enter({ folder: parent }),
      }),
      h.strong
        .class("truncate")
        .attr("title", m.folder)
        .children(m.folder || "Archive contents"),
      h.input
        .class(inputStyle)
        .attrs({
          type: "search",
          "aria-label": "Search archive",
          placeholder: "Search archive",
          "data-preview-find": "",
        })
        .value(m.filter)
        .on("input", (e) => Events.Filter({ filter: e.value })),
      h.small
        .attr("role", "status")
        .children(
          entries.length
            ? pageSize >= entries.length
              ? entries.length + (entries.length === 1 ? " entry" : " entries")
              : start +
                1 +
                "–" +
                Math.min(entries.length, start + pageSize) +
                " of " +
                entries.length
            : "",
        ),
      entries.length > pageSize &&
        Button(h, {
          label: "Previous entries",
          variant: "icon",
          icon: "ChevronLeft",
          onClick: Events.Page({ page: m.page - 1 }),
          disabled: m.page === 0,
        }),
      entries.length > pageSize &&
        Button(h, {
          label: "Next entries",
          variant: "icon",
          icon: "ChevronRight",
          onClick: Events.Page({ page: m.page + 1 }),
          disabled: !more,
        }),
      Button(h, {
        label: "Reload archive",
        icon: "RefreshCw",
        variant: "icon",
        onClick: Events.Retry(),
      }),
      workspace &&
        Button(h, {
          label: "Download archive",
          icon: "Download",
          variant: "icon",
          onClick: act("download"),
        }),
    ),
    h.div
      .key(JSON.stringify([m.page, m.folder, m.filter]))
      .class("archive-entries scroll")
      .attrs({ role: "region", "aria-label": "Archive entries" })
      .children(
        entries.length > 0 &&
          h.div
            .class("archive-row archive-labels")
            .children(
              h.span("Name"),
              h.span("Size"),
              h.span.class("archive-time").children("Modified"),
            ),
        entries.slice(start, start + pageSize).map((item) => {
          const { directory, path } = item;
          const name = path.slice(m.folder.length);

          return h.button
            .key(path + (directory ? "/" : ""))
            .class("archive-row")
            .attrs({
              "data-member": path,
              title: path,
              "aria-label": (directory ? "Browse " : "Preview ") + path,
            })
            .on(
              "click",
              directory
                ? Events.Enter({ folder: path + "/" })
                : Events.Open({ path }),
            )
            .children(
              h.span
                .class("archive-name")
                .children(
                  Icon(h, directory ? "Folder" : "FileCode2", 16),
                  h.span.class("truncate").children(name),
                  item.encrypted && h.small("Encrypted"),
                ),
              h.small(directory ? "—" : sizeLabel(item.size)),
              h.small
                .class("archive-time")
                .children(item.modified ? date.format(item.modified) : "—"),
            );
        }),
        !entries.length &&
          h.p
            .class("archive-empty")
            .children(
              m.filter
                ? "No matching entries"
                : m.folder
                  ? "Empty folder"
                  : "Empty archive",
            ),
      ),
    m.skipped > 0 &&
      h.small(m.skipped + " unsupported or unsafe entries skipped"),
  );
}

function find(h: Html.H<Events>, m: Model) {
  return h.div.class("line viewer-bar").children(
    Button(h, {
      label: m.copied ? "Copied" : "Copy source",
      variant: "plain",
      onClick: act("copy"),
    }),
    Button(h, {
      label: "Wrap lines",
      variant: "plain",
      selected: m.wrap,
      onClick: Events.Wrap(),
    }),
    h.div.class("viewer-find line").children(
      h.input
        .class(inputStyle)
        .attrs({
          type: "search",
          "aria-label": "Find in file",
          "data-preview-find": "",
          placeholder: "Find in file",
        })
        .value(m.query)
        .on("input", (e) => Events.Find({ query: e.value }))
        .on("keydown", (e) =>
          e.key === "Enter"
            ? Events.Step({ delta: e.shift ? -1 : 1 })
            : undefined,
        ),
      h.output.attr("aria-live", "polite"),
      Button(h, {
        label: "Previous match",
        icon: "ArrowUp",
        variant: "icon",
        disabled: !m.query,
        onClick: Events.Step({ delta: -1 }),
      }),
      Button(h, {
        label: "Next match",
        icon: "ArrowDown",
        variant: "icon",
        disabled: !m.query,
        onClick: Events.Step({ delta: 1 }),
      }),
    ),
  );
}

export const Archive = Html.component({
  name: "Archive",
  props: Props,
  model: Model,
  message: Events,
}).make({
  init: () => initial,
  update: ($, msg) => update($.model, msg),
  view: (h, m) => {
    const preview = m.phase === "file";
    const inside = !!m.control.path && m.phase !== "failed";

    return h.section
      .key(String(m.attempt))
      .class("archive-view viewer")
      .onMount(
        mount({
          ...h.props,
          control: m.control,
          folder: m.folder,
          page: m.page,
        }),
      )
      .children(
        m.phase === "opening" &&
          h.p.attr("role", "status").children("Reading archive…"),
        m.phase === "failed" &&
          h.div
            .class("archive-notice")
            .children(
              h.p.attr("role", "alert").children(m.error),
              Button(h, { label: "Try again", onClick: Events.Retry() }),
            ),
        inside &&
          h.div.class("archive-header line").children(
            Button(h, {
              label: "Back to archive",
              className: "archive-back",
              icon: "ChevronLeft",
              variant: "icon",
              onClick: act("back"),
            }),
            h.code
              .class("truncate")
              .attr("title", m.control.path)
              .children(m.control.path),
            preview &&
              Button(h, {
                label: "Save copy",
                icon: "Download",
                variant: "plain",
                onClick: act("save"),
              }),
          ),
        m.phase === "list" && contents(h, m, !("upload" in h.props.source)),
        m.phase === "reading" &&
          h.p.attr("role", "status").children("Reading file…"),
        (m.phase === "locked" || m.phase === "incorrect") &&
          h.div.class("archive-notice").children(
            h.strong("This entry is password protected"),
            h.small("Your password stays on this device."),
            h.input
              .class(inputStyle)
              .attrs({
                type: "password",
                "aria-label": "Archive password",
                placeholder: "Archive password",
                autocomplete: "off",
              })
              .onMount(focus({}))
              .on("keydown", (e) =>
                e.key === "Enter" ? act("unlock") : undefined,
              ),
            m.phase === "incorrect" &&
              h.p
                .attr("role", "alert")
                .children("Incorrect password. Try again."),
            Button(h, {
              label: "Unlock",
              variant: "primary",
              onClick: act("unlock"),
            }),
          ),
        m.error && inside && h.p.attr("role", "alert").children(m.error),
        preview &&
          m.format === "binary" &&
          h.p(
            "Preview supports UTF-8 text and images. Save a copy to open this file in another app.",
          ),
        h.div
          .key("content")
          .class(
            "archive-stage",
            (!preview || m.format === "binary") && "archive-hidden",
            m.wrap && "archive-wrap",
          )
          .onMount(finder({ query: m.query, index: m.index }))
          .children(
            preview && m.format === "text" && find(h, m),
            h.div.key("body").class("viewer-body markdown").attrs({
              tabindex: "0",
              role: "region",
              "aria-label": "Archived file",
            }),
          ),
      );
  },
});
