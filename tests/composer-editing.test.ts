import { describe, it, expect } from "vitest";
import { EditorState, type Transaction } from "@codemirror/state";
import { indentUnit } from "@codemirror/language";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { history, undo } from "@codemirror/commands";
import {
  nest,
  newline,
  wrapSelection,
} from "../src/features/composer/editing.ts";

function editor(doc: string, anchor = doc.length, head = anchor) {
  let state = EditorState.create({
    doc,
    selection: { anchor, head },
    extensions: [markdownLanguage, indentUnit.of("  "), history()],
  });

  return {
    get state() {
      return state;
    },
    dispatch(tr: Transaction) {
      state = tr.state;
    },
    text: () => state.doc.toString(),
    selection: () => state.selection.main,
  };
}

describe("rich prompt editing", () => {
  it.each([
    ["- one", "- one\n- "],
    ["- [x] finish", "- [x] finish\n- [ ] "],
    ["- [ ] ", ""],
    ["1. first\n2. next", "1. first\n2. next\n3. "],
    ["> quoted", "> quoted\n> "],
    ["> > ", "> "],
    ["> ", ""],
    ["- parent\n  - item\n  - ", "- parent\n  - item\n- "],
    ["1234567890. phone", "1234567890. phone\n"],
    ["plain", "plain\n"],
  ])("continues or exits %j", (doc, expected) => {
    const target = editor(doc);
    expect(newline(target, true)).toBe(true);
    expect(target.text()).toBe(expected);
    expect(target.selection().head).toBe(expected.length);
  });
  it("only sends on an ordinary Enter", () => {
    expect(newline(editor("- one"), false)).toBe(false);
    const rule = editor("---");
    expect(newline(rule, false)).toBe(true);
    expect(rule.text()).toBe("---\n");
    const list = editor("1. ab\n2. c", 4);
    newline(list, true);
    expect(list.text()).toBe("1. a\n2. b\n3. c");
  });
  it.each([
    [
      "1. one\n2. two\n3. three\n4. four",
      "1. one\n   1. two\n   2. three\n2. four",
    ],
    ["- one\n- two\n  - three\n- four", "- one\n  - two\n    - three\n- four"],
    ["> one\n> two\n> three\n> four", "> one\n> > two\n> > three\n> four"],
  ])("nests and lifts a selection of %j", (doc, expected) => {
    const target = editor(doc, doc.indexOf("two"), doc.indexOf("three") + 5);
    expect(nest(target, false)).toBe(true);
    expect(target.text()).toBe(expected);
    expect(target.selection().head).toBe(expected.indexOf("three") + 5);
    expect(nest(target, true)).toBe(true);
    expect(target.text()).toBe(doc);
  });
  it("leaves Tab for focus outside structured text", () => {
    expect(nest(editor("plain"), false)).toBe(false);
  });
  it("wraps a backwards selection and undoes both delimiters at once", () => {
    const target = editor("foo bar", 7, 4);
    expect(wrapSelection(target, "[")).toBe(true);
    expect(target.text()).toBe("foo [bar]");
    expect(target.selection()).toMatchObject({ head: 5, anchor: 8 });
    undo(target);
    expect(target.text()).toBe("foo bar");
    expect(wrapSelection(editor("abc"), "*")).toBe(false);
  });
  it("opens a fence, preserves code indentation and exits on two empty lines", () => {
    const first = editor("```ts");
    newline(first, false);
    expect(first.text()).toBe("```ts\n\n```");
    expect(first.selection().head).toBe(6);
    const target = editor("```ts\n  run()\n```", 13);
    newline(target, false);
    expect(target.text()).toBe("```ts\n  run()\n  \n```");
    newline(target, false);
    newline(target, false);
    expect(target.text()).toBe("```ts\n  run()\n```\n");
    expect(newline(target, false)).toBe(false);
  });
  it("exits at a typed closing fence and handles tabs inside code", () => {
    const closed = editor("```\nx\n```\n```", 9);
    newline(closed, false);
    expect(closed.text()).toBe("```\nx\n```\n");
    const target = editor("```\nx\ny\n```", 4, 7);
    nest(target, false);
    expect(target.text()).toBe("```\n  x\n  y\n```");
    nest(target, true);
    expect(target.text()).toBe("```\nx\ny\n```");
  });
});
