import type { WebPlugin } from "@factory-code/plugin-host/web";
import { manifest } from "./manifest.ts";
import {
  FactoryActivity,
  FactoryDraft,
  FactoryEntry,
  FactorySettings,
  FactoryWorkspace,
} from "./Workspace.tsx";

export const factoryPlugin = {
  ...manifest,
  Provider: FactoryWorkspace,
  Sidebar: FactoryEntry,
  Activity: FactoryActivity,
  Composer: FactoryDraft,
  Settings: FactorySettings,
} satisfies WebPlugin;
