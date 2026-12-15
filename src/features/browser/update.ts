import { openSurface } from "../workspacePanel/state.ts";
import { BrowserAction } from "../../../shared/browser.ts";
import { Workspace } from "../../app/definition.ts";
import { PreviewRequest } from "../../app/ports.ts";
import { initialPreview } from "./state.ts";

const navigating = BrowserAction.isAnyOf([
  "Open",
  "Navigate",
  "Back",
  "Forward",
  "Reload",
  "Activate",
  "Close",
  "Reset",
]);

export const browserUpdates = {
  OpenInBrowser: Workspace.update("OpenInBrowser", ($, { url }) =>
    $.evolve({
      ...openSurface($.model, "Browser"),
      modal: "",
      preview: { ...$.model.preview, open: true, loading: true },
    }).run(
      PreviewRequest.make({
        id: $.model.thread,
        action: BrowserAction.cases.Open.make({ url }),
      }),
    ),
  ),
  PreviewEdit: Workspace.update("PreviewEdit", ($, { patch }) =>
    $.evolve({ preview: { ...$.model.preview, ...patch } }),
  ),
  Preview: Workspace.update("Preview", ($, { action }) => {
    const { thread: id, preview } = $.model;

    if (!id || !preview.open) return $.model;

    return $.evolve({
      preview: {
        ...preview,
        error: "",
        loading: preview.loading || navigating(action),
      },
    }).run(PreviewRequest.make({ id, action }));
  }),
  PreviewFrame: Workspace.update("PreviewFrame", ($, { id, info }) => {
    const { thread, preview } = $.model;

    if (thread !== id || !preview.open) return $.model;
    const changed = preview.info.active !== info.active;

    return $.evolve({
      preview: {
        ...preview,
        info,
        picking: !changed && preview.picking,
        region: !changed && preview.region,
        text: changed ? "" : preview.text,
        recording: !changed && preview.recording,
      },
    });
  }),
  PreviewError: Workspace.update("PreviewError", ($, { id, message }) => {
    if ($.model.thread !== id) return $.model;

    return $.evolve({
      preview: { ...$.model.preview, loading: false, error: message },
    });
  }),
  PreviewDone: Workspace.update(
    "PreviewDone",
    ($, { id, action, info, text }) => {
      const m = $.model;

      if (m.thread !== id || !m.preview.open) return m;
      const preview = { ...m.preview, info };

      if (BrowserAction.guards.Reset(action))
        return $.evolve({
          preview: { ...initialPreview, open: true, large: preview.large },
        });

      if (BrowserAction.guards.Profile(action))
        return $.evolve({
          preview: { ...preview, text, address: null, loading: false },
        });

      if (navigating(action))
        return $.evolve({
          preview: {
            ...preview,
            creating: false,
            address: null,
            picking: false,
            region: false,
            loading: false,
            text: "",
            drawer: "",
            recording:
              preview.recording && info.active === m.preview.info.active,
          },
        });

      if (BrowserAction.guards.Pick(action))
        return $.evolve({
          preview: { ...preview, large: false, picking: false },
          modal: "Review comment",
          reviewLocation:
            "Browser " + info.tabs.find((t) => t.id === action.tab)?.url,
          reviewSource: text,
          comment: "",
        });

      if (BrowserAction.guards.Find(action)) {
        // A pending search must not reopen a dismissed drawer or replace newer results.
        if (
          preview.drawer !== "find" ||
          preview.find !== action.text ||
          m.preview.info.active !== action.tab
        )
          return m;

        return $.evolve({ preview: { ...preview, text } });
      }

      if (BrowserAction.guards.Snapshot(action))
        return $.evolve({
          preview: { ...preview, text, drawer: "inspect" },
        });

      if (BrowserAction.guards.Access(action))
        return $.evolve({ preview: { ...preview, drawer: "" } });

      return $.evolve({ preview });
    },
  ),
};
