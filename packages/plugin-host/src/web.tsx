import { createContext, use, useState, type ComponentType, type ReactNode } from "react";
import { localServices } from "./local.ts";

export interface ExecutionControl {
  readonly menu: ReactNode;
  readonly selected: boolean;
}

export interface Execution {
  readonly description: ReactNode;
  readonly id: string;
  readonly start: (prompt: string) => Promise<() => void>;
}

export interface ComposerProps {
  readonly selected: string | null;
  readonly select: (action: Execution | null) => void;
  readonly path: string;
  readonly readPrompt: () => string;
}

export interface LocalProject {
  readonly id: string;
  readonly title: string;
  readonly path: string;
}

export interface AskQuestionsProps {
  readonly requestId: string;
  readonly questions: readonly {
    header: string;
    question: string;
    options: readonly { label: string; description: string }[];
    multiSelect: boolean;
    allowCustomAnswer: boolean;
  }[];
  readonly index: number;
  readonly selected: readonly number[];
  readonly text: string;
  readonly disabled: boolean;
  readonly canAdvance: boolean;
  readonly submitLabel: string;
  readonly onSelect: (index: number) => void;
  readonly onText: (text: string) => void;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
  readonly onSubmit: () => void;
  readonly context?: ReactNode;
  readonly children: ReactNode;
}

export interface ActivityItem {
  readonly id: string;
  readonly label: string;
  readonly status: string;
  readonly project: string;
  readonly updated: number;
  readonly attention: boolean;
}

export interface WebHost {
  readonly SidebarButton: ComponentType<{
    children: ReactNode;
    tooltip?: string;
    size?: "sm";
    isActive?: boolean;
    onClick: () => void;
  }>;
  readonly Switcher: ComponentType<{
    label: string;
    items: readonly { label: string; active: boolean; run: () => void }[];
  }>;
  readonly Activity: ComponentType<{
    items: readonly ActivityItem[];
    onOpen: (id: string) => void;
  }>;
  readonly LiveDuration: ComponentType<{ started: number }>;
  readonly ConversationMessage: ComponentType<{
    text: string;
    format?: "terminal" | "markdown";
    streaming?: boolean;
  }>;
  readonly Decision: ComponentType<{
    title: string;
    body: string;
    reason: string;
    disabled: boolean;
    choices: readonly { value: string; label: string; description: string | null }[];
    onReason: (value: string) => void;
    onSubmit: (value: string, reason: string) => void;
    children: ReactNode;
  }>;
  readonly ModelPicker: ComponentType<{
    path: string;
    drivers: readonly string[];
    driver: string;
    model: string;
    onChoose: (driver: string, model: string) => void;
    onClose: () => void;
    children: ReactNode;
  }>;
  readonly AskQuestions: ComponentType<AskQuestionsProps>;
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
    trigger?: ReactNode;
    items: readonly { label: string; checked?: boolean; run: () => void }[];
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

export interface SidebarProps {
  readonly paths: readonly string[] | null;
  readonly query: string;
  readonly onNavigate: () => void;
}

export interface WebPlugin {
  readonly id: string;
  readonly Provider: ComponentType<{ children: ReactNode; origin: string; routeKey: string }>;
  readonly commands?: readonly { id: string; title: string; searchTerms: string[] }[];
  readonly Sidebar?: ComponentType<SidebarProps>;
  readonly Activity?: ComponentType;
  readonly Composer?: ComponentType<ComposerProps>;
  readonly Settings?: ComponentType<SettingsProps>;
}

export const PluginSurface = createContext<{ open: boolean; content: ReactNode } | null>(null);

function Content({ children }: { children: ReactNode }) {
  const surface = use(PluginSurface);
  return (
    <>
      {!surface?.open && children}
      {surface?.content}
    </>
  );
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

  function Root({ children, routeKey }: { children: ReactNode; routeKey: string }) {
    if (!active.length) return children;
    const tree = active.reduceRight<ReactNode>(
      (content, { id, Provider, url }) => (
        <Provider key={id} origin={url} routeKey={routeKey}>
          {content}
        </Provider>
      ),
      children,
    );
    return <Host value={host}>{tree}</Host>;
  }

  function Sidebar(props: SidebarProps) {
    return active.map(({ id, Sidebar: Entry, Activity }) => (
      <div key={id} className="flex items-center justify-between gap-1 px-1 pb-1">
        {Entry && <Entry {...props} />}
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

  function useExecution(key: string, path: string | null, readPrompt: () => string) {
    const [choice, setChoice] = useState<{ key: string; path: string; action: Execution } | null>(
      null,
    );
    const action = choice?.key === key && path === choice.path ? choice.action : null;
    return {
      action,
      control:
        path && active.some((plugin) => plugin.Composer)
          ? {
              selected: !!action,
              menu: (
                <Composer
                  path={path}
                  readPrompt={readPrompt}
                  selected={action?.id ?? null}
                  select={(next) => setChoice(next ? { key, path, action: next } : null)}
                />
              ),
            }
          : null,
    };
  }
  const commands = active.flatMap((plugin) =>
    (plugin.commands ?? []).map((command) => ({
      ...command,
      run: () => {
        window.dispatchEvent(new CustomEvent("plugin.command", { detail: command.id }));
      },
    })),
  );
  return { Root, Content, Sidebar, useExecution, Settings, commands };
}
