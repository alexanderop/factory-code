import type { Script } from "../../shared/projectActions.ts";
import type { Run } from "../../shared/contracts.ts";
import type { ShellAction } from "../../shared/terminal.ts";
import { available, checkFolder } from "./projects/scratch.ts";
import { stripVTControlCharacters } from "node:util";
import { spawn } from "node-pty";
import {
  Slot,
  localLinks,
  TerminalAction,
  type RunningShells,
} from "../../shared/terminal.ts";
import type { Store } from "../ports.ts";

import { scrollback } from "./scrollback.ts";

type Output = (data: string | null) => void;

export function shellEnvironment(shell: string, env: NodeJS.ProcessEnv) {
  if (!/(?:^|[\\/])fish(?:\.exe)?$/i.test(shell)) return env;
  const features = env.fish_features?.split(",").filter(Boolean) ?? [];

  if (features.some((flag) => /^(?:no-)?query-term$/.test(flag.trim())))
    return env;

  return { ...env, fish_features: [...features, "no-query-term"].join(",") };
}

function openShell(
  cwd: string,
  exited: (code: number) => boolean,
  cols: number,
  rows: number,
  script?: Script,
) {
  const shell =
    process.env.FACTORY_CODE_TERMINAL_SHELL ||
    process.env.SHELL ||
    (process.platform === "win32" ? "powershell.exe" : "/bin/sh");

  const args = !script
    ? []
    : /\b(?:pwsh|powershell)(?:\.exe)?$/i.test(shell)
      ? ["-Command", script.command]
      : /\bcmd(?:\.exe)?$/i.test(shell)
        ? ["/d", "/c", script.command]
        : ["-c", script.command];

  const pty = spawn(shell, args, {
    cwd,
    cols,
    rows,
    name: "xterm-256color",
    env: shellEnvironment(shell, process.env),
  });

  const session = crypto.randomUUID();
  const listeners = new Set<Output>();
  const history = scrollback();
  pty.onData((data) => {
    history.append(data);

    for (const write of listeners) write(data);
  });
  const completed = Promise.withResolvers<number>();
  let finished = false;
  let closed = false;

  function detach() {
    for (const write of listeners) write(null);
    listeners.clear();
  }

  pty.onExit(({ exitCode, signal }) => {
    finished = true;
    const code = closed ? 130 : signal ? 128 + signal : exitCode;
    completed.resolve(code);

    if (!exited(code)) detach();
  });

  function stop() {
    if (closed) return;
    closed = true;

    if (finished) {
      detach();

      return;
    }

    if (script && process.platform !== "win32" && pty.pid > 1) {
      try {
        process.kill(-pty.pid, "SIGTERM");
      } catch {
        /* Already exited. */
      }
    }

    pty.kill();
  }

  function attach(write: Output) {
    listeners.add(write);

    const output = history.read();

    if (output) write(output);

    return () => listeners.delete(write);
  }

  function urls() {
    return localLinks(stripVTControlCharacters(history.recent())).map(
      (link) => new URL(link.url).origin,
    );
  }

  return {
    cwd,
    pty,
    session,
    attach,
    urls,
    stop,
    done: completed.promise,
    finished: () => finished,
  };
}

export function terminals(store: Store) {
  type Session = ReturnType<typeof openShell> & {
    id: string;
    slot: Slot;
    action?: ShellAction;
  };

  const sessions = new Map<string, Session>();

  const listeners = new Set<(live: RunningShells) => void>();

  function live() {
    return Array.from(sessions.values(), ({ id, slot, action }) =>
      action ? { id, slot, action } : { id, slot },
    );
  }

  function subscribe(notify: (items: RunningShells) => void) {
    listeners.add(notify);
    notify(live());

    return () => listeners.delete(notify);
  }

  function publish() {
    const items = live();

    for (const notify of listeners) notify(items);
  }

  function remove(key: string) {
    if (sessions.delete(key)) publish();
  }

  const unsubscribe = store.subscribe(() => {
    const folders = new Map(
      store
        .state()
        .runs.filter((r) => !r.missing)
        .map((r) => [r.id, r.cwd]),
    );

    for (const [key, terminal] of sessions)
      if (folders.get(key.split("/")[0]) !== terminal.cwd) {
        remove(key);
        terminal.stop();
      }
  });

  function create(
    run: Run,
    slot: Slot,
    cols: number,
    rows: number,
    job?: { script: Script; trigger: ShellAction["trigger"] },
  ) {
    if (sessions.size >= Slot.literals.length)
      throw Error("Close another terminal before starting a new shell.");
    const key = run.id + "/" + slot;

    const terminal: Session = {
      id: run.id,
      slot,
      ...openShell(
        run.cwd,
        (code) => {
          if (sessions.get(key) !== terminal) return false;
          const action = terminal.action;

          if (action && (code !== 0 || action.trigger === "manual")) {
            terminal.action = { ...action, exit: code };
            publish();

            return true;
          }

          remove(key);

          return false;
        },
        cols,
        rows,
        job?.script,
      ),
    };

    if (job) {
      const { script, trigger } = job;
      terminal.action = {
        id: script.id,
        name: script.name,
        previewUrl: script.previewUrl,
        autoOpenPreview: script.autoOpenPreview,
        stopOnSettle: script.stopOnSettle,
        trigger,
        exit: null,
      };
    }

    sessions.set(key, terminal);
    publish();

    return terminal;
  }

  function runScript(
    run: Run,
    script: Script,
    trigger: ShellAction["trigger"],
  ) {
    if (run.missing || run.remote || run.cloud || !available(run))
      throw Error("Choose a local workspace.");
    const slot = Slot.literals.find((s) => !sessions.has(run.id + "/" + s));

    if (!slot) throw Error("Close another terminal to run this action.");
    const terminal = create(run, slot, 100, 24, { script, trigger });

    return {
      slot,
      done: terminal.done,
      stop: () => {
        const key = run.id + "/" + slot;

        if (sessions.get(key) === terminal) {
          remove(key);
          terminal.stop();
        }
      },
    };
  }

  function stopOnSettle(id: string) {
    const waiting: Promise<number>[] = [];

    for (const [key, terminal] of sessions) {
      if (
        terminal.id !== id ||
        !terminal.action?.stopOnSettle ||
        terminal.finished()
      )
        continue;
      remove(key);
      terminal.stop();
      waiting.push(terminal.done);
    }

    return Promise.all(waiting);
  }

  function handle(action: TerminalAction) {
    const key = action.id + "/" + action.slot;
    const existing = sessions.get(key);

    if (
      "cols" in action &&
      (!Number.isInteger(action.cols) ||
        !Number.isInteger(action.rows) ||
        action.cols < 2 ||
        action.cols > 1000 ||
        action.rows < 1 ||
        action.rows > 500)
    )
      throw Error("Invalid terminal dimensions.");

    if (TerminalAction.guards.Attach(action)) {
      const run = store.get(action.id);

      if (
        action.workspace !== undefined &&
        action.workspace !== (run.workspaceVersion ?? "")
      )
        throw Error("The workspace moved. Reopen this terminal.");

      if (run.inPlace) checkFolder(run.cwd);

      if (run.missing || run.cloud || run.remote || !run.cwd)
        throw Error("Choose a local worktree.");

      if (existing) {
        if (!existing.finished()) existing.pty.resize(action.cols, action.rows);

        return existing;
      }

      return create(run, action.slot, action.cols, action.rows);
    }

    if (!existing || existing.session !== action.session)
      throw Error("Terminal session ended.");

    if (existing.finished() && !TerminalAction.guards.Kill(action)) return;

    if (TerminalAction.guards.Input(action)) {
      if (action.text.length > 65536) throw Error("Input too long.");
      existing.pty.write(action.text);
    } else if (TerminalAction.guards.Resize(action))
      existing.pty.resize(action.cols, action.rows);
    else {
      remove(key);
      existing.stop();
    }
  }

  function close() {
    unsubscribe();

    for (const terminal of sessions.values()) terminal.stop();
    sessions.clear();
    listeners.clear();
  }

  function urls(id: string) {
    const found = new Set<string>();

    for (const [key, terminal] of sessions)
      if (key.startsWith(id + "/"))
        for (const url of terminal.urls()) found.add(url);

    return Array.from(found).slice(-10);
  }

  function hasShell(id: string, all = false) {
    for (const session of sessions.values())
      if (
        session.id === id &&
        !session.finished() &&
        (all || !session.action?.stopOnSettle)
      )
        return true;

    return false;
  }

  return { handle, close, urls, hasShell, subscribe, runScript, stopOnSettle };
}
