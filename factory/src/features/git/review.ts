import { Msg, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button } from "../../components/controls.ts";
import { patchSearch } from "./search.ts";

type File = {
  file: string;
  body: readonly string[];
  viewed?: boolean;
};

// Only the currently reviewed revision owns overrides. Never write temporary
// folds back to the user's "Collapse files by default" preference.
export function patchReview(
  h: H,
  m: Model,
  files: readonly File[],
  scope: string,
  defaultCollapsed = m.diffs.collapsed,
) {
  const search = patchSearch(h, m, files);
  const folds = m.diffFolds?.scope === scope ? m.diffFolds.files : {};

  const keys = files.map(({ file, viewed }) =>
    JSON.stringify([file, !!viewed]),
  );

  const hidden = !!m.diffHideMatch && m.diffFolds?.scope === scope;

  const collapsed = files.map((file, i) =>
    i === search.activeFile && !hidden
      ? false
      : (folds[keys[i]] ?? (!!file.viewed || defaultCollapsed)),
  );

  const allClosed = collapsed.every(Boolean);

  function toggle(indices: readonly number[], close: boolean) {
    const next = { ...folds };

    for (const i of indices) next[keys[i]] = close;

    return Msg.FoldDiff({
      folds: { scope, files: next },
      hideMatch: indices.includes(search.activeFile) ? close : hidden,
    });
  }

  return {
    panel: search.panel,
    toolbar: [
      Button(h, {
        label: "Find in diff",
        icon: "Search",
        variant: "icon",
        onClick: Msg.FindDiff({ open: true }),
      }).key("find"),
      files.length > 1 &&
        Button(h, {
          label: allClosed ? "Expand all files" : "Collapse all files",
          variant: "icon",
          icon: allClosed ? "ChevronsUpDown" : "ChevronsDownUp",
          onClick: toggle(
            files.map((_, i) => i),
            !allClosed,
          ),
        }).key("fold"),
      !m.diffs.split &&
        Button(h, {
          label: "Wrap diff lines",
          variant: "icon",
          icon: "WrapText",
          selected: !!m.diffs.wrap,
          onClick: Msg.SetDiffs({
            options: { ...m.diffs, wrap: !m.diffs.wrap },
          }),
        }).key("wrap"),
      Button(h, {
        label: m.diffs.split ? "Unified diff" : "Split diff",
        variant: "plain",
        onClick: Msg.SetDiffs({
          options: { ...m.diffs, split: !m.diffs.split },
        }),
      }).key("layout"),
    ],
    props: (i: number) => ({
      ...search.props(i),
      split: m.diffs.split,
      wrap: !!m.diffs.wrap,
      collapsed: collapsed[i],
      copied: m.copiedText === "diff-path/" + files[i].file,
    }),
    events: (i: number) => ({
      Toggle: ({ open }: { open: boolean }) => toggle([i], !open),
      Copy: () =>
        Msg.CopyText({
          key: "diff-path/" + files[i].file,
          text: files[i].file,
        }),
    }),
  };
}
