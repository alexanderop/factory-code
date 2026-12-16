import { providerName, workspaces } from "../../../shared/contracts.ts";
import { Msg, type Model } from "../../app/model.ts";
import {
  pickerFooter,
  pickerFrame,
  pickerInput,
  reveal,
} from "../../app/picker.ts";
import { CloseButton, statusLabel, type H } from "../../app/ui.ts";
import { Icon } from "../../components/controls.ts";
import { ProjectMark } from "../../components/ThreadItem.ts";
import { excerptView } from "./excerptView.ts";
import { findThreads, selectMatch } from "./search.ts";
import { locationOf } from "./ThreadList.ts";

export function threadSearch(h: H, m: Model) {
  const history = m.modal === "Run history";
  const label = history ? "Filter history" : "Search threads and messages";
  const matches = findThreads(m);
  const projects = new Map(workspaces(m.data).map((p) => [p.id, p]));
  const active = Math.min(Math.max(0, m.pickerIndex), matches.length - 1);

  return pickerFrame(h).children(
    h.div.class("picker-search line").children(
      Icon(h, "Search", 17),
      pickerInput(h, m, {
        id: "thread",
        label,
        placeholder: label + "…",
        active,
        count: matches.length,
        select: (i) => selectMatch(matches[i]),
      }),
      CloseButton(h),
    ),
    h.div
      .class("picker-results scroll")
      .attr("id", "thread-results")
      .children(
        !matches.length &&
          h.div
            .class("picker-hint")
            .attr("role", "status")
            .children(history ? "No matching runs." : "No matching threads."),
        matches.map((match, index) => {
          const { run, excerpt } = match;
          const project = projects.get(run.project);
          const name = project?.name ?? run.project;

          const detail = history
            ? (run.cloud
                ? "GitHub Actions"
                : (run.remote?.name ?? providerName(run.provider))) +
              " · " +
              new Date(run.created).toLocaleString()
            : locationOf(run).location;

          const selected = index === active;

          return h.button
            .key(run.id)
            .class("picker-row", selected && "selected")
            .attrs({
              type: "button",
              id: "thread-" + index,
              tabindex: "-1",
              title: run.title + " · " + detail,
            })
            .attr("aria-current", selected ? "true" : undefined)
            .on("mousedown", () => Msg.FocusPicker({ index }), {
              preventDefault: true,
            })
            .on("click", selectMatch(match))
            .children(
              ProjectMark(h, name, project?.profile, project?.image),
              h.span
                .class("picker-text")
                .children(
                  h.span
                    .class("truncate")
                    .children(
                      run.issueLinks?.items[0] &&
                        run.issueLinks.items[0].key + " · ",
                      run.title,
                    ),
                  excerpt && excerptView(h, excerpt),
                  h.small
                    .class("truncate")
                    .children(name, detail && " · " + detail),
                ),
              h.span.class("badge", run.status).children(statusLabel(run)),
              selected &&
                h.span
                  .key(m.query)
                  .onMount(reveal({}))
                  .children(Icon(h, "ArrowUpRight", 14)),
            );
        }),
      ),
    pickerFooter(h),
  );
}
