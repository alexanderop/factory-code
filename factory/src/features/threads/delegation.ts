import { Action, type Run, providerName } from "../../../shared/contracts.ts";
import { branchPoint, mergePoint } from "../../../shared/forks.ts";
import { permissionNames } from "../../../shared/permissions.ts";
import {
  Button,
  inputStyle,
  Actions,
  Property,
} from "../../components/controls.ts";
import { Msg, set, send, type Model } from "../../app/model.ts";
import { active, type H } from "../../app/ui.ts";

export function delegationPanel(h: H, m: Model, parent: Run) {
  const children = m.data.runs.filter(
    (r) => r.delegation?.parent === parent.id && !r.archived,
  );

  const disabled = m.busy || !m.online;
  const isolated = m.delegateMode === "isolated";
  const provider = m.delegateAgent === "claude-code" ? "claude-code" : "codex";

  return h.div(
    children.map((child) => {
      const last = child.entries.at(-1);
      const reply = mergePoint(child);

      return h.section
        .key(child.id)
        .class("side-card")
        .children(
          h.strong(child.title),
          Property(h, providerName(child.provider), child.status),
          h.small(child.branch || "Shared workspace"),
          last && h.p(last.text.slice(-400)),
          Actions(h).children(
            Button(h, {
              label: "Open subagent",
              onClick: Msg.Select({ id: child.id }),
            }),
            active(child) &&
              Button(h, {
                label:
                  m.stopping[child.id] !== undefined
                    ? "Stopping…"
                    : "Stop subagent",
                disabled: !m.online || m.stopping[child.id] !== undefined,
                onClick: send(
                  Action.cases.Stop.make({
                    id: child.id,
                    turn: child.entries.findLastIndex(
                      (e) => e.kind === "request",
                    ),
                  }),
                ),
              }),
            reply >= 0 &&
              Button(h, {
                label:
                  parent.pendingMerge?.source === child.id
                    ? "Findings attached"
                    : "Return findings",
                disabled: disabled || active(parent) || !!parent.pendingMerge,
                onClick: send(
                  Action.cases.MergeBack.make({
                    id: child.id,
                    target: parent.id,
                    reply,
                    token: "",
                  }),
                ),
              }),
          ),
        );
    }),
    h.h4("New subagent"),
    Actions(h).children(
      ["codex", "claude-code"].map(
        (p) =>
          m.data.providers.includes(p) &&
          Button(h, {
            label: providerName(p),
            selected: p === provider,
            onClick: set("delegateAgent", p),
          }),
      ),
    ),
    h.input
      .class(inputStyle)
      .attrs({
        "aria-label": "Subagent model",
        placeholder: "Provider default model",
      })
      .value(m.delegateModel)
      .on("input", (e) => set("delegateModel", e.value)),
    h.textarea
      .class(inputStyle)
      .attrs({
        "aria-label": "Subagent task",
        placeholder: "Describe the task and expected result",
        rows: "4",
      })
      .value(m.delegateTask)
      .on("input", (e) => set("delegateTask", e.value)),
    Actions(h).children(
      !parent.folder &&
        Button(h, {
          label: "Separate worktree",
          selected: isolated,
          onClick: set("delegateMode", "isolated"),
        }),
      Button(h, {
        label: "Share folder",
        selected: !isolated,
        onClick: set("delegateMode", "shared"),
      }),
    ),
    Property(
      h,
      "Inherited permissions",
      permissionNames[parent.permission ?? "standard"],
    ),
    h.p(
      (isolated
        ? "Starts at the parent’s current commit, excluding uncommitted changes."
        : "The subagent can change the same files as the parent. Avoid simultaneous edits.") +
        " Completed conversation text is shared. Returning findings attaches a summary to the next parent request. Code stays in the selected workspace.",
    ),
    Actions(h).children(
      Button(h, {
        label: "Delegate task",
        variant: "primary",
        disabled:
          disabled ||
          !m.delegateTask.trim() ||
          !m.data.providers.includes(provider),
        onClick: send(
          Action.cases.Delegate.make({
            id: parent.id,
            expected: branchPoint(parent, null),
            provider,
            model: m.delegateModel.trim(),
            prompt: m.delegateTask,
            isolated,
          }),
        ),
      }),
    ),
  );
}
