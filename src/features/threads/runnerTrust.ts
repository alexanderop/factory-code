import { Action, runnerTrusted, type Project } from "../../../shared/contracts.ts";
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
        ? "Claude Code · Project runner enabled"
        : "This project runs repository scripts and Claude Code with permission prompts bypassed. Local runs have no CI network sandbox. Enable only if you trust this checkout.",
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
