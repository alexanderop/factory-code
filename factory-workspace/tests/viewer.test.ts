import { describe, it, expect } from "vitest";
import {
  format,
  language,
  initialViewer,
  prettyJson,
} from "../src/features/viewer/state.ts";
import { pageOf, readTable } from "../src/features/viewer/table.ts";
import { destination, locationOf } from "../src/features/markdown/links.ts";

describe("File and attachment viewers", () => {
  it("uses file names and preserves literal JSON values and key ordering", () => {
    expect(format("foo.MDX")).toBe("Markdown");
    expect(format("foo.html.txt")).toBe("Text");
    expect(language("types.d.ts")).toBe("typescript");
    expect(format("a.json")).toBe("JSON");
    expect(
      prettyJson(
        '{"a":1.50e+4,"a":9007199254740993,"b":[{},["hi, \\"there\\""]]}',
      ),
    ).toBe(
      '{\n  "a": 1.50e+4,\n  "a": 9007199254740993,\n  "b": [\n    {},\n    [\n      "hi, \\"there\\""\n    ]\n  ]\n}',
    );
    expect(prettyJson('{"x":3,}')).toBeNull();
    const deep = "[".repeat(500) + "]".repeat(500);
    expect(prettyJson(deep)).toBe(deep);
  });
  it("reads BOMs, escaped quotes, CRLF, embedded separators, empty and ragged cells", () => {
    expect(
      readTable(
        '\uFEFFa,b\r\n"one,\r\ntwo","He said ""Hi"""\r\nx,,\r\n""',
        ",",
      ),
    ).toEqual({
      headings: ["a", "b", ""],
      rows: [["one,\ntwo", 'He said "Hi"'], ["x", "", ""], [""]],
    });
    expect(readTable('a\tb\r1\t"a\tb"\r', "\t")).toEqual({
      headings: ["a", "b"],
      rows: [["1", "a\tb"]],
    });
    expect(readTable('a,b\n"abc', ",")).toMatch(/Unclosed/);
    expect(readTable('a,b\n"a"b,c', ",")).toMatch(/Unexpected/);
    expect(readTable("a,".repeat(513), ",")).toMatch(/limit/);
  });
  it("filters and sorts over every row without mutating the original", () => {
    const grid = {
      headings: ["Place", "Amount"],
      rows: [
        ["Tokyo", "3.2"],
        ["Oslo", "3.12"],
        ["New York", "-10"],
        ["Madrid", "15"],
      ],
    };

    const state = { ...initialViewer(), sort: 1 };
    expect(pageOf(grid, state).rows.map((r) => r[0])).toEqual([
      "New York",
      "Oslo",
      "Tokyo",
      "Madrid",
    ]);
    expect(
      pageOf(grid, { ...state, filter: " O ", descending: true, page: 1 }),
    ).toMatchObject({
      page: 0,
      size: 3,
      rows: [
        ["Tokyo", "3.2"],
        ["Oslo", "3.12"],
        ["New York", "-10"],
      ],
    });
    expect(grid.rows[0][0]).toBe("Tokyo");
  });
  it("resolves line ranges and editor columns without changing file boundaries", () => {
    expect(locationOf("item.html#L2-L4")).toEqual({
      from: 2,
      to: 4,
      column: 0,
    });
    expect(locationOf("item.html:9:3")).toEqual({ from: 9, to: 9, column: 3 });
    expect(locationOf("item.html#section")).toBeNull();
    expect(destination("file.ts:4:2", "/repo")).toEqual({ path: "file.ts" });
    expect(destination("../file.ts:4:2", "/repo")).toBeUndefined();
    expect(destination("file:///repo/a:4:2", "/repo")).toBeUndefined();
  });
});
