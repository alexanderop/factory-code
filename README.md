# Factory Code

An unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code) with a bundled Factory plugin for Open Factory Spec 0.2.0. Factory Code is independent of T3 Tools, Inc.

Product analytics, relay tracing, and mobile crash reports are off by default. See [Product usage data and diagnostics](docs/user/telemetry.md) to opt in.

## Run locally

Use the repository's [Vite+ setup](docs/operations/00_development.md#first-checkout) and pnpm.

```sh
vp i
vp run factory:install
vp run dev
```

Open the pairing URL printed by the dev runner. For the Electron development shell use `vp run dev:desktop` instead. The local launcher keeps this checkout's T3 data under `~/.factory-code-t3` and factory data under its `factories/` subdirectory by default. To test with fresh data, pass `--home-dir` pointing to an empty directory. Linked worktrees have a separate home. Stop the launcher before changing modes.

### Using Factory

Try the [Mini Linear playground](playgrounds/mini-linear/README.md) for a reusable issue board, an intentionally broken project and scripted Factory runs that need no model account.

1. In a local Git project with a commit, click **Direct agent** beside the model picker. Choose **PStack**, **Project factory** or **Global factory**, then send a text prompt to start a new local run with Factory’s worker and permission defaults. PStack needs no files installed. Subfolder projects use the Git repository root.
2. For attachments, custom models, runner trust or a saved project preference, select **Open factory draft** in the same menu. This copies only the prompt text. Add files in that draft and review **Workflow** before sending. Configure shared defaults in **Settings → General → Factories → Global defaults**. Ordinary T3 chats start with **Direct agent**.
3. Choose **Factories → Blueprints → Open Studio** to edit stages, routes or YAML. **Design with agent** creates a reviewable proposal. For a live run, switch between **This run** and **Blueprint** in the inspector. Expand a stage to inspect its worker, timing, hooks and route. **YAML** shows the definition used by that run. On failure, review **Changes** before retrying a worker or resuming a checkpoint.
4. For local Codex and Claude workers, **Choose models** opens T3’s picker for matching default providers. **Use worker defaults** keeps each worker’s configured model. **Runner options** includes custom CLI models, reasoning effort and comparisons.
5. Choose **Back to chat** to continue other work. Open **Agent activity** and select **Needs you** for questions, approvals and unread results, or **All runs** for recent history and active work. Select a row to inspect the run. At an approval gate, enter an optional reason and click a choice, or press its number and confirm with Enter. **Evaluations** compares benchmark results for project factories.

The [factory workspace guide](factory-workspace/README.md#use-pstack-without-creating-a-factory) covers defaults, hooks, evaluations, design, recovery and runners. The integrated workspace uses the existing local factory engine and its own thread history. Its agent CLIs must be installed locally. The integration is enabled for local web and desktop development, with CloudWatch disabled. Shared dev URLs, mobile clients and packaged T3 releases do not include the local factory host.

### Running without Factory

After `vp i`, run `T3CODE_DISABLED_PLUGINS=factory vp run dev` (or `dev:desktop`). This skips the Factory build and process, hides its controls, and leaves saved data in place. The standalone workspace install is optional in this mode. Restart without the variable to enable Factory again. If Factory fails to start, check the launcher warning, run `vp run factory:install` and restart. A stopped Factory service leaves T3 chat available.

## Update from T3 Code

Keep this project's Git remote as `origin`. The update commands fetch T3's main branch into `upstream/main` even in a fresh clone. Preserve the merge commits so Git can identify changes already integrated.

```sh
pnpm run upstream:check
git switch -c sync/t3-YYYY-MM-DD
pnpm run upstream:sync
vp i
vp run factory:install
vp run factory:check
vp run factory:smoke
```

The check prints incoming commits and previews conflicts without changing the working tree. Sync expects clean tracked files and stops before merging if the preview found conflicts. To resolve those manually on the sync branch, run `git merge --no-ff upstream/main`. Review the merge and run the checks before incorporating the branch. Neither command pushes anything. The optional [daily GitHub workflow](.github/workflows/factory-upstream.yml) exercises incoming merges in a disposable checkout with read-only permissions.

The factory workspace has its own lockfile and verification scripts. For browser journeys install Chromium once with `cd factory-workspace && pnpm exec playwright install chromium`. The smoke test uses disposable homes. It checks a T3 replay with the plugin disabled, then enables Factory to verify draft handoff, defaults and approval recovery.

Prefer T3 Code’s native controls and services when extending the port. Expose shared capabilities through the plugin host and keep workflow decisions in Factory. For example, T3’s Ask Questions panel collects stage answers. Factory decides whether those answers save a decision, continue a stage or restart Intake.

The [plugin host](packages/plugin-host/src/web.tsx) connects the [T3 web adapter](apps/web/src/plugins/index.tsx) to [Factory’s contributions](plugins/factory/src/web.tsx). Only bundled code can register. The [local launcher](scripts/lib/local-plugins.ts) starts [Factory’s service](plugins/factory/src/service.ts) and advertises its loopback origin to the matching web client. Studio and the runner remain in the standalone workspace behind the [workspace adapter](factory-workspace/src/adapters/factoryHost.ts).

---

## Upstream T3 Code documentation

The following installation and distribution links refer to upstream T3 Code.

<p align="center">
  <a href="https://t3.codes">
    <img src="./assets/prod/t3-black-web-icon-192x192.png" width="80" height="80" alt="T3 Code logo" />
  </a>
</p>

<h1 align="center">T3 Code</h1>

<p align="center">The open-source control plane for coding agents.</p>

<p align="center">
  <a href="https://t3.codes/download"><strong>Download</strong></a> ·
  <a href="https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824">iOS</a> ·
  <a href="https://play.google.com/store/apps/details?id=com.t3tools.t3code">Android</a> ·
  <a href="https://app.t3.codes">Web</a> ·
  <a href="./docs/README.md">Docs</a> ·
  <a href="https://discord.gg/jn4EGJjrvv">Discord</a>
</p>

<p align="center">
  <a href="https://t3.codes">
    <img src="./.github/readme/hero.webp" width="100%" alt="T3 Code on desktop with a finished Claude thread, next to the phone app asking to approve a command from Codex" />
  </a>
</p>

T3 Code runs the coding agents on your machine and gives them one fast interface. Start a thread at your desk, then approve the next step from your phone.

It works with Claude Code, Codex, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent. If an agent is set up on your computer, T3 Code can control it.

## What you get

- **Your subscriptions.** T3 Code does not resell tokens. It drives the agents you are already signed in to.
- **Every agent in one place.** Change models in the middle of a thread. Let Claude hand a task to Codex.
- **Desktop, web, and phone.** One server, and every client shows the same threads. There are apps for iOS and Android.
- **Remote ready.** Run agents on any machine. Connect over your local network, Tailscale, or [T3 Connect](./docs/user/remote-access.md).
- **Git built in.** Each thread can work in its own worktree. Review the diff, then commit, push, and open a pull request with one button.
- **Fast.** Performance is a feature here. We measure it, and we treat a dropped frame as a bug.
- **Open.** Source code is MIT licensed. If you don't like something, fork it under your own branding (see [Trademarks and forks](#trademarks-and-forks)).

## Install

### Desktop app

[Download T3 Code](https://t3.codes/download) for macOS, Windows, or Linux. You can also use a package manager:

| Platform       | Command                                                              |
| -------------- | -------------------------------------------------------------------- |
| macOS          | `brew install --cask t3-code`                                        |
| Windows        | `winget install T3Tools.T3Code` or `scoop install extras/t3code`     |
| Arch Linux     | `yay -S t3code-bin`                                                  |
| Nix            | `nix profile add github:NixOS/nixpkgs/nixos-unstable#t3code`         |
| Debian, Ubuntu | `.deb` from [Releases](https://github.com/pingdotgg/t3code/releases) |

If you haven't added the Extras bucket, run `scoop bucket add extras` before installing with Scoop.

### Command line

This installs the `t3` command. Run `t3` to start the server and open the web app.

```bash
curl -fsSL https://t3.codes/install.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://t3.codes/install.ps1 | iex
```

To try it once without an install, run `npx t3@latest`.

### Phone

Get the app from the [App Store](https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824) or [Google Play](https://play.google.com/store/apps/details?id=com.t3tools.t3code). Then follow [remote access](./docs/user/remote-access.md) to connect it to your computer.

### Sign in to an agent

T3 Code needs one agent that is installed and signed in. For example, install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`, or install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`.

[Provider setup](./docs/user/install.md#providers) has the steps for each agent. [Install T3 Code](./docs/user/install.md) covers nightly builds, AppImage, WSL, and NixOS.

## "Wait, what are you selling me?"

Nothing. We built T3 Code because we wanted the best possible development experience with agents. We were inspired by existing solutions like the Codex desktop app, Conductor, Claude Desktop and Cursor Glass, but none met our bar.

We wanted something performant, remote-ready, and truly open. If we ever go the wrong direction, we want you to have everything you need to fork the source code and build the tool that you want, under your own name and branding.

## Documentation

- [Install and first run](./docs/user/install.md)
- [Remote access from a phone or another machine](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [Connect outside agents over MCP](./docs/user/outside-agents.md)
- [FAQ](./docs/user/faq.md)

[All docs](./docs/README.md) has the full list.

## Contributing

We have limited review capacity. Small, focused fixes are the most likely to be merged. Features need an approved discussion first.

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) before you report a bug or open a pull request.
- Put feature requests in [Ideas](https://github.com/pingdotgg/t3code/discussions/categories/ideas).
- Build from source with the [development runbook](./docs/operations/00_development.md#first-checkout). The [architecture overview](./docs/internals/01_architecture.md) explains how it works.
- Get help in [Discord](https://discord.gg/jn4EGJjrvv).

## License

The source code in this repository is licensed under the [MIT License](./LICENSE).

## Trademarks and forks

The MIT license applies **only to the source code**. It does not grant any rights to T3 Tools, Inc.'s trademarks, branding, or trade dress, including the **T3 Code** name, wordmark, logos, and application icons.

If you fork, redistribute, or build on T3 Code's source code:

- **Use your own branding.** Replace the T3 Code name, wordmark, logos, and application icons in any public fork, redistributed build, website, package, or app store listing.
- **Be explicitly clear that your project is unofficial.** Do not use the T3 Code name, wordmark, logo, or branding in your own projects without making it unmistakably clear that your project is unofficial and not affiliated with or endorsed by T3 Tools, Inc.

Using our name, wordmark, logo, or branding in a way that suggests official status or affiliation is trademark infringement and unlawful. **Any project indicating or implying that it is an official version of T3 Code when it is not will be pursued to the full extent of the law.**

See [TRADEMARK.md](./TRADEMARK.md) for the full trademark and branding policy.
