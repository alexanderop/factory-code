import { Html } from "@effect/ui/html";
import { Predicate } from "effect";
import { sizeLabel } from "../../../shared/uploads.ts";
import { Button, Icon, inputStyle } from "../../components/controls.ts";
import { Props } from "../viewer/binary.ts";
import { mount } from "./runtime.ts";
import { Events, Model, initial, update, display } from "./state.ts";
import { pageSize, groupSize, filterLimit } from "./limits.ts";
import type { Column, Grid, Query, Catalog } from "./protocol.ts";

import { picker } from "./picker.ts";

function title(column: Column) {
  const flags = [
    column.type,
    column.primary ? "Primary key" : "",
    column.generated ? "Generated" : "",
  ].filter(Boolean);

  return [column.name, ...flags].join(" · ");
}

function range(index: number, chunk: number, total: number) {
  const offset = index * chunk;

  return total
    ? offset + 1 + "–" + Math.min(offset + chunk, total) + " of " + total
    : "0 rows";
}

type H = Html.H<Events>;

function table(h: H, grid: Grid, query: Query, name: string, busy: boolean) {
  return h.div
    .key([query.table, query.group, query.page].join("-"))
    .class("viewer-grid scroll db-grid")
    .attrs({ tabindex: "0", "aria-busy": String(busy) })
    .children(
      h.table.attr("aria-label", name).children(
        h.thead.children(
          h.tr.children(
            grid.columns.map((column, i) => {
              const active = query.sort === i;

              return h.th
                .attrs({
                  scope: "col",
                  "aria-sort": active
                    ? query.descending
                      ? "descending"
                      : "ascending"
                    : "none",
                })
                .children(
                  h.button
                    .attrs({
                      "aria-label": "Sort by " + column.name,
                      title: title(column),
                    })
                    .on("click", Events.Sort({ column: i }))
                    .children(
                      h.span.class("truncate").children(column.name),
                      active &&
                        Icon(h, query.descending ? "ArrowDown" : "ArrowUp", 14),
                    ),
                );
            }),
          ),
        ),
        h.tbody.children(
          grid.rows.map((row) =>
            h.tr.children(
              row.map((cell) =>
                h.td
                  .class(!Predicate.isString(cell) && "db-special")
                  .children(display(cell)),
              ),
            ),
          ),
        ),
      ),
      !grid.rows.length &&
        h.p
          .class("db-empty")
          .children(
            query.filter.trim() ? "No matching rows" : "This table is empty.",
          ),
    );
}

function toolbar(h: H, m: Model, catalog: Catalog, workspace: boolean) {
  const query = m.control.query;

  return h.div
    .key("toolbar")
    .class("db-toolbar")
    .children(
      !!catalog.tables.length &&
        picker(h, catalog.tables, query.table, m.picking),
      !!catalog.tables.length &&
        h.input
          .key("filter")
          .class(inputStyle)
          .attrs({
            type: "search",
            placeholder: "Filter rows",
            "aria-label": "Filter rows",
            maxlength: String(filterLimit),
            "data-preview-find": "",
            title: "Search the displayed columns across all rows",
          })
          .value(query.filter)
          .on("input", (e) => Events.Filter({ filter: e.value })),
      Button(h, {
        label: "Reload database",
        variant: "icon",
        icon: "RefreshCw",
        onClick: Events.Reload(),
      }),
      workspace &&
        Button(h, {
          label: "Download database",
          variant: "icon",
          icon: "Download",
          disabled: m.busy,
          onClick: Events.Export({ kind: "download" }),
        }),
    );
}

function pager(h: H, m: Model, grid: Grid) {
  const { group, page } = m.shown;
  const wide = grid.totalColumns > groupSize;

  function step(
    label: string,
    back: boolean,
    disabled: boolean,
    event: Events,
  ) {
    return h.button
      .class("icon-only")
      .attrs({
        title: label,
        "aria-label": label,
        "aria-disabled": String(m.busy || disabled),
      })
      .on("click", event)
      .children(Icon(h, back ? "ChevronLeft" : "ChevronRight", 16));
  }

  return h.div.class("db-pager").children(
    h.div
      .class("db-steps")
      .children(
        step(
          "Previous rows",
          true,
          page === 0,
          Events.Page({ page: page - 1 }),
        ),
        h.output
          .attr("aria-live", "polite")
          .children(range(page, pageSize, grid.count)),
        step(
          "Next rows",
          false,
          (page + 1) * pageSize >= grid.count,
          Events.Page({ page: page + 1 }),
        ),
      ),
    wide &&
      h.div
        .class("db-steps")
        .children(
          step(
            "Previous columns",
            true,
            group === 0,
            Events.Group({ group: group - 1 }),
          ),
          h.span("Columns " + range(group, groupSize, grid.totalColumns)),
          step(
            "Next columns",
            false,
            (group + 1) * groupSize >= grid.totalColumns,
            Events.Group({ group: group + 1 }),
          ),
        ),
    h.div.class("db-exports").children(
      m.notice && h.small.attr("role", "status").children(m.notice),
      Button(h, {
        label: "Copy page as TSV",
        variant: "plain",
        disabled: m.busy,
        onClick: Events.Export({ kind: "copy" }),
      }),
      Button(h, {
        label: "Export page as CSV",
        variant: "plain",
        disabled: m.busy,
        onClick: Events.Export({ kind: "csv" }),
      }),
    ),
  );
}

export const DatabaseViewer = Html.component({
  name: "DatabaseViewer",
  props: Props,
  model: Model,
  message: Events,
}).make({
  init: () => initial,
  update: ($, event) => update($.model, event),
  view: (h, m) => {
    const { catalog, busy, problem, shown: query } = m;
    const grid = m.control.query.table === query.table ? m.grid : null;
    const selected = catalog?.tables[query.table];

    return h.section
      .key(String(m.attempt))
      .class("viewer db-view")
      .attr("aria-label", "SQLite preview")
      .onMount(mount({ ...h.props, control: m.control }))
      .children(
        !catalog &&
          busy &&
          h.p.attr("role", "status").children("Opening SQLite database…"),
        catalog && toolbar(h, m, catalog, !("upload" in h.props.source)),
        catalog &&
          h.div
            .class("db-status")
            .attr("role", "status")
            .children(
              h.small("Read only · " + sizeLabel(catalog.size)),
              grid &&
                h.small(
                  grid.totalColumns +
                    (grid.totalColumns === 1 ? " column" : " columns") +
                    " · Up to 1,024 characters per cell · Blobs shown as sizes",
                ),
              busy && h.small("Updating…"),
            ),
        catalog?.wal &&
          h.small
            .class("viewer-warning")
            .children(
              "This snapshot excludes the write-ahead log. Recent changes may be missing.",
            ),
        catalog &&
          !catalog.tables.length &&
          h.p
            .class("db-empty")
            .children("This database has no readable tables."),
        problem &&
          h.div
            .class("db-error")
            .children(
              h.p.attr("role", "alert").children(problem),
              Button(h, { label: "Try again", onClick: Events.Reload() }),
            ),
        grid && selected && pager(h, m, grid),
        grid &&
          selected &&
          table(h, grid, query, h.props.name + ": " + selected.name, busy),
      );
  },
});
