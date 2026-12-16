import { Action, type Run } from "../../../shared/contracts.ts";
import { type Model, Msg, send } from "../../app/model.ts";
import { Actions, Button } from "../../components/controls.ts";
import type { H } from "../../app/ui.ts";
import { uploading } from "../attachments/update.ts";

export function rewindDialog(h: H, m: Model, run: Run) {
  const plan = m.rewindPlan;

  if (!plan || plan.id !== run.id) return h.p("Choose a message again.");
  const dirty = m.documents.some((d) => d.id === run.id && d.text !== d.draft);
  const draft = !!(m.draft.trim() || m.attachments.length);
  const disabled = m.busy || !m.online || uploading(m) || draft;

  const confirm = (files: boolean) =>
    send(Action.cases.Rewind.make({ id: run.id, token: plan.token, files }));

  return h.div(
    h.p
      .class("branch-quote")
      .children(plan.prompt.slice(0, 320), plan.prompt.length > 320 && "…"),
    !!plan.attachments.length &&
      h.p(plan.attachments.map((f) => f.name).join(", ")),
    h.p(
      "Remove " +
        plan.turns +
        (plan.turns === 1 ? " turn" : " turns") +
        " starting here and put this prompt back in the composer. External actions and separate provider memory won’t change.",
    ),
    plan.problem
      ? h.p.class("muted").children(plan.problem)
      : h.div(
          h.h4(
            plan.count +
              " " +
              (plan.count === 1 ? "file would change" : "files would change"),
          ),
          !!plan.count &&
            h.pre
              .class("branch-quote scroll")
              .children(
                plan.paths.join("\n"),
                plan.count > plan.paths.length && "\n…",
              ),
          h.p(
            "Reverting files restores the worktree to just before this prompt, including undoing your own later edits. Commits and staged changes stay intact.",
          ),
          dirty &&
            h.p
              .class("error")
              .children(
                "Save or discard editor changes before restoring files.",
              ),
        ),
    uploading(m) && h.p("Wait for uploads to finish."),
    draft &&
      h.div.class("apart").children(
        h.p("Stash your current draft first."),
        Button(h, {
          label: "Stash current draft",
          onClick: Msg.StashPrompt(),
          disabled: m.busy || uploading(m),
        }),
      ),
    Actions(h).children(
      Button(h, { label: "Cancel", onClick: Msg.Close() }),
      !plan.problem &&
        Button(h, {
          label: "Revert files too",
          className: "danger",
          disabled: disabled || dirty,
          onClick: confirm(true),
        }),
      Button(h, {
        label: "Revert and keep changes",
        variant: "primary",
        disabled,
        onClick: confirm(false),
      }),
    ),
  );
}
