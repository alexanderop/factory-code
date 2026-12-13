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
| Design with agent | Cmd/Ctrl + Alt + E |
| Expand the latest HTML preview or add the first one | Cmd/Ctrl + Shift + J |

Use the arrow keys and Enter in the command palette. Switching threads keeps unsent messages and approval notes in memory until you close or reload the window.

## Interactive HTML in threads

Ask a live agent to show an interactive chart, diagram or mockup in the thread. Factory Code supplies two local MCP tools to each Codex and Claude Code invocation. The configuration lasts for that invocation. No T3 Code service or persistent CLI configuration is needed.

- `html_preview` accepts inline HTML or an HTML file inside the current worktree. It opens a temporary Playwright Chromium instance and returns a screenshot, height and console output to the agent. Run `pnpm exec playwright install chromium` once if Chromium is missing.
- `html_render` attaches the preview with a title. It can also take its own HTML or file path. The source is saved in the thread’s SQLite events. A page may be up to 256 KiB and each agent invocation can attach up to five pages.

To try this without a provider, use **Add HTML** in an existing thread and paste a self-contained HTML page. Each preview runs in a sandboxed frame with inline CSS and JavaScript. Embed images using data URLs. External scripts and network requests are blocked by the content policy. **Source** shows the stored HTML and the expand button opens a larger view. The HTML persists across restarts. Interactive state inside the frame resets when it reloads.

## Create or edit a factory

Choose **Create project factory** in a new thread, open the pencil in the header or press Cmd/Ctrl + Shift + E. The **Project** and **Global** tabs keep separate drafts. The canvas illustrations and YAML language support are adapted from [Factory Studio](https://github.com/alexanderop/factory-studio). The **Blueprint** view shows the selected thread’s original snapshot.

- Select **Start** to name the factory and choose the default harness, model and entry route. Workers can override the default harness.
- Click a stage to edit its label, worker, prompt, approval gate, inputs, outputs and next stage. Select **+** on a connection to insert a stage on that route. Removing a stage reconnects incoming routes to its unconditional successor.
- **Add condition** creates an ordered list of `{stage, when}` rules. Move rules with the up and down arrows. Put specific conditions first. A remaining single rule still has a condition until you choose **Make unconditional**. Referenced Markdown prompts stay in their own files.
- **Routes** lets you walk the current draft from Start. Choose a destination, revisit an earlier step, or restart. The preview follows your clicks without evaluating natural language, invoking agents, answering gates or running commands. Open any stage from the list to edit its rules.
- In a run, **Activity** records each conditional decision. Click it to see the **Blueprint** with selected routes highlighted for the latest request. Repeat visits show how often a route was taken.
- In **YAML**, hover over a field or press F1 for its type, meaning and constraints. Unknown keys have a red underline. Press F12 on a route destination to jump to the stage.
- Type a field or use **Suggestions** (Ctrl+Space) for schema keys, local harnesses, workers in the selected factory and stage IDs in the current draft. Use the arrow keys to select, Enter or Tab to accept, and Escape to dismiss. With an empty document, choose **factory** to insert a starter workflow.
- **Review changes** validates the draft against the pinned schemas, workers and local runner, then shows the YAML diff. **Save factory** checks the revision again. New factories install a complete `factory/` folder with the starter foreman, developer and reviewer. Existing factories update only their manifest. No files are committed. If the file changed on disk, copy the draft before resetting it.

Studio drafts survive switching threads during the current session. Closing the window or reloading discards unsaved manual edits. New threads use the saved definition according to Global defaults. Existing threads and their follow-ups retain their original snapshot.

## Design with Codex or Claude Code

In a new **Local** thread, try “Set up a local factory that reproduces bugs, adds regression tests and waits for my approval before making a fix.” Factory Code opens a project design brief for common setup requests, even if a global workflow is active. Review the brief and choose **Start design**. To select the skill explicitly, type `$setup-factory` or `/setup-factory` followed by your goal. Type `$` or `/` to see the suggestion. These composer shortcuts are local to Factory Code.

The [setup skill](skills/setup-factory/SKILL.md) ships with the app. It requires no changes to the project's instructions or the user's skills folder. The [harness](server/adapters/agents/harness.ts) advertises it to project agents so a direct agent can also recognize other phrasings. Selecting the skill by name avoids relying on model recognition. The full guide arrives with project inspection. Global design sessions use their own scope.

Factory Code passes app guidance separately from the request and repository text. It sets `developer_instructions` for the individual Codex CLI invocation (overriding that setting for the run) or appends to the Claude Code system prompt. It does not modify provider settings on disk.

Choose **Design with agent** in Studio or a new thread. Pick **Project** or **Global factory**, choose the CLI and describe the outcome, checks and review points. For example, “Plan a bug fix, wait for approval, implement it and run regression tests before a final review.”

**Start design** opens a separate live thread in an isolated worktree. It bypasses the selected blueprint and uses the saved files as its starting point. Codex uses read-only mode. Claude Code runs with its file editing and shell tools disabled. The provider can receive the factory, project content and instructions. Normal usage charges may apply.

- `factory_inspect` returns the target’s YAML, revision, available worker IDs, harnesses and local format rules. For a missing factory, it supplies the starter.
- `factory_propose` checks a proposed manifest and attaches it to the thread in SQLite. Choose **Open proposal in Studio**, inspect or adjust it, then review and save explicitly. Proposals cannot enable sharing or overwrite a newer revision.

Normal agent runs get project-scoped tools. Choose **Global factory** in a design thread to request a shared change. The target stays fixed for follow-ups. The app supplies these tools per invocation and leaves provider configuration files untouched.

## Share a workflow and instructions

Open **Settings → Global defaults**. Both global defaults start disabled.

1. Choose **Create factory** to install the [starter](starter/factory.yaml) in the app’s data directory under `global/factory/`. It uses Codex, with a plan, an approval gate, implementation and review. Use **Edit in Studio** to customize it. You can also put a complete supported factory with its workers in that folder and choose **Reload**.
2. Select **Projects without a factory** to let a project definition win, or **All projects** to override local definitions for new threads. **Project factories only** turns sharing off. An invalid project factory blocks fallback so errors remain visible. The offline example always uses its own workflow.
3. Independently, edit **Global CLAUDE.md**, enable it and choose **Save defaults**. Factory Code stores the text in `global/CLAUDE.md` and the preferences in SQLite. It leaves Claude Code’s own user settings and your repositories untouched.

For new live threads, including direct conversations, both CLI adapters receive the enabled global instructions followed by any root-level project `CLAUDE.md`. The prompt gives project rules priority. The files are read from disk, including uncommitted changes, and must be regular files up to 64 KiB each. Native CLI configuration can also apply. Review the sources before confirming a run. Keep secrets out of these files. Each thread stores its own plaintext snapshot in SQLite for approvals and follow-ups.

## Use your own repository

Choose **Add project**. Enter a trusted Git root with an initial commit, or select it in the desktop picker. A factory in a folder without Git can be inspected. Execution needs a Git root. The app searches for exactly one of `factory.yaml`, `factory/factory.yaml`, `.factory/factory.yaml` and `.github/factory/factory.yaml`. The subfolders are discovery conventions. The containing folder is always the factory root.

Use **New thread** for a fresh worktree from committed HEAD. A project without a local or inherited factory runs a direct conversation. If a factory is present, **Factory defaults** uses each worker's configured harness and model. Choose Codex or Claude Code to override the harness for this run. The optional model input uses a CLI model identifier. Sign in with the installed provider CLI first. Settings checks executable availability only.

The first live request and follow-ups require confirmation. Real agents can read files, edit the worktree and use their configured tools. A worktree separates Git changes but offers no OS sandbox. Only open trusted repositories. Model calls can transmit content and incur charges. Codex uses workspace-write. Claude Code uses acceptEdits. Both adapters use noninteractive CLI processes. A process has a ten-minute timeout. A blocked tool or authentication error may require a new request.

Review the run's workspace menu to locate its branch, worktree and base. Use Git there to commit or integrate the changes. Factory Code does not push, merge, or remove worktrees automatically. Removing a project deletes its local history while keeping the files. To remove an unused worktree, inspect it for changes first and use Git's normal worktree removal procedure.

## Choose where a task runs

Start a **New thread** and open **Local** in the composer. Each thread starts locally. The picker preserves your draft when you switch targets. You review the destination before starting work. The thread retains that destination in history.

- **Local** creates a new Git worktree. Choose the project factory or **Direct agent**. When the local engine cannot execute the factory, you can still use an installed Codex or Claude Code CLI directly in a trusted Git project. Direct mode skips the factory’s stages, approvals, network rules and secret setup. It retains applicable CLAUDE.md instructions. A broken instructions file or missing Git checkout can still block a run.
- **GitHub Actions** runs a published workflow. It appears when Factory Code detects the Sketchcast convention or a configured workflow with a task input. See below for both setups.
- **A connected runner** uses another machine’s Git checkout, agent installation and credentials. Use **Settings → Environments** or **Environments** in Studio to connect a runner and link additional projects.

### Connect another machine

This is an opt-in, single-user service for machines you control. A runner token grants access to launch agents, view results and control runs across all registered checkouts. Use a separate account and token for each trust boundary. Keep the runner private. Never expose the desktop server as a runner.

1. Install Factory Code and its dependencies on the other machine. Prepare a trusted Git checkout with an initial commit and sign in to the agent CLI on that machine. Supply a high-entropy secret of at least 32 characters as `FACTORY_CODE_RUNNER_TOKEN` through your environment or secret manager. Keep it out of Git.
2. Run the following in the Factory Code directory on that machine. Replace the path with the absolute path of the project. The project key is your choice.

   ```sh
   export FACTORY_CODE_RUNNER_PROJECTS='{"app":"/srv/projects/my-app"}'
   pnpm runner
   ```

3. The runner listens on `127.0.0.1:4548` by default. Use a private HTTPS reverse proxy or a tunnel such as `ssh -N -L 5548:127.0.0.1:4548 you@your-machine`. Set `FACTORY_CODE_RUNNER_PORT` to change the listening port. The service uses a separate SQLite store and worktrees under `~/.factory-code-runner` or `FACTORY_CODE_RUNNER_HOME`.
4. On the desktop computer, supply the same secret under a dedicated variable such as `FACTORY_CODE_TOKEN_TEAM` before starting Factory Code. In the relevant project, choose **Local → Add environment**. Enter a name, the HTTPS origin or tunnel URL such as `http://127.0.0.1:5548`, the variable **name** and project key `app`. Choose **Verify and connect**. SQLite stores the variable name and project mapping. The desktop removes connection tokens from its server environment before launching agent processes.
5. Choose the runner from **Local**, compose a task and select **Review remote run**. Inspect the remote branch, commit and model access. The service uses its checkout as it stands. It does not pull or upload local files. Full factory runs require matching manifests, workers, skills and stage prompts. Recheck with **Verify and link** after changing the checkout or installing another CLI.

Activity, stage decisions, approvals, status and diffs sync back to the thread. Active runs refresh every three seconds while the desktop server is online. Approval and Stop go to the runner. Changes remain in the runner’s worktree. Start a new thread for another task. The client never retries a submission automatically.

A private server or cloud service can host this same runner. Provision the checkout, persistent storage, credentials and network access separately. For example, configure [Claude Code on Amazon Bedrock](https://code.claude.com/docs/en/amazon-bedrock) on the runner before starting it. Factory Code reports the Bedrock setting when `CLAUDE_CODE_USE_BEDROCK=1`. It does not provision AWS resources or verify model access.

### Project configuration

These optional settings are a Factory Code extension to Open Factory Spec 0.1. Studio provides YAML completion and field descriptions. They never install a runner, specify credentials or automatically select a remote target.

```yaml
x-factory-code:
  environments:
    allow: [local, github, "Studio Mac"]
    recommend: "Studio Mac"
  github:
    workflow: factory.yml
    input: task
```

Omit `allow` to offer all linked targets. The names `local` and `github` are reserved. Custom names match the environment name in Settings. The allow list controls this app’s factory choices and remote submission. Direct local conversations stay available. These settings are user interface and routing preferences, not a substitute for access controls on the host.

### GitHub workflow input

Use the optional `github` section above when a project has a workflow under `.github/workflows/` that accepts a task through [workflow_dispatch](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event). The named input must accept text. Any other required inputs need defaults. The GitHub CLI account needs workflow write access. Verify the default branch and task in the confirmation dialog. **Run workflow** sends that input directly to GitHub without creating an issue. The thread tracks the returned run ID and links to the Actions logs. Workflow inputs can appear in logs. Keep credentials out of requests.

### Sketchcast issue trigger


Factory Code recognizes the [Sketchcast workflow](https://github.com/alexanderop/sketchcast/blob/main/.github/workflows/factory.yml) convention. The project needs a local factory, a GitHub.com `origin` and a `.github/workflows/factory.yml` that handles labeled issues and checks for `factory:go`. The trigger is specific to this workflow and is separate from the Open Factory Spec.

1. Install GitHub CLI and sign in with `gh auth login` as the repository owner. The published workflow must be active on the default branch, with issues enabled and the `factory:go` label available.
2. In **New thread**, select the project and switch **Local** to **GitHub Actions**. You can also choose **Run on GitHub Actions** in project Studio.
3. Enter a task with its title on the first line and details below, or enter only an existing issue number such as `#123`. **Review cloud run** checks the account, repository, workflow and issue without publishing anything. Confirm the repository visibility, branch and exact issue text. New issues in public repositories are public.
4. **Create issue and run** creates the issue, then applies `factory:go`. **Label issue and run** applies the label to the reviewed open issue. Issues already running or awaiting review cannot be submitted again. GitHub runs its published workflow with its own credentials. It can incur costs, push branches and create pull requests. Local files, Studio edits and global instructions are excluded.

The thread stores the issue link in SQLite. **Requested** means GitHub accepted the label. Factory Code looks for Sketchcast’s status comment from GitHub Actions and links the workflow log and pull request when available. It checks every 25 seconds while open, resumes active checks after restart and offers **Refresh status**. If submission is unconfirmed, check GitHub before retrying. Factory Code never resubmits automatically. Cancel a remote run on GitHub.

## Architecture

The UI and server share [workspace contracts](shared/contracts.ts) and the two server processes share the [runner protocol](shared/runner.ts). These Effect schemas define what can cross a process boundary. Decode incoming data in the adapter that receives it.

### Following a request

1. The [composer](src/features/threads/Composer.ts) sends `Msg.Submit`. The [thread update](src/features/threads/update.ts) checks the selected environment and confirmation state. It can change the model or issue a [Request command](src/app/ports.ts).
2. The [HTTP adapter](src/adapters/http.ts) submits the action. The [server endpoint](server/adapters/http/workspace.ts) validates it and calls the engine. A local start goes through [run dispatch](server/features/runs/service.ts) and [stage execution](server/features/runs/execution.ts).
3. The server persists each change. The workspace subscription delivers `Msg.Live` snapshots to the [root update](src/app/update.ts). The command separately returns `Msg.Done` or `Msg.Error` so the UI can finish the pending interaction. Keep thread history in the snapshot and unsent drafts in the UI model.

### Adding a feature

Keep related views, update handlers and helpers together under [src/features](src/features). Put shared state in the [workspace model](src/app/model.ts). Keep state used by one component local to it. Feature updates use `Workspace.update` and return model changes or commands. [The browser entry point](src/main.ts) supplies command implementations and event streams. A [Story test](tests/workspace.test.ts) can send the same messages and resolve commands without a browser.

Server features depend on the operations in [server/ports.ts](server/ports.ts). For example, execution needs to read and save runs, invoke a worker and collect a diff. The [application layer](server/application.ts) declares those dependencies. [The server wiring](server/engine.ts) supplies concrete implementations and scopes SQLite to the engine lifetime. The [execution test](tests/execution.test.ts) supplies an in-memory journal and a deterministic agent. [Boundary tests](tests/architecture.test.ts) catch imports from feature code back into adapters.

### Responsibilities

| Component | Responsibility |
| --- | --- |
| [Factory reader](server/adapters/projects/factory.ts) | Parse YAML and worker frontmatter, validate against pinned upstream JSON schemas, resolve stage files and scoped skills, check workers, routes and reachability. |
| [Runs](server/features/runs/service.ts) | Dispatch actions, enforce approval and cancellation rules, and recover interrupted runs. [Execution](server/features/runs/execution.ts) owns scoped fibers, stage handoffs and ordered route selection. |
| [SQLite store](server/adapters/sqlite.ts) | Persist project and run snapshots and append events transactionally with Node's SQLite driver. |
| [Git workspace](server/adapters/workspace.ts) | Inspect repositories, create Git worktrees and collect diffs. |
| [Agent CLI](server/adapters/agents/cli.ts) | Invoke local workers. [Output decoding](server/adapters/agents/provider-output.ts) collects reports and abbreviated tool activity. |
| [Remote runs](server/features/runner/service.ts) | Verify connected checkouts, confirm requests and synchronize threads with the [private runner](server/adapters/http/runner.ts). |
| [GitHub Actions](server/features/cloud/service.ts) | Confirm submissions, save issue references and track remote status using the [GitHub CLI adapter](server/adapters/github.ts). |
| [Local API](server/adapters/http/workspace.ts) | Same-origin JSON commands validated with Effect Schema, loopback-only server, server-sent state updates. |
| [Effect UI](src/app/Workspace.ts) | Connect the model, update handlers, subscriptions and view. [Action results](src/app/actionResult.ts) map completed requests to model updates. |
| [Workspace views](src/features/threads) | Compose the sidebar, thread list, transcript and composer in the [workspace shell](src/app/view.ts). [Blueprint](src/features/studio/blueprint.ts) renders the graph and selected stage details. |
| [Shared components](src/components) | Use [view functions](src/components/controls.ts) for stateless controls. Use `Html.component` for local state such as [patch expansion](src/components/Patch.ts) or typed events such as [approval decisions](src/components/Approval.ts). |

[Tailwind CSS 4](vite.config.ts) utilities use the `tw:` prefix. Shared colors and control sizes come from the [theme](src/style.css). Keep utility names complete in TypeScript so Tailwind can discover them during the build. The workspace layout, editor and blueprint retain their own CSS.

New installs use `~/.factory-code/factory-code.sqlite`. Existing installs keep `~/.foundry-local/foundry.sqlite` and their worktrees in place. The former `FOUNDRY_HOME` and `FOUNDRY_PORT` settings remain valid. SQLite stores prompts, factory snapshots, reports, diffs and notes in plaintext. Keep that folder private. No remote sync or hosted accounts are included. The server loads full snapshots for this small local prototype.

## Supported scope

- The [vendored spec and schemas](vendor/open-factory-spec/SPEC.md) are from [Warp revision a2e08ab](https://github.com/warpdotdev/open-factory-spec/tree/a2e08ab586c0c962b19a74cec89781c8bd6f88fa), with [the upstream license](vendor/open-factory-spec/LICENSE). The local interpreter implements a subset of v0.1.
- Flat stages, inline or file-based prompts, one foreman, per-worker Codex and Claude Code harnesses, worker-scoped skill overrides, and report handoffs are supported. Skills are included as text. Providers receive recent handoff context rather than a persistent native session. Follow-ups reuse the worktree and start the blueprint again.
- Stage transitions can target sibling stages or `end`. Start must target a stage. The graph must contain a path from Start to End. Disconnected stages and loops are allowed. The foreman evaluates natural-language conditions and reports matching rule numbers. Factory Code chooses the earliest match in YAML order and stops on an invalid reply or no match. The local execution limit is 32 transitions per uninterrupted pass.
- A single approve/reject gate per stage is supported. The literal condition “Manual review requested” always requests a review in this interactive client. Reject stops execution. Other conditional gates, nested scopes and factories without a blueprint cannot execute. Previously completed steps before a pending gate are not repeated. In-flight local runs left by server shutdown become interrupted and need review.
- Unsupported runners, setup commands, network policies, declared secrets, MCP setup and external repositories block local execution. Automations, benchmarks, scorers, webhooks, native T3 server integration, PR operations, an embedded terminal and complete T3 feature parity are outside this first version.

## Verification

Run `pnpm lint` for Oxlint with the [anti-slop](tools/oxlint/anti-slop/UPSTREAM.md) and Effect rules. The same lint check runs first in `pnpm check`. Keep `oxlint` and `@oxlint/plugins` at the same exact version when upgrading.

Run `pnpm exec playwright install chromium` if Chromium is missing. Run `pnpm check` for strict TypeScript checks, Vitest integration tests, the production build and the Playwright browser journey. The browser suite includes a second runner process and checks remote dispatch, approval after restart, cancellation and local fallback. Run `pnpm test:desktop` for an Electron smoke test. These tests use disposable data directories, real Git and SQLite and deterministic CLI fixtures. No live model account is needed.

To test the Sketchcast integration, run `pnpm test:sketchcast /path/to/sketchcast` with a local checkout. The browser test copies the manifest, stages and workers into a temporary project and walks the intake, small feature, rework, escalation, blocked and shipping paths. A simulated GitHub CLI exercises cloud confirmation, cancellation before submission, new and existing issues and status recovery without publishing anything. Sketchcast’s `x-sketchcast` playbooks, size overrides and CI commands belong to its own runner. Factory Code displays the standard blueprint and offers a local direct agent or the published GitHub workflow. The test verifies both paths using deterministic CLI fixtures.
