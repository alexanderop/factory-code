import { useWebHost } from "@factory-code/plugin-host/web";
import * as S from "effect/Schema";
import { T, useGT } from "gt-react";

const provider = S.Literals(["codex", "claude-code"]);
const drivers = { codex: "codex", "claude-code": "claudeAgent" };
const isProvider = S.is(provider);

const Panel = S.Struct({
  type: S.Literal("factory.panel"),
  key: S.NonEmptyString,
  disabled: S.Boolean,
  panel: S.TaggedUnion({
    Studio: { tab: S.String, name: S.String, global: S.Boolean },
    Decision: {
      question: S.String,
      report: S.String,
      transition: S.String,
      decisions: S.String,
      description: S.String,
      note: S.String,
      followUp: S.Boolean,
    },
    Models: {
      path: S.String,
      provider: S.String,
      model: S.String,
      providers: S.Array(provider),
      workers: S.Boolean,
    },
  }),
});
export type Panel = typeof Panel.Type;
export const isPanel = S.is(Panel);
export const isPanelClosed = S.is(
  S.Struct({ type: S.Literal("factory.panel.closed"), key: S.String }),
);

export function FactoryControls({
  input,
  send,
}: {
  input: Panel;
  send: (message: unknown) => void;
}) {
  const { Decision, ModelPicker, Button, Switcher } = useWebHost();
  const gt = useGT();
  const edit = (_tag: string, data = {}) =>
    send({ type: "factory.edit", key: input.key, edit: { _tag, ...data } });
  const { panel, disabled } = input;
  if (panel._tag === "Studio") {
    return (
      <div className="flex items-center gap-3">
        <span className="max-w-40 truncate text-sm font-medium">
          {panel.global ? <T>Global Studio</T> : panel.name}
        </span>
        <Switcher
          label={panel.name}
          items={[
            {
              label: gt`Stages`,
              active: panel.tab === "Stages",
              run: () => edit("StudioTab", { tab: "Stages" }),
            },
            {
              label: gt`Routes`,
              active: panel.tab === "Routes",
              run: () => edit("StudioTab", { tab: "Routes" }),
            },
            {
              label: "YAML",
              active: panel.tab === "YAML",
              run: () => edit("StudioTab", { tab: "YAML" }),
            },
          ]}
        />
      </div>
    );
  }
  if (panel._tag === "Models") {
    return (
      <ModelPicker
        path={panel.path}
        drivers={disabled ? [] : panel.providers.map((id) => drivers[id])}
        driver={isProvider(panel.provider) ? drivers[panel.provider] : ""}
        model={panel.model}
        onChoose={(driver, model) => {
          const id = panel.providers.find((id) => drivers[id] === driver);
          if (id && !disabled) edit("Pick", { provider: id, model });
        }}
        onClose={() => edit("Close")}
      >
        {panel.workers && (
          <Button
            size="xs"
            variant={panel.provider === "factory" ? "outline" : "ghost"}
            disabled={disabled}
            onClick={() => edit("Workers")}
          >
            <T>Use worker defaults</T>
          </Button>
        )}
        <Button size="xs" variant="ghost" onClick={() => edit("Advanced")}>
          <T>Runner options</T>
        </Button>
        <Button size="xs" variant="ghost" onClick={() => edit("Close")}>
          <T>Cancel</T>
        </Button>
      </ModelPicker>
    );
  }
  return (
    <Decision
      title={panel.question}
      body={panel.report}
      reason={panel.note}
      disabled={disabled}
      choices={[
        { value: "approve", label: gt`Approve & continue`, description: panel.transition || null },
        { value: "reject", label: gt`Reject`, description: null },
      ]}
      onReason={(note) => edit("Note", { note })}
      onSubmit={(choice, note) => edit("Decide", { approve: choice === "approve", note })}
    >
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <T>Approval required</T>
        {panel.followUp && (
          <Button size="xs" variant="ghost" disabled={disabled} onClick={() => edit("FollowUp")}>
            <T>Write a follow-up</T>
          </Button>
        )}
      </div>
      {panel.description && (
        <p className="whitespace-pre-wrap wrap-anywhere text-muted-foreground">
          {panel.description}
        </p>
      )}
      {panel.decisions && (
        <details>
          <summary className="cursor-pointer">
            <T>Review saved decisions</T>
          </summary>
          <p className="whitespace-pre-wrap wrap-anywhere">{panel.decisions}</p>
        </details>
      )}
    </Decision>
  );
}
