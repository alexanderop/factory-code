import { Schema as S } from "effect";
import { BrowserInfo, emptyBrowser } from "../../../shared/browser.ts";

export const Preview = S.Struct({
  profile: S.String,
  annotation: S.String,
  info: BrowserInfo,
  open: S.Boolean,
  large: S.Boolean,
  picking: S.Boolean,
  region: S.Boolean,
  recording: S.Boolean,
  creating: S.Boolean,
  address: S.NullOr(S.String),
  find: S.String,
  drawer: S.Literals([
    "",
    "console",
    "inspect",
    "find",
    "access",
    "reset",
    "preferences",
  ]),
  error: S.String,
  text: S.String,
  loading: S.Boolean,
});

export const initialPreview: typeof Preview.Type = {
  profile: "",
  annotation: "",
  info: emptyBrowser,
  open: false,
  large: false,
  picking: false,
  region: false,
  recording: false,
  creating: false,
  address: null,
  find: "",
  drawer: "",
  error: "",
  text: "",
  loading: false,
};

export const PreviewEdit = S.Struct({
  profile: S.optionalKey(S.String),
  annotation: S.optionalKey(S.String),
  large: S.optionalKey(S.Boolean),
  picking: S.optionalKey(S.Boolean),
  region: S.optionalKey(S.Boolean),
  recording: S.optionalKey(S.Boolean),
  creating: S.optionalKey(S.Boolean),
  address: S.optionalKey(Preview.fields.address),
  find: S.optionalKey(S.String),
  drawer: S.optionalKey(Preview.fields.drawer),
  error: S.optionalKey(S.String),
  text: S.optionalKey(S.String),
});
