# Factory Code

A local coding workspace built with Electron, Effect 4, Effect UI, TypeScript, SQLite and Git. A project can supply an [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) blueprint. The server follows the blueprint, the UI shows progress, and a human can review the patch before allowing a gated stage to continue.

Factory Code runs independently of T3 Code. It uses Git and SQLite locally and invokes Codex or Claude Code directly for live agent runs. The offline example works without either agent CLI.

## Run locally

Use Node 24.12+ (tested with Node 26), Git and pnpm. Run `pnpm install --frozen-lockfile`, then choose one mode.

- `pnpm desktop` starts the Electron window and its local server. On macOS the workspace menu can open a folder or Terminal. Quitting the desktop app stops its server.
- `pnpm dev` builds the web UI and serves it at [127.0.0.1:4547](http://127.0.0.1:4547). Closing a browser tab leaves this server running. Rebuild with `pnpm build` and reload after UI changes. Restart for server changes.
- `pnpm start` serves an existing build. Set `FACTORY_CODE_PORT` to change the port and `FACTORY_CODE_HOME` to select another data directory. One server owns each data directory.

## Try it without a model

1. On first launch the app creates a small Git repository from [the example](example/factory/factory.yaml). Its built-in deterministic worker reproduces a duplicate insertion and edits a separate worktree. No external model is involved.
2. Open **Changes** to see the patch. Select **Fix** on the graph to read the prompt, output and timing. **Blueprint** and **View YAML** show the definition for this run.
3. Return to **Activity** and approve the gate to run the three Node tests. Rejecting the gate stops the run and preserves its files. Use **New thread → Run the offline example** to start over.
4. Restart while waiting for approval to test recovery. **Inbox** filters the sidebar by pending gates. **Run history** includes archived threads. Use Cmd/Ctrl K to search commands and thread titles or Cmd/Ctrl F to search messages.

## Keyboard shortcuts

Use **Settings → Keyboard shortcuts** or Cmd/Ctrl + / to change a binding or restore the defaults. Changes persist in the current app or browser profile. Some operating systems and browsers reserve combinations. Use the command palette if a shortcut is unavailable.

| Action | Default shortcut |
| --- | --- |
| Open the command palette | Cmd/Ctrl + K |
| New thread | Cmd/Ctrl + N |
| Jump to one of the first nine visible threads | Cmd/Ctrl + 1 through 9 |
| Previous or next visible thread | Cmd/Ctrl + Shift + [ or ] |
| Toggle sidebar or factory panel | Cmd/Ctrl + B or Cmd/Ctrl + Alt + B |
| View changes | Cmd/Ctrl + D |
| Open Studio | Cmd/Ctrl + Shift + E |
| Expand the latest HTML preview or add the first one | Cmd/Ctrl + Shift + J |

Use the arrow keys and Enter in the command palette. Switching threads keeps unsent messages and approval notes in memory until you close or reload the window.

## Interactive HTML in threads

Ask a live agent to show an interactive chart, diagram or mockup in the thread. Factory Code supplies two local MCP tools to each Codex and Claude Code invocation. The configuration lasts for that invocation. No T3 Code service or persistent CLI configuration is needed.

- `html_preview` accepts inline HTML or an HTML file inside the current worktree. It opens a temporary Playwright Chromium instance and returns a screenshot, height and console output to the agent. Run `pnpm exec playwright install chromium` once if Chromium is missing.
- `html_render` attaches the preview with a title. It can also take its own HTML or file path. The source is saved in the thread’s SQLite events. A page may be up to 256 KiB and each agent invocation can attach up to five pages.

To try this without a provider, use **Add HTML** in an existing thread and paste a self-contained HTML page. Each preview runs in a sandboxed frame with inline CSS and JavaScript. Embed images using data URLs. External scripts and network requests are blocked by the content policy. **Source** shows the stored HTML and the expand button opens a larger view. The HTML persists across restarts. Interactive state inside the frame resets when it reloads.

## Edit a factory

Select the pencil in the thread header or **Open Factory Studio** in the factory panel. Studio edits the definition used for new threads. The header indicates when this is the shared factory. The separate **Blueprint** view shows the selected run’s original snapshot.

Choose a stage to change its assigned worker, inline prompt, approval question or next stage. Use **YAML** for ordered conditions, adding stages and other fields. Referenced Markdown prompts stay in their own files. Edit those in your code editor. Switching threads keeps unsaved drafts in memory for the current window. Reloading or closing the window discards them.

**Review changes** checks the document against the local runner and shows a diff. **Save factory** rechecks the revision and replaces only the selected factory.yaml. If it changed externally, copy your draft before resetting. New runs use the saved definition. Existing runs and their follow-ups retain the snapshot they started with.

## Share a workflow and instructions

Open **Settings → Global defaults**. Both global defaults start disabled.

1. Choose **Create factory** to install the [starter](starter/factory.yaml) in the app’s data directory under `global/factory/`. It uses Codex, with a plan, an approval gate, implementation and review. Use **Edit in Studio** to customize it. You can also put a complete supported factory with its workers in that folder and choose **Reload**.
2. Select **Projects without a factory** to let a project definition win, or **All projects** to override local definitions for new threads. **Project factories only** turns sharing off. An invalid project factory blocks fallback so errors remain visible. The offline example always uses its own workflow.
3. Independently, edit **Global CLAUDE.md**, enable it and choose **Save defaults**. Factory Code stores the text in `global/CLAUDE.md` and the preferences in SQLite. It leaves Claude Code’s own user settings and your repositories untouched.

For new live threads, including direct conversations, both CLI adapters receive the enabled global instructions followed by any root-level project `CLAUDE.md`. The prompt gives project rules priority. The files are read from disk, including uncommitted changes, and must be regular files up to 64 KiB each. Native CLI configuration can also apply. Review the sources before confirming a run. Keep secrets out of these files. Each thread stores its own plaintext snapshot in SQLite for approvals and follow-ups.

## Use your own repository

Choose **Add project**. Enter a trusted Git root with an initial commit, or select it in the desktop picker. A factory in a folder without Git can be inspected. Execution needs a Git root. The app searches for exactly one of `factory.yaml`, `factory/factory.yaml` and `.factory/factory.yaml`. The latter two are discovery conventions. The containing folder is always the factory root.

Use **New thread** for a fresh worktree from committed HEAD. A project without a local or inherited factory runs a direct conversation. If a factory is present, **Factory defaults** uses each worker's configured harness and model. Choose Codex or Claude Code to override the harness for this run. The optional model input uses a CLI model identifier. Sign in with the installed provider CLI first. Settings checks executable availability only.

The first live request and follow-ups require confirmation. Real agents can read files, edit the worktree and use their configured tools. A worktree separates Git changes but offers no OS sandbox. Only open trusted repositories. Model calls can transmit content and incur charges. Codex uses workspace-write. Claude Code uses acceptEdits. Both adapters use noninteractive CLI processes. A process has a ten-minute timeout. A blocked tool or authentication error may require a new request.

Review the run's workspace menu to locate its branch, worktree and base. Use Git there to commit or integrate the changes. Factory Code does not push, merge, or remove worktrees automatically. Removing a project deletes its local history while keeping the files. To remove an unused worktree, inspect it for changes first and use Git's normal worktree removal procedure.

## Boundaries

| Component | Responsibility |
| --- | --- |
| [Factory reader](server/factory.ts) | Parse YAML and worker frontmatter, validate against pinned upstream JSON schemas, resolve stage files and scoped skills, check workers, routes and reachability. |
| [Engine](server/engine.ts) | Effect service, scoped fibers, stage handoffs, ordered route selection, approval, cancellation and restart recovery. |
| [SQLite store](server/store.ts) | Persist project and run snapshots and append events transactionally with Node's SQLite driver. |
| [Provider adapters](server/workspace.ts) | Create Git worktrees, collect diffs, and invoke local CLIs. [Output decoding](server/provider-output.ts) collects reports and abbreviated tool activity. |
| [Local API](server/http.ts) | Same-origin JSON commands validated with Effect Schema, loopback-only server, server-sent state updates. |
| [Effect UI](src/main.ts) | Model, updates, commands and subscriptions. [Blueprint](src/blueprint.ts) renders the graph and selected stage details. |

New installs use `~/.factory-code/factory-code.sqlite`. Existing installs keep `~/.foundry-local/foundry.sqlite` and their worktrees in place. The former `FOUNDRY_HOME` and `FOUNDRY_PORT` settings remain valid. SQLite stores prompts, factory snapshots, reports, diffs and notes in plaintext. Keep that folder private. No remote sync or hosted accounts are included. The server loads full snapshots for this small local prototype.

## Supported scope

- The [vendored spec and schemas](vendor/open-factory-spec/SPEC.md) are from [Warp revision a2e08ab](https://github.com/warpdotdev/open-factory-spec/tree/a2e08ab586c0c962b19a74cec89781c8bd6f88fa), with [the upstream license](vendor/open-factory-spec/LICENSE). The local interpreter implements a subset of v0.1.
- Flat stages, inline or file-based prompts, one foreman, per-worker Codex and Claude Code harnesses, worker-scoped skill overrides, and report handoffs are supported. Skills are included as text. Providers receive recent handoff context rather than a persistent native session. Follow-ups reuse the worktree and start the blueprint again.
- For ordered branches the foreman chooses the first matching target from the supplied options. An unknown target stops the run. The graph shows each branch's destinations. Execution stops after 32 transitions per uninterrupted pass.
- A single approve/reject gate per stage is supported. The literal condition “Manual review requested” always requests a review in this interactive client. Reject stops execution. Other conditional gates, nested scopes and factories without a blueprint cannot execute. Previously completed steps before a pending gate are not repeated. In-flight runs left by server shutdown become interrupted and need review.
- Unsupported runners, setup commands, network policies, declared secrets, MCP setup and external repositories block execution. Automations, benchmarks, scorers, webhooks, native T3 server integration, PR operations, remote access, an embedded terminal and complete T3 feature parity are outside this first version.

## Verification

Run `pnpm exec playwright install chromium` if Chromium is missing. Run `pnpm check` for strict TypeScript checks, Vitest integration tests, the production build and the Playwright browser journey. Run `pnpm test:desktop` for an Electron smoke test. These tests use disposable data directories, real Git and SQLite and deterministic CLI fixtures. No live model account is needed.
