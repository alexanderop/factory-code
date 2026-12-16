import { resolveMode } from "../appearance/state.ts";
import { diagramView } from "./diagram.ts";
import { mediaKind } from "../../../shared/media.ts";
import { embed, externalMedia } from "../media/embed.ts";
import { readButton } from "../speech/reader.ts";
import type { View } from "@effect/ui";
import { Schema as S, type Scope } from "effect";
import { browserPolicy } from "../../../shared/daily.ts";
import { Action, type Run } from "../../../shared/contracts.ts";
import { Msg, selected, send, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";
import { highlight } from "../activity/view.ts";
import { destination, locationOf } from "./links.ts";
import { parse, tableText, type Part } from "./parse.ts";
import { decorate, jump } from "./mount.ts";

interface Options {
  readonly scope: string;
  readonly actionsInHeader?: boolean;
  readonly root?: string | undefined;
  readonly path?: string;
  readonly workspace?: Run;
  readonly streaming?: boolean;
}

const container = S.is(
  S.Literals([
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "ul",
    "li",
    "p",
    "blockquote",
    "em",
    "strong",
    "s",
    "thead",
    "tr",
    "tbody",
  ]),
);

const note = S.is(S.Struct({ id: S.Int, subId: S.optionalKey(S.Int) }));

function copy(h: H, m: Model, key: string, text: string, label: string) {
  return Button(h, {
    label: m.copiedText === key ? "Copied" : label,
    variant: "plain",
    onClick: Msg.CopyText({ key, text }),
  });
}

// Native checkboxes keep these presentation choices local to each rendered block.
function layoutToggle(h: H, table = false) {
  const label = table ? "Compact table rows" : "Wrap code lines";

  return h.label
    .class("md-layout")
    .attr("title", label)
    .children(
      h.input.attrs({ type: "checkbox", "aria-label": label }),
      Icon(h, table ? "ChevronsDownUp" : "WrapText", 15),
    );
}

export function markdown(
  h: H,
  m: Model,
  text: string,
  { scope, root, path, workspace, streaming }: Options,
) {
  const math = !!m.appearance.math;
  const parsed = parse(text, math);

  if (!parsed) return h.pre.class("report-text").children(text);

  const thread = selected(m);

  const position =
    thread && scope.startsWith(thread.id + "-")
      ? Number(scope.slice(thread.id.length + 1))
      : -1;

  const row = thread?.entries[position];
  let index = 0;
  let lines: string[] | undefined;

  function show(part: Part): View.Children<Msg, Scope.Scope>[number] {
    const { token: t, children } = part;
    const key = scope + "-" + index++;
    const content = () => children.map(show);

    switch (t.type) {
      case "text":
        return h.span(t.content);
      case "inline":
        return h.span.children(content());
      case "softbreak":
      case "hardbreak":
        return h.br;
      case "hr":
        return h.hr;
      case "code_inline":
        return h.code(t.content);
      case "image": {
        const run = workspace ?? thread;

        const mediaRoot =
          root ??
          (run?.paired?.workspace && scope.startsWith(run.id + "-")
            ? run.cwd
            : undefined);

        const link = destination(
          String(t.attrGet("src") ?? ""),
          mediaRoot,
          path,
        );

        const alt = t.content;
        const host = h.span.class("md-media");

        if (!streaming && link?.url?.startsWith("https://"))
          return host
            .key(JSON.stringify([key, link.url, alt]))
            .onMount(externalMedia({ url: link.url, alt }));

        if (
          !streaming &&
          link?.path &&
          mediaKind(link.path) &&
          run &&
          mediaRoot === run.cwd &&
          !run.cloud &&
          !run.missing &&
          (!run.remote || run.paired?.workspace)
        ) {
          const source = {
            id: run.id,
            version: run.workspaceVersion ?? "",
            path: link.path,
          };

          return host
            .key(JSON.stringify([key, source, alt]))
            .onMount(embed({ source, alt }));
        }

        return h.span
          .class("md-image")
          .children("Image · " + (alt || "No description"));
      }

      case "link_open": {
        const href = String(t.attrGet("href") ?? "");
        const link = destination(href, root, path);

        const run = selected(m);

        // Keep linked images navigable without nesting player controls in a link.
        const label = () =>
          children.map((child) =>
            child.token.type === "image"
              ? child.token.content || href
              : show(child),
          );

        if (
          link?.url &&
          run &&
          !run.cloud &&
          (!run.remote || run.paired?.workspace) &&
          browserPolicy(m.data.daily, run).internal
        )
          return h.button
            .class("md-file")
            .attr("title", link.url)
            .on("click", Msg.OpenInBrowser({ url: link.url }))
            .children(label());

        if (link?.url)
          return h.a
            .attrs({
              href: link.url,
              target: "_blank",
              title: link.url,
              rel: "noopener noreferrer",
              "data-external": "",
            })
            .children(label());

        if (link?.path)
          return h.button
            .class("md-file")
            .attr("title", link.path)
            .disabled(m.busy)
            .on(
              "click",
              Msg.OpenWorkingFile({
                path: link.path,
                location: locationOf(href),
              }),
            )
            .children(label());

        return h.span.children(label());
      }

      case "footnote_block_open":
        return h.ol.class("md-notes").children(content());
      case "footnote_open":
      case "footnote_anchor":
      case "footnote_ref": {
        if (!note(t.meta)) return false;
        const id = "note-" + scope + "-" + t.meta.id;
        const from = id + "-" + (t.meta.subId ?? 0);

        if (t.type === "footnote_open")
          return h.li.attrs({ id, tabindex: "-1" }).children(content());
        const ref = t.type === "footnote_ref";
        const target = ref ? id : from;
        const n = String(t.meta.id + 1);

        return h.sup.children(
          h.a
            .attrs({
              id: ref ? from : key + "-back",
              href: "#" + target,
              "aria-label": (ref ? "Footnote " : "Back to reference ") + n,
            })
            .onMount(jump({ id: target }))
            .children(ref ? n : "↩"),
        );
      }

      case "table_open": {
        lines ??= text.split(/\r\n?|\n/);
        const source = t.map ? lines.slice(t.map[0], t.map[1]).join("\n") : "";

        return h.div
          .key(key)
          .class("md-block")
          .children(
            h.div.class("md-bar").children(
              h.span("Table"),
              layoutToggle(h, true),
              source &&
                Button(h, {
                  label: m.copiedText === key + "-md" ? "Copied" : "Copy MD",
                  accessibleLabel:
                    m.copiedText === key + "-md"
                      ? "Copied"
                      : "Copy table as Markdown",
                  variant: "plain",
                  onClick: Msg.CopyText({ key: key + "-md", text: source }),
                }),
              copy(h, m, key, tableText(part, "\t"), "Copy TSV"),
              h.a
                .attrs({
                  download: "table.csv",
                  href:
                    "data:text/csv;charset=utf-8," +
                    encodeURIComponent(tableText(part, ",").toWellFormed()),
                })
                .children("Download CSV"),
            ),
            h.div.class("scroll md-grid").children(h.table.children(content())),
          );
      }

      case "th_open":
      case "td_open": {
        const align = t.attrGet("style");

        return (t.tag === "td" ? h.td : h.th)
          .class(
            align === "text-align:center" && "md-center",
            align === "text-align:right" && "md-end",
          )
          .children(content());
      }

      case "inline_math":
      case "display_math":
      case "fence":
      case "code_block": {
        const code = t.type === "fence" || t.type === "code_block";

        const language = code
          ? t.info.trim().split(/\s+/)[0].toLowerCase().slice(0, 40)
          : "math";

        const value = t.content.replace(/\n$/, "");
        const display = t.type !== "inline_math";
        const formula = math && language === "math";
        const original = code ? value : t.info;

        if (language === "mermaid" && !streaming && t.type === "fence") {
          const dark = resolveMode(m.appearance, m.systemDark) === "dark";

          return h.div
            .class("md-block", "md-diagram")
            .children(
              h.div
                .class("md-bar")
                .children(
                  h.span("Mermaid"),
                  copy(h, m, key, value, "Copy Mermaid"),
                ),
              h.div
                .key(JSON.stringify([key, value, dark]))
                .onMount(diagramView({ text: value, dark })),
            );
        }

        const mount = decorate({
          text: value,
          language,
          math: formula,
          display,
          original,
        });

        if (formula)
          return h.span
            .class("md-math", display && "md-display")
            .attr("data-tex", original)
            .key(key + ":" + original)
            .onMount(mount);

        return h.div
          .key(key)
          .class("md-block")
          .children(
            h.div.class("md-bar").children(
              h.span(language || "Code"),
              language === "factory-theme" &&
                value.length <= 1_000_000 &&
                Button(h, {
                  label: "Preview theme",
                  variant: "plain",
                  onClick: Msg.ImportTheme({ source: value }),
                }),
              layoutToggle(h),
              copy(h, m, key, value, "Copy code"),
            ),
            h.pre
              .class("scroll")
              .children(h.code.key(language + ":" + value).onMount(mount)),
          );
      }

      case "ordered_list_open":
        return h.ol
          .attr("start", String(t.attrGet("start") ?? "1"))
          .children(content());
      case "list_item_open": {
        const first = children[0];
        const inline = first?.children[0];
        const start = inline?.children[0];

        const task =
          first?.token.type === "paragraph_open" &&
          start?.token.type === "text" &&
          /^\[([ xX])\]\s+/.exec(start.token.content);

        const item = index;

        const checked =
          (row &&
            thread?.taskChecks?.[position + "/" + row.time + "/" + item]) ??
          (!!task && task[1] !== " ");

        const editable =
          thread &&
          row &&
          row.text === text &&
          !thread.remote &&
          !thread.cloud &&
          !thread.archived;

        if (task)
          return h.li.class("md-task").children(
            h.input
              .attrs({ type: "checkbox", "aria-label": "Task" })
              .checked(checked)
              .disabled(!editable || m.busy || !m.online)
              .on("change", () =>
                thread && row
                  ? send(
                      Action.cases.TaskCheck.make({
                        id: thread.id,
                        index: position,
                        time: row.time,
                        item,
                        checked: !checked,
                      }),
                    )
                  : undefined,
              ),
            h.div.children(
              h.p.children(
                start.token.content.slice(task[0].length),
                inline.children.slice(1).map(show),
              ),
              children.slice(1).map(show),
            ),
          );

        return h.li.children(content());
      }

      default: {
        const tag = container(t.tag) ? h[t.tag] : h.span;

        return tag.children(content());
      }
    }
  }

  return h.div.class("markdown").children(parsed.map(show));
}

function mode(m: Model, text: string, scope: string, query: string) {
  const search = !!query && text.toLowerCase().includes(query);

  return { search, raw: search || m.markdownRaw === scope };
}

export function messageActions(
  h: H,
  m: Model,
  text: string,
  scope: string,
  query = "",
) {
  const { search, raw } = mode(m, text, scope, query);
  const copied = m.copiedText === scope;

  return h.div.class("md-tools").children(
    !raw &&
      h.button
        .key("read-" + scope)
        .class("icon-only")
        .attrs({
          type: "button",
          title: "Read aloud",
          "aria-label": "Read aloud",
        })
        .onMount(readButton({}))
        .children(Icon(h, "Volume2")),
    !search &&
      Button(h, {
        label: raw ? "Show preview" : "Show source",
        icon: raw ? "Eye" : "CodeXml",
        variant: "icon",
        onClick: Msg.MarkdownRaw({ scope: raw ? "" : scope }),
      }),
    Button(h, {
      label: copied ? "Copied" : "Copy Markdown",
      icon: copied ? "Check" : "Copy",
      variant: "icon",
      onClick: Msg.CopyText({ key: scope, text }),
    }),
  );
}

export function rendered(
  h: H,
  m: Model,
  text: string,
  options: Options,
  query = "",
) {
  const { scope } = options;
  const { raw } = mode(m, text, scope, query);

  return h.div
    .class("md-message")
    .children(
      raw
        ? h.pre.class("report-text").children(highlight(h, text, query))
        : markdown(h, m, text, options),
      !raw && h.div.class("read-panel"),
      !options.actionsInHeader && messageActions(h, m, text, scope, query),
    );
}
