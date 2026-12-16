import { ProviderMark } from "../../components/ProviderMark.ts";
import { providerName, workspaces } from "../../../shared/contracts.ts";
import { Msg, type Model } from "../../app/model.ts";
import { CloseButton, focus, type H } from "../../app/ui.ts";
import { Select } from "../../components/Select.ts";
import {
  Button,
  Icon,
  Segmented,
  inputStyle,
} from "../../components/controls.ts";
import {
  byGroup,
  captions,
  catalog,
  editor,
  initialUsage,
  priceLabels,
  periods,
  report,
  tabs,
  units,
  type Usage,
  type Total,
} from "./state.ts";

const fmt = new Intl.NumberFormat("en-US");

const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 5,
});

const usd = (n: number) =>
  n > 0 && n < 0.00001 ? "<$0.00001" : dollars.format(n);

const cost = (t: Total) =>
  t.known ? usd(t.cost) + (t.missing ? " + ?" : "") : "Unpriced";

const pct = (n: number | null) =>
  n === null ? "—" : (100 * n).toFixed(1) + "%";

const date = (time: number) =>
  new Date(time).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

const change = (u: Usage, patch: Partial<Usage>) =>
  Msg.Usage({ usage: { ...u, ...patch } });

type Data = ReturnType<typeof catalog>;

type Report = ReturnType<typeof report>;

export function usageButton(
  h: H,
  thread: string,
  request: number,
  turn: number,
  t: Total | undefined,
) {
  return (
    t &&
    Button(h, {
      label: fmt.format(t.total) + " tokens" + (t.known ? " · " + cost(t) : ""),
      accessibleLabel: "Usage for turn " + turn,
      icon: "ChartColumn",
      variant: "plain",
      className: "turn-usage",
      onClick: change(initialUsage, { thread, request }),
    })
  );
}

function select(
  h: H,
  label: string,
  all: string,
  value: string,
  values: Map<string, string>,
  onSelect: (value: string) => Msg,
) {
  return Select(h, {
    key: label,
    props: {
      label,
      value,
      options: [
        { value: "", label: all },
        ...Array.from(values, ([value, label]) => ({ value, label })),
      ],
    },
    onEmit: { Changed: ({ value }) => onSelect(value) },
  });
}

function prices(h: H, m: Model, data: Data) {
  const u = m.usage;
  const labels = priceLabels(data.models, m.prices);
  const rules = new Map(m.prices.map((rule) => [rule.key, rule]));

  const choices = new Map(
    [...labels].filter(([key]) => key !== u.edit && !rules.get(key)?.target),
  );

  return h.div.children(
    h.h2("Model prices"),
    h.p(
      "Prices in USD per million tokens apply to all environments on this device. A custom price overrides the reported cost. Mapping combines model totals and uses the target’s price.",
    ),
    h.details.children(
      h.summary("Import price catalog"),
      h.p(
        "Paste a JSON array. Rates replace matching model rules. Premium is a percentage.",
      ),
      h.textarea
        .class(inputStyle)
        .attrs({
          "aria-label": "Price catalog JSON",
          placeholder:
            '[{"provider":"codex","model":"my-model","input":1,"read":0.1,"write":0,"output":4,"premium":0}]',
        })
        .value(u.catalog)
        .on("input", (e) => change(u, { catalog: e.value })),
      Button(h, {
        label: "Import prices",
        onClick: Msg.ImportPrices(),
        disabled: !u.catalog.trim(),
      }),
    ),
    !labels.size && h.p("Models appear here after an agent reports usage."),
    [...labels].map(([key, title]) => {
      const rule = rules.get(key);

      return h.div
        .key(key)
        .class("usage-price")
        .children(
          h.div.class("usage-line").children(
            h.strong(title),
            h.small(
              rule?.target
                ? "→ " + (labels.get(rule.target) ?? rule.target)
                : rule?.rates
                  ? units.map((k) => usd(rule.rates![k])).join(" / ")
                  : "Provider estimate if available",
            ),
            Button(h, {
              label: rule ? "Edit" : "Set price",
              accessibleLabel: (rule ? "Edit " : "Set price for ") + title,
              onClick: change(u, editor(key, m.prices)),
            }),
          ),
          key === u.edit &&
            h.div.class("usage-form").children(
              select(
                h,
                "Map to",
                "Set individual prices",
                u.target,
                choices,
                (target) => change(u, { target }),
              ),
              !u.target &&
                h.div.class("usage-units").children(
                  h.label.children(
                    "Premium %",
                    h.input
                      .class(inputStyle)
                      .attr("aria-label", "Premium percent")
                      .value(u.premium)
                      .on("input", (e) => change(u, { premium: e.value })),
                  ),
                  units.map((k) =>
                    h.label.children(
                      captions[k],
                      h.input
                        .class(inputStyle)
                        .attr("aria-label", captions[k])
                        .attr("inputmode", "decimal")
                        .value(u[k])
                        .on("input", (e) => change(u, { [k]: e.value })),
                    ),
                  ),
                ),
              h.div.class("usage-line").children(
                Button(h, {
                  label: u.target ? "Save mapping" : "Save prices",
                  variant: "primary",
                  onClick: Msg.Price({ remove: false }),
                }),
                Button(h, {
                  label: "Cancel",
                  onClick: change(u, { edit: "" }),
                }),
                !!rule &&
                  Button(h, {
                    label: "Remove rule",
                    variant: "plain",
                    onClick: Msg.Price({ remove: true }),
                  }),
              ),
            ),
        );
    }),
  );
}

function limits(h: H, data: Data, result: Report, now: number) {
  return h.div.children(
    h.h2("Subscription limits"),
    h.p(
      "Latest limit events from Factory Code runs in the selected environment. These snapshots can be out of date.",
    ),
    !result.snapshots.length &&
      h.p(
        "No subscription limit reported. Token counts alone can’t determine the remaining allowance.",
      ),
    result.snapshots.map(({ time, env, provider, limit }) => {
      const expired = !!limit.reset && limit.reset <= now;

      return h.div.class("usage-price").children(
        h.div.class("usage-line").children(
          h.strong(providerName(provider) + " · " + data.environments.get(env)),
          h.span(limit.window.replaceAll("_", " ")),
          h.strong(
            expired
              ? "Reset time passed"
              : {
                  allowed: "Allowed",
                  allowed_warning: "Near limit",
                  rejected: "Limited",
                }[limit.status],
          ),
        ),
        limit.fraction !== undefined &&
          h.div
            .class("usage-line")
            .children(
              h.span(pct(limit.fraction) + " used"),
              h.div
                .class("usage-meter")
                .children(h.div.style({ width: 100 * limit.fraction + "%" })),
            ),
        h.small(
          "Reported " +
            date(time) +
            (limit.reset ? " · Reset " + date(limit.reset) : ""),
        ),
      );
    }),
  );
}

const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const measure = (money: boolean, t: Total) => (money ? t.cost : t.total);

const figure = (money: boolean, t: Total) =>
  money ? cost(t) : fmt.format(t.total);

const share = (value: number, total: number) => (total ? value / total : null);
const interval = (u: Usage) => (u.days === 1 ? "Hour" : "Day");

function chart(h: H, result: Report, u: Usage, keys: string[]) {
  const money = u.tab === "Cost";
  const count = result.buckets.length;

  const peak = Math.max(
    ...result.buckets.flatMap((bucket) =>
      Array.from(bucket.providers.values(), (row) => measure(money, row)),
    ),
    0,
  );

  const title =
    (u.days === 1 ? "Hourly " : "Daily ") +
    (money ? "cost" : "processed tokens");

  const x = (index: number) => (index / (count - 1)) * 100;

  const tick = (time: number) =>
    new Date(time).toLocaleString(
      undefined,
      u.days === 1 ? { hour: "numeric" } : { month: "short", day: "numeric" },
    );

  const ticks = Array.from({ length: 5 }, (_, i) =>
    Math.round((i * (count - 1)) / 4),
  );

  return h.section
    .class("usage-trend")
    .attr("aria-label", title)
    .children(
      h.h2(title),
      !peak
        ? h.div
            .class("usage-no-chart")
            .children(
              !money
                ? "No tokens in this period"
                : result.totals.known
                  ? "No cost in this period"
                  : "Set model prices to see estimated cost.",
            )
        : h.div.class("usage-plot").children(
            [1, 0.75, 0.5, 0.25, 0].map((ratio) =>
              h.div
                .class("usage-gridline")
                .style({ top: (1 - ratio) * 100 + "%" })
                .children(
                  h.span(
                    money
                      ? usd(peak * ratio)
                      : compact.format(Math.round(peak * ratio)),
                  ),
                ),
            ),
            h.svg
              .attrs({
                viewBox: "0 0 100 100",
                preserveAspectRatio: "none",
                "aria-hidden": "true",
              })
              .children(
                keys.map((key, index) => {
                  const points = result.buckets
                    .map((bucket, i) => {
                      const row = bucket.providers.get(key);
                      const value = row ? measure(money, row) : 0;

                      return x(i) + "," + (100 - (100 * value) / peak);
                    })
                    .join(" ");

                  return h.g.class("series-" + index).children(
                    h.polygon.attrs({
                      points: "0,100 " + points + " 100,100",
                      fill: "currentColor",
                      opacity: "0.13",
                    }),
                    h.polyline.attrs({
                      points,
                      fill: "none",
                      stroke: "currentColor",
                      "vector-effect": "non-scaling-stroke",
                      "stroke-width": "2",
                      "stroke-linejoin": "round",
                    }),
                  );
                }),
              ),
            ticks.map((index) =>
              h.span
                .class("usage-date")
                .style({ left: x(index) + "%" })
                .children(tick(result.buckets[index].time)),
            ),
            h.div
              .class("usage-hover")
              .children(
                result.buckets.map(({ time, totals, providers }, i) =>
                  h.div
                    .class("usage-hit", i >= count / 2 && "align-end")
                    .children(
                      h.div
                        .class("usage-tooltip")
                        .children(
                          h.small(date(time)),
                          providers.size
                            ? Array.from(providers, ([provider, row]) =>
                                h.div
                                  .class("apart")
                                  .children(
                                    h.span(providerName(provider)),
                                    h.strong(figure(money, row)),
                                  ),
                              )
                            : "No usage",
                          providers.size > 1 &&
                            h.div
                              .class("apart")
                              .children(
                                "Total",
                                h.strong(figure(money, totals)),
                              ),
                        ),
                    ),
                ),
              ),
          ),
    );
}

function overview(h: H, result: Report, u: Usage) {
  const money = u.tab === "Cost";
  const totals = result.totals;
  const providers = byGroup(result.rows, "provider");

  if (money) providers.sort((a, b) => b.cost - a.cost);
  const sessions = new Set(result.rows.map((row) => row.thread)).size;
  const count = measure(money, totals);

  const metric = (label: string, value: string) =>
    h.div.children(h.small(label), h.strong(value));

  return h.div.class("usage-overview").children(
    h.section.class("usage-top", !!u.thread && "turn-overview").children(
      h.div.class("usage-lead").children(
        h.div.children(
          h.strong.class("usage-figure").children(figure(money, totals)),
          h.small(
            (money ? "Estimated cost" : "Processed tokens") +
              " · " +
              sessions +
              (sessions === 1 ? " thread" : " threads"),
          ),
        ),
        providers.map(({ key, ...row }, i) => {
          const fraction = share(measure(money, row), count);

          return h.div
            .class("usage-provider", "series-" + i)
            .children(
              h.div
                .class("line")
                .children(
                  h.i(),
                  (key === "codex" || key === "claude-code") &&
                    ProviderMark(h, key, 16),
                  h.span.class("truncate").children(providerName(key)),
                  h.small(pct(fraction)),
                  h.strong.class("right").children(figure(money, row)),
                ),
              h.div
                .class("usage-meter")
                .children(h.div.style({ width: 100 * (fraction ?? 0) + "%" })),
            );
        }),
      ),
      !u.thread &&
        chart(
          h,
          result,
          u,
          providers.map((row) => row.key),
        ),
    ),
    h.section.children(
      h.h2("Totals"),
      h.div
        .class("usage-metrics")
        .children(
          metric(
            money ? "Processed tokens" : "Estimated cost",
            figure(!money, totals),
          ),
          ...units.map((k) => metric(captions[k], fmt.format(totals[k]))),
          metric("Cache hit", pct(totals.hit)),
        ),
      h.div
        .class("token-share")
        .attr("aria-hidden", "true")
        .children(
          units.map((k, i) =>
            h.span.class("series-" + i).style({
              width: 100 * (share(totals[k], totals.total) ?? 0) + "%",
            }),
          ),
        ),
      h.small
        .class("usage-footnote")
        .children(
          totals.reasoning > 0 &&
            fmt.format(totals.reasoning) +
              " reasoning tokens included in output. ",
          "API estimates can differ from your bill. " +
            totals.custom +
            " custom priced · " +
            (totals.known - totals.custom) +
            " provider priced · " +
            totals.missing +
            " unpriced.",
        ),
    ),
  );
}

function breakdown(
  h: H,
  m: Model,
  data: Data,
  result: Report,
  projects: Map<string, string>,
) {
  const u = m.usage;
  const money = u.tab === "Cost";
  const titles = new Map(result.rows.map((row) => [row.thread, row.title]));
  const names = priceLabels(data.models, m.prices);
  const time = !u.thread && u.breakdown === "Time";

  const section = (
    column: "key" | "thread" | "project" | "time",
    heading: string,
    labels: Map<string, string>,
  ) => {
    const rows =
      column === "time"
        ? result.buckets
            .filter((b) => b.totals.known + b.totals.missing > 0)
            .map((b) => ({ key: String(b.time), ...b.totals }))
            .reverse()
        : byGroup(result.rows, column);

    if (money && column !== "time") rows.sort((a, b) => b.cost - a.cost);
    const action = column === "key" || column === "thread";

    return h.section.class("usage-group").children(
      h.div.class("apart").children(
        h.h2(heading),
        !u.thread &&
          (column === "key" || column === "time") &&
          Segmented(
            h,
            "Usage breakdown",
            u.breakdown,
            ["Model", "Time"] as const,
            (breakdown) => change(u, { breakdown }),
            (value) => (value === "Time" ? interval(u) : value),
          ),
      ),
      h.table.attr("aria-label", heading).children(
        h.thead(
          h.tr(
            h.th(
              {
                time: interval(u),
                key: "Model",
                thread: "Thread",
                project: "Project",
              }[column],
            ),
            h.th("Cost"),
            h.th("Tokens"),
            h.th.class("wide-stat").children("Share"),
            h.th.class("wide-stat").children("Cache hit"),
            action &&
              h.th
                .class("action-col")
                .children(h.span.class("tw:sr-only").children("Actions")),
          ),
        ),
        h.tbody.children(
          rows.map((row) => {
            const name =
              column === "time"
                ? date(Number(row.key))
                : (labels.get(row.key) ?? row.key);

            return h.tr.key(row.key).children(
              h.th.attr("scope", "row").children(name),
              h.td(cost(row)),
              h.td(fmt.format(row.total)),
              h.td
                .class("wide-stat")
                .children(
                  pct(
                    share(measure(money, row), measure(money, result.totals)),
                  ),
                ),
              h.td.class("wide-stat").children(pct(row.hit)),
              action &&
                h.td.class("action-col").children(
                  column === "key"
                    ? Button(h, {
                        label: row.missing ? "Set price" : "Prices",
                        accessibleLabel: "Prices for " + name,
                        variant: "plain",
                        onClick: change(u, {
                          tab: "Model prices",
                          ...editor(row.key, m.prices),
                        }),
                      })
                    : Button(h, {
                        label: "Details",
                        accessibleLabel: "Details for " + name,
                        variant: "plain",
                        onClick: change(u, {
                          thread: row.key,
                          request: -1,
                        }),
                      }),
                ),
            );
          }),
        ),
      ),
    );
  };

  if (!result.rows.length)
    return h.div.class("usage-empty").children(
      Icon(h, "ChartColumn", 25),
      h.h2("No usage reported for this selection"),
      h.p(
        "Usage appears when an agent reports token counts for a saved thread.",
      ),
      !!(u.model || u.project || u.provider || u.environment) &&
        Button(h, {
          label: "Clear filters",
          onClick: change(u, {
            model: "",
            project: "",
            provider: "",
            environment: "",
          }),
        }),
    );

  return h.div.class("usage-report").children(
    overview(h, result, u),
    section(time ? "time" : "key", "Breakdown", names),
    u.thread
      ? h.section.class("usage-group").children(
          h.h2("Agent calls"),
          result.rows.map((row) =>
            h.div
              .class("usage-price")
              .children(
                h.div
                  .class("usage-line")
                  .children(
                    h.strong(data.models.get(row.original) ?? row.original),
                    h.small(row.worker + " · " + date(row.time)),
                    h.span(
                      fmt.format(
                        units.reduce((sum, k) => sum + row.tokens[k], 0),
                      ) + " tokens",
                    ),
                    h.span(row.cost === undefined ? "Unpriced" : usd(row.cost)),
                  ),
              ),
          ),
        )
      : [
          section("project", "Projects", projects),
          section("thread", "Threads", titles),
        ],
  );
}

export function usagePanel(h: H, m: Model) {
  const u = m.usage;
  const data = catalog(m.data.runs);
  const result = report(data, m.prices, u, Date.now());
  const projects = new Map(workspaces(m.data).map((p) => [p.id, p.name]));
  const thread = m.data.runs.find((r) => r.id === u.thread);
  const metrics = u.tab === "Cost" || u.tab === "Tokens";
  const filters = u.tab !== "Model prices" && (!u.thread || !metrics);

  return h.div.class("usage").children(
    h.header
      .class("usage-header")
      .attrs({ tabindex: "-1" })
      .onMount(focus({}))
      .children(
        h.div
          .class("usage-crumbs")
          .children(
            h.h3("Usage"),
            filters && [
              Icon(h, "ChevronRight", 13),
              select(
                h,
                "Usage environment",
                "All environments",
                u.environment,
                data.environments,
                (environment) => change(u, { environment }),
              ),
              Icon(h, "ChevronRight", 13),
              select(
                h,
                "Usage provider",
                "All providers",
                u.provider,
                data.providers,
                (provider) => change(u, { provider, model: "" }),
              ),
            ],
          ),
        h.div.class("usage-modes").children(
          metrics &&
            !u.thread &&
            Segmented(
              h,
              "Usage period",
              u.days,
              periods,
              (days) => change(u, { days }),
              (days) => (days === 1 ? "24h" : days + "d"),
            ),
          Segmented(h, "Usage view", u.tab, tabs, (tab) => change(u, { tab })),
        ),
        CloseButton(h),
      ),
    h.div
      .key(u.tab + "/" + u.thread)
      .class("scroll dialog-body")
      .children(
        h.div.class("route-page").children(
          m.error &&
            h.div.class("error").attr("role", "alert").children(m.error),
          metrics &&
            (u.thread
              ? h.div.class("usage-line").children(
                  h.strong(
                    (thread?.title ?? "Thread") +
                      " · " +
                      (u.request < 0
                        ? "All turns"
                        : "Turn " +
                          thread?.entries
                            .slice(0, u.request + 1)
                            .filter((e) => e.kind === "request").length),
                  ),
                  Button(h, {
                    label: "All threads",
                    variant: "plain",
                    icon: "ChevronLeft",
                    onClick: change(u, { thread: "", request: -1 }),
                  }),
                )
              : h.div.class("usage-filters").children(
                  select(
                    h,
                    "Usage project",
                    "All projects",
                    u.project,
                    projects,
                    (project) => change(u, { project }),
                  ),
                  select(
                    h,
                    "Usage model",
                    "All models",
                    u.model,
                    data.models,
                    (model) => change(u, { model }),
                  ),
                  h.small(
                    date(result.buckets[0].time) + " – " + date(Date.now()),
                  ),
                )),
          u.tab === "Model prices" && prices(h, m, data),
          u.tab === "Limits" && limits(h, data, result, Date.now()),
          metrics && breakdown(h, m, data, result, projects),
        ),
      ),
  );
}
