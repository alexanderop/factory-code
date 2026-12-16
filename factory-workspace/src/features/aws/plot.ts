import type { Html } from "@effect/ui/html";
import type { IncidentChart } from "../../../shared/aws.ts";
import { clock } from "../../../shared/incident.ts";
import { Button } from "../../components/controls.ts";
import { Event, type Panel } from "./state.ts";

type H = Html.H<Event>;

type Bin = IncidentChart["bins"][number];

function duration(n: number) {
  return n >= 1000
    ? Number((n / 1000).toFixed(2)) + " s"
    : Math.round(n) + " ms";
}

export function select(part: Partial<Panel["focus"]> = {}) {
  return Event.Focus({
    value: { minute: null, level: "", trace: "", pattern: "", ...part },
  });
}

function series(
  h: H,
  bins: readonly Bin[],
  latency: boolean,
  compare: boolean,
) {
  const values = bins.map((b) => (latency ? b.p95 : b.errors));
  const previous = bins.map((b) => (latency ? b.previousP95 : b.previous));

  const max = Math.max(
    latency ? 1 : 2,
    ...values.map((v) => v ?? 0),
    ...(compare ? previous.map((v) => v ?? 0) : []),
  );

  const ceiling = Math.ceil(max / 2) * 2;
  const dx = 100 / bins.length;
  const y = (n: number) => 100 - (100 * n) / ceiling;

  const points = (a: typeof values, prior = false) => {
    // Draw contiguous samples separately. Never interpolate through absent durations.
    const chunks: string[][] = [];
    a.forEach((v, i) => {
      if (v === null) return;

      if (!i || a[i - 1] === null) chunks.push([]);
      chunks[chunks.length - 1].push((i + 0.5) * dx + "," + y(v));
    });

    return chunks.map((chunk) => {
      const first = chunk[0].split(",")[0],
        last = chunk[chunk.length - 1].split(",")[0];

      const path = chunk.join(" ");

      return h.g.children(
        !prior &&
          h.polygon.attrs({
            points: first + ",100 " + path + " " + last + ",100",
            fill: "currentColor",
            opacity: ".13",
          }),
        h.polyline.attrs({
          points: chunk.length === 1 ? path + " " + path : path,
          fill: "none",
          stroke: prior ? "var(--dim)" : "currentColor",
          "vector-effect": "non-scaling-stroke",
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
          "stroke-width": chunk.length === 1 ? "5" : prior ? "1.5" : "2.5",
          "stroke-dasharray": prior && chunk.length > 1 ? "4 4" : "none",
        }),
      );
    });
  };

  return h.div
    .class("cw-series", latency ? "cw-latency" : "cw-errors")
    .children(
      [0, 50, 100].map((top) =>
        h.div
          .class("cw-rule")
          .style({ top: top + "%" })
          .children(
            h.small(
              latency && top !== 100
                ? duration(ceiling * (1 - top / 100))
                : String(ceiling * (1 - top / 100)),
            ),
          ),
      ),
      h.svg
        .attrs({
          viewBox: "0 -4 100 108",
          preserveAspectRatio: "none",
          "aria-hidden": "true",
        })
        .children(
          latency
            ? points(values)
            : bins.map((b, i) =>
                h.rect.attrs({
                  x: String((i + 0.15) * dx),
                  width: String(dx * 0.7),
                  y: String(y(b.errors)),
                  height: String(100 - y(b.errors)),
                  fill: "currentColor",
                  rx: ".3",
                }),
              ),
          compare && points(previous, true),
        ),
    );
}

function reading(b: Bin) {
  return [
    clock(b.time) + " UTC",
    b.p95 !== null ? duration(b.p95) + " p95" : "",
    b.errors + " errors",
    b.events + " events",
    b.incomplete ? "Partial" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function chartView(h: H, m: Panel, chart: IncidentChart) {
  const { bins, end, minutes, truncated } = chart;
  const compare = m.compare && !truncated;
  const hasLatency = bins.some((b) => b.p95 !== null);

  const peak = bins.reduce((a, b) =>
    a.errors > b.errors ||
    (a.errors === b.errors && (a.p95 ?? 0) >= (b.p95 ?? 0))
      ? a
      : b,
  );

  const selected = bins.find((b) => b.time === m.focus.minute) ?? peak;
  const at = (i: number) => ((i + 0.5) * 100) / minutes + "%";
  const prior = (end - minutes * 120) * 1000;

  return h.div.class("cw-plot").children(
    h.div
      .class("aws-line")
      .children(
        h.div
          .class("cw-key")
          .children(
            hasLatency &&
              h.span.children(h.i.class("cw-latency"), "p95 latency"),
            h.span.children(h.i.class("cw-errors"), "Error logs"),
          ),
        h.small
          .class(compare && "cw-baseline")
          .children(
            (compare ? "Prior " : "") +
              clock(compare ? prior : prior + minutes * 60000) +
              "–" +
              clock((compare ? end - minutes * 60 : end) * 1000) +
              " UTC",
          ),
      ),
    h.div.class("cw-graphs").children(
      hasLatency && series(h, bins, true, compare),
      series(h, bins, false, compare),
      h.div.class("cw-mark").style({ left: at(bins.indexOf(selected)) }),
      h.b
        .class("cw-tag")
        .style({
          left: "clamp(43px, " + at(bins.indexOf(selected)) + ", 100% - 43px)",
        })
        .children(
          clock(selected.time) +
            (selected === peak && peak.errors && !truncated ? " · Peak" : ""),
        ),
      h.div.class("cw-hits").children(
        bins.map((b, i) =>
          h.button
            .attrs({
              "aria-label": reading(b),
              "aria-pressed": String(m.focus.minute === b.time),
              title: reading(b),
            })
            .class(b.incomplete && "partial")
            .on("click", select({ minute: b.time }))
            .children(
              h.span
                .class(i >= minutes / 2 && "cw-left")
                .children(
                  reading(b),
                  compare &&
                    h.small(
                      "Previous · " +
                        b.previous +
                        " errors" +
                        (b.previousP95 !== null
                          ? " · " + duration(b.previousP95) + " p95"
                          : ""),
                    ),
                ),
            ),
        ),
      ),
    ),
    h.div
      .class("cw-axis")
      .children(
        [0, 0.25, 0.5, 0.75, 1].map((f) =>
          h.small(
            clock((end - (minutes - Math.round(minutes * f)) * 60) * 1000),
          ),
        ),
      ),
    h.div.class("aws-line cw-readout").children(
      h.div.children(
        h.strong(clock(selected.time)),
        selected.p95 !== null &&
          h.b
            .class("cw-latency")
            .children(" · " + duration(selected.p95) + " p95"),
        h.b.class("cw-errors").children(" · " + selected.errors + " errors"),
        selected.incomplete && " · Partial",
      ),
      Button(h, {
        label: "View logs",
        disabled: !m.snapshot,
        variant: "plain",
        icon: "ListOrdered",
        onClick: select({ minute: selected.time }),
      }),
    ),
    !hasLatency && h.small("No recorded durations in this window."),
    truncated &&
      h.small
        .class("cw-warning")
        .children(
          "Newest 1,000 events across both windows. Hatched minutes may be incomplete. Shorten the window to compare.",
        ),
  );
}
