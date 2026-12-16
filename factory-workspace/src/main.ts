import { panelSync } from "./adapters/workspacePanel.ts";
import { connectedLayer, outboxLayer } from "./adapters/connected.ts";
import { projectLayer } from "./adapters/projectActions.ts";
import { serverLayer } from "./features/terminal/servers.ts";
import { terminalLayer } from "./adapters/terminalLayout.ts";
import { appearanceLayer } from "./adapters/appearance.ts";
import { pricesLayer } from "./adapters/usage.ts";
import "./features/projects/picker.css";
import "./features/shortcuts/palette.css";
import "./features/questions/questions.css";
import { activityLayer } from "./adapters/activity.ts";
import "./features/activity/activity.css";
import { draftSync } from "./adapters/drafts.ts";
import { alertLayer, alertSubscription } from "./adapters/notifications.ts";
import "./features/notifications/notifications.css";
import { sidebarLayer } from "./adapters/sidebar.ts";
import "./features/pulls/pulls.css";
import { discoveryLayer } from "./adapters/discovery.ts";
import { pullLayer, savePullsLayer } from "./adapters/pulls.ts";
import "./features/git/diffs.css";
import { saveDiffLayer } from "./adapters/diffs.ts";
import { folderSearch } from "./adapters/projectFolders.ts";
import { lookupLayer } from "./adapters/context.ts";
import "./features/context/context.css";
import { readUploadLayer } from "./adapters/uploads.ts";
import "./features/attachments/attachments.css";
import { previewLayer } from "./adapters/preview.ts";
import "./features/browser/browser.css";
import { Component } from "@effect/ui";
import { BrowserHost } from "@effect/ui/html";
import { Effect, Layer } from "effect";
import { workspace } from "./app/Workspace.ts";
import {
  copyTextLayer,
  copyLinkLayer,
  browserModel,
  browserEvents,
  saveKeysLayer,
  saveRichTextLayer,
  saveStashLayer,
} from "./adapters/browser.ts";
import {
  requestLayer,
  steerLayer,
  turnLayer,
  dismissTaskLayer,
  cancelTransferLayer,
  snapshots,
} from "./adapters/http.ts";
import { nativeLayer, windowLayer } from "./adapters/desktop.ts";
import "./style.css";
import "./features/threads/conversation.css";
import "./features/settings/settings.css";
import "./features/studio/runView.css";
import "./features/models/models.css";
import "./features/usage/usage.css";
import "./features/pdf/pdf.css";
import "./features/archive/archive.css";
import "./features/database/database.css";
import "./features/appearance/appearance.css";
import "./features/sideChats/sideChats.css";
import "./features/studio/studio.css";
import "./features/markdown/markdown.css";
import "./features/viewer/viewer.css";

const app = workspace(browserModel(), {
  snapshots,
  folderSearch,
  browserEvents,
  alerts: alertSubscription,
  panelSync,
  draftSync,
}).pipe(
  Component.provide(
    Layer.mergeAll(
      appearanceLayer,
      pricesLayer,
      activityLayer,
      alertLayer,
      sidebarLayer,
      terminalLayer,
      serverLayer,
      projectLayer,
      lookupLayer,
      saveDiffLayer,
      discoveryLayer,
      connectedLayer,
      outboxLayer,
      pullLayer,
      savePullsLayer,
      readUploadLayer,
      copyTextLayer,
      copyLinkLayer,
      saveStashLayer,
      previewLayer,
      requestLayer,
      steerLayer,
      turnLayer,
      dismissTaskLayer,
      cancelTransferLayer,
      nativeLayer,
      windowLayer,
      saveKeysLayer,
      saveRichTextLayer,
    ),
  ),
);

Layer.launch(BrowserHost.mount(app, {}, document.getElementById("app")!)).pipe(
  Effect.runFork,
);
