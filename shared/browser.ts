import { Schema as S } from "effect";

export const roles = [
  "",
  "button",
  "link",
  "textbox",
  "searchbox",
  "checkbox",
  "radio",
  "combobox",
  "tab",
  "menuitem",
  "option",
  "switch",
  "spinbutton",
  "heading",
  "listitem",
  "slider",
] as const;

export const Appearance = S.Literals(["system", "light", "dark"]);
export const BrowserSize = S.Struct({ width: S.Int, height: S.Int });
const target = { tab: S.String };
const point = { ...target, x: S.Number, y: S.Number };

export const BrowserAction = S.TaggedUnion({
  Profile: {
    name: S.String,
    operation: S.Literals(["save", "load", "import"]),
  },
  Zoom: { ...target, percent: S.Int },
  Frame: {},
  Status: {},
  Open: { url: S.String },
  Activate: target,
  Close: target,
  Navigate: { ...target, url: S.String },
  Back: target,
  Forward: target,
  Reload: target,
  Viewport: { ...target, ...BrowserSize.fields },
  Theme: { ...target, appearance: Appearance },
  Click: point,
  Move: point,
  Pick: point,
  Scroll: { ...point, dx: S.Number, dy: S.Number },
  Type: { ...target, text: S.String },
  Press: { ...target, key: S.String },
  Locate: {
    ...target,
    role: S.Literals(roles),
    name: S.String,
    value: S.optionalKey(S.String),
  },
  Find: { ...target, text: S.String, backwards: S.Boolean },
  Snapshot: target,
  Capture: target,
  ClearLog: target,
  Access: { enabled: S.Boolean },
  Control: { take: S.Boolean },
  Reset: {},
});

export type BrowserAction = typeof BrowserAction.Type;

export const BrowserRequest = S.Struct({ id: S.String, action: BrowserAction });

export const BrowserInfo = S.Struct({
  tabs: S.Array(S.Struct({ id: S.String, title: S.String, url: S.String })),
  active: S.String,
  size: BrowserSize,
  appearance: Appearance,
  logs: S.Array(S.String),
  servers: S.Array(S.String),
  enabled: S.Boolean,
  taken: S.Boolean,
  agent: S.Boolean,
});

export type BrowserInfo = typeof BrowserInfo.Type;

export const emptyBrowser: BrowserInfo = {
  tabs: [],
  active: "",
  size: { width: 1280, height: 800 },
  appearance: "system",
  logs: [],
  servers: [],
  enabled: false,
  taken: false,
  agent: false,
};

export const BrowserReply = S.Struct({
  info: BrowserInfo,
  image: S.String,
  text: S.String,
});

export type BrowserReply = typeof BrowserReply.Type;
