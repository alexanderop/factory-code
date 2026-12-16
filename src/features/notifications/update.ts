import {
  panelOf,
  changePanel,
  conversationVisible,
} from "../workspacePanel/state.ts";
import { Workspace } from "../../app/definition.ts";
import { NotificationCommand } from "../../app/ports.ts";
import { choose } from "../../app/model.ts";

export const alertUpdates = {
  AlertMode: Workspace.update("AlertMode", ($, { settings }) =>
    $.evolve({ alerts: { ...$.model.alerts, saving: true, error: "" } }).run(
      NotificationCommand.make({ settings, test: false }),
    ),
  ),
  AlertTest: Workspace.update("AlertTest", ($) =>
    $.evolve({ alerts: { ...$.model.alerts, saving: true, error: "" } }).run(
      NotificationCommand.make({
        settings: $.model.alerts.settings,
        test: true,
      }),
    ),
  ),
  AlertSaved: Workspace.update("AlertSaved", ($, { settings, error }) => {
    const alerts = $.model.alerts;

    return $.evolve({
      alerts: {
        settings,
        error,
        saving: false,
        notices: settings.inApp ? alerts.notices : [],
      },
    });
  }),
  AlertError: Workspace.update("AlertError", ($, { error }) =>
    $.evolve({ alerts: { ...$.model.alerts, error } }),
  ),
  Notice: Workspace.update("Notice", ($, { notice }) => {
    const alerts = $.model.alerts;

    return $.evolve({
      alerts: {
        ...alerts,
        notices: [
          notice,
          ...alerts.notices.filter((n) => n.id !== notice.id),
        ].slice(0, 4),
      },
    });
  }),
  DismissNotice: Workspace.update("DismissNotice", ($, { key }) => {
    const alerts = $.model.alerts;

    return $.evolve({
      alerts: {
        ...alerts,
        notices: alerts.notices.filter((n) => n.key !== key),
      },
    });
  }),
  OpenNotice: Workspace.update("OpenNotice", ($, { id }) => {
    const m = $.model;

    if (!m.data.runs.some((r) => r.id === id && !r.archived)) return m;

    const alerts = {
      ...m.alerts,
      notices: m.alerts.notices.filter((n) => n.id !== id),
    };

    const next = choose(
      { ...m, alerts, filter: "Threads", projectFilter: "" },
      id,
    );

    if (conversationVisible(next)) return next;
    const panel = panelOf(next);

    return changePanel(
      { ...next, preview: { ...next.preview, large: false } },
      { ...panel, open: panel.open && !next.narrow, maximized: false },
    );
  }),
};
