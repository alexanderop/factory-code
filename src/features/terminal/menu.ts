import type { Terminal } from "@xterm/xterm";
import type { ShellEvents } from "./navigation.ts";

// Keep scrollback actions available even when the underlying shell has exited.
export function terminalMenu(
  node: HTMLElement,
  terminal: Terminal,
  events: ShellEvents,
) {
  const menu = document.createElement("div");
  menu.className = "shell-menu";
  menu.popover = "auto";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Terminal actions");

  const latest = document.createElement("button");
  latest.className = "shell-latest";
  latest.textContent = "Jump to latest";
  latest.hidden = true;

  const status = document.createElement("div");
  status.className = "shell-clipboard";
  status.setAttribute("role", "status");
  node.append(menu, latest, status);

  let timer: number | undefined;

  function report(message: string) {
    if (!node.isConnected) return;
    window.clearTimeout(timer);
    status.textContent = message;
    timer = window.setTimeout(() => (status.textContent = ""), 3000);
  }

  async function copySelection() {
    try {
      await navigator.clipboard.writeText(terminal.getSelection());
      report("Copied selection");
    } catch {
      report("Clipboard unavailable. Use the copy shortcut.");
    }
  }

  // Clipboard permission prompts can outlive a pane switch or further input.
  let interaction = 0;
  terminal.textarea?.addEventListener("blur", () => interaction++);
  terminal.onData(() => interaction++);

  async function pasteClipboard() {
    const request = interaction;

    try {
      const text = await navigator.clipboard.readText();

      if (
        request !== interaction ||
        !node.isConnected ||
        terminal.textarea !== document.activeElement ||
        terminal.options.disableStdin
      )
        return;

      if (text) terminal.paste(text);
      else report("No text on the clipboard");
    } catch {
      report("Clipboard unavailable. Use the paste shortcut.");
    }
  }

  function jump() {
    terminal.scrollToBottom();
    terminal.focus();
  }

  latest.onclick = jump;

  function syncScroll() {
    const { viewportY, baseY } = terminal.buffer.active;
    latest.hidden = viewportY >= baseY;
  }

  terminal.onScroll(syncScroll);
  terminal.onResize(syncScroll);

  function action(label: string, run: () => void) {
    const button = document.createElement("button");
    button.setAttribute("role", "menuitem");
    button.tabIndex = -1;
    button.textContent = label;
    button.onclick = () => {
      menu.hidePopover();
      terminal.focus();
      run();
    };

    menu.append(button);

    return button;
  }

  const add = events.addToChat && action("Add to chat", events.addToChat);
  const copy = action("Copy", copySelection);
  const paste = action("Paste", pasteClipboard);
  action("Select all", () => terminal.selectAll());
  action("Jump to latest", jump);

  const items = () =>
    Array.from(menu.querySelectorAll<HTMLButtonElement>("button:enabled"));

  function show(x: number, y: number) {
    events.command("Focus");
    const selection = terminal.getSelection();

    if (add) add.disabled = !selection.trim();
    copy.disabled = !selection;
    paste.disabled = !node.dataset.connected || !!terminal.options.disableStdin;
    menu.showPopover();
    menu.style.left =
      Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4)) + "px";
    menu.style.top =
      Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4)) + "px";
    items()[0].focus();
  }

  node.oncontextmenu = (event) => {
    event.preventDefault();
    show(event.clientX, event.clientY);
  };

  node.addEventListener(
    "keydown",
    (event) => {
      if (
        event.key !== "ContextMenu" &&
        !(event.shiftKey && event.key === "F10")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      const rect = node.getBoundingClientRect();
      show(rect.left + 8, rect.top + 8);
    },
    true,
  );
  menu.onkeydown = (event) => {
    const { key } = event;

    if (key === "Escape" || key === "Tab") {
      event.preventDefault();
      menu.hidePopover();
      terminal.focus();

      return;
    }

    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
    event.preventDefault();
    const buttons = items();
    const i = buttons.findIndex((b) => b === document.activeElement);
    const delta = key === "ArrowDown" ? 1 : -1;
    let next = (i + delta + buttons.length) % buttons.length;

    if (key === "Home") next = 0;

    if (key === "End") next = buttons.length - 1;

    buttons[next].focus();
  };

  return {
    open: () => menu.matches(":popover-open"),
    dispose: () => window.clearTimeout(timer),
  };
}
