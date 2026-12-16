import { Schema as S } from "effect";
import { PullAction, PullFilter, PullSort } from "../../../shared/pulls.ts";
import { Msg, projectOf, selected, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, inputStyle, Icon } from "../../components/controls.ts";
import { Select } from "../../components/Select.ts";
import {
  listAction,
  initialPulls,
  type PullState,
  draftKey,
  pullNumber,
} from "./state.ts";
import { detail } from "./detail.ts";

export function canOpenPulls(m: Model) {
  const thread = selected(m);

  return (
    m.section !== "Studio" &&
    m.section !== "Global Studio" &&
    !projectOf(m).folder &&
    !thread?.missing &&
    !thread?.remote &&
    !thread?.cloud
  );
}

export function openPulls(
  state: Pick<PullState, "filter" | "sort"> = initialPulls,
  repo = "",
  query = "",
) {
  return Msg.Pulls({ action: listAction(state), repo, query });
}

export function openPull(repo: string, number: number) {
  return Msg.Pulls({ action: PullAction.cases.Load.make({ number }), repo });
}

function list(h: H, m: Model) {
  const s = m.pulls;
  const busy = s.loading;
  const query = s.query.trim().toLowerCase();

  const found = s.items.filter((p) =>
    [
      p.title,
      "#" + p.number,
      p.author,
      p.branch,
      p.target,
      p.state,
      p.draft ? "draft" : "",
    ]
      .join(" ")
      .toLowerCase()
      .includes(query),
  );

  const name = s.viewName.trim();
  const selected = m.pullStorage.views.some((v) => v.name === name);
  const number = pullNumber(s.query, s.repo);

  return h.div(
    h.div.class("line pr-filters").children(
      h.input
        .class(inputStyle)
        .attrs({
          "aria-label": "Search pull requests",
          placeholder: "Search, #number, PR URL or gh pr checkout…",
        })
        .value(s.query)
        .on("input", (e) => Msg.PullEdit({ patch: { query: e.value } }))
        .on("keydown", (e) =>
          e.key === "Enter" && number && !busy
            ? openPull(s.repo, number)
            : undefined,
        ),
      Select(h, {
        key: "filter",
        props: {
          label: "PR state",
          value: s.filter,
          disabled: busy,
          framed: true,
          options: [
            { label: "Open", value: "open" },
            { label: "Closed and merged", value: "closed" },
            { label: "All", value: "all" },
          ],
        },
        onEmit: {
          Changed: ({ value }) =>
            openPulls(
              { ...s, filter: S.decodeUnknownSync(PullFilter)(value) },
              s.repo,
              s.query,
            ),
        },
      }),
      Select(h, {
        key: "sort",
        props: {
          label: "Sort pull requests",
          value: s.sort,
          disabled: busy,
          framed: true,
          options: [
            { label: "Recently updated", value: "updated" },
            { label: "Newest first", value: "created" },
            { label: "Most discussed", value: "popularity" },
          ],
        },
        onEmit: {
          Changed: ({ value }) =>
            openPulls(
              { ...s, sort: S.decodeUnknownSync(PullSort)(value) },
              s.repo,
              s.query,
            ),
        },
      }),
      number !== undefined &&
        Button(h, {
          label: "Go to #" + number,
          onClick: openPull(s.repo, number),
          disabled: busy,
        }),
    ),
    h.div.class("line pr-views").children(
      m.pullStorage.views.map((v) =>
        h.div.class("line").children(
          Button(h, {
            label: v.name,
            variant: "plain",
            selected:
              s.query === v.query && s.filter === v.filter && s.sort === v.sort,
            disabled: busy,
            onClick: openPulls(v, s.repo, v.query),
          }),
          Button(h, {
            label: "Delete view " + v.name,
            variant: "icon",
            icon: "X",
            onClick: Msg.PullView({ name: v.name, remove: true }),
          }),
        ),
      ),
      h.input
        .class(inputStyle)
        .attrs({
          "aria-label": "View name",
          placeholder: "View name",
          maxlength: "60",
        })
        .value(s.viewName)
        .on("input", (e) => Msg.PullEdit({ patch: { viewName: e.value } })),
      Button(h, {
        label: selected ? "Update view" : "Save current view",
        variant: "plain",
        icon: "Bookmark",
        disabled: !name,
        onClick: Msg.PullView({ name, remove: false }),
      }),
    ),
    h.div.class("pr-list").children(
      found.map((p) =>
        h.button
          .key(String(p.number))
          .class("pr-row")
          .attr("aria-label", "Open #" + p.number + " " + p.title)
          .disabled(busy)
          .on("click", openPull(s.repo, p.number))
          .children(
            Icon(h, "GitPullRequest"),
            h.div
              .class("truncate")
              .children(
                h.strong(p.title),
                h.small(
                  "#" +
                    p.number +
                    " · " +
                    p.author +
                    " · " +
                    p.branch +
                    " → " +
                    p.target +
                    " · " +
                    p.updated.slice(0, 10),
                ),
              ),
            m.pullStorage.drafts[draftKey(s.repo, p.number)] &&
              h.small("Draft review"),
            h.span
              .class("pr-badge", p.state)
              .children(p.draft && p.state === "open" ? "draft" : p.state),
          ),
      ),
      !number &&
        !found.length &&
        !s.loading &&
        !s.error &&
        h.p("No matching pull requests."),
      s.more &&
        Button(h, {
          label: "Load more pull requests",
          onClick: Msg.Pulls({
            repo: s.repo,
            action: listAction(s, s.page + 1),
          }),
          disabled: busy,
        }),
    ),
  );
}

export function pullPanel(h: H, m: Model) {
  const s = m.pulls;
  const busy = s.loading;

  return h.div
    .class("scroll pulls", m.diffs.accessible && "accessible-diff")
    .children(
      h.div.class("pr-content").children(
        h.div.class("line pr-header").children(
          s.number > 0 &&
            Button(h, {
              label: "All pull requests",
              variant: "icon",
              icon: "ChevronLeft",
              onClick: openPulls(s, s.repo, s.query),
              disabled: busy,
            }),
          h.h2("Pull requests"),
          h.code.class("tw:mr-auto truncate").children(s.repo),
          Select(h, {
            key: "pr-project",
            props: {
              label: "Pull request project",
              value: s.project,
              disabled: busy,
              options: m.data.projects.map((p) => ({
                label: p.name,
                value: p.id,
              })),
            },
            onEmit: {
              Changed: ({ value }) =>
                Msg.Pulls({
                  project: value,
                  action: listAction(),
                  repo: "",
                  query: "",
                }),
            },
          }),
          Button(h, {
            label: s.changed ? "Load new commits" : "Refresh pull requests",
            icon: "RefreshCw",
            variant: s.changed ? "primary" : "icon",
            disabled: busy,
            onClick: s.number
              ? openPull(s.repo, s.number)
              : openPulls(s, "", s.query),
          }),
        ),
        s.loading && h.p.attr("role", "status").children("Contacting GitHub…"),
        s.changed &&
          h.p
            .class("error")
            .children(
              "The pull request changed. Load new commits before continuing.",
            ),
        s.error && h.p.class("error").children(s.error),
        s.notice &&
          h.p.class("pr-success").attr("role", "status").children(s.notice),
        s.item ? detail(h, m, s.item) : !s.number && list(h, m),
      ),
    );
}
