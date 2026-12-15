import type { Terminal, IBufferLine } from "@xterm/xterm";
import { promptLimit } from "../../../shared/contracts.ts";
import { terminalLinks, type FileTarget } from "./links.ts";
import type { PaneCommand } from "./layout.ts";

// Buffer column counts differ from string indexes after wide and combined glyphs.
function column(line: IBufferLine, index: number) {
  let offset = 0;

  for (let i = 0; i < line.length; i++) {
    const cell = line.getCell(i);

    if (!cell?.getWidth()) continue;

    if (offset >= index) return i + 1;
    offset += cell.getChars().length || 1;
  }

  return line.length + 1;
}

// xterm asks about a physical row. Scan the adjoining continuation rows
// as one logical line and translate each end back into buffer coordinates.
function wrapped(buffer: Terminal["buffer"]["active"], y: number) {
  let top = y;

  while (top > 1 && buffer.getLine(top - 1)?.isWrapped) {
    if (y - top >= 64) return;
    top--;
  }

  let text = "";
  const rows: { line: IBufferLine; y: number; offset: number }[] = [];

  for (let n = top; ; n++) {
    const line = buffer.getLine(n - 1);

    if (!line || n - top >= 64) return;
    const more = buffer.getLine(n)?.isWrapped;
    rows.push({ line, y: n, offset: text.length });
    text += line.translateToString(!more);

    if (text.length > 16384) return;

    if (!more) break;
  }

  function point(index: number, end: boolean) {
    const row = rows.findLast((r) => r.offset <= index - Number(end))!;

    return { y: row.y, x: column(row.line, index - row.offset) - Number(end) };
  }

  return { text, point };
}

export interface ShellEvents {
  root: string;
  directory?: string;
  openFile(target: FileTarget): void;
  ended(message: string): void;
  selection(text: string): void;
  addToChat: (() => void) | undefined;
  command(command: PaneCommand): void;
  visit(url: string): void;
}

function terminalCommand(
  code: string,
  mod: boolean,
  alt: boolean,
  shift: boolean,
): PaneCommand | undefined {
  if (!mod || alt) return;

  if (code === "KeyD") return shift ? "Vertical" : "Horizontal";

  if (!shift && code === "KeyN") return "New";

  if (!shift && code === "KeyW") return "Close";
}

export function navigation(
  terminal: Terminal,
  mac: boolean,
  events: ShellEvents,
) {
  terminal.onSelectionChange(() =>
    events.selection(terminal.getSelection().slice(0, promptLimit + 1)),
  );
  terminal.registerLinkProvider({
    provideLinks(y, callback) {
      const line = wrapped(terminal.buffer.active, y);

      if (!line) return callback(undefined);

      const links = terminalLinks(
        line.text,
        events.root,
        events.directory,
      ).flatMap((link) => {
        const { index, text } = link;
        const start = line.point(index, false);
        const end = line.point(index + text.length, true);

        if (y < start.y || y > end.y) return [];

        return [
          {
            text,
            range: { start, end },
            activate: () =>
              "url" in link
                ? events.visit(link.url)
                : events.openFile({ path: link.path, location: link.location }),
          },
        ];
      });

      callback(links);
    },
  });
  terminal.attachCustomKeyEventHandler((event) => {
    const { code, metaKey, ctrlKey, altKey, shiftKey } = event;
    const mod = mac ? metaKey : ctrlKey;
    const cycling = mac ? metaKey && shiftKey : ctrlKey && altKey;
    const select = mod && code === "KeyA" && (mac || shiftKey);
    const jump = mod && shiftKey && (code === "Home" || code === "End");
    const page = shiftKey && (code === "PageUp" || code === "PageDown");

    const change =
      cycling && (code === "BracketLeft" || code === "BracketRight");

    const action = terminalCommand(code, mod, altKey, shiftKey);

    if (!select && !jump && !page && !change && !action) return true;
    event.preventDefault();
    event.stopPropagation();

    if (event.type !== "keydown") return false;

    if (select) terminal.selectAll();

    if (page) terminal.scrollPages(code === "PageUp" ? -1 : 1);

    if (jump) {
      if (code === "Home") terminal.scrollToTop();
      else terminal.scrollToBottom();
    }

    if (change) events.command(code === "BracketRight" ? "Next" : "Previous");

    if (action && !event.repeat) events.command(action);

    return false;
  });
}
