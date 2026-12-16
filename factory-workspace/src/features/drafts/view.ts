import { Msg, type Model } from "../../app/model.ts";
import { reveal } from "../../app/picker.ts";
import type { H } from "../../app/ui.ts";
import { ProjectMark } from "../../components/ThreadItem.ts";
import { Button, Icon } from "../../components/controls.ts";
import { visibleDrafts } from "./sessions.ts";

export function draftList(
  h: H,
  m: Model,
  drafts: ReturnType<typeof visibleDrafts>,
) {
  return h.section
    .key("drafts")
    .attr("aria-label", "Drafts")
    .children(
      h.div.class("group-heading").children(
        h.h4
          .class("thread-heading")
          .children("Drafts", h.small(String(drafts.length))),
        Button(h, {
          variant: "icon",
          label: "New blank draft",
          icon: "Plus",
          disabled: m.busy,
          onClick: Msg.BlankDraft(),
        }),
      ),
      drafts.map(
        ({ key, current, title, count, project, profile, image, group }) => {
          const location = group ? project + " · " + group : project;

          const row = h.div
            .key(key)
            .attr("data-draft-menu", key)
            .class(
              "tw:mb-[3px] tw:flex tw:items-center tw:rounded-control tw:pr-[4px]",
              current ? "tw:bg-rule" : "tw:hover:bg-hover",
            )
            .children(
              h.button
                .class(
                  "tw:flex tw:min-w-0 tw:flex-1 tw:items-center tw:gap-[8px] tw:px-[10px] tw:py-[7px] tw:text-left",
                )
                .attr("aria-current", current ? "true" : undefined)
                .attr(
                  "aria-label",
                  "Unsent draft · " + location + " · " + title,
                )
                .disabled(m.busy)
                .on("click", Msg.OpenDraft({ key }))
                .children(
                  ProjectMark(h, project, profile, image),
                  h.span
                    .class("tw:grid tw:min-w-0 tw:flex-1 tw:gap-[2px]")
                    .children(
                      h.span
                        .class("tw:truncate tw:text-[12px] tw:text-quiet")
                        .children(location),
                      h.span
                        .class("tw:truncate tw:text-[14px]")
                        .children(title),
                    ),
                  !!count &&
                    h.small
                      .class("line")
                      .children(Icon(h, "Paperclip", 12), String(count)),
                ),
              discardButton(h, m, key, title),
            );

          return current ? row.onMount(reveal({})) : row;
        },
      ),
    );
}

export function discardButton(
  h: H,
  m: Model,
  key: string,
  title = "",
  menu = false,
) {
  const label = title ? "Discard draft · " + title : "Discard draft";
  const tokens = m.uploads.filter((u) => u.owner === key).map((u) => u.token);

  return h.button
    .class(menu ? "plain" : "icon-only")
    .attrs({
      "aria-label": label,
      title: tokens.length ? "Discard draft and cancel uploads" : label,
    })
    .attr("data-cancel-upload", tokens.length ? tokens.join(" ") : undefined)
    .disabled(m.busy)
    .on("click", Msg.DiscardDraft({ key }))
    .children(Icon(h, title ? "X" : "Trash2"), menu && label);
}

export function draftMenu(h: H, m: Model) {
  const key = m.draftMenu;
  const draft = visibleDrafts(m).find((d) => d.key === key);

  if (!draft) return h.p("This draft is no longer available.");

  return h.div(
    h.p(draft.title),
    h.div.class("line").children(
      Button(h, {
        label: "Open draft",
        icon: "SquarePen",
        onClick: Msg.OpenDraft({ key }),
      }),
      discardButton(h, m, key, "", true),
    ),
  );
}
