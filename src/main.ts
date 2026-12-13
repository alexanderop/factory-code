import { Component } from "@effect/ui";
import { BrowserHost } from "@effect/ui/html";
import { Effect, Layer } from "effect";
import { workspace } from "./app/Workspace.ts";
import {
  browserModel,
  browserEvents,
  saveKeysLayer,
} from "./adapters/browser.ts";
import { requestLayer, snapshots } from "./adapters/http.ts";
import { nativeLayer } from "./adapters/desktop.ts";
import "./style.css";
import "./features/studio/studio.css";

const app = workspace(browserModel(), { snapshots, browserEvents }).pipe(
  Component.provide(Layer.mergeAll(requestLayer, nativeLayer, saveKeysLayer)),
);

Layer.launch(BrowserHost.mount(app, {}, document.getElementById("app")!)).pipe(
  Effect.runFork,
);
