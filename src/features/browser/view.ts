import { BrowserAction } from "../../../shared/browser.ts";
import { Msg, selected, type Model } from "../../app/model.ts";
import { focus, type H } from "../../app/ui.ts";
import { Button, Icon, type IconName } from "../../components/controls.ts";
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
  const canShare = selected(m)?.provider !== "example" && !selected(m)?.design;
  const address = p.address ?? current?.url ?? "";

  const go = act(
    !current || p.creating
      ? a.Open.make({ url: address })
      : a.Navigate.make({ url: address, tab }),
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
    .class("thread-browser", p.large && "expanded-browser")
    .attr("aria-label", "Thread browser")
    .children(
      h.div.class("preview-head").children(
        h.div.class("preview-bar").children(
          h.div.class("preview-tabs").children(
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
                    .disabled(locked)
                    .on("click", act(a.Activate.make({ tab: item.id })))
                    .children(item.title || item.url),
                  icon(
                    "Close " + (item.title || item.url),
                    "X",
                    act(a.Close.make({ tab: item.id })),
                    locked,
                  ),
                ),
            ),
          ),
          icon(
            "New browser tab",
            "Plus",
            edit({ creating: true, address: "", drawer: "", picking: false }),
            locked || p.recording,
          ),
          icon(
            p.large ? "Restore browser" : "Expand browser",
            p.large ? "Minimize2" : "Maximize2",
            edit({ large: !p.large }),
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
            .key(p.creating ? "new" : "current")
            .attrs({
              "aria-label": "Browser address",
              placeholder: "localhost:5173 or https://…",
              spellcheck: "false",
            })
            .value(address)
            .disabled(locked)
            .onMount(focus({}))
            .on("input", (e) => edit({ address: e.value }))
            .on("keydown", (e) => {
              if (e.key === "Enter" && address.trim() && !p.loading) return go;

              if (e.key === "Escape")
                return edit({ address: null, creating: false });
            }),
          icon(
            "Go to address",
            "ArrowRight",
            go,
            locked || !address.trim() || p.loading,
          ),
          icon(
            "Find on page",
            "Search",
            toggle("find"),
            !interactive,
            p.drawer === "find",
          ),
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
            canShare &&
              icon(
                "Pick element to comment",
                "MousePointer2",
                edit({ picking: !p.picking }),
                !interactive,
                p.picking,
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
              .attrs({
                "aria-label": "Search this page",
                placeholder: "Find on page",
              })
              .value(p.find)
              .onMount(focus({}))
              .on("input", (e) => edit({ find: e.value, text: "" }))
              .on("keydown", (e) => {
                if (e.key === "Enter" && p.find) return find(false);

                if (e.key === "Escape") return toggle("find");
              }),
            h.small(p.text),
            icon("Previous match", "ArrowUp", find(true), !p.find),
            icon("Next match", "ArrowDown", find(false), !p.find),
            close,
          ),
      ),
      h.div.class("preview-stage", p.picking && "picking").children(
        h.div
          .class("preview-screen", (!current || p.creating) && "blank")
          .key(m.thread)
          .onMount(
            screen({
              id: m.thread,
              picking: p.picking,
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
