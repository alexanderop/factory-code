import { formatKey } from "../shortcuts/shortcuts.ts";
import { selectMatch, type ThreadMatch } from "./search.ts";
import { excerptView } from "./excerptView.ts";
import { workspaces } from "../../../shared/contracts.ts";
import { Msg, set, type Model } from "../../app/model.ts";
import { movePicker, reveal } from "../../app/picker.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";
import { ProjectMark } from "../../components/ThreadItem.ts";

const search = (query: string, index = 0) =>
  Msg.SearchSidebar({ query, index });

export function sidebarSearch(h: H, m: Model, matches: readonly ThreadMatch[]) {
  const active = Math.min(m.sidebarIndex, matches.length - 1);
  const projects = new Map(workspaces(m.data).map((p) => [p.id, p]));
  const query = m.sidebarQuery;
  const searching = !!query.trim();

  const field = h.div.class("rail-search").children(
    Button(h, {
      label: "Search",
      shortcut: formatKey(m.mac, m.keys.search),
      onClick: set("modal", "Search"),
      icon: "Search",
      variant: "icon",
    }),
    h.input
      .attrs({
        type: "search",
        role: "combobox",
        "aria-label": "Search threads",
        "aria-autocomplete": "list",
        "aria-expanded": String(searching),
        autocomplete: "off",
        spellcheck: "false",
        placeholder: "Search",
      })
      .attr("aria-controls", searching ? "rail-results" : undefined)
      .attr(
        "aria-activedescendant",
        active >= 0 ? "rail-match-" + active : undefined,
      )
      .value(query)
      .on("input", (e) => search(e.value))
      .on(
        "keydown",
        (e) => {
          if (e.composing || e.ctrl || e.meta || e.alt || e.shift) return;

          if (e.key === "Escape" && query) return search("");

          if (active < 0) return;

          if (e.key === "Enter") return selectMatch(matches[active]);

          if (e.key === "ArrowUp" || e.key === "ArrowDown")
            return search(
              query,
              movePicker(active, matches.length, e.key === "ArrowUp"),
            );

          return;
        },
        { preventDefault: true },
      ),
    !!query &&
      Button(h, {
        label: "Clear thread search",
        onClick: search(""),
        icon: "X",
        variant: "icon",
      }),
  );

  const results =
    searching &&
    h.div.class("groups scroll").children(
      h.div
        .attrs({
          id: "rail-results",
          role: "listbox",
          "aria-label": "Matching threads",
        })
        .children(
          matches.map((match, index) => {
            const { run, excerpt } = match;
            const project = projects.get(run.project)?.name ?? run.project;

            return h.button
              .key(run.id)
              .class("rail-result")
              .attrs({
                id: "rail-match-" + index,
                role: "option",
                "aria-selected": String(active === index),
                tabindex: "-1",
                title: run.title,
              })
              .on("mousedown", () => search(query, index), {
                preventDefault: true,
              })
              .on("click", selectMatch(match))
              .children(
                ProjectMark(h, project, projects.get(run.project)?.profile),
                h.span
                  .class("truncate")
                  .children(
                    h.span.class("truncate").children(run.title),
                    excerpt && excerptView(h, excerpt),
                    h.small
                      .class("truncate")
                      .children(
                        run.issueLinks?.items[0] &&
                          run.issueLinks.items[0].key + " · ",
                        project,
                        run.branch && " · " + run.branch,
                      ),
                  ),
                active === index &&
                  h.span
                    .key(query)
                    .onMount(reveal({}))
                    .children(Icon(h, "ArrowUpRight", 13)),
              );
          }),
        ),
      !matches.length &&
        h.div
          .class("empty-rail")
          .attr("role", "status")
          .children("No matching threads"),
    );

  return { field, results };
}
