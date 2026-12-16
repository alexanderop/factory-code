import { Schema as S } from "effect";

export const Slot = S.Literals([
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
  "19",
  "20",
  "21",
  "22",
  "23",
  "24",
]);

export type Slot = typeof Slot.Type;

const target = { id: S.String, slot: Slot };

export const ShellAction = S.Struct({
  id: S.String,
  name: S.String,
  trigger: S.Literals(["manual", "setup", "settle"]),
  previewUrl: S.String,
  autoOpenPreview: S.Boolean,
  exit: S.NullOr(S.Int),
  stopOnSettle: S.Boolean,
});

export type ShellAction = typeof ShellAction.Type;

export const RunningShells = S.Array(
  S.Struct({
    ...target,
    action: S.optionalKey(ShellAction),
    directory: S.optionalKey(S.String),
    idle: S.optionalKey(S.Boolean),
    shell: S.optionalKey(S.String),
  }),
);

export type RunningShells = typeof RunningShells.Type;

const session = { ...target, session: S.String };
const size = { cols: S.Number, rows: S.Number };

export const TerminalAction = S.TaggedUnion({
  Attach: { ...target, ...size, workspace: S.optionalKey(S.String) },
  Input: { ...session, text: S.String },
  Resize: { ...session, ...size },
  Kill: session,
});

export type TerminalAction = typeof TerminalAction.Type;

export const terminalProtocol = "factory-terminal-v1";

export const TerminalReply = S.TaggedUnion({
  Ready: { session: S.String },
  Failed: { message: S.String },
});

// These are candidates printed by a shell, not verified running services.
export function localLinks(line: string) {
  const pattern =
    /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{1,5})(?![\w@.:-])(?:[/?#][^\s<>"']*)?/gi;

  const links = [];

  for (const match of line.matchAll(pattern)) {
    if (Number(match[1]) < 1 || Number(match[1]) > 65535) continue;
    const text = match[0].replace(/[.,;)\]}]+$/, "");
    const url = text.replace("://0.0.0.0:", "://127.0.0.1:");
    links.push({ index: match.index, text, url });
  }

  return links;
}

export const ListeningServer = S.Struct({
  source: S.String,
  identity: S.String,
  pid: S.Int,
  name: S.String,
  port: S.Int,
  url: S.String,
});

export type ListeningServer = typeof ListeningServer.Type;

export const ServersRequest = S.Struct({
  id: S.String,
  slot: S.NullOr(Slot),
  stop: S.NullOr(ListeningServer),
});
