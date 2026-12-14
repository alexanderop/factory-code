import { Subscription } from "@effect/ui";
import { Schema } from "effect";
import { FolderListing, type FolderQuery } from "../../shared/projectPicker.ts";
import { folderPickers } from "../features/projects/state.ts";
import { Msg, type Model } from "../app/model.ts";

async function lookup(
  query: FolderQuery,
  signal: AbortSignal,
): Promise<FolderListing> {
  const response = await fetch("/api/project-folders", {
    method: "POST",
    headers: { "X-Factory-Code": "1", "Content-Type": "application/json" },
    body: JSON.stringify(query),
    signal,
  });

  const result: unknown = await response.json();

  if (!response.ok)
    throw Error(Schema.decodeUnknownSync(Schema.String)(result));

  return Schema.decodeUnknownSync(FolderListing)(result);
}

export function folderSearch(m: Model) {
  const input = m.path;

  if (
    !folderPickers.includes(m.modal) ||
    !input ||
    !m.online ||
    /^(https?:|git@)/i.test(input)
  )
    return;

  return Subscription.direct<FolderQuery, Msg>(
    "project-folders",
    [m.project, input],
    { project: m.project, input },
    (_, controls) => {
      const controller = new AbortController();
      const { signal } = controller;

      const timer = setTimeout(() => {
        const deliver = (listing: FolderListing) => {
          if (!signal.aborted)
            controls.enter(() =>
              controls.emit(Msg.ProjectFolders({ listing })),
            );
        };

        void lookup({ input, project: m.project }, signal).then(deliver, () => {
          deliver({
            input,
            entries: [],
            more: false,
            parent: "",
            target: "",
            problem: "Could not load folders.",
          });
        });
      }, 80);

      return () => {
        clearTimeout(timer);
        controller.abort();
      };
    },
  );
}
