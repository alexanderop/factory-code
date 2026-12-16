import { useCloseAppModal } from "../components/sidebar/mainAppLocation";
import { useOptionalSettingsScope } from "../components/settings/SettingsScopeContext";
import { SettingsRow, SettingsSection } from "../components/settings/settingsLayout";
import { usePrimaryEnvironmentId } from "../state/environments";
import { Plugins } from "./index";

export function PluginSettings() {
  const closeSettings = useCloseAppModal();
  const scope = useOptionalSettingsScope()?.scope;
  const primary = usePrimaryEnvironmentId();
  if (scope?.kind !== "all" && !(scope?.kind === "environment" && scope.environmentId === primary))
    return null;
  return (
    <Plugins.Settings Section={SettingsSection} Row={SettingsRow} closeSettings={closeSettings} />
  );
}
