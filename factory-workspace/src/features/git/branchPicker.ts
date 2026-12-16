import type { GitReview } from "../../../shared/git.ts";
import { matchRank } from "../../../shared/projectPicker.ts";
import { Msg, set, type Model } from "../../app/model.ts";
import { movePicker, reveal } from "../../app/picker.ts";
import { focus, type H } from "../../app/ui.ts";
import { Button, Icon, inputStyle } from "../../components/controls.ts";

export function branchPicker(
  h: H,
  m: Model,
  git: GitReview,
  locked: boolean,
  change: (name: string, target: string | null) => Msg,
) {
  const name = m.query.trim().replace(/[ \t\n\r\f\v]+/g, "-");
  const branches = git.branches ?? [];

  const matches = !name
    ? branches
    : branches
        .map((branch) => ({
          branch,
          rank: branch.name === name ? -1 : matchRank(branch.name, name),
        }))
        .filter((match) => Number.isFinite(match.rank))
        .sort((a, b) => a.rank - b.rank)
        .map(({ branch }) => branch);

  const available = locked
    ? []
    : matches.filter((b) => !b.occupied && b.name !== git.branch);

  // Never auto-select a different branch when the best match is in use.
  const initial =
    name && available.length && matches[0] === available[0] ? 0 : -1;

  const index = m.pickerIndex < 0 ? initial : m.pickerIndex;
  const selected = available[index];

  return [
    h.input
      .class(inputStyle)
      .attrs({
        "aria-label": "Search or create a branch",
        "aria-controls": "branch-results",
        "aria-autocomplete": "list",
        placeholder: "Search or create a branch",
        autocomplete: "off",
        spellcheck: "false",
      })
      .attr("aria-activedescendant", selected ? "branch-" + index : undefined)
      .onMount(focus({}))
      .value(m.query)
      .on("input", (e) => set("query", e.value))
      .on(
        "keydown",
        (e) => {
          if (e.composing || e.ctrl || e.meta || e.alt || e.shift) return;

          if (e.key === "Escape" && m.query) return set("query", "");

          if (!available.length) return;

          if (e.key === "ArrowUp" || e.key === "ArrowDown")
            return Msg.FocusPicker({
              index: movePicker(index, available.length, e.key === "ArrowUp"),
            });

          if (e.key === "Enter" && selected)
            return change(selected.name, selected.sha);
        },
        { preventDefault: true },
      ),
    name &&
      matches[0]?.name !== name &&
      Button(h, {
        label: "Create and switch to " + name,
        icon: "Plus",
        className: "tw:wrap-anywhere",
        disabled: locked,
        onClick: change(name, null),
      }).key("create/" + name),
    h.div
      .key(name)
      .class("quick-files scroll")
      .attrs({
        id: "branch-results",
        role: "group",
        "aria-label": "Local branches",
      })
      .children(
        !matches.length &&
          h.p.attr("role", "status").children("No matching local branches."),
        matches.map((branch) => {
          const current = branch.name === git.branch;
          const active = branch === selected;

          const row = h.button
            .key(branch.name)
            .class("rail-row", active && "branch-highlight")
            .attr("id", active ? "branch-" + index : undefined)
            .attr("title", branch.name)
            .attr("aria-current", active ? "true" : undefined)
            .disabled(locked || branch.occupied || current)
            .on("click", change(branch.name, branch.sha))
            .children(
              Icon(h, current ? "Check" : "GitBranch"),
              h.span.class("truncate").children(branch.name),
              h.small(
                current
                  ? "Current"
                  : branch.occupied
                    ? "In use"
                    : branch.sha.slice(0, 7),
              ),
            );

          return active ? row.onMount(reveal({})) : row;
        }),
      ),
    !!available.length &&
      h.small
        .class("muted")
        .children(
          "↑ ↓ Navigate · Enter Switch · Esc " +
            (m.query ? "Clear search" : "Close"),
        ),
  ];
}
