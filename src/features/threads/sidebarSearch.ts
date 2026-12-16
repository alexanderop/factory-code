import { formatKey } from "../shortcuts/shortcuts.ts";
import { matchDrafts, selectMatch, type ThreadMatch } from "./search.ts";
import type { visibleDrafts } from "../drafts/sessions.ts";
import { excerptView } from "./excerptView.ts";
import { workspaces } from "../../../shared/contracts.ts";
import { Msg, set, type Model } from "../../app/model.ts";
import { movePicker, reveal } from "../../app/picker.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon } from "../../components/controls.ts";
import { ProjectMark } from "../../components/ThreadItem.ts";

const search = (query: string, index = 0) =>
  Msg.SearchSidebar({ query, index });

export function sidebarSearch(
  h: H,
  m: Model,
  threads: readonly ThreadMatch[],
  drafts: ReturnType<typeof visibleDrafts>,
) {
  const projects = new Map(workspaces(m.data).map((p) => [p.id, p]));
  const query = m.sidebarQuery;
  const searching = !!query.trim();
  const saved = searching ? matchDrafts(drafts, query) : [];

  const matches = [
    ...saved.map(({ draft, excerpt }) => ({
      key: draft.key,
      title: draft.title,
      project: draft.project,
      profile: draft.profile,
      image: draft.image,
      subtitle: ["Draft", draft.project, draft.group]
        .filter(Boolean)
        .join(" · "),
      select: Msg.OpenDraft({ key: draft.key }),
      excerpt,
    })),
    ...threads.map((match) => {
      const { run, excerpt } = match;
      const project = projects.get(run.project);
      const name = project?.name ?? run.project;

      return {
        key: run.id,
        title: run.title,
        project: name,
        profile: project?.profile,
        image: project?.image,
        subtitle: [run.issueLinks?.items[0]?.key, name, run.branch]
          .filter(Boolean)
          .join(" · "),
        select: selectMatch(match),
        excerpt,
      };
    }),
  ];

  const active = Math.min(m.sidebarIndex, matches.length - 1);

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
      .attr(
        "aria-description",
        drafts.length ? "Includes saved drafts" : undefined,
      )
      .attr(
        "title",
        drafts.length ? "Search threads and saved drafts" : "Search threads",
      )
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

          if (e.key === "Enter") return matches[active].select;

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
          "aria-label": saved.length
            ? "Matching threads and drafts"
            : "Matching threads",
        })
        .children(
          matches.map((match, index) => {
            const {
              key,
              title,
              project,
              profile,
              image,
              select,
              subtitle,
              excerpt,
            } = match;

            return h.button
              .key(key)
              .class("rail-result")
              .attrs({
                id: "rail-match-" + index,
                role: "option",
                "aria-selected": String(active === index),
                tabindex: "-1",
                title,
              })
              .on("mousedown", () => search(query, index), {
                preventDefault: true,
              })
              .on("click", select)
              .children(
                ProjectMark(h, project, profile, image),
                h.span
                  .class("truncate")
                  .children(
                    h.span.class("truncate").children(title),
                    excerpt && excerptView(h, excerpt),
                    h.small.class("truncate").children(subtitle),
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
          .children(
            drafts.length
              ? "No matching threads or drafts"
              : "No matching threads",
          ),
    );

  return { field, results };
}
