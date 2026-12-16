import { BrowserAction } from "../../../shared/browser.ts";
import { browserPolicy, DailyChange, defaults } from "../../../shared/daily.ts";
import { Action } from "../../../shared/contracts.ts";
import { Msg, send, selected, type Model } from "../../app/model.ts";
import type { H } from "../../app/ui.ts";
import { Button, Icon, type IconName } from "../../components/controls.ts";
import { revealTab, selectInput } from "./navigation.ts";
import { screen } from "./screen.ts";
import type { PreviewEdit } from "./state.ts";

const a = BrowserAction.cases;
const act = (action: BrowserAction) => Msg.Preview({ action });
const edit = (patch: typeof PreviewEdit.Type) => Msg.PreviewEdit({ patch });

export function browserPanel(h: H, m: Model) {
  const p = m.preview;

  const {
    tabs,
    active: tab,
    agent,
    taken,
    enabled,
    size,
    appearance,
    logs,
    servers,
  } = p.info;

  const current = tabs.find((item) => item.id === tab);
  const locked = agent && !taken;
  const interactive = !!current && !locked && !p.creating;

  const canShare =
    !selected(m)?.remote &&
    selected(m)?.provider !== "example" &&
    !selected(m)?.design;

  const address = p.address ?? current?.url ?? "";
  const copyKey = "browser/" + tab + "/" + current?.url;
  const copied = m.copiedText === copyKey;

  const settings = browserPolicy(m.data.daily, selected(m));

  const configure = (patch: Partial<typeof settings>) =>
    send(
      Action.cases.Daily.make({
        revision: (m.data.daily ?? defaults).revision,
        change: DailyChange.cases.Browser.make({
          id: m.thread,
          policy: { ...settings, ...patch },
        }),
      }),
    );

  const url =
    settings.search !== "Address only" &&
    (/\s/.test(address.trim()) ||
      (!/[.:/]/.test(address) && address !== "localhost"))
      ? (settings.search === "Google"
          ? "https://www.google.com/search?q="
          : "https://duckduckgo.com/?q=") + encodeURIComponent(address)
      : address;

  const go = act(
    !current || p.creating
      ? a.Open.make({ url })
      : a.Navigate.make({ url, tab }),
  );

  const icon = (
    label: string,
    icon: IconName,
    onClick: Msg,
    disabled = false,
    selected?: boolean,
  ) =>
    selected === undefined
      ? Button(h, { label, icon, onClick, variant: "icon", disabled })
      : Button(h, {
          label,
          icon,
          onClick,
          variant: "icon",
          disabled,
          selected,
        });

  const toggle = (drawer: Model["preview"]["drawer"]) =>
    edit({ drawer: p.drawer === drawer ? "" : drawer, text: "" });

  const find = (backwards: boolean) =>
    act(a.Find.make({ tab, text: p.find, backwards }));

  const preset = (
    label: string,
    name: IconName,
    width: number,
    height: number,
  ) =>
    icon(
      label,
      name,
      act(a.Viewport.make({ tab, width, height })),
      !interactive || p.recording,
      size.width === width && size.height === height,
    );

  const close = icon(
    "Close browser tools",
    "X",
    edit({ drawer: "", text: "" }),
  );

  const next = ({ dark: "light", light: "system", system: "dark" } as const)[
    appearance
  ];

  return h.section
    .class("thread-browser")
    .attr("aria-label", "Thread browser")
    .children(
      h.div.class("preview-head").children(
        h.div.class("preview-bar").children(
          h.div
            .class("preview-tabs")
            .attrs({ role: "group", "aria-label": "Browser tabs" })
            .children(
              !tabs.length &&
                h.strong.class("line").children(Icon(h, "Globe"), "Browser"),
              tabs.map((item) =>
                h.div
                  .key(item.id)
                  .class(
                    "preview-tab",
                    tab === item.id && !p.creating && "active",
                  )
                  .children(
                    h.button
                      .class("plain truncate")
                      .attr("title", item.url)
                      .attr(
                        "aria-pressed",
                        String(tab === item.id && !p.creating),
                      )
                      .disabled(locked)
                      .on("click", act(a.Activate.make({ tab: item.id })))
                      .children(
                        tab === item.id && !p.creating
                          ? h.span
                              .key("active")
                              .onMount(revealTab({}))
                              .children(item.title || item.url)
                          : item.title || item.url,
                      ),
                    icon(
                      "Close " + (item.title || item.url),
                      "X",
                      act(a.Close.make({ tab: item.id })),
                      locked,
                    ),
                  ),
              ),
            ),
          m.desktop &&
            icon(
              "Float browser",
              "ArrowUpRight",
              Msg.DesktopWindow({ kind: "float" }),
            ),
          icon("Browser settings", "Settings2", toggle("preferences")),
          icon(
            "New browser tab",
            "Plus",
            edit({
              creating: true,
              address: "",
              drawer: "",
              picking: false,
              region: false,
            }),
            locked || p.recording || p.creating,
          ),
          icon("Hide browser", "X", Msg.Shortcut({ command: "browser" })),
        ),
        h.div.class("preview-bar").children(
          icon(
            "Go back",
            "ChevronLeft",
            act(a.Back.make({ tab })),
            !interactive,
          ),
          icon(
            "Go forward",
            "ChevronRight",
            act(a.Forward.make({ tab })),
            !interactive,
          ),
          icon(
            "Reload page",
            p.loading ? "LoaderCircle" : "RefreshCw",
            act(a.Reload.make({ tab })),
            !interactive || p.loading,
          ),
          h.input
            .class("preview-address")
            .key(p.creating || !current ? "new" : "current")
            .attrs({
              "aria-label": "Browser address",
              "aria-keyshortcuts": "Control+L Meta+L",
              placeholder:
                settings.search === "Address only"
                  ? "localhost:5173 or https://…"
                  : "Search or enter an address",
              spellcheck: "false",
              autocapitalize: "off",
              autocomplete: "off",
              enterkeyhint: "go",
            })
            .value(address)
            .disabled(locked)
            .onMount(selectInput({}))
            .on("input", (e) => edit({ address: e.value }))
            .on("keydown", (e) => {
              if (
                !e.composing &&
                e.key === "Enter" &&
                address.trim() &&
                !p.loading
              )
                return go;
            }),
          icon(
            "Go to address",
            "ArrowRight",
            go,
            locked || !address.trim() || p.loading,
          ),
          current &&
            !p.creating &&
            icon(
              copied ? "Page URL copied" : "Copy page URL",
              copied ? "Check" : "Copy",
              Msg.CopyText({ key: copyKey, text: current.url }),
              !current.url,
            ),
          Button(h, {
            label: "Find on page",
            shortcut: m.mac ? "⌘F" : "Ctrl+F",
            variant: "icon",
            className: "preview-find-toggle",
            icon: "Search",
            onClick: toggle("find"),
            disabled: !interactive,
            selected: p.drawer === "find",
          }),
        ),
        current &&
          !p.creating &&
          h.div.class("preview-bar preview-tools").children(
            preset("Desktop viewport", "Monitor", 1280, 800),
            preset("Tablet viewport", "Tablet", 768, 1024),
            preset("Phone viewport", "Smartphone", 390, 844),
            icon(
              "Rotate viewport",
              "RotateCw",
              act(
                a.Viewport.make({
                  tab,
                  width: size.height,
                  height: size.width,
                }),
              ),
              !interactive || p.recording,
            ),
            h.small
              .class("preview-dimensions")
              .children(size.width + " × " + size.height),
            icon(
              "Use " + next + " theme",
              (
                {
                  dark: "Moon",
                  light: "Sun",
                  system: "SlidersHorizontal",
                } as const
              )[appearance],
              act(a.Theme.make({ tab, appearance: next })),
              !interactive,
            ),
            h.span.class("tw:mr-auto"),
            settings.agent &&
              canShare &&
              icon(
                "Pick element to comment",
                "MousePointer2",
                edit({ picking: !p.picking, region: false }),
                !interactive,
                p.picking,
              ),
            canShare &&
              icon(
                "Select region",
                "Crop",
                edit({ region: !p.region, picking: false }),
                !interactive,
                p.region,
              ),
            icon(
              "Save screenshot",
              "Camera",
              act(a.Capture.make({ tab })),
              !interactive,
            ),
            icon(
              p.recording ? "Stop and save recording" : "Record browser",
              p.recording ? "Square" : "Video",
              edit({ recording: !p.recording }),
              false,
              p.recording,
            ),
            icon(
              "Accessibility tree",
              "CodeXml",
              p.drawer === "inspect"
                ? toggle("inspect")
                : act(a.Snapshot.make({ tab })),
              !interactive,
              p.drawer === "inspect",
            ),
            icon(
              "Browser console",
              "Terminal",
              toggle("console"),
              false,
              p.drawer === "console",
            ),
          ),
        p.drawer === "preferences" &&
          h.div.class("preview-preferences").children(
            h.strong("Browser settings · this repository and environment"),
            h.div.class("line").children(
              Button(h, {
                label: settings.internal
                  ? "Links open here"
                  : "Links open in system browser",
                onClick: configure({ internal: !settings.internal }),
              }),
              Button(h, {
                label: settings.agent
                  ? "Allow agent requests"
                  : "Block agent requests",
                onClick: configure({ agent: !settings.agent }),
              }),
            ),
            h.div.class("line").children(
              "Search",
              (["Address only", "DuckDuckGo", "Google"] as const).map(
                (search) =>
                  Button(h, {
                    label: search,
                    onClick: configure({ search }),
                    selected: settings.search === search,
                  }),
              ),
            ),
            h.div.class("line").children(
              "Zoom",
              [75, 100, 125, 150, 200].map((percent) =>
                Button(h, {
                  label: percent + "%",
                  disabled: !interactive,
                  onClick: act(a.Zoom.make({ tab, percent })),
                }),
              ),
            ),
            h.div.class("line").children(
              "Recording",
              ([3, 5, 10] as const).map((recordFps) =>
                Button(h, {
                  label: recordFps + " fps",
                  selected: recordFps === settings.recordFps,
                  disabled: p.recording,
                  onClick: configure({ recordFps }),
                }),
              ),
              Button(h, {
                label: "Cursor and timer",
                selected: settings.overlay,
                onClick: configure({ overlay: !settings.overlay }),
              }),
            ),
            h.small(
              "Profiles contain sign-in data. Load or import closes tabs and revokes agent access. Import reads browser-profiles/<name>.json from Factory Code home.",
            ),
            h.div.class("line").children(
              h.input
                .attrs({
                  "aria-label": "Browser profile",
                  placeholder: "Profile name",
                })
                .value(p.profile)
                .on("input", (e) => edit({ profile: e.value })),
              (["save", "load", "import"] as const).map((operation) =>
                Button(h, {
                  label: operation + " profile",
                  disabled: locked || !p.profile || p.recording,
                  onClick: act(a.Profile.make({ name: p.profile, operation })),
                }),
              ),
            ),
            p.text && h.small(p.text),
          ),
        p.error &&
          h.div
            .class("error apart")
            .children(
              p.error,
              icon("Dismiss browser error", "X", edit({ error: "" })),
            ),
        p.picking &&
          h.div
            .class("preview-bar")
            .children(
              "Click an element to add a review comment.",
              icon("Cancel picker", "X", edit({ picking: false })),
            ),
        p.drawer === "find" &&
          h.div.class("preview-bar").children(
            h.input
              .class("preview-find")
              .attrs({
                "aria-label": "Search this page",
                placeholder: "Find on page",
              })
              .value(p.find)
              .disabled(!interactive)
              .onMount(selectInput({}))
              .on("input", (e) => edit({ find: e.value, text: "" }))
              .on("keydown", (e) => {
                if (!e.composing && e.key === "Enter" && p.find)
                  return find(e.shift);
              }),
            h.small.attr("role", "status").children(p.text),
            icon(
              "Previous match",
              "ArrowUp",
              find(true),
              !p.find || !interactive,
            ),
            icon(
              "Next match",
              "ArrowDown",
              find(false),
              !p.find || !interactive,
            ),
            close,
          ),
      ),
      p.region &&
        h.label.class("preview-bar").children(
          h.small("Drag across the page to attach a region to your draft."),
          h.input
            .attrs({
              "aria-label": "Region annotation",
              placeholder: "Optional label",
            })
            .value(p.annotation)
            .on("input", (e) => edit({ annotation: e.value })),
        ),
      h.div
        .key("stage")
        .class("preview-stage", (p.picking || p.region) && "picking")
        .children(
          h.div
            .class("preview-screen", (!current || p.creating) && "blank")
            .key(m.thread)
            .onMount(
              screen({
                id: m.thread,
                picking: p.picking,
                region: p.region,
                annotation: p.annotation,
                overlay: settings.overlay,
                fps: settings.recordFps,
                recording: p.recording,
              }),
            ),
          (!current || p.creating) &&
            h.div.class("preview-welcome").children(
              Icon(h, "Globe", 26),
              h.h3("Open a page"),
              h.p(
                "Enter an address above or start a dev server in this thread’s terminal.",
              ),
              servers.map((url) =>
                Button(h, {
                  label: url,
                  icon: "Server",
                  variant: "plain",
                  onClick: act(a.Open.make({ url })),
                  disabled: locked,
                }),
              ),
              current &&
                Button(h, {
                  label: "Return to page",
                  variant: "plain",
                  onClick: edit({ creating: false, address: null }),
                }),
            ),
        ),
      (p.drawer === "inspect" || p.drawer === "console") &&
        h.div
          .class("preview-drawer")
          .children(
            h.div
              .class("preview-bar")
              .children(
                h.strong
                  .class("tw:mr-auto")
                  .children(
                    p.drawer === "inspect" ? "Accessibility tree" : "Console",
                  ),
                p.drawer === "console" &&
                  icon(
                    "Clear browser console",
                    "Trash2",
                    act(a.ClearLog.make({ tab })),
                    locked,
                  ),
                close,
              ),
            h.pre
              .class("scroll")
              .children(
                p.drawer === "inspect"
                  ? p.text
                  : logs.join("\n") || "No messages",
              ),
          ),
      p.drawer === "access" &&
        h.div.class("preview-pane").children(
          h.p(
            "Starting with the next turn, agents in this thread can read and interact with every tab here, including signed-in pages. Access stays on until you revoke it or reset the browser.",
          ),
          Button(h, {
            label: "Allow agent access",
            onClick: act(a.Access.make({ enabled: true })),
          }),
          close,
        ),
      p.drawer === "reset" &&
        h.div.class("preview-pane").children(
          h.p(
            "Close this thread’s tabs, clear site data and revoke agent access?",
          ),
          Button(h, {
            label: "Clear browser data",
            onClick: act(a.Reset.make({})),
          }),
          close,
        ),
      h.div.class("preview-bar preview-footer").children(
        p.recording && h.small.class("recording-dot").children("Recording"),
        canShare &&
          Button(h, {
            label: enabled ? "Revoke access" : "Agent access off",
            icon: "ShieldCheck",
            variant: "plain",
            onClick: enabled
              ? act(a.Access.make({ enabled: false }))
              : toggle("access"),
          }),
        agent
          ? Button(h, {
              label: taken ? "Release control" : "Take control",
              onClick: act(a.Control.make({ take: !taken })),
            })
          : h.small(enabled ? "Agent access on" : "Isolated session"),
        h.span.class("tw:mr-auto"),
        icon("Reset browser", "Trash2", toggle("reset")),
      ),
    );
}
