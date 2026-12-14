import { providerName, workspaces } from "../../../shared/contracts.ts";
import { Msg, type Model } from "../../app/model.ts";
import { focus, type H } from "../../app/ui.ts";
import { Button, inputStyle } from "../../components/controls.ts";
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
  return h.select
    .class(inputStyle)
    .attr("aria-label", label)
    .value(value)
    .on("change", (e) => onSelect(e.value))
    .children(
      h.option.attr("value", "").selected(!value).children(all),
      [...values].map(([key, title]) =>
        h.option
          .key(key)
          .attr("value", key)
          .selected(value === key)
          .children(title),
      ),
    );
}

function prices(h: H, m: Model, data: Data) {
  const u = m.usage;
  const labels = priceLabels(data.models, m.prices);
  const rules = new Map(m.prices.map((rule) => [rule.key, rule]));

  const choices = new Map(
    [...labels].filter(([key]) => key !== u.edit && !rules.get(key)?.target),
  );

  return h.div.children(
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

function chart(h: H, result: Report, u: Usage) {
  const money = u.tab === "Cost";
  const scale = (t: Total) => (money ? t.cost : t.total);
  const peak = Math.max(...result.buckets.map((b) => scale(b.totals)));

  if (!peak) return false;

  return h.div.class("usage-chart").children(
    h.div
      .class("usage-line")
      .children(
        h.small(date(result.buckets[0].time)),
        h.small(
          "Peak " +
            (money ? usd(peak) : fmt.format(peak)) +
            (u.days === 1 ? " per hour" : " per day"),
        ),
        h.small("Now"),
      ),
    h.div.class("usage-bars").children(
      result.buckets.map(({ time, totals }) => {
        const text =
          date(time) +
          " · " +
          (money
            ? totals.known + totals.missing
              ? cost(totals)
              : "No usage"
            : fmt.format(totals.total) + " tokens");

        return h.div
          .attr("title", text)
          .attr("role", "img")
          .attr("aria-label", text)
          .children(
            h.div
              .style({ height: (scale(totals) / peak) * 100 + "%" })
              .class(money && "money")
              .children(
                !money &&
                  units.map((k) =>
                    h.span.class("usage-" + k).style({
                      height:
                        (totals.total ? (totals[k] / totals.total) * 100 : 0) +
                        "%",
                    }),
                  ),
              ),
          );
      }),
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
  const u = m.usage,
    t = result.totals;

  const money = u.tab === "Cost";
  const titles = new Map(result.rows.map((row) => [row.thread, row.title]));

  const stat = (label: string, value: string) =>
    h.div.children(h.small(label), h.strong(value));

  const section = (
    title: string,
    column: "key" | "thread" | "project",
    names: Map<string, string>,
  ) => {
    const groups = byGroup(result.rows, column);

    if (money) groups.sort((a, b) => b.cost - a.cost);

    return h.div.class("usage-group").children(
      h.h4(title),
      groups.map((row) => {
        const name = names.get(row.key) ?? row.key;

        return h.div
          .key(row.key)
          .class("usage-row")
          .children(
            h.div.children(
              h.strong(name),
              h.small("Cache hit " + pct(row.hit)),
            ),
            h.span(fmt.format(row.total) + " tokens"),
            h.span(cost(row)),
            column === "key" &&
              Button(h, {
                label: row.missing ? "Set price" : "Prices",
                accessibleLabel: "Prices for " + name,
                variant: "plain",
                onClick: change(u, {
                  tab: "Model prices",
                  ...editor(row.key, m.prices),
                }),
              }),
            column === "thread" &&
              Button(h, {
                label: "Details",
                accessibleLabel: "Details for " + name,
                variant: "plain",
                onClick: change(u, { thread: row.key, request: -1 }),
              }),
          );
      }),
    );
  };

  if (!result.rows.length)
    return h.p(
      "No usage reported for this selection. Only saved Factory Code runs with provider token counts are included.",
    );

  return h.div.children(
    h.div
      .class("usage-summary")
      .children(
        money
          ? stat("Estimated cost", cost(t))
          : stat("Total tokens", fmt.format(t.total)),
        stat("Cache hit", pct(t.hit)),
        money
          ? stat("Total tokens", fmt.format(t.total))
          : stat("Estimated cost", cost(t)),
      ),
    !u.thread && chart(h, result, u),
    h.div
      .class("usage-units")
      .children(
        units.map((k) =>
          h.div.children(
            h.small.children(h.i.class("usage-" + k), captions[k]),
            h.strong(fmt.format(t[k])),
          ),
        ),
      ),
    t.reasoning > 0 &&
      h.small(
        fmt.format(t.reasoning) +
          " reported reasoning tokens included in output",
      ),
    h.p
      .class("muted")
      .children(
        "API-equivalent estimates can differ from your bill. " +
          t.custom +
          " custom priced · " +
          (t.known - t.custom) +
          " provider priced · " +
          t.missing +
          " unpriced model records.",
      ),
    section("Models", "key", priceLabels(data.models, m.prices)),
    u.thread
      ? h.div.class("usage-group").children(
          h.h4("Agent calls"),
          result.rows.map((row) =>
            h.div
              .class("usage-row")
              .children(
                h.div.children(
                  h.strong(data.models.get(row.original) ?? row.original),
                  h.small(row.worker + " · " + date(row.time)),
                ),
                h.span(
                  fmt.format(units.reduce((sum, k) => sum + row.tokens[k], 0)) +
                    " tokens",
                ),
                h.span(row.cost === undefined ? "Unpriced" : usd(row.cost)),
              ),
          ),
        )
      : h.div.children(
          section("Projects", "project", projects),
          section("Threads", "thread", titles),
        ),
  );
}

export function usagePanel(h: H, m: Model) {
  const u = m.usage,
    now = Date.now();

  const data = catalog(m.data.runs);
  const result = report(data, m.prices, u, now);
  const projects = new Map(workspaces(m.data).map((p) => [p.id, p.name]));
  const thread = m.data.runs.find((r) => r.id === u.thread);
  const metrics = u.tab === "Cost" || u.tab === "Tokens";

  return h.div.class("usage").children(
    h.div.class("usage-line").children(
      h.div
        .class("usage-tabs")
        .attrs({ tabindex: "-1", role: "group", "aria-label": "Usage view" })
        .onMount(focus({}))
        .children(
          tabs.map((tab) =>
            Button(h, {
              label: tab,
              selected: tab === u.tab,
              onClick: change(u, { tab }),
            }),
          ),
        ),
      metrics &&
        !u.thread &&
        h.div.class("usage-tabs").children(
          periods.map((days) =>
            Button(h, {
              label: days === 1 ? "24h" : days + "d",
              selected: days === u.days,
              onClick: change(u, { days }),
            }),
          ),
        ),
    ),
    metrics &&
      u.thread &&
      h.div.class("usage-line").children(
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
          onClick: change(u, { thread: "", request: -1 }),
        }),
      ),
    u.tab !== "Model prices" &&
      (!u.thread || !metrics) &&
      h.div.class("usage-filters").children(
        select(
          h,
          "Usage environment",
          "All environments",
          u.environment,
          data.environments,
          (environment) => change(u, { environment }),
        ),
        metrics &&
          select(
            h,
            "Usage project",
            "All projects",
            u.project,
            projects,
            (project) => change(u, { project }),
          ),
        metrics &&
          select(
            h,
            "Usage model",
            "All models",
            u.model,
            data.models,
            (model) => change(u, { model }),
          ),
      ),
    u.tab === "Model prices" && prices(h, m, data),
    u.tab === "Limits" && limits(h, data, result, now),
    metrics && breakdown(h, m, data, result, projects),
  );
}
