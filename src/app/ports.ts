import { Command } from "@effect/ui";
import { Schema } from "effect";
import { Action } from "../../shared/contracts.ts";
import { Msg } from "./model.ts";

export class Request extends Command.Service<Request>()("FactoryCode.action", {
  args: { action: Action },
  success: Msg,
  mode: "queue",
}) {}

export class Native extends Command.Service<Native>()("FactoryCode.native", {
  args: { id: Schema.String, terminal: Schema.Boolean },
  success: Msg,
}) {}

export class SaveKeys extends Command.Service<SaveKeys>()(
  "FactoryCode.saveKeys",
  {
    args: { keys: Schema.Record(Schema.String, Schema.String) },
    success: Msg,
    mode: "queue",
  },
) {}
