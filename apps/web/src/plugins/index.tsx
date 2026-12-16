import { tickLiveDuration } from "../lib/tickTextContent";
import { useMessages } from "gt-react";
import { SidebarMenuButton } from "../components/ui/sidebar";
import { Toggle, ToggleGroup } from "../components/ui/toggle-group";
import { factoryPlugin } from "@factory-code/factory/web";
import { createPluginHost, type WebHost } from "@factory-code/plugin-host/web";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { lazy, type ComponentProps } from "react";
import { Button } from "../components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { useProjects } from "../state/entities";
import { usePrimaryEnvironmentId } from "../state/environments";

function Projects({ children }: ComponentProps<WebHost["Projects"]>) {
  const primary = usePrimaryEnvironmentId();
  const projects = useProjects()
    .filter(
      (project) => project.environmentId === primary && !project.archivedAt && !project.isScratch,
    )
    .map((project) => ({
      id: project.id,
      title: project.title,
      path: project.repositoryIdentity?.rootPath ?? project.workspaceRoot,
    }));
  return children(projects);
}

function Actions({ label, disabled, items, trigger }: ComponentProps<WebHost["Actions"]>) {
  return (
    <Menu>
      <MenuTrigger
        disabled={disabled}
        render={<Button variant="ghost" size="xs" aria-label={label} title={label} />}
      >
        {trigger}
        <ChevronDownIcon />
      </MenuTrigger>
      <MenuPopup>
        {items.map(({ label: name, run, checked }) => (
          <MenuItem key={name} onClick={run}>
            {name}
            {checked && <CheckIcon className="ml-auto" />}
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

export const Plugins = createPluginHost(
  {
    Button,
    SidebarButton: SidebarMenuButton,
    Switcher: ({ label, items }) => (
      <ToggleGroup
        size="sm"
        aria-label={label}
        value={items.filter((item) => item.active).map((item) => item.label)}
        onValueChange={(next) => items.find((item) => item.label === next[0])?.run()}
      >
        {items.map((item) => (
          <Toggle key={item.label} value={item.label}>
            {item.label}
          </Toggle>
        ))}
      </ToggleGroup>
    ),
    Actions,
    Projects,
    Activity: lazy(() => import("./Activity")),
    LiveDuration: ({ started }) => <span ref={tickLiveDuration(started, useMessages())} />,
    ConversationMessage: lazy(() => import("./ConversationMessage")),
    Decision: lazy(() => import("./Decision")),
    ModelPicker: lazy(() => import("./ModelPicker")),
    AskQuestions: lazy(() => import("./AskQuestions")),
  },
  [factoryPlugin],
  import.meta.env.DEV ? import.meta.env.VITE_LOCAL_PLUGINS : undefined,
  typeof window === "undefined" ? "" : window.location.origin,
);
