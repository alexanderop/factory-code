import { msg } from "gt-react";
import type { WebPlugin } from "@factory-code/plugin-host/web";
import { manifest } from "./manifest.ts";
import { FactoryDraft, FactoryEntry, FactorySettings, FactoryWorkspace } from "./Workspace.tsx";

export const factoryPlugin = {
  ...manifest,
  Provider: FactoryWorkspace,
  Sidebar: FactoryEntry,
  commands: [
    {
      id: "factory.runs",
      title: msg("Open factory runs"),
      searchTerms: ["factories", "pstack", "activity"],
    },
    {
      id: "factory.blueprints",
      title: msg("Open factory blueprints"),
      searchTerms: ["factories", "studio", "yaml"],
    },
  ],
  Composer: FactoryDraft,
  Settings: FactorySettings,
} satisfies WebPlugin;
