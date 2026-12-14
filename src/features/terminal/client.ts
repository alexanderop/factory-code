import { currentStyle, subscribeStyle } from "../appearance/runtime.ts";
import { navigation, type ShellEvents } from "./navigation.ts";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Schema as S } from "effect";
import {
  terminalProtocol,
  TerminalReply,
  TerminalAction,
  type Slot,
} from "../../../shared/terminal.ts";

const decode = S.decodeSync(S.fromJsonString(TerminalReply));

function terminalStyle(style: ReturnType<typeof currentStyle>) {
  const c = style.colors;

  return {
    fontSize: style.terminal,
    fontFamily: style.fonts.mono,
    theme: {
      background: c.terminal,
      foreground: c["terminal-fg"],
      cursor: c.green,
      cursorAccent: c.terminal,
      selectionBackground: c.selection,
      selectionForeground: c["terminal-fg"],
      black: c.quiet,
      white: c["terminal-fg"],
      brightBlack: c.dim,
      brightWhite: c["terminal-fg"],
      red: c.red,
      green: c.green,
      yellow: c.orange,
      blue: c.blue,
      magenta: c.purple,
      cyan: c.teal,
      brightRed: c.red,
      brightGreen: c.green,
      brightYellow: c.orange,
      brightBlue: c.blue,
      brightMagenta: c.purple,
      brightCyan: c.teal,
    },
  };
}

export function start(
  node: HTMLElement,
  id: string,
  slot: Slot,
  mac: boolean,
  workspace: string,
  events: ShellEvents,
) {
  const terminal = new Terminal({
    cursorBlink: true,
    ...terminalStyle(currentStyle()),
    scrollback: 5000,
    allowProposedApi: false,
  });

  const fit = new FitAddon();
  terminal.loadAddon(fit);
  terminal.open(node);
  fit.fit();

  const unsubscribe = subscribeStyle((style) => {
    terminal.options = terminalStyle(style);
    fit.fit();
  });

  navigation(terminal, mac, events);
  const controller = new AbortController();
  const { signal } = controller;
  node.addEventListener("focusin", () => events.command("Focus"), { signal });
  const observer = new ResizeObserver(() => fit.fit());
  observer.observe(node);
  const target = { id, slot };
  const dimensions = () => ({ cols: terminal.cols, rows: terminal.rows });
  const actions = TerminalAction.cases;

  const socket = new WebSocket(
    (location.protocol === "https:" ? "wss://" : "ws://") +
      location.host +
      "/api/terminal",
    terminalProtocol,
  );

  socket.binaryType = "arraybuffer";
  let session = "";
  let killRequested = false;
  let queuedBytes = 0;
  let earlyInput = "";
  terminal.onData((text) => {
    if (killRequested || signal.aborted) return;

    if (!session) {
      if (earlyInput.length + text.length > 65536)
        return finish("Wait for the shell to connect before pasting.");
      earlyInput += text;
    } else input(text);
  });

  function input(text: string) {
    for (let i = 0; i < text.length;) {
      let end = Math.min(text.length, i + 32000);

      if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
      send(
        actions.Input.make({ ...target, session, text: text.slice(i, end) }),
      );
      i = end;
    }
  }

  function finish(message: string) {
    if (signal.aborted) return;
    controller.abort();
    socket.close();
    delete node.dataset.connected;
    terminal.options.disableStdin = true;
    events.ended(message);
  }

  function send(action: TerminalAction) {
    if (signal.aborted || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify(action));
  }

  socket.onopen = () =>
    send(actions.Attach.make({ ...target, ...dimensions(), workspace }));
  socket.onclose = (e) =>
    finish(
      e.code === 1000
        ? "Shell exited"
        : "Disconnected. Reconnect to restore the shell.",
    );
  socket.onerror = () => finish("Terminal connection failed.");
  socket.onmessage = (event) => {
    if (signal.aborted) return;

    if (event.data instanceof ArrayBuffer) {
      const text = new Uint8Array(event.data);
      queuedBytes += text.length;

      if (queuedBytes > 16 * 1024 * 1024)
        return finish("Output too fast. Reconnect for recent output.");
      terminal.write(text, () => {
        queuedBytes -= text.length;
      });

      return;
    }

    try {
      const reply = decode(event.data);

      if (TerminalReply.guards.Failed(reply)) return finish(reply.message);
      session = reply.session;

      const resize = () =>
        send(actions.Resize.make({ ...target, session, ...dimensions() }));

      terminal.onResize(resize);
      resize();

      if (killRequested) send(actions.Kill.make({ ...target, session }));
      else if (earlyInput) input(earlyInput);
      earlyInput = "";
      node.dataset.connected = "true";
    } catch {
      finish("Invalid terminal response.");
    }
  };

  return {
    directory(value: string) {
      events.directory = value;
    },
    focus() {
      terminal.focus();
      const nearest = { block: "nearest", inline: "nearest" } as const;
      node.parentElement?.scrollIntoView(nearest);
      node
        .closest(".shell-panel")
        ?.querySelector('.shell-tabs [aria-pressed="true"]')
        ?.scrollIntoView(nearest);
    },
    kill() {
      if (killRequested) return;
      killRequested = true;

      if (session) send(actions.Kill.make({ ...target, session }));
    },
    dispose() {
      controller.abort();
      observer.disconnect();
      socket.close();
      unsubscribe();
      terminal.dispose();
    },
  };
}
