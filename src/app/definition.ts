import { Html } from "@effect/ui/html";
import { Schema } from "effect";
import { Model, Msg } from "./model.ts";

export const Workspace = Html.component({
  name: "FactoryCode",
  restore: false,
  model: Model,
  props: Schema.Struct({}),
  message: Msg,
});
