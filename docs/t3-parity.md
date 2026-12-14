# T3 Code parity

Reference snapshot [6f35d512](https://github.com/pingdotgg/t3code/tree/6f35d512671ebe3d1b00b62d43bb1298da11ecdf), 2026-12-13. Compare behavior using the [user guides](https://github.com/pingdotgg/t3code/tree/6f35d512671ebe3d1b00b62d43bb1298da11ecdf/docs/user) and the web, desktop, server and mobile apps. Factory Code owns its implementation, data, API and Effect UI components. The reference checkout is disposable.

**Factory Code checkpoint** [fc8dd5e](https://github.com/alexanderop/factory-code/commit/fc8dd5e1046503dac7ec5d6091d3c385af62b8a8) · 2026-12-14

Jump to [remaining work by priority](#remaining-work-by-priority), [implemented features](#implemented-features) or [verification](#verification). Checked items cover the scope named. For example, local terminal splits work today, while remote terminals remain open.

| Feature area | What you can test now | What remains |
| --- | --- | --- |
| [Agents and sessions](#agents-and-sessions) | Codex, Claude Code, goals and saved sessions | Subagents, more providers, account setup and native forks |
| [Conversations](#conversations) | Threads, side chats, drafts, queues, skills and Markdown | Voice, plans, offline work and remote rewind |
| [Workspace](#workspace) | Worktrees, editing, previews, project actions and terminal splits | File management, multi-repo workspaces and remote terminals |
| [Git and pull requests](#git-and-pull-requests) | Commit, push, checkout, review, merge and PR watches | Pull, issue trackers, review replies, stacks and merge queues |
| [Browser and remote access](#browser-and-remote-access) | Chromium previews, annotations and paired runners | Tunnels, persistent profiles, hosted relay and mobile clients |
| [Automation and usage](#automation-and-usage) | Factory Studio, review gates, usage and cost reports | Scheduling, external agents, live quotas and usage imports |
| [Appearance and distribution](#appearance-and-distribution) | Themes, fonts, shortcuts and command palette | Localization, onboarding, installers and updates |

## Remaining work by priority

This is a proposed order based on how often a feature helps with coding and which other features depend on it. P1 comes first. Each checkbox can cover several related capabilities.

[P1 · 9 items](#p1-core-coding-workflows) | [P2 · 18 items](#p2-daily-development-and-review) | [P3 · 15 items](#p3-connected-workspaces-and-integrations) | [P4 · 12 items](#p4-mobile-media-and-customization)

When a feature works, move it to [Implemented features](#implemented-features) and link its test under [Verification](#verification). Leave any unfinished scope here.

### P1 Core coding workflows

Start with agent setup and permissions, then make it easier to delegate, recover interrupted work and finish changes in one workspace.

**Agent setup and delegation**

- [ ] Configure sign-in, multiple accounts, secrets and MCP servers in the app.
- [ ] Resolve the difference between Factory Code’s permission defaults and T3’s Full access default.
- [ ] Delegate work to subagents and manage their progress.

**Session recovery and change inspection**

- [ ] Resume interrupted ordinary turns natively and hand off native sessions between environments.
- [ ] Fork and roll back provider sessions natively.
- [ ] Expose complete tool payloads and snapshots for each individual edit.

**Files, terminals and Git**

- [ ] Create and move files from the workspace UI. Support larger documents, more binary formats and read-only files outside the workspace.
- [ ] Add remote terminals, right-panel tabs and running server controls.
- [ ] Publish to a new remote and pull changes from the UI.

### P2 Daily development and review

Make longer sessions, repeated tasks and pull request reviews easier once the core workflows are in place.

**Provider support and permissions**

- [ ] Add ACP and other provider drivers.
- [ ] Discover account-specific Claude capabilities and refresh local and remote models automatically.
- [ ] Support managed policy limits, permission changes during a turn, session policy changes and rules for additional providers.
- [ ] Add MCP elicitation and editing of supported approval rules.

**Long conversations and editing**

- [ ] Support provider-native compaction, idle compaction and configurable always-visible context usage.
- [ ] Complete provider command catalogs, managed and synced plugin discovery and Claude background tool handling.
- [ ] Add suggested prompts, inline completion, voice input and plans.
- [ ] Reference linked environments, inline attachments, terminal excerpts and selected preview regions.
- [ ] Add a code language picker and syntax colors in the composer, more highlighting languages and attachment undo.
- [ ] Make task boxes interactive in drafts and replies.

**Worktrees and shells**

- [ ] Add scratch cleanup policies, terminals for drafts and idle shell detection.
- [ ] Add sparse checkouts, submodule preferences, branch selection and cleanup controls.
- [ ] Customize worktree layouts, setup on workspace moves, arbitrary key bindings and preview readiness checks.
- [ ] Follow shell directory changes, support external file links and expand shell-specific integration.

**Pull requests and automation**

- [ ] Add review guides, replies, conversation resolution and custom review URLs.
- [ ] Check out in the original folder and update branches from forks.
- [ ] Support auto-merge, merge queues and stacked PRs.
- [ ] Schedule runs and build T3-style automations.

### P3 Connected workspaces and integrations

Build on paired runners to work across machines, connect external services and manage shared installations.

**Remote workspaces and threads**

- [ ] Add remote file access and multi-repository workspaces.
- [ ] Run actions remotely and support agent-initiated worktree permission requests.
- [ ] Extend side chats, forks and workspace recovery to remote threads.
- [ ] Add cross-machine groups, agent-managed groups, offline changes and per-environment rules.
- [ ] Add offline queues, cross-device links and remote rewind.
- [ ] Discover models across environments and search beyond recent PRs.
- [ ] Access full remote workspaces through a hosted relay, pair devices and share guest links.

**Browser workflows**

- [ ] Add native desktop tabs, a floating browser, remote previews and tunnels.
- [ ] Persist and import profiles, choose default browser, link and search behavior, and control zoom.
- [ ] Add region annotations, recording overlays and settings, and permissions per project and environment.

**Integrations and distribution**

- [ ] Integrate issue trackers and additional Git hosts.
- [ ] Expand watches to older feedback and transient events. Add remote sharing and offline review.
- [ ] Connect external agents, continue native sessions in automations and expose public client interfaces.
- [ ] Add pricing catalogs, premium adjustments, live subscription quotas, account deduplication and reset credits.
- [ ] Add diagnostics, policy controls, installers and updates.

### P4 Mobile, media and customization

Expand device and file support, then fill in the remaining preferences and specialized workflows.

**Mobile and media**

- [ ] Add mobile clients, push notifications and a background service.
- [ ] Support mobile touch selection.
- [ ] Support mobile transfers, native video input, additional preview controls and provider-specific limits.
- [ ] Add Office document, ebook and disk image previews and cross-platform HEIC conversion.
- [ ] Render Mermaid diagrams and embedded media, and highlight words during read-aloud playback.

**Personalization and migration**

- [ ] Support thread pop-out windows and migration from earlier T3 versions.
- [ ] Add commit links and commit message preferences.
- [ ] Add environment themes, CLI publishing, full syntax imports, custom CSS and backgrounds.
- [ ] Add mobile platform themes, panel closing transitions and composer context styling.
- [ ] Add languages, layout and focus preferences and onboarding.

**Usage history and reporting**

- [ ] Import external history with independent retention controls.
- [ ] Support usage hubs, HTTP sources and mobile widgets.

## Implemented features

### Agents and sessions

#### Providers and models

- [x] Run Codex and Claude Code through their installed CLIs, including per-worker routing.
- [x] Change provider or model between turns. Save custom model names and IDs, direct chat defaults and per-project model and reasoning defaults.
- [x] Browse bundled or refreshed Codex catalogs and Claude aliases. Filter models and change reasoning effort for comparisons, queued messages and drafts.
- [x] Start several local models from the same base commit.

#### Session continuity and goals

- [x] Opt into native sessions for local and paired direct chats. Reopen compatible sessions after restarts, inspect session receipts and recover missing sessions.
- [x] Restart an agent session from the palette or conversation context while keeping the draft and portable history.
- [x] Switch providers with bounded history, structured Codex messages, interrupted replies, activity outcomes, optional command excerpts and retrieval of omitted messages.
- [x] Use `/context`, `/compact` and `/clear` locally and on updated runners. Queue summaries and resets, retain summaries across restarts and inspect reported context usage.
- [x] Set, inspect, replace, queue and clear multi-turn goals. View Claude retry feedback and pause or resume Codex goals, including queued resume and compatible original-thread resume.

#### Permissions

- [x] Select Supervised, Auto-accept edits, Auto or Full access for local and paired agents. Set local defaults and project overrides. Runners opt into Full access.
- [x] Review pending tool requests, allow or deny, handle Codex turn and session decisions, cancel and recover pending approvals after reload.

### Conversations

#### Threads and triage

- [x] Create project and scratch threads, keep isolated drafts, promote scratch folders, move local threads and recover missing folders.
- [x] Open concurrent local side chats with quoted text, share them with the parent and choose a panel or main view.
- [x] Fork from earlier replies, group related threads, merge findings back once or start fresh in an existing checkout.
- [x] Search messages, projects, branches and linked PRs, including quoted phrases. Rename, pin, archive and revisit threads.
- [x] Organize groups and project folders, reorder rows across tabs, resize the sidebar and use drag, touch, keyboard, range selection and undo.
- [x] Keep multiple drafts per project or group, navigate and recover discarded drafts, start in the background and send to the next thread.
- [x] Use the inbox, approvals, persistent unread state, bulk read controls, next unread, browser and Electron notifications, banners, sound and badges.
- [x] Settle, reopen, snooze or wake threads. Configure inactivity rules and exemptions, the Working section and settled pagination.

#### Composer and activity

- [x] Send prompts up to 120,000 characters, queue, reorder, edit, pause, prioritize and steer local and paired turns. Choose follow-up behavior per device.
- [x] Answer blocking and asynchronous questions with individual drafts and attachments, dismiss requests and send explicit follow-ups.
- [x] Recover drafts across tabs and reloads, recall prompts, stash text, cite replies and add approval notes.
- [x] Share local prompt and thread links, import T3 prompts and open GitHub PR links in existing threads or new worktree drafts.
- [x] Discover and invoke local and paired Codex and Claude skills from the Effect UI slash menu, control visibility and edit queued skills.
- [x] Inspect grouped commands, edits and searches with bounded output, visibility controls, in-thread search, diff filtering and screen reader announcements.
- [x] Use **Edit from here** locally to recover prompts and files, with optional reviewed restoration in an exclusive worktree.

#### Context

- [x] Mention local files, projects, threads and known models. Use GitHub PR suggestions, review comments, browser element annotations and clickable references.
- [x] Paste or drag thread links and grant scoped `read_thread` access for a turn.

#### Markdown editor and agent responses

- [x] Edit Markdown with formatting, lists, task boxes, quotes, headings, rules, fenced code, selection wrapping, per-draft undo and a plain-text option.
- [x] Stream Claude and opt-in Codex replies, follow paired previews, reconnect during a running stage and identify incomplete replies.
- [x] Render replies and side chats with Markdown, highlighted code, optional math, footnotes, tables, CSV or TSV export, citations and web or local file links.
- [x] Search and copy source, jump to file ranges and columns, and display sandboxed interactive HTML cards with live theme updates.

### Workspace

#### Projects, files and diffs

- [x] Create or clone projects, open plain folders, initialize Git and run agents in separate worktrees.
- [x] Find paths, browse folders, edit and search text with CodeMirror, collapse the file list and keep the conversation beside files.
- [x] Preview unsaved Markdown, HTML, JSON, delimited data and code.
- [x] Compare branches and turn checkpoints, switch between split and unified diffs, search across files, review line ranges and jump from patches to files.

#### Attachments and previews

- [x] Pick, paste or drop files, handle large text pastes and desktop folder paths, resize images, edit queued files and cancel transfers.
- [x] Pass local files and Codex images to agents. Upload to authenticated paired runners with progress, receipts and cross-tab cancellation.
- [x] Search, copy and download text, code, JSON, Markdown, static HTML and media. Filter, page and sort CSV and TSV tables.
- [x] Read PDFs with local password entry, search, zoom, rotation and page navigation.
- [x] Browse ZIP, JAR, TAR and gzip contents, open encrypted ZIP entries, search members and preview or download individual files.
- [x] Inspect read-only SQLite snapshots with paging, sorting, filtering, generated columns, exact integers and export.

#### Project actions

- [x] Define ordered local commands with icons and shortcuts, review and import `t3.json` scripts, and launch actions from the palette or thread.
- [x] Use action terminals and previews, blocking or background worktree setup, optional PR checkout actions, stop-on-settle and serialized cleanup with failure logs.

#### Terminal

- [x] Use local terminal groups with up to four panes each, horizontal and vertical splits, rotation, detaching, resizing and per-thread layouts.
- [x] Discover shells across tabs, reconnect with up to 5,000 lines and 8 MiB of output, restart or kill shells and use fish startup flags.
- [x] Navigate by keyboard, open web and wrapped workspace links at precise locations and insert selected text into drafts.

### Git and pull requests

#### Source control and issues

- [x] Stage, unstage, commit, inspect history, push and create draft or open GitHub PRs.
- [x] Start GitHub Actions factory requests and track their status.

#### Pull requests

- [x] Browse GitHub repositories with saved filters, inspect status, checks, commits and discussions, search diffs and track viewed files.
- [x] Draft line and range comments, request reviewers, submit review decisions and merge with revision checks.
- [x] Find a PR by URL or checkout snippet, open an isolated worktree, link a thread and push updates to same-repository branches.
- [x] Link multiple PRs, match branches, choose the primary PR and settle on confirmed closure or merge with manual overrides.
- [x] Watch PRs with automatic agent follow-ups, MCP linking, watch suggestions and stop requests.

### Browser and remote access

#### Browser

- [x] Use per-thread Chromium tabs, navigation, terminal link discovery, find, viewport presets, rotation and appearance controls.
- [x] Inspect the console and accessibility tree, annotate elements, capture PNG and WebM, share MCP browser tools and take manual control.

#### Access

- [x] Run the app on loopback or in Electron and connect private paired runners.

### Automation and usage

#### Automation

- [x] Edit and execute Open Factory Spec workflows in Factory Studio, review gated stages and dispatch GitHub Actions.

#### Usage

- [x] Inspect per-turn and aggregate Codex and Claude usage, worker breakdowns, cache hit rates, reported and custom costs and model mapping.
- [x] Filter charts from 24 hours to 90 days by environment, project and original model. View reported Claude limit events with `/usage-limits`.

### Appearance and distribution

#### Appearance

- [x] Choose light, dark or system mode per device, preview paired themes and customize six built-in palettes.
- [x] Import and export JSON, import T3 and VS Code colors, select fonts and sizes, reduce motion and update the editor, HTML cards and shell live.

#### Personalization and distribution

- [x] Use keyboard settings, the command palette and global defaults.

## Verification

- [Native sessions journey](../tests/nativeSessions.ts) checks Effect UI opt-in and opt-out, two server restarts, Codex and Claude session reuse, provider switches, a missing session on each CLI, per-request usage, `/clear` and palette restart with a draft. [Session tests](../tests/nativeSessions.test.ts) cover isolation across threads, permission and workspace boundaries, ambiguous failures and per-model deltas. [Paired input](../tests/runnerInput.ts) verifies runner-side restart and resume through queued and ordinary follow-ups while keeping provider IDs out of the desktop database. Local mock endpoints with the installed CLIs verified that earlier messages reached the model and the CLI kept its session ID. An interrupted Codex goal resumed on the original thread and completed. No production account was used.

- [Goal journey](../tests/goals.ts) covers the Effect UI command menu, Codex continuation, pause, reload, immediate and queued resume, replacement, Claude retry feedback, Stop, follow-up and mobile clear. [Protocol tests](../tests/providerGoals.test.ts) cover foreign updates, cumulative usage, a budget stop and unconfirmed Claude checks. [Engine tests](../tests/engine.test.ts) exercise restart, ordered objectives, stale actions, duplicate resumes and clearing a queued resume during other work. [Paired input](../tests/runnerInput.ts) checks goal progress, pause and clear across two processes. Installed Codex 0.177.1 and Claude Code 2.1.346 also ran against local mock endpoints. Codex completed in two native turns. Claude retried and ended its loop. Live provider accounts and billing remain unverified.

- [Paired input journey](../tests/runnerInput.ts) uses separate desktop and runner processes on loopback with Codex app-server and Claude Code fixtures. It checks runner permissions, pending approvals across a desktop restart, approval details excluded from desktop SQLite, allow, deny, cancellation, a mode change, loss of a waiting worker during a runner restart, a failed upload before submission, recovery and cancellation of a pending transfer from a second tab, file delivery from all input paths, preview recovery, steering, blocking questions, queue pause and edits, desktop restart, answering an open question in a new turn, ordinary follow-ups and retained previews. [Runner tests](../tests/environments.test.ts) exercise authentication, scoped uploads, stale input, single-use approvals, Full access restrictions, older clients and lightweight status updates. Separate loopback checks with a real runner, Codex 0.177.1 and Claude Code 2.1.346 used simulated model responses. Both CLIs created the temporary test file only when approved and reported a denial when refused. Public networks, proxy limits and real remote provider accounts remain unverified.
- [Questions journey](../tests/questions.ts) checks native Codex and Claude Code requests in Effect UI, separate answer drafts, side chat isolation, file delivery, reload, narrow screens, steering, explicit follow-ups, Stop and dismissal. [Protocol tests](../tests/questions.test.ts) cover the scoped MCP server, cancellation, foreign turns, secrets, unrelated permissions and limits. [Engine tests](../tests/engine.test.ts) check duplicate replies and restart recovery. Installed Codex in both modes and Claude Code also exercised `ask_user` and `AskUserQuestion` respectively against local mock endpoints. Native Codex input requests used fixtures.
- [Steering journey](../tests/steering.ts) checks both CLI protocols, rich and plain composer shortcuts, a narrow screen, per-device defaults, queued item selection, temporary Claude attachment copies, draft edits during delivery, refusal and completion races, and Stop during an unacknowledged message. [Engine tests](../tests/engine.test.ts) exercise stale tokens and revisions, concurrent edits, attachment verification, and SQLite restart. Local mock endpoints also received steered prompts through the installed Codex and Claude Code CLIs.
- [Permission tests](../tests/permissions.test.ts) exercise scope, cancellation, stale decisions, draft isolation and provider policy mismatches. The [permission journey](../tests/permissions.ts) drives simulated Codex and Claude processes through the browser, including concurrent requests, decline, access grants, provider switches and Stop. These tests make no model calls.
- [Streaming journey](../tests/streaming.ts) drives both CLI fixtures through Effect UI, checks live Markdown before the final response, reload, concurrent side chat isolation, app-server approval refusal, failure and Stop. It inspects SQLite for duplicate and premature writes. [Stream tests](../tests/streaming.test.ts) cover stale stages, coalescing, replay, limits, and filtering of non-text and nested Claude events. Local protocol smoke checks used Codex 0.177.1 and Claude Code 2.1.346 with mock HTTP endpoints. They exercised streaming and usage without production credentials. Codex also registered the Factory Code MCP tools and reported an intentionally interrupted stream after internal retries.
- [Appearance journey](../tests/appearance.ts) checks palette and keyboard commands, live OS mode, storage and cross-tab changes, JSON round trips, reduced motion, narrow layout, shell state and editor undo. [Palette tests](../tests/appearance.test.ts) cover built-in color contrast, invalid input, stale edits, and imported T3 and VS Code colors. [Workspace](../tests/journey.ts) and [Electron](../tests/desktop.ts) check that sandboxed HTML cards change color scheme without losing state.
- [Usage journey](../tests/usage.ts) checks both CLI fixtures, turn details, a live queue, local limit lookup, filters, keyboard controls, custom costs, model mapping and narrow layout. [Usage tests](../tests/usage.test.ts) exercise replayed and malformed events, cache accounting, time windows, pricing and environment filters. [Engine tests](../tests/engine.test.ts) check persistence after failure, restart and fork. Provider accounts and live billing remain unverified.
- [Activity journey](../tests/activity.ts) drives Codex and Claude Code CLI fixtures, holds an in-flight command open, inspects output and exit codes, switches visibility and announcement settings, reloads, searches hidden activity, filters a turn diff by file and checks the follow-up context. [Activity tests](../tests/activity.test.ts) exercise event decoding, clipping, redaction, interruption, display modes and status announcements.
- [Draft journey](../tests/drafts.ts) checks independent models and files, numbered shortcuts, browser storage, multi-tab edits, right-click discard, upload cancellation, undo, expiry and successful send. [Draft tests](../tests/drafts.test.ts) cover project filtering, removed groups, simultaneous edits and conflicts with replacement attachments.
- [Side chat journey](../tests/sideChats.ts) holds a parent CLI fixture open during a second request, checks the exact history boundary, passage drafts, both aliases, parent references, keyboard and mouse shortcuts, phone layout, the main view setting, unsaved file protection and deletion. [Engine tests](../tests/engine.test.ts) check SQLite restart, access limits, stale cleanup, moves, cancellation, archive undo and scratch deletion.
- [Fork journey](../tests/forks.ts) checks earlier and nested forks, preserved drafts, shared files, turn review, independent provider input, fresh threads and one-time merge back. [Engine tests](../tests/engine.test.ts) exercise conflicting transfers, restart, shared-folder writes, scratch promotion and checkpoint retention after project removal. [Handoff tests](../tests/handoff.test.ts) check UTF-8 limits, history paging beyond 512 KiB, preservation of the latest prompt, stage order and restricted access.
- The [compaction journey](../tests/compaction.ts) checks provider summaries, history isolation, context measurements, mobile, reload and rewind. [Engine tests](../tests/engine.test.ts) cover cancellation, failure, oversized results, queue order and restart. [Streaming](../tests/streaming.ts) and [runner](../tests/runnerInput.ts) journeys check live readings during active turns and paired session commands.
- The [handoff journey](../tests/handoff.ts) switches providers across a server restart, verifies the history summary on wide and narrow screens, checks optional tool details and invokes a real MCP client to read an omitted middle section. A simulated Codex rejection checks single-turn fallback. A separate paired runner check switched from Claude Code 2.1.346 to Codex 0.177.1 and back. Local mock endpoints verified that Codex received structured message roles and Claude received all four prior items in order. Persistent provider sessions and real model responses remain unverified.
- [Thread move journey](../tests/moves.ts) checks palette and context menus, project drops, preserved drafts and links, agent context, replacement shells, shared folder recovery, unsaved edits and fresh scratch space. [Engine tests](../tests/engine.test.ts) exercise restart, worktree isolation, earlier Git checkpoints and rejection of stale file saves, Git operations and follow-ups.
- [Scratch journey](../tests/scratch.ts) runs a local Codex CLI fixture in a new scratch folder, checks shell and editor access, mentions, follow-up, draft recovery, promotion, an empty first Git commit, deletion with retained files and reopening as a plain folder. [Engine tests](../tests/engine.test.ts) exercise SQLite restart, isolated folders, shared-folder concurrency, stale deletion, root restrictions, promotion and worktree creation after initialization.
- [Sidebar journey](../tests/arrange.ts) checks ordering across tabs and reload, mobile-width arrows, dragging into empty sections, range gestures, Escape, undo, moving headings and members, keyboard resizing and recovery from a hidden sidebar. [Order tests](../tests/triage.test.ts) exercise SQLite restart, stale targets, grouped moves, interrupted undo and return from Working.
- [Group journey](../tests/groups.ts) covers range selection, drag, context menus, collapse across reload, project folder and Working preferences, settled pagination, bulk operations, keyboard and button undo, expiry, isolated drafts and starting a grouped offline example with a gate. [Triage tests](../tests/triage.test.ts) exercise SQLite rollback, stale selections, undo conflicts, cross-project unpin, stable group order and inherited snoozes.
- [Notification journey](../tests/notifications.ts) exercises permissions, click-through, in-app banners, manual unread, reload, keyboard navigation and cross-tab clearing. [Electron](../tests/desktop.ts) checks badge and click routing through the preload bridge. Both simulate system delivery. Real OS notification display, audible sound and mobile push remain unverified. [Triage tests](../tests/triage.test.ts) cover stale visits, new approvals, snoozes and PR watch delays.
- [Triage tests](../tests/triage.test.ts) exercise local clock presets, timer expiry, early wake, pending work, PR closure, stale reads and archive visibility. [Engine tests](../tests/engine.test.ts) reopen SQLite with a snoozed thread and check approval versions. The [worktree journey](../tests/worktree.ts) covers settings validation, indefinite snooze, sidebar filters, reload, keyboard wake and pin restoration. Open shells conservatively block automatic settlement, including idle shells.
- [Model tests](../tests/models.test.ts) check catalog filtering, provider-specific effort validation, stale levels, SQLite persistence, multi-model drafts and partial checkout failure. The [model journey](../tests/models.ts) checks discovery and refresh with CLI fixtures, keyboard navigation, defaults, draft recovery, per-model reasoning arguments, worktree isolation and background starts. The [composer journey](../tests/composer.ts) verifies reordered queued turns retain their own reasoning overrides. [Engine tests](../tests/engine.test.ts) cover effort inherited from a historical reply. Discovery exposes CLI metadata and cannot establish account entitlements.
- [Skill tests](../tests/skills.test.ts) check provider metadata, literal examples, invalid paths, plugin activation, manual-only invocation and historical skill references. The [browser journey](../tests/skills.ts) exercises command selection inside a draft, committed definitions, provider routing, keyboard navigation, chat preferences and mobile input. The [paired journey](../tests/runnerInput.ts) checks runner-only discovery for a new conversation and a queued edit.
- [Context tests](../tests/context.test.ts) cover reference text, code samples, access limits and file boundaries. The [context journey](../tests/context.ts) uses local Codex and GitHub CLI fixtures. It checks rich and plain editing, preview, sidebar drag, link paste, stash and queued edits. A [real MCP client](../tests/context-client.ts) reads the selected thread, checks rejection of a different ID and confirms the tool disappears on the next unreferenced request.
- [Project action tests](../tests/actions.test.ts) cover import validation, stale settings, project isolation, SQLite persistence, cancellation and serialized cleanup. The [browser journey](../tests/actions.ts) uses real Git and shell processes, a local preview site and a fake Codex CLI to check import approval, shortcuts, launch order, background child termination and failed setup.
- [Terminal journey](../tests/terminals.ts) runs real shells in four panes and a separate group. It covers shared output across tabs, discovery in a fresh browser profile, stale workspace and wrong-session rejection, origin checks, resizing, detach, focus, shortcuts, phone width and reload. [Electron](../tests/desktop.ts) opens and closes a split with keyboard shortcuts. [Layout tests](../tests/terminal.test.ts) cover group membership, divider limits, invalid saved layouts, the server cap and fish environment choices. The interactive tests use /bin/sh.
- [Terminal link tests](../tests/terminal.test.ts) cover compiler and Python diagnostics, quoted file names, URLs, Windows paths, ranges and checkout boundaries. The [worktree journey](../tests/worktree.ts) clicks wrapped terminal output, checks the selected lines, edits the file and jumps to a column in the unsaved draft. Relative paths use the thread root.
- [SQLite tests](../tests/database.test.ts) check schema handling, exact integers, generated columns, blob sizes, limits, stale results and an active write-ahead log. The [database journey](../tests/database.ts) opens a workspace snapshot and an attachment, checks keyboard selection, page navigation, sorting, filtering, CSV and TSV outputs, narrow screens and recovery from damaged input. [Electron](../tests/desktop.ts) checks table selection and focus restoration. The viewer reads only the main file, so a separate log may contain newer changes.
- [Archive tests](../tests/archive.test.ts) exercise archive types, path filtering, workspace access, encrypted members, links, corrupt input and size limits. The [archive journey](../tests/archive.ts) covers file browsing, keyboard navigation, search, copy, downloads, SVG isolation, joined gzip streams, recovery and password entry at desktop and phone widths. [Electron](../tests/desktop.ts) opens a password-protected ZIP entry and an SVG.
- [PDF tests](../tests/pdf.test.ts) cover workspace access, rendering limits, zoom coordinates and literal search. The [browser journey](../tests/pdf.ts) checks page rendering, fit, zoom, rotated and split matches, original downloads, recovery from corrupt files, encrypted attachments and cleanup. [Electron](../tests/desktop.ts) opens and searches a local PDF attachment.
- [File preview tests](../tests/viewer.test.ts) exercise delimited data, JSON fidelity and line links. The [viewer journey](../tests/viewer.ts) runs in the Markdown journey and checks HTML isolation, formatting, copy, search, responsive layouts, review chips and editor undo after a local fixture follow-up. Electron checks static HTML isolation and bridge access.
- [Markdown tests](../tests/markdown.test.ts) exercise formulas, spreadsheet exports, parser limits and path checks. The [Markdown journey](../tests/markdown.ts) covers rendering, copy, search, editor undo, local file navigation, network isolation and attachments. [Desktop checks](../tests/desktop.ts) intercept external link launches.
- [Editing tests](../tests/composer-editing.test.ts) exercise Markdown commands. The [browser checks](../tests/rich-composer.ts) run in the composer journey and verify marker visibility, selection wrapping, list and code editing, and the saved plain text preference. The journey also tests undo across threads, queue editing and exact Markdown delivery to a local CLI fixture.
- [Upload tests](../tests/uploads.test.ts) exercise file size and count limits, expiry, symlinks and metadata validation. The composer journey checks pick, composer and sidebar drops, paste, draft reload, previews, download bytes, queue edits and the Codex image path. The workspace journey checks Claude file access arguments. The desktop test uses a stubbed native folder dialog.
- [Composer journey](../tests/composer.ts) queues during a live CLI fixture, checks the ordered messages and selected model at the child process, reloads a paused queue, and exercises stash, recall, citations, prompt links and draft preservation. [Engine tests](../tests/engine.test.ts) cover approval gates, restart, duplicate actions, cancellation and failure.
- [Thread browser journey](../tests/browser.ts) drives a local test page from the panel and from an [MCP client](../tests/browser-client.ts) launched by a Codex fixture. It checks user control, revocation, per-thread storage isolation, PNG and WebM downloads, annotations and a narrow layout. [Electron](../tests/desktop.ts) loads a real page in the same browser panel.
- [Engine tests](../tests/engine.test.ts) exercise automatic PR discovery on a remote-tracking branch, rejection of unrelated forks and closed PRs, and manual overrides across a SQLite restart. The [PR checkout journey](../tests/pull-checkout.ts) tests cross-repository links, right-click, search, primary selection, copy shortcuts and sharing. The [context journey](../tests/context.ts) uses a real MCP client to add a thread link and checks the next provider input.
- [PR watch tests](../tests/watches.test.ts) exercise check transitions, conflicts, queue removals, feedback, limits, stale replies, scheduling around approvals and restart. The [PR checkout journey](../tests/pull-checkout.ts) exercises watch confirmation, repeated reads, a real server restart with a due check, automatic dispatch and a real MCP client stopping the watch. The [context journey](../tests/context.ts) exercises agent suggestions and cancellation. The query was checked against [GitHub’s public schema](https://docs.github.com/en/graphql/overview/public-schema). CLI fixtures simulate hosted responses and provider work.
- [PR adapter tests](../tests/pulls.test.ts) exercise project and revision checks, concurrent changes during reads, missing checks, draft restrictions and refused merges. The [PR journey](../tests/pulls.ts) checks real Effect UI controls and GitHub request payloads through a local CLI fixture. The [PR checkout journey](../tests/pull-checkout.ts) exercises a real bare Git remote with network transports disabled, revision mismatches, preservation of a dirty checkout, an idle thread, shared and imported PR prompts, a local agent fixture and a confirmed push to the PR branch. No hosted PR was changed.
- [Rewind journey](../tests/rewind.ts) checks draft stashing, prompt and attachment recovery, both revert modes, replacement provider input and fresh sessions across reload. [Engine tests](../tests/engine.test.ts) exercise SQLite restart, stale reviews, shared folders, active shells, ignored files, staging and rollback after a failed save.
- [Checkpoint tests](../tests/checkpoints.test.ts) exercise real linked worktrees, index isolation, checkout, reset, fast-forward, rebase and merge conflict resolution. The [diff journey](../tests/diffs.ts) checks historical patches, persisted display settings, opening files from diffs, editor selections during a delayed file list refresh, cross-file search and both kinds of range feedback in the CLI input. Attribution is per path and depends on available Git history. Mixed upstream and local edits to the same file can appear together.
- [Worktree browser journey](../tests/worktree.ts) starts a loopback server and Chromium. It exercises shell isolation and reconnect, file browsing, stale saves, staging, commits, a local bare remote, PR creation with a GitHub CLI fixture, thread organization, creation and cloning.
- [Workspace journey](../tests/journey.ts) checks session drafts and a provider change with two CLI fixtures. [Runner journey](../tests/environments.ts) checks remote handoff, restart, approval and usage attribution to the connected project across four remote worker calls and one local call.
- [Engine tests](../tests/engine.test.ts) cover SQLite recovery, stale reviews, approval gates and literal Git paths. [File tests](../tests/worktree.test.ts) cover encoding, access boundaries, conflicting writes and project folder ownership.
- Remote hosting, real accounts, provider billing, other operating systems and native mobile builds need separate verification. The local browser and desktop journeys cannot establish those capabilities.
