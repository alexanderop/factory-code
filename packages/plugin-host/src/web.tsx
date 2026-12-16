import { createContext, use, type ComponentType, type ReactNode } from "react";
import { localServices } from "./local.ts";

export interface ComposerProps {
  readonly path: string;
  readonly readPrompt: () => string;
}

export interface LocalProject {
  readonly id: string;
  readonly title: string;
  readonly path: string;
}

export interface WebHost {
  readonly Button: ComponentType<{
    children: ReactNode;
    variant?: "ghost" | "outline";
    size: "xs" | "sm";
    disabled?: boolean;
    title?: string;
    onClick: () => void;
  }>;
  readonly Actions: ComponentType<{
    label: string;
    disabled: boolean;
    items: readonly { label: string; run: () => void }[];
  }>;
  readonly Projects: ComponentType<{
    children: (projects: readonly LocalProject[]) => ReactNode;
  }>;
}

export interface SettingsProps {
  readonly closeSettings: () => void;
  readonly Section: ComponentType<{ title: ReactNode; children: ReactNode }>;
  readonly Row: ComponentType<{ title: ReactNode; description: ReactNode; control: ReactNode }>;
}

export interface WebPlugin {
  readonly id: string;
  readonly Provider: ComponentType<{ children: ReactNode; origin: string }>;
  readonly Sidebar?: ComponentType;
  readonly Activity?: ComponentType;
  readonly Composer?: ComponentType<ComposerProps>;
  readonly Settings?: ComponentType<SettingsProps>;
}

const Host = createContext<WebHost | null>(null);

export function useWebHost() {
  const host = use(Host);
  if (!host) throw new Error("Missing plugin host");
  return host;
}

export function createPluginHost(
  host: WebHost,
  plugins: readonly WebPlugin[],
  config: string | undefined,
  origin: string,
) {
  const services = localServices(config, origin);
  const active = plugins.flatMap((plugin) => {
    const url = services.get(plugin.id);
    return url ? [{ ...plugin, url }] : [];
  });

  function Root({ children }: { children: ReactNode }) {
    if (!active.length) return children;
    const tree = active.reduceRight<ReactNode>(
      (content, { id, Provider, url }) => (
        <Provider key={id} origin={url}>
          {content}
        </Provider>
      ),
      children,
    );
    return <Host value={host}>{tree}</Host>;
  }

  function Sidebar() {
    return active.map(({ id, Sidebar: Entry, Activity }) => (
      <div key={id} className="flex items-center justify-between gap-1 px-1 pb-1">
        {Entry && <Entry />}
        {Activity && <Activity />}
      </div>
    ));
  }

  function Composer(props: ComposerProps) {
    return active.map(({ id, Composer: Action }) => Action && <Action key={id} {...props} />);
  }

  function Settings(props: SettingsProps) {
    return active.map(({ id, Settings: Panel }) => Panel && <Panel key={id} {...props} />);
  }

  return { Root, Sidebar, Composer, Settings };
}
