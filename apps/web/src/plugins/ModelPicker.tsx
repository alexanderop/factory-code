import type { WebHost } from "@factory-code/plugin-host/web";
import { T, useGT } from "gt-react";
import { useRef, type ComponentProps } from "react";
import { ModelPickerContent } from "../components/chat/ModelPickerContent";
import { usePrimarySettings } from "../hooks/useSettings";
import { getAppModelOptionsForInstance } from "../modelSelection";
import { isProviderInstancePickerReady, providerInstanceEntriesFor } from "../providerInstances";
import { useProjects } from "../state/entities";
import { useEnvironmentProviders, usePrimaryEnvironmentId } from "../state/environments";
import { EMPTY_SERVER_PROVIDERS } from "../state/server";

function openPicker(node: HTMLDialogElement | null) {
  node?.showModal();
  node?.querySelector("input")?.focus();
}

export default function ModelPicker(props: ComponentProps<WebHost["ModelPicker"]>) {
  const gt = useGT();
  const search = useRef<HTMLInputElement>(null);
  const primary = usePrimaryEnvironmentId();
  const providers = useEnvironmentProviders();
  const settings = usePrimarySettings();
  const project = useProjects().find(
    (p) =>
      p.environmentId === primary &&
      (p.repositoryIdentity?.rootPath ?? p.workspaceRoot) === props.path,
  );
  // A local CLI runner cannot address a named T3 instance or use its credentials.
  const entries = providerInstanceEntriesFor(
    (primary && providers.get(primary)) || EMPTY_SERVER_PROVIDERS,
    settings,
    project?.id ?? null,
  ).filter(
    (entry) =>
      entry.isDefault &&
      props.drivers.includes(entry.driverKind) &&
      isProviderInstancePickerReady(entry),
  );
  const options = new Map(
    entries.map((entry) => [entry.instanceId, getAppModelOptionsForInstance(settings, entry)]),
  );
  const current = entries.find((entry) => entry.driverKind === props.driver);
  const active = current ?? entries[0];
  return (
    <dialog
      ref={openPicker}
      aria-label={gt`Choose models`}
      onCancel={(event) => {
        event.preventDefault();
        props.onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
      className="m-auto max-h-[85dvh] max-w-[95vw] overflow-auto rounded-xl border bg-popover p-0 text-popover-foreground shadow-lg backdrop:bg-black/40"
    >
      <div className="max-w-[95vw]">
        {active ? (
          <ModelPickerContent
            environmentId={primary}
            activeInstanceId={active.instanceId}
            model={current ? props.model : ""}
            lockedProvider={null}
            instanceEntries={entries}
            modelOptionsByInstance={options}
            terminalOpen={false}
            onRequestClose={props.onClose}
            searchInputRef={search}
            onInstanceModelChange={(id, model) => {
              const entry = entries.find((item) => item.instanceId === id);
              if (entry) props.onChoose(entry.driverKind, model);
            }}
          />
        ) : (
          <p className="max-w-90 p-3 text-sm text-muted-foreground">
            <T>No matching providers are available.</T>
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t p-2">
          {props.children}
        </div>
      </div>
    </dialog>
  );
}
