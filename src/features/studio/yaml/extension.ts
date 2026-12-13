import { Predicate } from "effect";
import { acceptCompletion, autocompletion } from "@codemirror/autocomplete";
import { Prec, StateField, type EditorState } from "@codemirror/state";
import {
  activateHover,
  closeHoverTooltips,
  Decoration,
  EditorView,
  hasHoverTooltips,
  hoverTooltip,
  keymap,
} from "@codemirror/view";
import {
  createElement,
  Workflow,
  LockKeyhole,
  CircleAlert,
  Server,
  Layers,
  GitBranch,
  BookOpen,
  ArrowRight,
  Wand,
  FileCode2,
  Zap,
} from "lucide";
import { completeYaml, type WorkerChoice } from "./completion.ts";
import { tokensFor, type Help } from "./tokens.ts";
import "./help.css";

const icons = {
  Workflow,
  LockKeyhole,
  CircleAlert,
  Server,
  Layers,
  GitBranch,
  BookOpen,
  ArrowRight,
  Wand,
  FileCode2,
  Zap,
};

type Icon = keyof typeof icons;

const svg = (name: Icon) =>
  createElement(icons[name], { class: "icon", "aria-hidden": "true" });

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = "",
  text = "",
) {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;

  return node;
}

function indexDocument(state: EditorState) {
  // A deeply nested paste can exhaust the parser. Keep basic YAML editing
  // available while validation reports the parse failure.
  let tokens: ReturnType<typeof tokensFor>;

  try {
    tokens = tokensFor(state.doc.toString());
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;

    return { tokens: [], marks: Decoration.none };
  }

  const marks = Decoration.set(
    tokens.map((t) =>
      Decoration.mark({ class: "yaml-token yaml-" + t.kind }).range(
        t.from,
        t.to,
      ),
    ),
    true,
  );

  return { tokens, marks };
}

const index = StateField.define({
  create: indexDocument,
  update: (old, tr) => (tr.docChanged ? indexDocument(tr.state) : old),
  provide: (field) => EditorView.decorations.from(field, (data) => data.marks),
});

function at(state: EditorState, pos: number, side: number) {
  const offset = side < 0 ? pos - 1 : pos;
  const { tokens } = state.field(index);

  return tokens.find((t) => t.from <= offset && offset < t.to);
}

function atCursor(state: EditorState) {
  const pos = state.selection.main.head;

  return at(state, pos, 1) ?? at(state, pos, -1);
}

function jump(view: EditorView, { pos: anchor }: NonNullable<Help["target"]>) {
  view.dispatch({
    selection: { anchor },
    effects: [
      closeHoverTooltips,
      EditorView.scrollIntoView(anchor, { y: "center" }),
    ],
  });
  view.focus();
}

const badges: Partial<Record<Help["status"], Icon>> = {
  Stage: "Workflow",
  Gate: "LockKeyhole",
  Unknown: "CircleAlert",
  Server: "Server",
  Extension: "Layers",
};

function tooltip(view: EditorView, help: Help) {
  const dom = el("div", "field-help");
  dom.setAttribute("role", "tooltip");
  const top = el("div", "help-title");
  top.append(
    svg(badges[help.status] ?? (help.target ? "GitBranch" : "BookOpen")),
    el("strong", "", help.name),
  );

  if (help.status !== "Unknown") top.append(el("code", "", help.type));
  const badge = el("span", "help-status", help.status);
  badge.dataset.status = help.status;
  top.append(badge);
  dom.append(top, el("p", "", help.description));

  if (help.detail) dom.append(el("div", "help-detail", help.detail));
  const footer = el("div", "help-foot");
  footer.append(el("code", "", help.path));
  const target = help.target;

  if (target) {
    const button = el("button", "", "Go to line " + target.line);
    button.title = "Go to stage definition (F12)";
    button.append(svg("ArrowRight"));
    button.onmousedown = (e) => e.preventDefault();
    button.onclick = () => jump(view, target);
    footer.append(button);
  }

  dom.append(footer);

  return { dom };
}

const hover = hoverTooltip(
  (view, pos, side) => {
    const token = at(view.state, pos, side);

    if (!token) return null;
    const line = view.state.doc.lineAt(pos);

    return {
      pos: Math.max(line.from, token.from),
      end: Math.min(line.to, token.to),
      above: true,
      create: () => tooltip(view, token.help),
    };
  },
  { hoverTime: 340, hideOnChange: true },
);

export function showFieldHelp(view: EditorView) {
  const token = atCursor(view.state);

  if (!token) return false;
  open(
    view,
    Math.max(
      token.from,
      Math.min(token.to - 1, view.state.selection.main.head),
    ),
  );

  return true;
}

function open(view: EditorView, pos: number) {
  activateHover(view, pos, 1, {
    tooltip: hover,
    until: (tr) => tr.docChanged || !!tr.selection || tr.isUserEvent("blur"),
  });
}

const suggestionIcons = new Map<string, Icon>([
  ["snippet", "Wand"],
  ["reference", "GitBranch"],
  ["property", "FileCode2"],
  ["variable", "Layers"],
]);

export function factoryLanguage(workers: () => readonly WorkerChoice[]) {
  return [
    Prec.highest(index),
    autocompletion({
      override: [
        (ctx) =>
          ctx.state.readOnly
            ? null
            : completeYaml(
                ctx.state.doc.toString(),
                ctx.pos,
                ctx.explicit,
                workers(),
              ),
      ],
      icons: false,
      addToOptions: [
        {
          position: 20,
          render: ({ type }) => svg(suggestionIcons.get(type ?? "") ?? "Zap"),
        },
      ],
      activateOnTypingDelay: 85,
      interactionDelay: 0,
      activateOnCompletion: (c) =>
        Predicate.isString(c.apply) && c.apply.endsWith(": "),
    }),
    Prec.highest(keymap.of([{ key: "Tab", run: acceptCompletion }])),
    hover,
    EditorView.contentAttributes.of({
      "aria-description":
        "Press Ctrl+Space for suggestions. Hover over a field or press F1 for help. Press F12 on a transition target to go to its stage.",
    }),
    keymap.of([
      {
        key: "F1",
        run: showFieldHelp,
      },
      {
        key: "F12",
        run: (view) => {
          const target = atCursor(view.state)?.help.target;

          if (!target) return false;
          jump(view, target);

          return true;
        },
      },
      {
        key: "Escape",
        run: (view) => {
          if (!hasHoverTooltips(view.state)) return false;
          view.dispatch({ effects: closeHoverTooltips });

          return true;
        },
      },
    ]),
    EditorView.domEventHandlers({
      click(event, view) {
        if (!(event instanceof PointerEvent) || event.pointerType !== "touch")
          return;

        if (
          !(event.target instanceof Element) ||
          !event.target.closest(".yaml-token")
        )
          return;
        const pos = view.posAtCoords(event);

        if (pos !== null) open(view, pos);
      },
    }),
  ];
}
