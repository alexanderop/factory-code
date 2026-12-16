import { Pending, Connected } from "../../shared/connected.ts";
import { ServersRequest } from "../../shared/terminal.ts";
import { ProjectRequest } from "../../shared/projectActions.ts";
import { DiscoveryRequest } from "../../shared/models.ts";
import { Appearance } from "../features/appearance/state.ts";
import { Prices } from "../features/usage/state.ts";
import { ActivitySettings } from "../features/activity/state.ts";
import { TerminalLayout } from "../features/terminal/layout.ts";
import { SidebarLayout } from "../features/threads/organization.ts";
import { AlertSettings } from "../features/notifications/state.ts";
import { PullRequest } from "../../shared/pulls.ts";
import { PullStorage } from "../features/pulls/state.ts";
import { DiffPreferences } from "../features/git/state.ts";
import { ContextRequest } from "../../shared/context.ts";
import { Attachments } from "../../shared/uploads.ts";
import { BrowserRequest } from "../../shared/browser.ts";
import { Command } from "@effect/ui";
import { Schema } from "effect";
import { Action } from "../../shared/contracts.ts";
import { Msg } from "./model.ts";

export class ConnectCommand extends Command.Service<ConnectCommand>()(
  "FactoryCode.connected",
  { args: { request: Connected }, success: Msg, mode: "queue" },
) {}

export class SaveOutbox extends Command.Service<SaveOutbox>()(
  "FactoryCode.outbox",
  {
    args: {
      item: Pending,
      operation: Schema.Literals(["stage", "send", "discard"]),
    },
    success: Msg,
    mode: "queue",
  },
) {}

export class SubmitAction extends Command.Service<SubmitAction>()(
  "FactoryCode.projectAction",
  { args: { request: ProjectRequest }, success: Msg, mode: "queue" },
) {}

export class DiscoverModels extends Command.Service<DiscoverModels>()(
  "FactoryCode.models",
  {
    args: DiscoveryRequest.fields,
    success: Msg,
    mode: "concurrent",
  },
) {}

export class PullCommand extends Command.Service<PullCommand>()(
  "FactoryCode.pulls",
  { args: PullRequest.fields, success: Msg, mode: "queue" },
) {}

export class SavePulls extends Command.Service<SavePulls>()(
  "FactoryCode.savePulls",
  { args: { storage: PullStorage }, success: Msg, mode: "queue" },
) {}

export class NotificationCommand extends Command.Service<NotificationCommand>()(
  "FactoryCode.notifications",
  {
    args: { settings: AlertSettings, test: Schema.Boolean },
    success: Msg,
    mode: "queue",
  },
) {}

export class DismissTask extends Command.Service<DismissTask>()(
  "FactoryCode.dismissTask",
  { args: { id: Schema.String }, success: Msg, mode: "concurrent" },
) {}

export class CancelTransfer extends Command.Service<CancelTransfer>()(
  "FactoryCode.cancelTransfer",
  { args: { token: Schema.String }, success: Msg, mode: "concurrent" },
) {}

// A slow provider acknowledgment must never serialize Stop behind it.
export class SteerRequest extends Command.Service<SteerRequest>()(
  "FactoryCode.steer",
  {
    args: {
      action: Schema.Union([Action.cases.Steer, Action.cases.ReplyQuestion]),
    },
    success: Msg,
    mode: "concurrent",
  },
) {}

// Terminal actions must not wait behind a queue mutation or a slow checkout.
export class TurnRequest extends Command.Service<TurnRequest>()(
  "FactoryCode.turn",
  {
    args: { action: Schema.Union([Action.cases.Queue, Action.cases.Stop]) },
    success: Msg,
    mode: "concurrent",
  },
) {}

export class Request extends Command.Service<Request>()("FactoryCode.action", {
  args: {
    action: Action,
    draftKey: Schema.optionalKey(Schema.String),
    compare: Schema.optionalKey(Schema.Boolean),
  },
  success: Msg,
  mode: "queue",
}) {}

export class PreviewRequest extends Command.Service<PreviewRequest>()(
  "FactoryCode.preview",
  {
    args: BrowserRequest.fields,
    success: Msg,
    mode: "queue",
  },
) {}

export class CopyText extends Command.Service<CopyText>()(
  "FactoryCode.copyText",
  { args: { key: Schema.String, text: Schema.String }, success: Msg },
) {}

export class CopyLink extends Command.Service<CopyLink>()(
  "FactoryCode.copyLink",
  {
    args: {
      fragment: Schema.String,
      literal: Schema.optionalKey(Schema.Boolean),
    },
    success: Msg,
  },
) {}

export class LookupContext extends Command.Service<LookupContext>()(
  "FactoryCode.context",
  {
    args: ContextRequest.fields,
    success: Msg,
  },
) {}

export class ReadUpload extends Command.Service<ReadUpload>()(
  "FactoryCode.readUpload",
  {
    args: { id: Schema.String, size: Schema.Number },
    success: Msg,
  },
) {}

export class SaveStash extends Command.Service<SaveStash>()(
  "FactoryCode.stash",
  {
    args: {
      thread: Schema.String,
      project: Schema.String,
      text: Schema.String,
      remove: Schema.String,
      attachments: Attachments,
    },
    success: Msg,
    mode: "queue",
  },
) {}

export class DesktopWindow extends Command.Service<DesktopWindow>()(
  "FactoryCode.window",
  {
    args: {
      kind: Schema.Literals(["tab", "float", "update"]),
      id: Schema.String,
    },
    success: Msg,
    mode: "queue",
  },
) {}

export class Native extends Command.Service<Native>()("FactoryCode.native", {
  args: {
    id: Schema.String,
    terminal: Schema.Boolean,
    editor: Schema.optionalKey(Schema.String),
  },
  success: Msg,
}) {}

export class SaveDiffs extends Command.Service<SaveDiffs>()(
  "FactoryCode.diffs",
  { args: { options: DiffPreferences }, success: Msg, mode: "queue" },
) {}

export class SaveAppearance extends Command.Service<SaveAppearance>()(
  "FactoryCode.appearance",
  {
    args: {
      appearance: Appearance,
      finishEditor: Schema.optionalKey(Schema.Boolean),
    },
    success: Msg,
    mode: "queue",
  },
) {}

export class SavePrices extends Command.Service<SavePrices>()(
  "FactoryCode.prices",
  { args: { prices: Prices }, success: Msg, mode: "queue" },
) {}

export class SaveActivity extends Command.Service<SaveActivity>()(
  "FactoryCode.activity",
  { args: { settings: ActivitySettings }, success: Msg, mode: "queue" },
) {}

export class SaveRichText extends Command.Service<SaveRichText>()(
  "FactoryCode.richText",
  {
    args: { enabled: Schema.Boolean },
    success: Msg,
    mode: "queue",
  },
) {}

export class InspectServers extends Command.Service<InspectServers>()(
  "FactoryCode.servers",
  { args: ServersRequest.fields, success: Msg, mode: "queue" },
) {}

export class SaveTerminal extends Command.Service<SaveTerminal>()(
  "FactoryCode.saveTerminal",
  {
    args: { id: Schema.String, layout: TerminalLayout },
    success: Msg,
    mode: "queue",
  },
) {}

export class SaveSidebar extends Command.Service<SaveSidebar>()(
  "FactoryCode.sidebar",
  {
    args: {
      folded: Schema.Record(Schema.String, Schema.Boolean),
      layout: SidebarLayout,
    },
    success: Msg,
    mode: "queue",
  },
) {}

export class SaveKeys extends Command.Service<SaveKeys>()(
  "FactoryCode.saveKeys",
  {
    args: { keys: Schema.Record(Schema.String, Schema.String) },
    success: Msg,
    mode: "queue",
  },
) {}
