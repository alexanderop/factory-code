import {
  Action,
  runnerTrusted,
  type Project,
} from "../../../shared/contracts.ts";
import { send } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button } from "../../components/controls.ts";

export function runnerTrust(h: H, p: Project, disabled: boolean) {
  const revision = p.factory?.sketchcastRunner;

  if (!revision) return false;
  const enabled = runnerTrusted(p);

  return h.div.class("runner-trust", enabled && "enabled").children(
    h.p(
      enabled
        ? "Claude Code · Enabled for this checkout"
        : "Enable once for this checkout, including future blueprint and script changes. Repository scripts and Claude Code run without permission prompts or a CI network sandbox. You can disable the runner in a new thread.",
    ),
    Button(h, {
      label: enabled ? "Disable project runner" : "Enable project runner",
      disabled,
      variant: enabled ? "plain" : "primary",
      onClick: send(
        Action.cases.Refresh.make({
          id: p.id,
          trustRunner: enabled ? "" : revision,
        }),
      ),
    }),
  );
}
