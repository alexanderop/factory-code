import { Predicate } from "effect";
import { Msg, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon, inputStyle } from "../../components/controls.ts";
import { markdown } from "../markdown/view.ts";
import { decorate } from "../markdown/mount.ts";
import { frame } from "./html.ts";
import { finder } from "./find.ts";
import {
  format,
  initialViewer,
  language,
  prettyJson,
  type Viewer,
} from "./state.ts";
import { pageOf, readTable, type Grid } from "./table.ts";

const change = (viewer: Viewer, patch: Partial<Viewer>) =>
  Msg.Viewer({ viewer: { ...viewer, ...patch } });

function controls(h: H, state: Viewer) {
  const move = (delta: number) => change(state, { index: state.index + delta });

  return h.div.class("viewer-find line").children(
    h.input
      .class(inputStyle)
      .attrs({
        "aria-label": "Find in preview",
        placeholder: "Find in preview",
        type: "search",
        "data-preview-find": "",
      })
      .value(state.query)
      .on("input", (e) => change(state, { query: e.value, index: 0 }))
      .on("keydown", (e) =>
        e.key === "Enter" ? move(e.shift ? -1 : 1) : undefined,
      ),
    h.output.attr("aria-live", "polite"),
    Button(h, {
      label: "Previous match",
      icon: "ArrowUp",
      variant: "icon",
      disabled: !state.query,
      onClick: move(-1),
    }),
    Button(h, {
      label: "Next match",
      icon: "ArrowDown",
      variant: "icon",
      disabled: !state.query,
      onClick: move(1),
    }),
  );
}

function table(h: H, grid: Grid, state: Viewer) {
  const { size, page, last, start, rows } = pageOf(grid, state);
  const step = (delta: number) => change(state, { page: page + delta });

  return h.div.class("viewer-table").children(
    h.div.class("viewer-bar line").children(
      h.input
        .class(inputStyle)
        .attrs({
          type: "search",
          "aria-label": "Filter rows",
          placeholder: "Filter rows",
          "data-preview-find": "",
        })
        .value(state.filter)
        .on("input", (e) => change(state, { filter: e.value, page: 0 })),
      h.small
        .attr("role", "status")
        .children(
          size
            ? start + 1 + "–" + (start + rows.length) + " of " + size + " rows"
            : "No rows",
        ),
      Button(h, {
        label: "Previous page",
        icon: "ChevronLeft",
        variant: "icon",
        disabled: !page,
        onClick: step(-1),
      }),
      Button(h, {
        label: "Next page",
        icon: "ChevronRight",
        variant: "icon",
        disabled: page === last,
        onClick: step(1),
      }),
    ),
    h.div
      .class("viewer-grid scroll")
      .key([page, state.sort, state.descending].join("-"))
      .children(
        h.table.children(
          h.thead.children(
            h.tr.children(
              grid.headings.map((name, i) => {
                const active = state.sort === i;
                const label = name || "Column " + (i + 1);

                return h.th
                  .attrs({
                    scope: "col",
                    "aria-sort": active
                      ? state.descending
                        ? "descending"
                        : "ascending"
                      : "none",
                  })
                  .children(
                    h.button
                      .attrs({ "aria-label": "Sort by " + label, title: label })
                      .on(
                        "click",
                        change(state, {
                          sort: i,
                          descending: active && !state.descending,
                          page: 0,
                        }),
                      )
                      .children(
                        h.span.class("truncate").children(label),
                        active &&
                          Icon(
                            h,
                            state.descending ? "ArrowDown" : "ArrowUp",
                            13,
                          ),
                      ),
                  );
              }),
            ),
          ),
          h.tbody.children(
            rows.map((row) =>
              h.tr.children(grid.headings.map((_, i) => h.td(row[i] ?? ""))),
            ),
          ),
        ),
      ),
  );
}

function sourceView(h: H, text: string, lang: string, state: Viewer) {
  return h.pre.class("viewer-code", state.wrap && "wrapped").children(
    lang
      ? h.code.key(lang + ":" + text).onMount(
          decorate({
            text,
            language: lang,
            original: text,
            display: false,
            math: false,
          }),
        )
      : text,
  );
}

// A snapshot or a keystroke in the adjoining chat should not reparse
// the entire open file. Retain at most one formatted result of each kind.
let sheet:
  { source: string; kind: "CSV" | "TSV"; data: Grid | string } | undefined;

function tabular(source: string, kind: "CSV" | "TSV") {
  if (sheet?.source !== source || sheet.kind !== kind)
    sheet = {
      source,
      kind,
      data: readTable(source, kind === "CSV" ? "," : "\t"),
    };

  return sheet.data;
}

let jsonPreview: { source: string; value: string | null } | undefined;

function formatted(source: string) {
  if (jsonPreview?.source !== source)
    jsonPreview = { source, value: prettyJson(source) };

  return jsonPreview.value;
}

export function previewDocument(
  h: H,
  m: Model,
  text: string,
  path: string,
  scope: string,
  root?: string,
) {
  const type = format(path);
  const current = root ? m.viewer : m.attachmentViewer;
  const state = current.scope === scope ? current : initialViewer(scope);
  const rendered = !state.source;
  const html = rendered && type === "HTML";

  const data =
    rendered && (type === "CSV" || type === "TSV") ? tabular(text, type) : null;

  const grid = data && !Predicate.isString(data) ? data : null;
  const md = rendered && type === "Markdown";
  const json = rendered && type === "JSON" ? formatted(text) : text;
  const canToggle = !["Code", "Text"].includes(type);
  const searchable = !html && !grid;
  const original = scope + "-source";

  const block = html
    ? h.iframe
        .class("viewer-html")
        .key(text)
        .attrs({
          title: "HTML preview of " + path,
          sandbox: "",
          referrerpolicy: "no-referrer",
        })
        .onMount(frame({ source: text }))
    : grid
      ? table(h, grid, state)
      : h.div
          .class("viewer-body scroll", md && "md-document", !md && "markdown")
          .children(
            md
              ? markdown(h, m, text, { scope, root, path })
              : sourceView(h, json ?? text, language(path), state),
          );

  return h.section
    .key(scope + "-" + rendered)
    .class("viewer")
    .attr("aria-label", "File preview")
    .onMount(finder({ query: state.query, index: state.index }))
    .children(
      h.div.class("viewer-bar line").children(
        h.small(rendered ? type : "Source"),
        canToggle &&
          Button(h, {
            label: rendered ? "Show source" : "Show preview",
            variant: "plain",
            icon: rendered ? "CodeXml" : "Eye",
            className: html ? "viewer-to-source" : "",
            onClick: change(state, { source: rendered, index: 0 }),
          }),
        !md &&
          searchable &&
          Button(h, {
            label: "Wrap lines",
            variant: "plain",
            selected: state.wrap,
            onClick: change(state, { wrap: !state.wrap }),
          }),
        Button(h, {
          label:
            m.copiedText === original
              ? "Copied"
              : type === "Markdown"
                ? "Copy Markdown"
                : "Copy source",
          variant: "plain",
          onClick: Msg.CopyText({ key: original, text }),
        }),
        searchable && controls(h, state),
      ),
      html &&
        h.small(
          "Static preview · scripts, navigation and external resources disabled",
        ),
      (json === null || Predicate.isString(data)) &&
        h.small
          .class("viewer-warning")
          .children(
            (json === null ? "Invalid JSON." : data) + " Showing source.",
          ),
      block,
    );
}
