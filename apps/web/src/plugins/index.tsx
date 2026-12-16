import { factoryPlugin } from "@factory-code/factory/web";
import { createPluginHost, type WebHost } from "@factory-code/plugin-host/web";
import { ChevronDownIcon } from "lucide-react";
import { type ComponentProps } from "react";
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

function Actions({ label, disabled, items }: ComponentProps<WebHost["Actions"]>) {
  return (
    <Menu>
      <MenuTrigger
        disabled={disabled}
        render={<Button variant="ghost" size="xs" aria-label={label} title={label} />}
      >
        <ChevronDownIcon />
      </MenuTrigger>
      <MenuPopup>
        {items.map(({ label: name, run }) => (
          <MenuItem key={name} onClick={run}>
            {name}
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

export const Plugins = createPluginHost(
  { Button, Actions, Projects },
  [factoryPlugin],
  import.meta.env.DEV ? import.meta.env.VITE_LOCAL_PLUGINS : undefined,
  typeof window === "undefined" ? "" : window.location.origin,
);
