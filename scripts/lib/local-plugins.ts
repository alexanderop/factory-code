import { factoryService } from "@factory-code/factory/service";
import { startServices } from "@factory-code/plugin-host/service";

export function startLocalPlugins(env: NodeJS.ProcessEnv, home: string) {
  return startServices(
    [factoryService],
    `http://127.0.0.1:${env.PORT}`,
    home,
    env.T3CODE_DISABLED_PLUGINS,
  );
}
