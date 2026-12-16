import {
  Button,
  Icon,
  inputStyle,
  Actions,
} from "../../components/controls.ts";
import { Msg, set, send, selected, type Model } from "../../app/model.ts";
import { TextInput, focus, type H } from "../../app/ui.ts";
import { Action, type HtmlCard, type Run } from "../../../shared/contracts.ts";

export function addHtml(h: H, m: Model) {
  const r = selected(m);

  if (!r) return h.p("Select a thread first.");

  return h.div.class("add-html").children(
    h.p(
      "Attach a self-contained HTML page to this thread. Inline scripts run in a sandbox. Use inline styles and data images.",
    ),
    TextInput(h, "title", "Preview title", m.title).onMount(focus({})),
    h.textarea
      .class(inputStyle)
      .attrs({
        rows: "10",
        "aria-label": "HTML source",
        placeholder: "<h2>My preview</h2>",
        spellcheck: "false",
      })
      .value(m.html)
      .on("input", (e) => set("html", e.value)),
    r.status === "running" &&
      h.p("Wait for the current stage to finish before adding HTML."),
    Actions(h).children(
      Button(h, { label: "Cancel", onClick: Msg.Close() }),
      Button(h, {
        label: "Add to thread",
        onClick: send(
          Action.cases.AttachHtml.make({
            id: r.id,
            card: {
              title: m.title.trim() || "HTML preview",
              html: m.html,
              height: 320,
            },
          }),
        ),
        icon: "Plus",
        variant: "primary",
        disabled:
          !m.html.trim() || m.busy || !m.online || r.status === "running",
      }),
    ),
  );
}

export function preview(
  h: H,
  m: Model,
  run: Run,
  index: number,
  card: HtmlCard,
) {
  const id = String(index),
    expanded = m.expanded === id,
    source = m.codeIndex === id;

  return h.article
    .key(id)
    .class("html-preview", expanded && "expanded")
    .children(
      h.div.class("html-head line").children(
        Icon(h, "CodeXml", 16),
        h.strong.class("truncate").children(card.title),
        h.div.class("right").children(
          Button(h, {
            label: source ? "Preview" : "Source",
            onClick: set("codeIndex", source ? "" : id),
            variant: "plain",
          }),
          Button(h, {
            label: expanded ? "Collapse preview" : "Expand preview",
            onClick: set("expanded", expanded ? "" : id),
            icon: expanded ? "X" : "ArrowUpRight",
            variant: "icon",
          }),
        ),
      ),
      h.iframe.class(source ? "source-hidden" : "").attrs({
        title: card.title,
        sandbox: "allow-scripts",
        referrerpolicy: "no-referrer",
        src: "/api/html/" + run.id + "/" + id,
        height: String(card.height),
      }),
      source && h.pre.class("scroll").children(card.html),
    );
}
