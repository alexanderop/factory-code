# Factory Code

[Watch Sam’s first feature (2:14)](https://alexanderop.github.io/factory-code/#watch) · [Try the checkout workflow](https://alexanderop.github.io/factory-code/#try) · [Landing page source](site/)

Factory Code is a local coding workspace. Commit your team’s workflow in `factory.yaml` alongside the skills your agents use. Everyone who clones the repo can follow the same process, from their first change onward.

The workflow uses [Warp’s Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) to define the order of work. In the demo, a Sketchcast verification skill catches a clipped button after 76 focused tests pass. The workflow sends the change back to Build, then repeats the checks and review.

Factory Code runs Codex, Claude Code and ACP-compatible agents locally, independently of T3 Code. It’s built with Electron, Effect 4, Effect UI, TypeScript, SQLite and Git.

See the [T3 Code feature inventory](docs/t3-parity.md) for implemented workflows and remaining gaps.

## Run locally

Use Node 24.12+ (tested with Node 26), Git and pnpm. Run `pnpm install --frozen-lockfile`, then choose one mode.

- `pnpm desktop` starts the Electron window and its local server. On macOS the workspace menu can open a folder or Terminal. Quitting the desktop app stops its server.
- `pnpm dev` builds the web UI and serves it at [127.0.0.1:4547](http://127.0.0.1:4547). Closing a browser tab leaves this server running. Rebuild with `pnpm build` and reload after UI changes. Restart for server changes.
- `pnpm start` serves an existing build. Set `FACTORY_CODE_PORT` to change the port and `FACTORY_CODE_HOME` to select another data directory. One server owns each data directory.

**Restart recovery** is on by default for eligible conversations, delegated tasks, side chats and local factories. It can start paid provider calls and change files. Review **Settings → Threads** to adjust the limit, opt in to goal or queue recovery, or keep the desktop host running after its last window closes on macOS. See [restart recovery and background hosting](docs/recovery.md) for safety checks, the optional login service and offline trigger delivery.

## Start your first thread

Factory Code opens with an empty workspace. Choose **Add project** to open a local folder, create a repository or clone a Git URL. Press Cmd/Ctrl + N to search for a folder. You can also write a message with **No project** selected to start in a scratch folder and turn it into a project later.

In a new thread, click the project name above the message box to switch projects. Use the controls below the message to choose the environment and workflow. On wide screens the right panel opens automatically for new factory workflows.

Older installs hide the automatically created example and its demo runs. Files and worktrees stay on disk. If you started a real thread in that repository, it remains in your project list. You can also add the folder again yourself.

Use the back and forward arrows on wide screens or press Cmd/Ctrl + [ and ] to revisit threads and saved drafts in the order you opened them. This history lasts until you reload or close the window. It skips blank composers, discarded drafts and archived threads.

Narrowing the window closes the sidebar. Widen it again to restore your previous desktop layout.

**Approvals** filters the sidebar by pending gates. **Inbox** also shows unread results and interruptions. **Run history** includes archived threads. Use Cmd/Ctrl + K to search commands and thread titles or Cmd/Ctrl + F to search messages.

## Navigate the workspace

Use the three controls at the top right of a local thread.

- **Thread details** shows the machine, connection, editor, project actions, branch, Git controls and running servers. The folder opens the full file browser.
- **Terminal** toggles the bottom drawer. Use **Move terminal to right** to dock it alongside the conversation or **Move terminal to bottom** to bring it back.
- **Right panel** opens the thread’s tabs. In an empty panel choose a tool, or click **+** to add one. While the launcher is visible, use **B** for Browser, **T** for Terminal, **F** for Files, **D** for Diff, **P** for Pull requests, **L** for Linked items, **S** for Side chat, **A** for Subagents, **C** for CloudWatch, **G** for Design and **W** for Factory. Unavailable tools are dimmed. Typing in an editor or message box keeps working.

Middle-click a tab or focus it and press Delete to close it. Home and End select the first and last tabs. Use **+ → Reopen** or Cmd/Ctrl + Shift + T to restore the most recently closed workspace tab in its original position. Each thread keeps its own closed tabs across reloads.

Drag tabs to reorder them. With a tab focused, use Left and Right to switch or Shift with either arrow to reorder. Drag the divider to resize the panel, double-click to reset its width, or maximize it. The device remembers open tabs, their order, the selected tab, width, visibility and maximized state per thread. On narrow screens the panel starts closed and opens over the conversation.

Factory workflows start with **Factory** selected on wide screens. An orange dot signals a pending approval while you work in another tab. The **Files**, **Diff** and **Pull requests** tabs can also open in the main view. Browser pages and terminal groups have their own tabs inside the panel. Closing a workspace tab leaves running processes intact.

In the desktop app, **Open in VS Code** opens the selected thread’s checkout. Use **Choose editor** to pick another detected editor. The app remembers the last successful choice on this device. On macOS, Factory Code checks Applications and your personal Applications folder for VS Code, VS Code Insiders, Cursor, Zed, Windsurf, WebStorm, IntelliJ IDEA, Sublime Text and Xcode. On Linux it checks standard executable locations. The shortcut appears when an editor is available.

In a local Git thread, select the branch name to search local branches or enter a new name to create one at HEAD. Type part of a name, use ↑ or ↓ to select an available branch, and press Enter to switch. Esc clears the search first. Creating a branch requires clicking **Create and switch**. Use **Copy branch name** beside the current branch in the switch or commit dialog.

Close terminals and project actions, finish active runs and commit or stash changes first. Branches in use by another worktree and dedicated PR checkouts are protected. Switching updates all threads sharing the checkout, starts a new diff at the selected commit, pauses queued follow-ups and clears the native session binding. The conversation remains available.

Select **Commit** to stage files, unstage them or commit with a message. The same dialog offers publication, pull, push and GitHub PR controls when the remote supports them. Each publication opens a separate review step.

Hover over a sent prompt or tab to **Copy message** to copy its original text. Hover over a reply or tab into its header to reveal actions such as **Show source** and **Copy Markdown**. On touchscreens these controls stay visible. To adjust the provider, model or reasoning on a phone, tap the model name beside the send button.

## Find a setting

Open **Settings** and search for a feature or control, such as `full access` or `terminal font size`. Press ↑ or ↓ and Enter to jump to a result. Press Esc to clear the search. Use Cmd/Ctrl + F to focus search, or press / outside a text field. On the Keyboard shortcuts page, Cmd/Ctrl + F searches bindings.

## Keyboard shortcuts

Open **Settings → Keyboard shortcuts** with Cmd/Ctrl + /. Search for an action, a key combination such as `Ctrl+D`, or `custom` to see your changes. Click a shortcut to change it. Use the reset arrow beside a changed shortcut to restore just that binding, or clear the search and choose **Reset shortcuts** to restore them all. Changes persist in the current app or browser profile. Some operating systems and browsers reserve combinations. Use the command palette if a shortcut is unavailable.

| Action | Default shortcut |
| --- | --- |
| Open the command palette | Cmd/Ctrl + K |
| Open Usage | Cmd/Ctrl + U |
| Choose agent permissions | Cmd/Ctrl + Shift + A |
| Change theme | Cmd/Ctrl + Alt + A |
| Cycle System, Light and Dark | Cmd/Ctrl + Alt + Shift + A |
| Find messages and tool calls in this thread | Cmd/Ctrl + Shift + F |
| Copy the open or primary PR URL, falling back to the thread link | Cmd/Ctrl + Shift + C |
| Copy the PR number | Cmd/Ctrl + Shift + K |
| Choose a project for a new thread | Cmd/Ctrl + N |
| New thread in the current project | Cmd/Ctrl + Shift + N |
| Add a project | Cmd/Ctrl + Alt + O |
| New thread without a project | Cmd/Ctrl + Alt + N |
| Next unread thread | Cmd/Ctrl + Alt + U |
| Start in the background or send and go to the next thread | Cmd/Ctrl + Enter in a new or idle local thread |
| Switch between Queue and Steer for this message | Cmd/Ctrl + Enter in an active composer |
| Send the oldest eligible queued message | Cmd/Ctrl + Shift + Enter |
| Jump to one of the first nine visible drafts or threads | Cmd/Ctrl + 1 through 9 |
| Undo a recent sidebar change outside text editors | Cmd/Ctrl + Z |
| Snooze or wake the current thread | Cmd/Ctrl + Alt + S |
| Go back or forward through visited threads and drafts | Cmd/Ctrl + [ or ] |
| Previous or next visible draft or thread | Cmd/Ctrl + Shift + [ or ] |
| Reopen the last closed workspace tab | Cmd/Ctrl + Shift + T |
| Toggle sidebar or right panel | Cmd/Ctrl + B or Cmd/Ctrl + Alt + B |
| Browse workspace files | Cmd/Ctrl + Alt + P |
| Save the focused file | Cmd/Ctrl + S |
| Choose models | Cmd/Ctrl + Shift + M |
| Pick reasoning effort | Cmd/Ctrl + Alt + Shift + E |
| Increase or decrease reasoning effort | Cmd/Ctrl + Alt + Period or Comma |
| Toggle the integrated terminal | Cmd/Ctrl + Backquote |
| Split the focused terminal side by side or vertically | Cmd/Ctrl + D or Cmd/Ctrl + Shift + D |
| Start a new terminal group or close the focused shell | Cmd/Ctrl + N or Cmd/Ctrl + W |
| Focus the previous or next shell | Cmd + Shift + [ or ] on macOS, Ctrl + Alt + [ or ] elsewhere |
| Toggle the thread browser | Cmd/Ctrl + Alt + R |
| View changes | Cmd/Ctrl + D |
| Open Studio | Cmd/Ctrl + Shift + E |
| Design with agent | Cmd/Ctrl + Alt + E |
| Expand the latest HTML preview or add the first one | Cmd/Ctrl + Shift + J |

In the command palette and thread search, enter a project name, branch, PR URL, number, thread title or message text. Put an exact phrase in quotes. Message matches show a highlighted excerpt with the speaker in the sidebar, command palette, search and run history. Select one to jump to the message. Use Enter or Shift + Enter in **Find in thread** to move between matches, then Esc to return to the composer.

The command palette opens with actions and up to 12 recent threads. Use ↑ and ↓ to highlight a result while you keep typing. Press Enter to select it or Esc to close. Start a query with `>` to search actions only, or type a path such as `~/Projects/` to browse folders. Backspace in an empty project submenu restores your previous search.

### Keep multiple drafts

- Start typing a new thread, then press **Cmd/Ctrl + Shift + N** to set it aside and write another request in the same project. **New blank draft** in the palette or the **+** beside Drafts also works inside a group.
- Open a saved draft in the sidebar to return to its text, uploaded files and local model choices. The newest drafts appear first. A new draft joins the list when you leave it, so typing the first word keeps your numbered shortcuts in place. Project filters apply to drafts too.
- To discard, click **×** on a row, right-click the row for options, or use the trash button in the composer. For five seconds, click **Undo** or press **Cmd/Ctrl + Z** outside a text editor. You can undo several discards together. Newer edits take precedence. Discard cancels pending uploads. Undo restores only completed uploads, subject to [file retention](#attach-local-files).
- New-thread drafts are saved as plaintext in this browser profile for the current server address and workspace database. Tabs at that address share them. If you edit the same draft in two tabs, check the sidebar for a separate copy when edits conflict. To clear saved drafts, discard them or clear site data.
- Follow-ups, approval notes and commit messages stay with their thread. The browser saves these to plaintext session storage on page unload for reloads in the same tab. Closing the tab can discard them. Storage restrictions or a full browser quota can prevent recovery.

## Organize and continue a thread

Open **Thread options** to pin a thread, assign it to a named group, settle it or reopen it. Pinned threads appear above active threads. Click **Settled** at the bottom of the sidebar to see completed work alongside active threads. **Working** and **Snoozed** appear there when they contain threads. To see just one section, choose it under **Filter threads**. The filters and keyboard navigation follow the displayed order. A follow-up reopens a settled thread. Archived threads stay in Run history and the Archived filter. Restore one before sending a follow-up. Remote threads retain their original follow-up restrictions.

### Work without a repository

Select **No project** on a new thread or press Cmd/Ctrl + Alt + N. This draft is separate from your project drafts. When you send the first message, Factory Code creates a folder under `scratch/` in its data directory. The name includes the UTC date, a short phrase from the prompt and a random suffix. The data directory must be outside Git.

Each scratch thread keeps its own folder across follow-ups and restarts. Open **Scratch workspace** to see its path. To reuse an existing non-Git folder instead, enter its path under **Add project** and select **Open plain folder**. Threads in a plain folder project share files. Factory Code allows one active thread per shared folder.

- Scratch and plain folders support a local direct agent, attachments, follow-ups, the terminal, browser and file editor. They have no Git diffs, checkpoints, factory execution or multi-model worktrees. The file browser and mentions skip symbolic links, `.git` and `node_modules`, with a scan limit of 20,000 entries.
- Choose **Thread options → Turn into project** to keep the conversation, links and files in place. If the folder already has a Git repository with a commit, Factory Code connects it. Otherwise it becomes a plain folder project.
- **Initialize Git → Connect Git** creates a repository with an empty first commit on main. Your files stay unstaged. Existing threads continue editing the original folder. Commit the files you want to share before starting new worktree threads.
- To remove scratch history, archive the thread, open it under **Archived**, then choose **Thread options → Delete scratch thread**. Deleting the conversation is permanent. The folder and its files stay on disk.

### Ask a side question

In a local thread, choose **Thread options → Side chats** or enter `/side How does the parser handle a blank line?` in the composer. `/btw` works too. To start from an agent reply, select a passage and choose **Ask in side chat**. The passage becomes an editable quote. You can keep writing in the parent while you wait for an answer.

- A new chat receives the conversation text through the latest completed reply or approval answer. Each send uses a separate CLI request. The parent and its side chats **share the current folder** and can work concurrently. File edits by either agent are visible to both and may appear in both turn diffs. Read-only design permissions carry over.
- **Add to chat** appends a reference to the parent draft. Review and send the draft to let the agent read the side conversation’s own messages for that turn. Inherited history, tool output and attachments stay out of the reference.
- **Open in main view** gives you the full thread tools. You can also middle-click or Cmd/Ctrl-click a chat, or set **Settings → Chat → Open side chats in main view**. Narrow screens open chats in the main view automatically.
- Closing a chat with no sent messages discards it unless it has unsaved file edits. Reopen other chats from their parent. **Delete side chat** removes the conversation and leaves shared files in place. Moving the parent moves its chats. Archiving the parent stops active side work, clears queued side requests and archives the chats. Restoring the parent reopens only the chats archived with it. Stopped requests stay stopped.

### Inspect, compact or reset a conversation

Open **Conversation context** beside the prompt stash or send `/context` on its own. The panel shows the most recent model input, including cached input, and its share of the context window when the CLI reports both. Codex app-server and Claude streams can update it while a turn is running. Total usage across a turn can include many model calls and is tracked separately. Opening the panel makes no model request.

Send `/compact` on its own, review the provider and choose **Compact now** or **Queue compaction**. By default this makes one billable summary request when there is new history. Native compaction is available in [Maintenance](#daily-development). For a factory the foreman summarizes without running the blueprint. The provider receives a bounded selection of the current session’s messages and activity, using the same tool detail preference as ordinary turns. Compaction runs in a temporary directory without Factory Code’s workspace or browser tools. The real conversation and files stay in place.

- Expand **Context compacted** to read the summary, compare formatted history sizes in bytes, and see how many items were omitted or shortened. Check important constraints before relying on a generated summary.
- Later messages, including those sent to a different provider, use the summary and subsequent exchanges. Automatic history lookup starts there too. Existing forks retain their own history. Explicitly linking a different thread can still share older messages.
- An empty or oversized result never replaces history. Failure or **Stop** pauses the rest of the queue. To remove an accepted summary in a local conversation, select **Edit from here** under its `/compact` request and choose **Revert and keep changes**. This also removes later messages.
- Session commands work in local and updated paired threads. Refresh the thread after upgrading the runner. A command with attachments is treated as an ordinary prompt.

Send `/clear` on its own in an existing conversation. A **New session** divider keeps earlier messages and turn diffs available for review. The next agent request starts without that history, including when you switch providers. Side chats opened after the divider inherit only the new conversation. The workspace, project instructions, linked PRs and usage remain. During a run the command waits its turn in the queue. It makes no model request.

### Work toward a goal

Start a direct Codex or Claude Code message with `/goal` and an outcome you can verify. For example, send `/goal fix the flaky parser tests and verify three consecutive passes`. Review the objective and permissions before starting. The agent can use tools and start additional turns without another prompt. Each turn can incur charges. Goal runs have no ten-minute cutoff. Keep **Stop** within reach.

Open **Thread goal** above the composer or send `/goal` alone to see progress. Use `/goal clear` to remove it. Clearing an active goal stops its work and pauses the message queue. Clearing a paused goal leaves unrelated work running. A new goal can interrupt the current turn or wait in the queue. Queue it if you need to change model settings, include files or grant thread access.

- **Codex** uses its native app-server goal loop, even when streaming is off. **Stop** and `/goal pause` pause the goal. Open `/goal resume` to confirm. If another turn is running, choose **Queue resume** to let that turn finish first. A queued resume is skipped if its goal has changed. Counts include completed turns and reported usage across attempts.
- **Codex storage** includes a persistent provider thread on the machine running Codex. Resume reopens the same provider thread when the goal was the last request and the session is still available. After intervening work, permission changes or a missing session, Factory Code sends the saved objective and the usual bounded history to a new thread. Clearing a goal in Factory Code leaves prior provider records on disk.
- **Claude Code** checks its own progress. The panel shows the most recent retry reason when available. **Stop** ends this turn and keeps the goal active for your next Claude message. **Loop ended** means the CLI stopped checking. Read its final reply to see whether it succeeded or found the objective impossible.

Use a CLI with native goal support. Paired threads also require an updated runner. By default a restart pauses an active goal. Check the workspace before resuming Codex or starting a new Claude goal. Starting a new session with `/clear` or reverting the conversation removes the goal.

### Edit a sent message

In an idle local thread choose **Edit from here** below a prompt. Stash any unfinished draft first. Both choices remove that turn and everything after it from this conversation. The prompt and attachments return to the composer for editing. Nothing runs until you send. If the composer is empty, **Recover prompt** brings back the original until the next request.

- **Revert and keep changes** leaves all files alone.
- **Revert files too** restores tracked and non-ignored files from the starting checkpoint. Check the affected paths first. This can remove new files and undo your own edits. Commits and the real Git index stay intact, so staged changes can appear alongside opposing unstaged changes.
- File restore needs the original managed worktree, an available checkpoint, and exclusive use. Close terminals and project actions first. A shared thread, conflict, submodule, overlapping ignored path or hidden index entry disables file restore. Review again if files or staging change or the five-minute review expires.
- Resolve pending merges, clear queued turns and stop active PR watches before rewinding. Separate conversations, external actions, usage totals and independent provider memory remain. A recovery record under `checkpoints/<thread>/before-rewind-*.json` identifies the pre-restore tree if recovery is interrupted.

### Fork a conversation or reuse its worktree

On a completed local agent reply, select **Fork**. The command palette also offers **Fork this thread** at the latest reply. Check the title and folder before creating the fork. Related thread links at the top of the conversation let you switch between branches.

- A fork gets the messages through that reply, available turn checkpoints and the current PR links. Drafts, later replies, approval state, queues and PR watches stay with the source. A fork joins its source’s group or creates one with it.
- Both threads see the files **as they are now**, including later edits. Forking leaves the Git branch and files in place. To start with no previous messages, choose **New thread in this worktree** in the workspace menu, thread options or command palette. Plain and scratch folders offer **New thread in this folder**. Promoting a shared scratch folder brings all threads using it into the project.
- A related conversation initially waits for your first request. It uses a direct CLI agent, with the selected reply’s provider and model when recorded. Forking a read-only factory design preserves design mode. You can draft while another thread uses the folder. Agent turns, app file saves, Git mutations and publication wait until the other thread finishes or clears its approval. Shells and external editors can still change shared files.
- After an agent replies in a fork, choose **Merge back** to include the fork’s new messages with the parent’s next request. The parent must be idle with an empty queue. **Review fork context** shows the text and lets you remove it. Only one fork can be pending. Sending the next request consumes it once. This operation leaves Git and files unchanged.
- A fork only gets its own history. Merge back carries up to 32,000 bytes of new discussion, excluding attachments and tool logs.

### Keep native sessions

Enable **Settings → Providers → Models → Keep native sessions** to let direct chats reopen Codex and Claude Code conversations across requests and server restarts. Each local server uses its own setting. New paired threads on supported runners keep the choice shown in **Review remote run**. Codex uses app-server for saved sessions, including goals.

- Expand **Provider session** below a reply to see whether the CLI started a session, resumed one, or recovered from a missing session. A resumed conversation receives the latest request without a second copy of the earlier messages.
- To reload skills or tools without discarding history, select **Restart agent session** in the command palette or **Conversation context** while the thread is idle. Your draft stays in place. The next request starts a new provider session with portable history. The restart itself makes no model request.
- After **Stop** or when automatic recovery leaves a thread interrupted, check the workspace and send a follow-up to reopen a compatible session. This continues the conversation without replaying the interrupted request.
- **Fork** at an earlier reply or use **Edit from here** to roll back. On the next compatible request, Factory Code asks the CLI to branch at the last retained reply. The original provider session stays intact. If the reply has no saved provider boundary, the new request uses portable history.
- Changing account, provider, permission mode or workspace, creating a portable summary or clearing the conversation starts a separate history.
- If the provider explicitly reports the saved session is missing before work begins, Factory Code starts a new session with portable history. It does this once. After an ambiguous error, inspect the workspace before retrying.
- Provider files stay on the agent machine and may include prompts, attachments, tool results and content retrieved from linked conversations. Permission to call Factory Code tools is scoped to the current invocation. Turning off the setting or clearing the conversation leaves prior provider files in place. The runner keeps its own session IDs.

### Hand off a native session

In an idle Git thread, open **Conversation context → Hand off native session** and choose a trusted destination. Local and paired environments must have the project and matching CLI available. Enable **Keep native sessions** locally to continue an imported session here. A pending fork or freshly imported session needs a compatible follow-up before you can transfer it again.

The destination gets a new thread with Factory default permissions in a fresh worktree at the destination project’s HEAD. The app copies the conversation and the provider transcript up to 16 MiB. It leaves the source thread, working files and CLI login files in place. The transcript can contain private code, tool results and secrets, even if the chat hides them. Transfer only to a host you trust with that data.

### Continue a conversation across providers

Send another request in the same thread, even after switching providers or restarting the server. Portable history is the default for ordinary chats. Factory Code also uses it when starting a new provider session with earlier messages. Expand **History** below a reply to see how much reached the agent, whether any items were shortened and how the history was delivered.

- The current prompt stays intact. Short discussions carry over in order. Longer ones prioritize the original request, recent requests and replies, unfinished replies marked as incomplete, and recent command and edit outcomes. Factory decisions and earlier stage reports can also carry over.
- Compatible Codex app-server sessions receive previous turns as separate user and assistant messages. Codex exec, Claude Code and older clients receive attributed text. Current factory stage context travels with the latest request.
- When history is shortened, the worker can use `read_thread` to retrieve omitted content from this conversation by item number or page. The server creates a private snapshot for that invocation and removes it when the invocation ends. Older attachment bodies, raw provider packets, commentary and previous grants to read other threads stay out of this history.
- **Settings → Threads → Include tool details in follow-ups** allows future local agents to receive saved command text, up to 2,000 trailing characters of output per command, and edited paths, including when you switch providers. This is off by default. A runner owner can enable it independently with `FACTORY_CODE_RUNNER_HANDOFF_DETAILS=1`. Setting `FACTORY_CODE_TOOL_DETAILS=0` on the worker host suppresses these details even for earlier calls.

Set `FACTORY_CODE_CONTEXT_HANDOFF_TOKEN_CAP` on the worker host to adjust the estimated history budget. It defaults to 16,000 tokens and is clamped between 1,024 and 64,000. Imported history has a separate 64,000-byte ceiling. Factory Code uses matching model limits from local discovery or recorded usage when available, with a 128,000-token fallback. It reserves room for work, estimates the prompt conservatively from its UTF-8 bytes, and allows 8,192 tokens per image and 4,096 per other attachment. The history estimate is separate from billed usage. If the current request alone exceeds a provider limit, shorten it or choose another model.

### Move a conversation or recover a missing folder

Use **Move to project** from **Thread options**, the thread’s context menu or the command palette. With project grouping enabled, drag a thread onto a project heading to preselect that destination. Review the path before confirming. You can move an idle, unarchived local agent thread, including a worktree thread returning to its own project root.

- The conversation, draft and link stay with the thread. Files remain in the original folder. Review earlier Git turns while their source worktrees are available and the current workspace supports Git.
- The next turn runs directly in the chosen folder with its instructions. A previous factory or design workflow switches to direct chat. The move closes built-in shells, stops PR watches and pauses queued messages. Review those messages before sending again, since a new message also resumes the queue.
- If a turn fails because its folder is unavailable, restore the folder and use **Check again**. To relocate a project root, choose **Change project folder**. All threads using that root pick up the replacement. For a missing worktree, **Choose folder** only changes the selected thread. The desktop app offers a folder picker and the web app accepts a local path.
- **Continue without project** creates an empty scratch folder. Use **Move to project** to attach the conversation again. No agent starts during a move or a recovery check.

### Unread threads and notifications

Open **Unread** to see completed or failed threads you haven’t visited and threads whose snooze timer expired. **Next unread** or Cmd/Ctrl + Alt + U jumps to the next one in the current project filter. Viewing a thread in a focused window clears its dot across tabs connected to this server. Pending approvals stay in **Inbox** until resolved. Use **Thread options**, the selection menu or a group menu to mark results read or unread.

Notifications start off. Under **Settings → Notifications**, choose system notifications, sound or both for completions, failures and approval requests. Use **Test notification** to check delivery. Preferences stay in the current browser or desktop profile.

- While Factory Code is open in the background, system notifications show the thread title. Click one to open that thread. Delivery depends on browser and operating system permissions.
- While focused, you can get a clickable banner for other threads by enabling **In-app notifications**. Sound plays in either mode, subject to browser audio restrictions.
- Snoozed successes and timer wakes stay quiet. A failure or approval wakes the thread and can alert you. A PR watch delays completion alerts by five seconds in case more work starts.

### Arrange the sidebar

Type in **Search** to find threads in the current view, including collapsed sections and groups. Sidebar search also matches saved drafts by text, attachment name, project and group. Use ↑ and ↓ to choose a match, Enter to open it and Escape to clear the search. Click the magnifying glass to open the full search dialog.

Drag the right edge to resize the sidebar. Drag past the minimum to hide it, then click or drag the left edge of the window to bring it back. Double-click the divider to reset the width. With the divider focused, Left and Right resize, Shift takes larger steps, Enter toggles visibility, and Home and End collapse or expand. Escape cancels a drag. Width is saved on this device. Narrow screens use a fixed overlay.

- Drag rows in **Pinned** or **Active** to put them in order. A line marks where the row will land. Drop on a group heading to join it, between members to choose a position, or outside the group to leave it. Drag a heading over another heading in the same section to change their order. Group order applies across sections.
- During a drag, targets below the list let you pin, reactivate or settle even when a section is empty. Dropping out of **Snoozed** wakes a thread. Waking and reopening preserve group membership. A thread returning from **Working** goes above manually ordered Active rows.
- Choose **Filter threads → Arrange threads** for inline arrows, or use **Move up** and **Move down** in a row or group menu. Order is shared by clients connected to the same server. Project folders disable manual ordering within Active.
- Hover over a row to settle, reopen or wake it. Drag from that button to act on a range. Only highlighted rows change. Press Escape before releasing to cancel, or use **Undo** within five seconds.

### Thread groups

In **Settings → Threads**, use **Group active threads by project** to see a collapsible folder for each project. This keeps running threads in those folders. Switching back restores named groups and your previous **Working section** preference. Both switches save immediately on this device. When Working is enabled, pinned and grouped threads stay in place while other running threads and watched PRs appear under Working.

Settled lists show ten entries at a time. **Show more** expands the list. The open thread stays visible even when it’s outside the current page. The count on a group heading and its action menu covers the entire group in that section, including hidden rows.

Cmd/Ctrl-click rows to select several threads or Shift-click for a range. Right-click a selected row or choose **Organize selected** to group, move, pin, settle, snooze or archive the selection. The counts in the menu show how many threads qualify.

- Click a group heading to collapse it. The selected thread remains visible. This browser remembers the setting separately for each section. The Working, Snoozed and Settled sections start collapsed. When one contains the current thread, its heading shows the thread title. Expanding one shows its groups and threads without changing your filter.
- Open the heading’s **…** menu or right-click it. **New thread in group** opens a separate draft for the selected project. The new thread joins the group on launch. Members keep their positions as work proceeds.
- Pin, settle, reopen, snooze and wake apply to eligible members under that heading. Renaming or ungrouping applies to all unarchived members. **Unpin group** in Pinned includes snoozed members and members in other projects.
- A thread joining a fully snoozed group inherits its latest wake time, except when waiting for approval. A name belonging only to settled threads creates a separate group.

For five seconds, **Undo** or Cmd/Ctrl + Z outside an editor restores recent sidebar changes. Consecutive actions of the same kind on separate threads can be undone together. The server rejects conflicting changes for the whole batch. Undo leaves stopped PR watches off. Reloading the page or restarting the server clears the undo opportunity.

### Snooze and automatic settlement

**Snooze thread** keeps work running while hiding the thread behind the sidebar’s **Snoozed** count. Choose a preset, enter a duration, pick a date and time on your local clock, or choose **Indefinitely**. A message, gate, error or end of a running turn wakes it early. Select **Wake thread** to bring it back yourself. A timer wake starts a fresh inactivity interval.

In **Settings → Threads**, edit the snooze presets and automatic settlement rules for this Factory Code server. The default is seven days of inactivity. Set the interval to zero to disable the timer. **Keep threads with a PR** exempts linked threads from that timer. Pinned threads, approvals, running turns, queued work, PR watches, publication and open terminal sessions prevent automatic settlement. Use **Never auto-settle** in Thread options to exempt a thread from both rules.

While the server runs, it checks eligible local threads’ linked PRs via the signed-in GitHub CLI roughly every two minutes. When every link is finished, a closure or merge since the last user request or manual reopen can settle the thread, even during snooze. You can turn off settlement on merge. A failed read leaves the PR decision pending. These background checks use GitHub’s API quota. Automatic settlement keeps worktrees and files intact.

For a new turn on an idle local agent thread, select a provider and optionally enter a model ID in the composer. Switching providers sends recent conversation context and the same worktree to the next CLI invocation. Factory threads can return to worker-specific settings with **Factory defaults**.

## Daily development

**Settings → Automations** schedules local Git work. Choose a project, Codex, Claude Code or its factory, a prompt and a first run in local time. Set the interval to zero for a single run. Pause, resume, edit, remove or run it immediately. Each invocation gets a fresh worktree, the active provider account and Factory default permissions. Project setup actions may run and model calls may cost money. The local server must be running. It checks every 15 seconds, catches up once after missed intervals, skips overlaps and keeps the 30 most recent outcomes. Review and save the automation again after the project configuration changes.

**Settings → Worktrees** controls the starting local branch, comma-separated sparse folders, submodule initialization, flat, project or date folders, setup on workspace moves and how long to wait for local previews. Sparse checkout retains root files. Submodules can contact other repositories. Setup on move runs saved project scripts in the destination folder. Under project actions, enter a custom shortcut such as `mod+alt+shift+k` using Cmd or Ctrl for `mod`. Existing global bindings take precedence.

**Open draft terminal** prepares a direct local thread with its draft intact. No agent starts until you send. Terminal links follow the shell directory through OSC 7 and process metadata on macOS and Linux. For paths outside the workspace, choose the external file in the picker. Terminal idleness measures time since input or output. A quiet process may still be running.

**Settings → Maintenance** lets you show context beside the composer, label idle terminals, compact eligible idle conversations, remove scratch history after a chosen number of days in the archive and remove individual archived worktrees. Zero disables automatic cleanup or compaction. Scratch files remain on disk. Worktree removal requires an unused, clean checkout including ignored files and retains its Git branch. Idle compaction may use paid model calls. Enable **Prefer native compaction** together with **Keep native sessions** to compact compatible local Codex and Claude sessions in place. Otherwise eligible conversations use portable summaries.

**Prompt tools** offers starter prompts, a code language picker, voice input, references and a Markdown plan. Use Tab to complete a matching draft from prior requests or suggestions. Speech recognition depends on browser support and microphone permission and may use a browser vendor’s online service. Save a plan in a local thread, check off steps and insert the remaining work with **Implement plan**. Task boxes also work in rich drafts and local replies. Reply checkmarks leave the original transcript intact.

- Insert references to a linked environment, a file in the attachment shelf or selected terminal text. Environment labels grant no remote access. Removing a file offers one-step undo.
- Choose **Select region** in a browser preview and drag to attach a cropped PNG to the draft.

### Additional agents

To use **GitHub Copilot CLI**, install `copilot` on the machine that runs the agent, run `copilot login` to sign in to GitHub and restart Factory Code. In a **Direct agent** thread, open **Choose models → GitHub Copilot CLI**. Select a discovered model, choose **Provider default** to leave selection to the CLI, or enter a model ID in the search field. Use **Supervised** to review tool requests. Factory Code launches [`copilot --acp --stdio`](https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server) using the CLI’s own configuration. Copilot supports direct threads and fresh automations. Factory workers and Studio design still require Codex or Claude Code.

OpenCode and Gemini CLI also use ACP. Install and sign in on the agent machine. Factory Code launches `opencode acp` or `gemini --acp`. For another ACP v1 stdio agent set `FACTORY_CODE_ACP` to an absolute executable path or a command on PATH. Set `FACTORY_CODE_ACP_ARGS` to an optional JSON array of strings and restart the server. Open the provider tab in a direct thread to load its models. OpenCode lists IDs as `provider/model` via `opencode models`, with ACP as a fallback.

Opening an ACP provider, searching across providers or opening Favorites may start an installed agent in a temporary directory on the selected machine. Probes send no prompt and decline permission requests. They read the agent’s model selector, including late updates, or its older `models.availableModels` list. A probe requests session deletion or closure when supported. Some CLIs may retain an empty session. Project-specific configuration can differ from the CLI defaults.

Select a model to check its reasoning levels, then choose a local effort or press **Done**. Factory Code applies explicit model choices through `session/set_config_option` or the agent’s older `session/set_model` method. Paired runners manage their own effort. A rejected selection stops the turn before sending the prompt. Catalogs with multiple entries are cached for 15 minutes, single entries for 30 seconds. Use the provider’s refresh button after changing accounts. If discovery fails, check that the CLI starts and is signed in on the machine running the agent.

ACP agents receive portable context and file paths. They enforce their own sandbox and run with the host user’s privileges. Factory default declines permission prompts and Supervised lets you review requests the agent sends. Use trusted agents and projects. Native session transfer, goals and compaction are specific to Codex and Claude.

## Choose and compare models

Under **Settings → Providers → Models**, enter the model ID your Codex or Claude Code CLI accepts and an optional display name. Choose a default for the current project or select **Remember last direct chat**. Factory Code saves the catalog and project settings in the server's SQLite database. Project model defaults apply to new local direct chats and built-in PStack drafts. Existing drafts retain their choices and factory runs retain their worker routing unless you change it.

Click the model beside Send, press **Cmd/Ctrl + Shift + M** or type `/model`. Pick a provider in the left column, then select a model. Choose a reasoning level or press **Done** to keep the current effort. The footer shows your choice. Each provider decides which models your account can run.

- Search across providers by model ID, saved name or provider. You can skip letters in search terms of three or more characters. Favorites appear first within a provider and break ties in search results. The first nine available rows show their Cmd/Ctrl + number shortcuts. For an unlisted model, select its provider first, type the exact ID and choose **Use**. A star saves a model to **Favorites** on this server. Use **+** below the providers to manage saved names and project defaults.

- Opening **Choose models** or **Models** refreshes the selected machine’s CLI catalog. This may contact your provider without submitting a prompt. **Load CLI models** uses bundled Codex metadata. **Refresh Codex catalog** requests current data. Claude Code uses the active profile’s initialization response for available models, reasoning levels and commands, falling back to CLI help on older versions. Saved names take precedence.
- Cmd/Ctrl + Shift + Up or Down switches provider filters. From search, use Up and Down to move through models, Enter to choose one and Right on a selected row to adjust reasoning. Left from an empty search moves to the provider filters. Cmd/Ctrl + 1 through 9 picks the corresponding result in the picker or command palette.
- Use the **Effort** column to set reasoning for each selected model. **CLI default** sends no effort override. Higher levels may increase time and cost. The picker uses discovered Codex levels when available. Manually entered models and Claude aliases can have narrower limits than the CLI advertises. Changing providers or typing a new ID resets effort.
- For local Codex models that advertise priority service, **Fast** requests faster responses with increased usage. A lightning bolt marks the selection. Turn it off to request standard speed. Each comparison model has its own setting. New threads leave speed to the CLI.
- In **Settings → Providers → Models**, select a project model to set its reasoning default. Unsent drafts and queued turns keep their own model and reasoning choices. A fork from a recorded reply inherits those choices when available. The controls apply to local CLI choices. Remote runners and factory worker defaults keep their own routing.
- In a new local Git thread using Codex or Claude Code, Shift-click another Codex or Claude Code model or use its **+** button, then choose **Use 2 models** or the count shown. Choose a row normally to return to a single model. Search by model ID, display name or provider.
- Check the selected models in the composer before sending. Each receives the same request, attachments and thread access, can incur charges, and runs in an independent branch and worktree from the same commit. In factory mode each selected model overrides the workers for its own run.
- Switch between related threads above the messages or from the sidebar. Comparison labels show the original model even if you switch providers later. Each run has its own output, changes and stop control. A later checkout failure leaves previously launched runs intact and keeps the remaining choices in the draft. A CLI failure after launch appears in its own thread.
- Press **Cmd/Ctrl + Enter** in a new local draft to send in the background. Continue typing in the next draft in the same project and workspace mode. In an idle local thread this shortcut sends a follow-up and opens the next thread in sidebar order, or a new draft after the last thread.

If a local send loses its response, Factory Code checks the live thread list for confirmation. If you see **Could not confirm delivery**, check **Agent activity** or retry the unchanged request from the same draft in this tab. The server recognizes an accepted request and returns its existing thread. A new draft or a changed request can start separate work.

## Customize the workspace

Open **Settings → Appearance** or search for **Change theme** in the command palette. Factory Code starts in Graphite dark. Select the light or dark half of a theme to change that mode’s palette. Choose **System** to switch between your two choices with the operating system. **Change appearance** cycles the modes. Terminal keyboard input stays with the shell.

**Create theme** and the pencil on a saved theme open a live workspace preview. Adjust surfaces, messages, the composer, Git changes, stage status, syntax colors and the terminal’s 16 ANSI colors. **Layout and typography** adjusts density, corner radius and conversation line height. **Cancel** or Escape restores the latest saved appearance, including changes from another tab. **Save and apply** keeps the draft on this device. **Remove** asks for confirmation, clears project assignments and returns affected device modes to Graphite.

- On desktop, select **VS Code themes** to browse the standard VS Code and Insiders extensions folders and built-in themes. Factory Code looks for the default profile’s configured color theme and lists a matching name first. Choose a variant, preview it and save a local copy. The VS Code installation stays unchanged.
- Choose **Import theme** to load a Factory Code palette, T3 canvas and accent palette, VS Code JSON or JSONC file (up to 1 MB), or VSIX archive (up to 20 MB). You can also paste JSON. Use a package or installed theme for inherited colors. Only files within the same package can supply includes. Factory Code maps common TextMate and semantic colors to its own syntax categories and adjusts contrast for readability. Some language-specific scopes, fonts and decorations have no equivalent. Extension code, CSS and assets are ignored.
- Ask a local agent to design a Factory Code theme. A reply with a `factory-theme` fenced JSON block offers **Preview theme**. The download icon exports a portable palette with layout settings. Imported or proposed themes always open for review.
- Enable **Project theme** to select a palette for the current project independently of the device’s light and dark defaults. Editing the palette itself changes it everywhere it is selected. Disable the switch to follow device preferences again.
- **Background and custom CSS** accepts a local PNG, JPEG or WebP under 300 KB and a limited set of visual declarations on the listed workspace selectors. For example, try `.composer { border-color: var(--accent); }`. Click **Apply CSS** to enable the rules or clear them and reapply. Backgrounds and rules stay on this device and are never exported. **Restore defaults** clears these overrides, project assignments, fonts, motion and active choices while retaining saved palettes.

Chat, code and terminal sizes can be set independently. Font choices use installed fonts. Panel opening animations default to zero and respect the system’s reduced motion setting. Preferences apply across tabs in the same browser profile and origin. They stay on this device. The thread browser has a separate light or dark setting for the website you’re previewing.

## Track agent usage

Open **Usage** from the bottom of the sidebar or the command palette. Press **T** for tokens, **C** for estimated cost or **L** for limits. Cmd/Ctrl + Shift + 1 through 4 select the last 24 hours, 7 days, 30 days or 90 days. Escape returns to the workspace.

Filter by environment, provider, project or original model. Switch the breakdown between models and time intervals. The 24-hour view uses hourly intervals and longer ranges use daily intervals. Select the token count beside a prompt to inspect that turn, including each factory worker that reported usage. Thread details cover the full saved conversation. The cache hit rate divides cached reads by all input tokens. Reasoning tokens already count toward output.

**Model prices** lets you enter USD per million fresh input, cache read, cache write and output tokens. Your prices apply retroactively in this browser profile. Choose **Map to** to combine names and use the target model’s custom rates. Without custom rates, Factory Code uses the CLI’s estimate when available. An unpriced record contributes to tokens and stays out of the dollar total. A partial dollar amount shows **+ ?**. These estimates can differ from your subscription bill. A **CLI default** label groups runs whose actual model was unavailable.

Send `/usage-limits` as the entire main message to open saved limits locally, even while a turn is running. Claude Code can report limit events. Check the timestamp before relying on a snapshot. Factory Code does not read login files, import other CLI sessions or poll a provider for fresh account quotas.

Usage comes from new Codex and Claude Code invocations that return valid measurements. Interrupted calls may be missing. Counts stay with each saved run in SQLite, including archived runs. Deleting a conversation removes its measurements. Forks do not duplicate inherited usage. A paired runner needs to send these measurements for them to appear.

## Choose agent permissions

In a new chat, click **Default permissions** beside the model and choose **Full access** before sending your first message. The open lock and **Full access** label confirm your choice for this thread and its follow-ups. Only use Full access with trusted code. If a different mode is already selected, click its name to see the available choices. You can also press **Cmd/Ctrl + Shift + A**, or open **Cmd/Ctrl + K**, type `full access` and select **Permissions**. Opening the picker leaves the current mode unchanged.

You can change permissions later with an empty queue. Switching the sandbox mode during a local turn stops that turn. Send another message to continue. For a live change without stopping, choose **Apply rules**, **Always ask** or **Deny requests** for incoming tool requests. **Settings → Threads → New local threads** sets a local default and an optional override for the selected project. Switching to a runner starts at **Factory default**. Check the mode in **Review remote run** before starting.

| Mode | What happens |
| --- | --- |
| Factory default | Keeps the existing CLI configuration. Codex uses workspace write access. Claude accepts edits. Tool requests needing interactive approval are declined. |
| Supervised | Codex starts in read-only mode with its untrusted command policy. Claude uses its normal approval rules. Providers can perform allowed read-only work without asking. |
| Auto-accept edits | Allows workspace edits and lets the provider ask before other operations. |
| Auto | Requests the provider’s automatic review. Your installed CLI, account and provider policy determine availability. |
| Full access | Requests unsandboxed execution for Codex or bypass mode for Claude. **Only use this with trusted code.** Commands can affect files outside the project. |

Choosing one of the four explicit modes starts an interactive [Codex app-server](https://developers.openai.com/codex/app-server/) or [Claude Code](https://code.claude.com/docs/en/permission-modes) connection for that worker. Factory Code checks the sandbox, approval policy and reviewer Codex reports before sending a turn. A mismatch stops the launch. Claude applies its own policy and can decline a mode.

The local permission choice stays with a saved draft and then with the local thread, including queued turns and PR watch follow-ups. A side chat or fork inherits its parent's mode at creation. Separate comparison runs receive the chosen mode. Existing threads keep their previous setting when defaults change. Design runs retain their read-only rules. Paired threads remember the mode on the runner. GitHub Actions uses its own execution path. Project actions, interactive terminals and factory gates are independent of agent permissions.

To restrict the modes offered and enforced on a host, set `FACTORY_CODE_ALLOWED_PERMISSIONS` to a comma-separated subset of `standard,supervised,edits,auto,full`. A paired runner’s Full access opt-in still applies. These limits govern agent modes. Terminal sessions and scripts have their own permissions.

### Review a tool request

A waiting agent shows **Approval** in the sidebar. Open the thread to inspect the command, file changes or requested access. **Deny** refuses the operation. **Allow request** answers the displayed request. A Codex request for extra network or filesystem access lasts for the turn. **Allow for session**, when available, applies to the current Codex process. Each worker invocation starts a new process.

For a local tool request with concrete input, **Remember an exact match** saves a thread rule. Review, change or remove these rules in **Permissions**. They apply to the same worker, provider, input and scope in this workspace. Changing mode clears them. Supported MCP forms show the server and requested fields. Enter a JSON object with the requested scalar values or decline. Never supply secrets. Unsupported forms and URL prompts do not receive automatic approval.

The machine running the worker keeps pending decisions in memory. A page reload or restarting a paired desktop can recover requests while that worker is still waiting. Stop, provider cancellation, process exit or restarting the worker host closes them. Only the first answer to a live request is accepted. Activity records the decision and worker. Tool output and agent messages can also contain sensitive information.

## Follow live replies

Local Claude Code turns show incoming text automatically. For Codex in Factory default mode, enable **Settings → Providers → Models → Stream Codex replies**. This changes new local Codex calls across this server, including side chats and factory workers. New paired runner threads use the settings shown during confirmation. The default stays on `codex exec`. With native sessions disabled, ordinary requests stream through a fresh, ephemeral [Codex app-server](https://developers.openai.com/codex/app-server/) over standard input and output for each call. If your CLI lacks support, switch it off before sending another request. Codex can retry interrupted streams internally. Factory Code never resubmits a failed call through the other adapter.

**Responding** shows a Markdown preview. Scroll up to pause automatic scrolling. Return to the bottom to follow new text. Reopening the thread restores the current preview while the server is running. **Zen** hides Codex commentary. Internal factory route selections stay out of the preview.

Previews keep the latest 60,000 characters in server memory. A successful turn saves the provider’s completed reply once. If you choose **Stop** or the CLI fails during a reply, the thread keeps the partial text as **Incomplete reply**. A subsequent agent can receive that text as an incomplete, unverified reply. Interrupted commentary stays out of the handoff. A server crash can lose the current preview. Paired runner threads sample the current preview once per second while active. GitHub Actions uses its own refresh cycle.

## Answer agent questions

Local workers can ask a question in the main conversation or a side chat. Updated paired runners can ask questions in the main conversation. **Needs input** in the sidebar and the Inbox point to questions in main threads. Questions use your existing thread notification preferences. Choose one or more options as prompted, or enter a custom answer when available. You can paste, drop or pick files for a custom answer. All answers together share the 100-file message limit. Each question keeps its draft and position in the tab across reloads. Local questions that allow custom answers keep your note and files alongside a selected option. Select **Other** to write a response. On the final page, expand **Review answers** to check each response or jump back to edit. Dismissing a set with unsent work asks for confirmation.

Collapse the question heading to read the conversation without losing your answers. With the heading or an option focused, use ↑ and ↓ to move between options or press 1–9 to select a numbered choice. Check the question counter and use the navigation buttons to move between questions. Only the submission button sends your answers.

- **Needs your input** on a local factory stage means that routing and approval are paused until you submit the required answers. Answer while the worker is finishing or return from **Agent activity** later. **Continue with answers** makes another agent call at the same stage, which may incur charges. The decision stays with this request. A plan still requires a separate approval. **Stop run** cancels the request.
- **Optional** suggestions can be answered or dismissed while a factory worker runs. Unanswered suggestions close at the end of the stage.
- **Waiting for your answer** means the worker is paused. **Send answers** replies to that worker. **Dismiss** returns an empty answer or declines the question. Stop, worker timeout and server restart close these requests.
- **Agent can keep working** means you can answer later. **Steer with answers** sends your response to the same worker while it accepts messages. Once the thread is idle, **Start new turn with answers** launches a new turn with the thread’s current model and may incur charges. Open questions survive a server restart. Dismissing an open question sends nothing.

While answering a local factory question you can switch to **Write a follow-up**. **Hide follow-up** keeps your draft available as **Resume follow-up draft**, even while the stage waits. If the worker fails or the service restarts before saving a waiting checkpoint, **Review unsent answers** lets you copy your draft before retrying. It never submits those answers automatically. The same recovery is available after you stop a live blocking agent question. Copy any text you need before the next turn. On very short screens, choose **Hide follow-up** to return to the questions.

Factory Code exposes the asynchronous `ask_user` tool to local CLI workers, including the default Codex mode. Codex may call this one Factory Code tool without an extra approval during the invocation. In Factory default mode, native [Codex user input](https://developers.openai.com/codex/app-server/) requires **Stream Codex replies** and native [Claude Code questions](https://code.claude.com/docs/en/agent-sdk/user-input) require **Steer Claude Code**. The four explicit local permission modes enable those interactive connections automatically. Keep secrets out of answers. Submitted answers become part of the saved conversation.

## Inspect agent activity

Open **Agent activity** in the top bar to see work across projects. The control appears when work is running or needs review. It includes main threads, side chats, subagents, project design and evaluations. Open a row to inspect progress, answer a question or review a result. Running times show elapsed time. Evaluations report finished trials. A failure stays unread while Settings, full-screen Files or a maximized panel covers the conversation. Open it from Agent activity to return to the transcript.

When Design or an evaluation finishes while you are working elsewhere, a temporary in-app notice opens the result on request. Closing the notice leaves the update in Agent activity. Dismissing an update removes it from the workspace activity list across windows. Design systems and evaluation results stay in their respective views. Thread updates follow the existing read and snooze rules.

Expand a **tool calls** group to see the commands, edits and searches reported by an agent. Expand a call for its input, status, exit code and available output. **Copy command** and **Copy input** copy the text shown in the timeline, which can be shortened or redacted. **Copy output** includes retained lines outside the visible area. **Copy retained output** means the start of the log was clipped. Use **Expand output** to read long logs in the conversation. The display updates when the CLI supplies a new snapshot. Some tools only report on completion. **Open file diff** filters the saved turn diff to the files named by the tool. A file can include other edits from the same turn. Choose **Show entire turn** to remove the filter.

From the second prompt onward, **Jump to prompt** in the thread header lists each prompt with a short reply preview. Use ↑ and ↓ to browse, Home or End to reach either end, and Enter to jump.

Scroll up to read earlier messages without following new output. This tab remembers where you stopped reading when you switch threads. Choose **Scroll to end** to return to the latest reply and follow incoming text again. Older messages show the day alongside the time. Hover over a timestamp for the full date and time.

Use **Thread options → Find in thread** or Cmd/Ctrl + Shift + F. Select a short phrase in a reply before opening Find to search for that phrase. Repeat the shortcut to select your current query without losing your place. Use **Clear thread search** to start a new search. Find includes intermediate messages and tool details hidden by your current display settings. Each matching message or tool counts once. Press Enter or Shift + Enter to move between matches and Escape to close.

Under **Settings → Chat**, choose what appears on this device.

| Tool calls in chat | What you see |
| --- | --- |
| Show all | Expandable groups with each call and its status |
| Hide successful | Running, failed, declined and interrupted calls |
| Hide all | Progress messages and a Thinking indicator while the agent works |
| Zen | Requests and replies without tool groups or intermediate progress messages |

Approvals, failures that stop the turn and factory decisions stay visible. **Screen reader announcements** can include just turn status, intermediate messages too, or tool starts as well. The final reply stays in the conversation for manual reading. **Screen reader window title** adds the thread title and project to the window title, with a status prefix during work and approvals. Shared screens and time trackers may show this information.

**Inspect edit snapshot** shows Git tree IDs and a patch for each reported edit in a local worktree. Snapshots reflect the filesystem when the provider emits events. For completion-only events the baseline is the previous observed edit or turn start. Concurrent changes to the same path can appear together.

Start with `FACTORY_CODE_TOOL_PAYLOADS=1` to enable **Inspect tool payload** for future local calls. This stores full unredacted tool events, including potentially sensitive inputs and results, in private files under the thread checkpoint directory. They load on demand and stay out of chat history, handoffs and runner snapshots. Keep this off for sensitive work. `FACTORY_CODE_TOOL_DETAILS=0` disables both recordings.

**Storage and privacy**. Hiding calls only changes the display. Local tool activity is saved in plaintext with the thread. The compact timeline selects fields from Codex and Claude Code events, omits reasoning blocks and raw tool payloads, and masks some common credential patterns. Opt-in payload files preserve the original tool data separately. Commands, paths and output may still contain private information. Start the server with `FACTORY_CODE_TOOL_DETAILS=0` to omit tool inputs, paths and output on future calls. This preserves names, status, exit codes and agent messages. A paired runner omits tool input, output and file lists from saved tool activity sent to the desktop. Pending approvals can include raw commands, file paths and proposed edits even if saved tool details are disabled.

Each CLI invocation records up to 80 calls. The JSON line reader skips packets over 2,000,000 characters. In the compact timeline, tool inputs are limited to 1,600 characters. For supported commands and searches, live output retains up to 4,096 trailing characters per update, and finished output up to 12,000 per call, subject to shared limits per invocation. File reads, browser snapshots and arbitrary MCP responses are omitted. Follow-ups include outcomes and exit codes. [Conversation history settings](#continue-a-conversation-across-providers) control whether command details are shared as well. References to other threads exclude tool logs.

## Compose and queue messages

Local and updated paired runner prompts can contain up to 120,000 characters. Without a project default, direct chats start with the provider and model from the most recently updated local direct chat if that CLI is available. Model servers can have their own limits. Older runner and GitHub requests still have a 16,000-character limit.

- During a local or paired agent run, choose **Queue follow-up** to schedule the next message. This is the default action for Enter. This authorizes another invocation with the provider and model shown in the composer. It can incur provider charges. The message waits for the current run to finish successfully, including all approval gates. At a gate, switch between **Decision note** and **Follow-up** to keep those drafts separate.
- Click the queued count to collapse or expand the list. You can still pause or resume a collapsed queue. Adding a follow-up opens the list again. While the queue updates, you can still stop the current turn or send a request in another thread. Confirmation clears the submitted draft in its original thread and keeps newer edits.
- If the queue changes during an edit, choose **Add edits to draft** to append the text and files to your draft without changing the queue or sending a message.
- Select a queued message to edit it, use the arrows to reorder, or remove it with the cross. Alt/Option + Up at the start of the composer edits the latest queued message. Pause the queue before editing to hold the next turn. Editing alone does not stop dispatch.
- The server stores queued messages in SQLite. They survive switching threads, closing the browser and restarting. Stopping, rejecting a gate or a failed run pauses pending messages. A restart also pauses them by default. Choose **Resume queue** to continue. Sending a new request in an idle thread runs it first and resumes pending work on success.
- In an empty message field, press Up to recall an earlier request. Up and Down move through lines in a recalled prompt. At the top or bottom, they step through its history. Consecutive requests with identical text and attachments appear once. Side chats have their own history. Editing a recalled prompt makes it a normal draft. Use **Cite reply** or highlight text in a reply and choose **Cite selection**. The optional comment and Markdown quote stay editable in the draft. The reply link above the draft jumps back to the source.
- Cmd/Ctrl + S in the message field saves the draft to **Prompt stash**. Press it again in an empty field to restore a single saved prompt or search multiple prompts. The bookmark shows the number of saved prompts. Open it to search prompt text and filenames. Use ↑ and ↓ to select, Enter to append the prompt to the draft, or the copy button to copy its text without changing your draft. This browser can store up to 100 plaintext prompts, subject to available local storage. Restoring a prompt leaves its saved copy intact.

### Steer an active turn

For Factory default mode on a local or paired thread, enable **Stream Codex replies** or **Steer Claude Code** in **Settings → Providers → Models** before starting a turn or creating the paired thread. Under **Settings → Chat → Follow-up behavior**, choose **Queue** or **Steer** as the default on this device. While an agent accepts input, both actions are available in the composer. Cmd/Ctrl + Enter chooses the other action for one message.

- **Steer** delivers the message to the active worker. Codex uses [turn/steer](https://developers.openai.com/codex/app-server/). Claude Code uses [streaming input](https://code.claude.com/docs/en/cli-reference) and may finish its current work before reading the message. Both can make additional model calls and incur charges.
- A message appears as **Sent during turn** after the CLI confirms receipt. Stop stays available while waiting. The agent can still fail after receiving the message. If delivery is uncertain, check the thread before retrying.
- **Send now** on a queued message steers a compatible worker. When the thread is idle, this starts the selected turn and preserves a pause on any remaining items. If the CLI refuses or ends without confirming a queued message, Factory Code keeps it and pauses the queue. An unsent composer draft stays editable.
- Use Cmd/Ctrl + Shift + Enter to send the first queued message while keeping your draft. Ctrl + Enter also works outside text fields, in an empty composer or on macOS while drafting. The terminal keeps its own keys. Rebind **Send first queued message now** in Keyboard shortcuts.
- Changing provider, model or reasoning, sending a slash command, or granting new thread access requires a separate turn. Both providers accept files. Claude receives temporary copies of the files you steer in a separate directory for the current invocation. The directory is removed when that invocation ends. For an incompatible message or while waiting for a gate, **Move to front** changes queue priority without starting work.

### Commands and provider skills

Type `/` to see commands for this conversation. Search by name, abbreviation or words from a description. When skills appear in the slash menu, type `/skill` to browse them or `/skill:review` to narrow the results. Select `/model` in a local or interactive paired draft to choose models, or `/stash` to open saved prompts. Selecting either from inside a message keeps the rest of the draft. Commands such as `/compact`, `/clear` and `/side` appear when the thread supports them. Selecting one inserts it for review.

In a direct Codex or Claude Code conversation, type `$` followed by part of a name or description. Use the arrow keys to browse, Tab to insert or Escape to dismiss. For example, type `Check $rev`, choose `$review` and finish the request before sending. You can also use skills when editing a queued message. Turn off **Settings → Chat → Show skills in slash menu** to keep skills in the `$` menu only. The setting is per device.

- Discovery runs on the chosen machine. The paired runner returns names, scope, descriptions and manual invocation flags. It doesn't send skill files or installation paths to the menu. A new Git draft uses committed definitions from HEAD. Existing threads use the current worktree. Reopen the menu to discover changes.
- Codex uses the installed app server’s enabled skill list. The agent receives the native `$name` mention. Codex may expand a mention even inside code examples in a new prompt. Factory Code escapes dollar prefixes in replayed plain-text history and compaction input to prevent accidental repeat invocations.
- Claude Code reads `skills/<name>/SKILL.md` and Markdown commands under the Claude configuration folder and the project’s `.claude` directory. Personal skills win name collisions. Enabled installed plugins with standard skill folders use `$plugin:name`. Factory Code sends the last recognized skill as a native Claude command with the text after it as arguments. Send manual-only skills one per message, as the last skill.
- Use only skills you trust. New Git draft discovery stages up to 400 regular files of up to 256 KiB each and 8 MB total. Managed Claude definitions use the platform configuration directory or `FACTORY_CODE_CLAUDE_MANAGED_DIR`. Enabled plugins in `plugins/installed_plugins.json` and `plugins/synced_plugins.json` use the standard install-path registry layout. Symlinked project definitions and custom layouts may be missing. Claude background task starts, updates and completions appear in activity. The menu shows up to 400 provider skills.

### Reference local context

In a local message or queued edit, type `@` to find a file, project, thread or known model. File search accepts relative paths such as `@./src/app` and abbreviated names. Type `#` for linked and recent GitHub pull requests. Scroll the suggestion list to see more results. Use the arrow keys to select, Enter or Tab to insert and Escape to dismiss. Click a chip to inspect it. The plain text editor shows the underlying text.

- New Git threads list tracked files from HEAD. Existing threads use their own worktree, including untracked files that Git allows. Text previews support up to 256 KiB. Project mentions insert an absolute path. Model suggestions use the same local catalog as the model picker. These mentions leave the active workspace and model unchanged.
- Drag a local thread from the sidebar, paste a thread link from this server or choose a thread by title. Check the names before you send, queue or save an edit. A typed or restored `@thread(id)` has the same effect. You can share up to ten other local threads per turn.
- Each agent invocation in that turn gets the referenced IDs and titles. Its `read_thread` tool can retrieve the most recent 524,288 characters per thread in pages. The snapshot includes requests, replies and approval answers available when the invocation starts. It excludes logs and attachment contents. A provider can retain what it reads.
- Pull request suggestions use `gh` with the current GitHub origin and the 50 most recently updated PRs. Filter locally by number or title. Inserting a PR adds the URL to the prompt.

### Write Markdown

The message field and queue editor show Markdown formatting as you type. Move the caret into emphasis, a link or inline code to see the original markers. Local agents receive the Markdown source, including leading indentation and trailing spaces. Approval notes use plain text.

- **Enter** sends or queues a message. The queue editor inserts a line instead. **Alt/Option + Enter** inserts a line break. **Shift + Enter** continues lists, tasks and quotes. Use it on an empty item to leave the list or quote.
- **Tab** and **Shift + Tab** change the nesting of selected list items or quotes. Press **Escape** before **Tab** to move focus out of the main editor.
- Type three backticks, optionally followed by a language, and press **Enter**. Inside the fence, **Enter** keeps indentation and **Tab** and **Shift + Tab** indent or outdent selected lines. Enter a closing fence or press **Enter** after two blank lines to leave the block.
- Select text and type an asterisk, underscore, backtick, opening bracket or quote to surround the selection. Undo and redo stay separate for up to 12 recent nonempty drafts in this tab.
- Turn off **Settings → Chat → Rich text composer** to use a plain text box. This preference persists in the current browser profile. Switching modes preserves the draft.

### Read replies and preview Markdown

Agent replies and side chats render Markdown. **Show source** reveals the original text. **Copy Markdown** keeps the formatting markers and TeX delimiters. **Find in thread** shows matching replies as source so you can also find text inside link destinations and code fences. Select a passage to cite it, or use **Cite reply** for the full source.

- Choose **Wrap code lines** to read long lines without scrolling horizontally. **Copy code** keeps the original line breaks and omits the surrounding fence. Recognized languages use your theme’s syntax colors.
- **Compact table rows** keeps cells on one line. **Copy MD** copies the table with its Markdown formatting. **Copy TSV** and **Download CSV** export plain cells and prefix potential spreadsheet formulas with an apostrophe.
- Enable **Settings → Appearance → Render math** on this device for `$…$`, `$$…$$`, `\(…\)`, `\[…\]` and fenced `math` blocks. Invalid formulas stay readable as source. Code examples and sent requests stay literal.
- Open a Markdown attachment to switch between preview and source. In **Browse files**, choose **Preview Markdown** to read the current draft. **Edit source** returns to the editor with undo history intact. Previewing a draft leaves the file on disk unchanged.
- Local links in replies resolve from the checkout root. Links in workspace previews resolve from the file’s folder. The server checks that the target belongs to the workspace and can be opened as text, a PDF, media, a SQLite database or a supported archive. Web links open on click. Markdown displays raw HTML as text.

#### Diagrams and media

Use a fenced `mermaid` block in a reply or Markdown file. For example, try this in a workspace document and choose **Preview Markdown**.

```mermaid
flowchart LR
  A[Request] --> B[Review] --> C[Ship]
```

Choose **Source** to inspect the diagram, **Copy Mermaid** to reuse it, or **Expand** to zoom and pan. Save a diagram as SVG or PNG. Diagrams follow light and dark mode. Invalid diagrams, configuration directives, external resources and blocks over 32,000 characters fall back to source. Streaming responses wait for the final reply before rendering diagrams and media.

Use Markdown image syntax for workspace images, GIFs, audio and video, for example `![Preview](./output.svg)`, `![Narration](./speech.wav)` or `![Demo](./clip.webm)`. Choose **Expand** for a larger picture. **Pause animation** shows a still frame of a GIF. SVG previews use the image decoder and can be saved as PNG. Audio and video wait for **Load** before downloading. Workspace previews keep the 64 MiB limit and require a file visible in the checkout. Playback depends on the codecs on this device.

An external HTTPS embed shows its host first. Choosing **Load** contacts that host in a sandboxed frame without sending the referring page. Only load hosts you trust. Plain HTTP embeds stay as descriptions.

#### Read a reply aloud

Choose the speaker button on a completed reply or side chat. To read just a passage, select it first. Use **Pause**, **Resume**, **Stop** and **Follow** to control playback and scrolling. You can choose a local voice or change speed from 0.5× to 2×. Changing either restarts the current passage. Settings last until reload.

Read-aloud skips fenced code, diagrams and media controls. It highlights each word when the voice reports word positions. Otherwise it highlights the current sentence or part of a long sentence. Speech and highlighting depend on browser and system support. Starting a new reading or switching to source stops playback.

### Inspect a file or attachment

Open a text attachment in a draft, queue or sent request, or choose **Preview** in the file editor. The preview uses the current text, including unsaved edits. **Show source** switches to the original text within the viewer. **Edit source** returns to the workspace editor. Attachment previews are read-only.

- **Code and JSON** use syntax colors for supported languages up to 32,000 characters. JSON indentation preserves duplicate keys, escapes and large numbers. **Wrap lines** keeps long lines within the panel. **Copy source** copies the original preview text, including rows hidden by filters or pagination. Download attachments over 256 KiB for the full file.
- **CSV and TSV** use the first row as headings. Click a heading to sort, click again to reverse, or filter across all rows. Quoted cells may contain line breaks and separators. Files above 20,000 data rows, 100,000 cells or 512 columns fall back to source.
- **SQLite** opens a read-only snapshot of a `.db`, `.sqlite` or `.sqlite3` file up to 64 MiB with up to 100 ordinary user tables. Pick a table by name and row count. The arrow keys move between options, Enter selects and Escape closes the list. Hover over a column heading for its type and key or generated status. Click to sort, reverse or clear the sort.
- **Filter rows** searches the first 1,024 characters of each non-binary value in the displayed columns across all rows. Use the arrows to move through groups of 50 rows or columns. **Copy page as TSV** and **Export page as CSV** include the displayed columns and headers. Long text is clipped, blobs appear as sizes, and spreadsheet formulas get a leading apostrophe. Download the original for full values.
- The SQLite viewer reads just the main file. If another app uses a write-ahead log, recent changes may be missing. For current data, open a standalone backup made by that app. **Reload database** rereads the workspace file or the stored attachment.
- **Archive contents** lets you browse ZIP, JAR, TAR, TAR.GZ, TGZ and GZ files in **Browse files** or in an attachment. Search by path within the current folder and its descendants. Use Up and Down to move through entries, Right or Enter to open one, and Left or Backspace to go back. The viewer remembers your filter and page when you return from a file.
- Open an archive entry to read UTF-8 text, search it with **Cmd/Ctrl + F** or view an image. **Save copy** downloads just that entry. ZIP passwords for AES and traditional encryption are entered locally for each encrypted file. The viewer never unpacks the archive into the workspace.
- Archive previews support files up to 64 MiB with at most 2,048 entries. Individual entries must fit within 10 MiB to preview or save separately. The viewer skips symbolic links and unsafe paths. Gzip output is limited to 200 times the compressed size, with a 1 MiB minimum allowance and a 64 MiB ceiling.
- **PDF** opens a read-only reader for local attachments and workspace files up to 64 MiB and 3,000 pages. Enter a page number, rotate the document, pinch to zoom or select **Fit width**. Reopening the same file restores its position during this session. Enter a password to unlock an encrypted PDF locally. Closing the reader clears access.
- **Find in PDF** searches embedded text across pages, up to 12 million characters and 2,000 matches. **Escape** clears the search and returns focus to the document. Scanned images without a text layer have no searchable text.
- **HTML** opens as a static page in a sandbox. Scripts, links, forms and external resources are disabled. The preview supports inline styles and embedded raster images. Use the thread browser for a running site.
- **Cmd/Ctrl + F** in a preview focuses Find or the table filter. HTML switches to source for searching. **Enter** and **Shift + Enter** cycle through up to 2,000 matches. In the editor, focus the text and use **Cmd/Ctrl + F** for CodeMirror search.
- A local link ending in `#L12-L16` opens the source and selects those lines. A suffix such as `:12:4` places the cursor at the specified line and column.

### Attach local files

Use the paperclip, paste a file or drop it on a local or paired agent composer. Drop files on an interactive agent thread in the sidebar to open it and attach them to its draft. If the thread is waiting for approval, the files go into a follow-up message. Files begin uploading to the desktop server immediately. Transfer to a paired runner starts only when you confirm a run, send a message or answer, or save a queued message. Wait for the upload to finish before sending, queuing or stashing a message. The cross cancels an upload or removes a file. You can also send a file without typing a prompt. In a local Electron conversation, **Mention folder** or dropping a directory inserts its absolute path as text. Check that path before sharing the prompt.

- A paste of 32 KiB or more, or one that would exceed the message limit, becomes a text file. Use Cmd/Ctrl + Shift + V to paste inline.
- Attach up to 100 files per request. Images can be up to 10 MiB each and 80 MiB combined. Factory Code tries to resize oversized browser-readable photos to JPEG. macOS converts HEIC photos to JPEG. Other local files can be up to 2 GiB each. Provider limits may be lower.
- Select a file in a draft, queue editor or sent message to preview an image, PDF, archive, SQLite database, playable audio or video, or the first 256 KiB of a text file. The download button saves the stored file, including any image conversion.
- While an image fits the preview, use ← or → to browse the other images attached to that message. Click the image or press + to zoom in. Press 0 to fit it again or Esc to close the preview.
- The server keeps files under `uploads/` in its data directory, outside the Git worktree. Drafts, stash entries, queued turns and messages store references. Queued and sent files stay available while referenced. Unreferenced files, including those held only by drafts or the stash, are eligible for cleanup after 24 hours. Reattach unfinished uploads after a reload.
- Local agents and updated paired runners accept files. The CLI receives paths for the current request. Codex also receives supported images through its image option or app-server local image inputs. Claude Code receives the per-file folders as additional working directories. Review files for sensitive information before sending or queuing. Prompt links omit attachments.

### Share a draft

Choose **Copy prompt link** from the command palette or a sent message. A project with a recognized GitHub remote also offers **Copy prompt link with repo and model**. **Thread options → Copy thread link** links to an existing conversation. The palette also offers **Copy thread link with draft**.

These links use the local Factory Code server address. Anyone who receives one can read the encoded text. A thread link requires access to the same workspace. Opening a linked prompt shows a review dialog before adding it to the draft. It never submits a request, changes a checkout or overwrites draft text. Links support up to 8,000 characters. **Open prompt link** also accepts T3 Code new-prompt URLs. Choose an existing project if the repository is unavailable.

In a thread with linked PRs, use **Copy PR prompt link** to share a draft with its PR number. For links with a matching GitHub project, choose an existing linked thread or **Review PR for checkout**. The second option loads the PR and shows the draft. Choose **Work on PR → Create PR worktree** to confirm checkout. You can also add the prompt and PR URL to a regular project draft.

## Provider accounts

Under **Settings → Providers → Accounts and tools**, create a named local CLI profile. Choose Sign in and follow the CLI’s browser flow. Codex also accepts a saved `OPENAI_API_KEY` through stdin during sign-in. Claude accepts `ANTHROPIC_API_KEY` for direct API use. **Use** selects the account for future invocations. Switching accounts keeps the portable conversation and separates native history. **Use CLI default** restores the original environment.

Signing out of the CLI leaves saved API keys available. Remove those separately to stop using them. Secrets are write-only in the UI. The local service encrypts profiles using AES-GCM with a separate user-readable key under the same accounts directory. Protect that directory and its backups. Anyone with access to both can decrypt it. Profile CLI homes also contain provider-managed login files. Trusted MCP executables use stdio and receive configured environment variables. Enter arguments as a JSON string array and keep secret values out of them. Saving the same server name updates its settings.

## Work in a local thread

Choose **Thread options → Subagents** to delegate a task to Codex or Claude. Separate worktrees start at the parent’s committed HEAD. Sharing the folder also shares uncommitted changes. Open a child for follow-ups or approvals, stop it, or return findings to the parent’s next request. This shares a summary and leaves code in the child’s workspace.

- **Browse files** lists tracked and non-ignored files in the worktree. Type part of a filename or path in **Find file**. For example, `src tds` can match `src/todos.mjs`. Use ↑ and ↓ to select a result, Enter to open it and Esc to clear the search. Backspace in an empty search moves up one folder. Click the path above the editor to reveal the file in its folder or use **Copy relative path**.
- Create and move files with workspace-relative paths. Edit UTF-8 files up to 4 MiB or open media, PDF, archive and SQLite files up to 64 MiB. **Open external file** uses a read-only system picker without sharing the file with the agent. **Mention in chat** appends the relative path to a follow-up. **Save file** checks the original revision before writing. Use **Compare with disk** to inspect the saved text without replacing your edits. Copy your edits before discarding a conflicting draft.
- Unsaved edits trigger a browser warning before leaving. On reload, reopen the file in the same tab to recover the draft. The original and edited text use the browser’s local session storage in plain text. Recovery depends on available space and browser settings. Save important work before closing the tab. If the checkout changed, the draft opens read-only so you can copy your edits.
- Use **Hide file list** to expand a file. On wide screens, close the thread browser and choose **Show chat beside files** to keep the conversation and composer open while reviewing a file. Send a comment or follow-up without losing your unsaved edits. The editor becomes read-only while the agent runs.
- In **Settings → Threads**, choose **Use T3 Full access default** and save to opt in for new local threads. This permits actions outside the workspace without routine approval. Existing threads and project overrides retain their permissions.
- **Servers** refreshes while **Thread details** is open. It includes local listeners in live agent, terminal and project action process trees sharing this checkout, even with the terminal drawer hidden. Select a port to preview it. Stop sends SIGTERM to the verified process, which can close multiple ports. Detached processes outside those trees, unrelated programs and remote runners are excluded. Discovery requires `ps` and `lsof`.
- **Move terminal to right** docks terminal tabs on wide screens. **Running servers** uses `ps` and `lsof` to list loopback and wildcard TCP listeners belonging to the active local shell. Select a port to preview it or stop the owning process with SIGTERM.
- Set `FACTORY_CODE_RUNNER_TERMINAL=1` on a trusted runner before pairing to enable remote shells. Anyone with the runner token can then run arbitrary commands as the runner user on that host. Keep it private. Terminals use the same authenticated runner connection and need WebSocket upgrades through any proxy.
- **Toggle terminal** opens an interactive shell with the server user's permissions. Only use trusted checkouts. Shell commands can modify files outside the worktree and run independently of factory approvals. Shells start in the thread folder on the selected host. The workspace server keeps up to 24 shells alive across all threads. Server shutdown ends them.
- Use **Split terminal horizontally** or **Split terminal vertically** to add a shell beside or below the focused one. A group can show four shells. Select a number to focus a pane. **New terminal** starts a separate group. **Rotate terminal split** changes the direction of the whole group. **Move shell to separate group** keeps the process running.
- Drag the top edge of the drawer or a divider between shells. With a divider focused, use the arrow keys to resize. Press Enter or double-click to reset. Layouts are saved per thread on this device. A new browser profile can discover running shells but starts with its own layout.
- Hiding the drawer, switching groups or reloading keeps up to 5,000 lines and 8 MiB of recent output per shell. **Kill terminal** ends that process in every tab while leaving its output visible in the pane. **Reconnect** reattaches to a running shell or starts a replacement. Cmd/Ctrl + W closes the focused shell and removes the pane. A browser may reserve some shortcuts for its own controls.
- Set `FACTORY_CODE_TERMINAL_SHELL` to an executable without arguments to override the default shell. For fish, Factory Code adds `no-query-term` to the process environment unless `fish_features` already contains an explicit choice. Export any other fish feature flags you want to retain.
- Choose **Review turn N** under a local request or **Changes → Turn changes**. Use **Review turn** to compare earlier requests. **Recorded** shows the cumulative patch from the thread base. The arrow beside a file opens the current worktree version and preserves unsaved edits.
- The file name stays visible as you scroll through a long diff. Use **Copy file path** in its header. **Collapse all files** and **Expand all files** change the current review without changing the saved default. **Wrap diff lines** fits long lines in unified view. Split view wraps automatically.
- In Changes, press **Cmd/Ctrl + F** to search the loaded patch. Search opens the file with the current match and keeps other files folded as you left them. **Enter** and **Shift + Enter** move between matches. **Escape** closes search. **Settings → Diffs & pull requests** saves layout, color palette, whitespace filtering, default file expansion and automatic opening on completion in this browser.
- In an idle local agent thread, click a line number or select lines within a diff or the file editor and choose **Comment on selection**. Each comment adds a chip to the draft. Click a chip to check the excerpt. Send several comments together when ready. The CLI receives the path, line numbers, source and feedback.
- **Changes → Source control** shows the current working tree, staged files, committed changes since the branch started and up to 100 recent commits. Switch between unified and split views. Refresh after terminal or external edits. Use the plus and minus controls to stage and unstage individual paths. Review **Staged**, enter a message and choose **Commit staged changes**. The built-in Git adapter disables hooks and commit signing. Use the terminal if your repository requires them.
- **Publish repository** creates a GitHub repository through the signed-in GitHub CLI (private by default) or connects an existing remote. The new origin applies to the whole repository. **Pull changes** requires a clean checkout and only fast-forwards.
- **Push branch** asks you to review the commit and destination before pushing to a single supported origin without force. **Open pull request** works with GitHub.com and the authenticated GitHub CLI. Check the target branch, title and description, then create a draft or an open PR. The app verifies the remote branch tip and records the PR link in Activity. Pushing and creating a PR can trigger workflows and notifications.

The file editor and Git controls allow writes on finished, unarchived local threads. Read-only inspection remains available during a run. Paired file and shell access require [runner opt-ins](#connected-workspaces). Local Git actions stay on the desktop. GitHub Actions runs have no interactive checkout.

Right-click a terminal pane or press **Shift + F10** to copy, paste, select all or jump to the latest output. In agent threads, **Add to chat** quotes selected output in the draft. Review it for secrets before sending. When you scroll up, **Jump to latest** also appears directly in the pane.

Click a file reference such as `src/app.ts:42:8` or `./README.md#L3-L6` in terminal output to jump to a column or select a range in **Files**. The editor keeps unsaved changes. Paths can wrap across terminal rows. Quote names containing spaces. Relative paths start at the thread’s workspace root, even after a shell `cd`. Absolute paths and local `file://` links must stay inside that workspace.

In a local shell, click a printed loopback HTTP or HTTPS link with a port to open it in the thread browser. You can also use **Add selection to message** in the terminal toolbar to quote selected text.

| Terminal action | macOS | Windows and Linux |
| --- | --- | --- |
| Select retained output | Cmd + A | Ctrl + Shift + A |
| Previous or next shell | Cmd + Shift + [ or ] | Ctrl + Alt + [ or ] |
| Scroll one page | Shift + Page Up or Page Down | Shift + Page Up or Page Down |
| Jump to top or bottom | Cmd + Shift + Home or End | Ctrl + Shift + Home or End |

## Link issues to a thread

Paste a full issue URL into a local request, follow-up or steering message. For example, send `Fix https://store.atlassian.net/browse/PAY-482 using the Atlassian MCP`. The first URL becomes the primary issue. Factory Code also recognizes GitHub.com issue URLs such as `https://github.com/acme/shop/issues/317` and Linear links such as `https://linear.app/store/issue/WEB-93/focus`. A bare key such as `PAY-482` needs a tracker lookup by your agent to identify the right workspace.

- Click the key in the top right to read the description, comments, status, assignee and priority when available. Cmd/Ctrl-click opens the original. Pin the panel on desktop to follow the selected thread. Escape closes it.
- A count beside the key indicates additional issues. Viewing another issue leaves the primary unchanged. Use **Make primary** to change the key in the sidebar and header. Search threads by key, tracker, URL, repository or saved issue title.
- **Thread options → Linked items** lets you add an issue URL manually. A thread can have up to 24 issues. **Unlink** removes the local snapshot and prevents automatic relinking until you explicitly link that URL again. It preserves conversation history and leaves the tracker and checkout alone.

### How ticket details arrive

When Codex or Claude Code reads a ticket with an existing tracker integration, it can call the Factory Code MCP tool `link_issue` with the URL and an optional snapshot. This also works for an issue the agent discovered. An example tool input follows.

```json
{
  "url": "https://store.atlassian.net/browse/PAY-482",
  "snapshot": {
    "title": "Prevent duplicate charges",
    "status": "In progress",
    "description": "Disable Pay until checkout finishes.",
    "comments": [{ "author": "Sam", "body": "Check mobile too." }]
  }
}
```

Jira Cloud and Linear details depend on the agent returning a snapshot. **Draft refresh request** appends a request to the composer for you to review and send. Opening the panel never starts an agent turn. The first explicit open of a GitHub issue without a snapshot uses the server's signed-in `gh` CLI. **Refresh GitHub** reads it again. A pinned panel following a thread switch waits for **Load from GitHub** before making the first request.

The source and timestamp identify the saved snapshot. It may be incomplete or out of date. Descriptions are limited to 64,000 characters, with up to 20 comments of 4,000 characters each. Use the original tracker for all comments and attachments. Details are stored in the workspace SQLite database per thread and URL and remain accessible when switching provider profiles. Only share details appropriate for that workspace. Subsequent agent prompts include the linked URLs. The panel loads the cached body separately from thread history.

## Link pull requests to a thread

Open **Thread options → Linked items** or search for **Linked items** in the command palette. Enter a GitHub PR URL, `owner/repo#123` or a number for the current GitHub project. You can also right-click an activity link or a PR chip, or choose **Link to thread** on a PR. Add PRs from several repositories and use **Make primary** to choose which one to share. A registered project with the matching GitHub origin enables in-app review.

Linking changes local thread metadata. It leaves the checkout and push destination alone. Unlinking preserves the activity history and prevents automatic relinking. Local agents receive the linked URLs on their next invocation. The `link_pull_request` MCP tool accepts a GitHub PR URL for its own thread and respects manual unlink choices.

The server matches open PRs by source repository and branch when you view PRs. At startup and every two minutes it also uses the local GitHub CLI to check repositories with a remote-tracking branch for an unsettled local thread. It reads one page of up to 50 open PRs per repository per pass. It never wakes an agent for this lookup. Linked titles and statuses reflect the last observed GitHub data. Open a PR to refresh it.

### Watch a pull request

In an unsettled local agent thread, open **Thread options → Linked items**. Choose **Watch PR** next to a linked GitHub PR and confirm **Start watching**. An agent can also call `watch_pull_request` to suggest a watch. Choose **Review watch** in Activity to confirm it.

**A watch can start paid agent turns and change files.** It uses the thread’s current agent, model, permissions and worktree. The server checks GitHub about every two minutes while running. The first successful read records the current state. **Check now** requests an immediate read. Watches persist in SQLite and resume when the server restarts.

- New failures, passing required checks, completion of remaining checks, merge conflicts, removal from the merge queue and other people’s new or edited comments and reviews can trigger follow-ups. A merge or close ends the watch and can trigger a final follow-up.
- The default sidebar lists watched threads under **Working** unless they are pinned, grouped, snoozed or waiting for approval. Pending changes wait for active work, approval gates, the message queue and publication. After a failed or interrupted turn, complete a new turn to release pending updates or stop the watch.
- **Manage watches → Stop watching** drops pending updates for that PR. It leaves an already running turn alone. Stopping the run, rejecting an approval, settling or archiving the thread stops all its watches. Unlinking stops the associated watch. A running agent can use `unwatch_pull_request` for a watch that was active when its invocation began.
- A watch stops after eight consecutive failed reads or ten consecutive comment-only follow-ups. A new commit resets the comment counter. A read covers up to 5,000 checks. Larger discussions trigger additional requests for older comments, reviews and inline replies, up to 5,000 records per category. The last 100 matching timeline events can reveal intervening closes, reopens, force pushes or queue removals. Polls can still miss short-lived changes without a timeline record. The automatic message includes the PR URL, revision and change categories. It omits comment bodies.

### Investigate AWS CloudWatch Logs

In a local Codex or Claude Code thread, ask **“Investigate in CloudWatch why checkout is slow.”** The agent is instructed to offer inline setup only for explicit CloudWatch investigations. Choose a trusted AWS profile and region, connect, check the account and role, and select a log group. **Allow & investigate** grants access for the thread and continues the original request in a new agent turn. Dismiss setup to skip it. The AWS CLI is needed for interactive SSO sign-in. Configured profiles can work without it.

The agent’s **Incident** query publishes a chat card with per-minute p95 latency when available, error counts and ranked error patterns. **Compare** overlays the preceding window. Select a minute or pattern, expand an event, then trace its request ID through the loaded events. Elapsed times are relative to the first matching log. **What changed?**, **Find it in code** and **Add to draft** prepare an editable message for review. Check excerpts before sending.

The thread retains chart values, group, region and scan metadata. Detailed events for the five newest investigations stay in server memory while access is active. Selecting events, comparing windows and using `cloudwatch_read` on these snapshots do not start a new AWS query. Disconnecting, archiving or restarting the server expires the details. Messages sent to the agent and its responses may still include log excerpts. Select the group on the card to manage access in the right panel.

For a focused investigation, try **“In CloudWatch, compare the last two releases and show me what started failing.”** The agent can call `cloudwatch_visualize` with one to three views. Select a metric, scrub a minute with the mouse or arrow keys, or pick a row or span. **Ask about selection** prepares a draft referencing that report. The five newest reports stay in server memory for this connection. The transcript saves their IDs. Reopening them with `cloudwatch_report` makes no AWS requests.

Each log view runs a separate, potentially billable Logs Insights aggregation over the selected 5, 15, 30, 60 or 120 minutes. These queries are independent of the 1,000-event incident sample. Hatched minutes and dashes mean missing data. Available views depend on the fields the application emits.

| Question | View and evidence |
| --- | --- |
| Is the service failing more often? | **Traffic** shows request volume, status classes and 5xx rate. Use one HTTP completion record per request with a numeric status. |
| Which route or version is affected? | **Endpoints** and **Releases** rank up to 20 groups by volume using route or version fields alongside HTTP status. Switch columns to sort the displayed groups. Releases also show p95 when durations exist. |
| What changed? | **NewErrors** compares error types or exact messages against the preceding window. **Deployments** marks explicit deploy events on the error timeline. **Anomalies** estimates a range from the median and median absolute deviation of at least five prior minutes with data. |
| Are only some requests slow? | **Latency** counts samples in six duration bands per minute. It reads `durationMs`, `latencyMs`, `duration_ms` or Lambda `@duration`. |
| What happened to customers? | **Business** compares explicit events such as `payment_failed`, `registration_failed` and `checkout_abandoned` from `businessEvent`, `eventType` or `event`. These counts can include retries. |
| Are cold starts or slow queries involved? | **ColdStarts** uses Lambda REPORT records for initialization, execution time and memory. **SlowQueries** reads `Query_time` in seconds or `slowQueryMs` in milliseconds and omits SQL text. |

**Optional sources** in setup or the CloudWatch panel are off by default. Disconnect before changing the approved scope. Your model provider receives the results and may retain them.

- **Infrastructure** uses `cloudwatch:GetMetricData` for one named Lambda function, REST API Gateway API, ECS cluster/service pair, RDS instance, SQS queue, DynamoDB table or CloudFront distribution. CloudFront uses global metrics in us-east-1. Missing or partial series stay blank. Some series require additional monitoring.
- **Trace** and **Dependencies** share one `xray:BatchGetTraces` lookup for the exact X-Ray trace ID you enter. The waterfall and dependency tree show up to 100 timed spans from that trace, independent of the log window. The report excludes raw segment documents.
- **Costs** uses `ce:GetCostAndUsage` for the verified account across all regions. It compares unblended spending over the last seven completed UTC days with the seven before them. Leave the optional cost allocation tag blank to group by service or supply an active tag key to compare workloads. The view shows the largest costs and increases, flags estimates and skips incomplete pages.

For manual inspection, open **Right panel → + → CloudWatch** in a local thread or search the command palette for **AWS CloudWatch Logs**. The panel reads profile names, regions and SSO availability from the server user's shared AWS configuration. It does not import access keys into Factory Code. Use only profiles you trust. A profile can run an external credential process.

1. Choose a profile, check its region and select **Connect**. Factory Code uses the AWS SDK for JavaScript and verifies the account and ARN with STS. Check these before querying production. If no profiles appear, configure one on the server machine and refresh the list.
2. For IAM Identity Center profiles, use **Sign in with AWS SSO** if the cached session has expired. This runs `aws sso login` for the selected profile and opens the AWS sign-in flow. The CLI must be available to the server for this step. You can also sign in from a terminal and reconnect. Profiles that require an interactive MFA prompt during credential resolution are unsupported.
3. Pick a log group or use the pencil button to enter an exact name or search prefix. The search button lists up to 50 groups matching the prefix. If listing is denied, enter the full name.
4. In **Incident**, choose 5, 15, 30, 60 or 120 minutes. Leave the UTC end time empty for the latest complete minute, or choose a historical time. **Analyze incident** scans that window and the preceding window together. **Refresh** runs a new query. Switching chart types, selecting a minute, severity or error pattern and searching the loaded events are local operations.
5. Choose **Peak** to see errors from the busiest error minute. Expand an event to inspect the stream and message. **Trace** finds other loaded events with the same request or trace ID in the selected window. **Investigate with agent** adds a summary and up to three excerpts to the unsent draft. **Add to draft** quotes one event. Review before sending. Common secrets are masked and messages are limited to 800 characters. Other sensitive information may remain.

The dashboard uses up to 1,000 newest events across both windows. On overflow it flags partial minutes and hides comparisons. Try a shorter window or an earlier end time. Severity and error patterns are local estimates based on message text and structured fields such as `level`, `errorType` and `statusCode`. Error share is a fraction of log events, not a request failure rate. The latency chart uses the 95th percentile of numeric `durationMs`, `duration_ms` or `latencyMs` samples. Long or nonstandard JSON may lose structured fields. Missing latency is displayed as unavailable.

**Trend** counts messages containing error, exception, fatal or timeout, ignoring case. **Errors** shows the newest 40 matches and **Recent** shows the newest 40 events. Choose 15, 30, 60 or 120 complete minutes and select **Run query**. Times are UTC. These text searches may include false positives and differ from the incident estimates.

Run `pnpm test:aws-local` with AWS CLI v2, uv and Playwright Chromium installed to replay a synthetic checkout incident without an AWS account. The test starts Moto on loopback with isolated configuration and dummy credentials, creates profiles and log streams using the CLI and compares the browser with the raw Logs API. Screenshots are saved in `test-results/aws-local/`. Moto implements only part of Logs Insights. The regular AWS journey uses controlled responses for filtering, aggregation and SSO errors.

**Agent access** is off by default. Enabling it lets subsequent local Codex and Claude Code invocations in this thread use `cloudwatch_investigate` for the selected account, role, region and log group. Try “Use CloudWatch to check the last 30 minutes for errors and relate them to this code.” The provider can receive log excerpts and may retain them. Trend, Errors and Recent queries produce compact result cards with counts, group, region and scan size. Tool access survives closing the panel. Disable it before changing groups or profiles. Archiving the thread or restarting the server also clears access. This setting governs the Factory Code tool only. Independent shell access uses the machine's permissions.

Use a least-privilege AWS role. Queries use `logs:StartQuery`, `logs:GetQueryResults` and `logs:StopQuery`. Group discovery uses `logs:DescribeLogGroups`. CloudWatch Logs Insights queries can incur charges. One request runs per thread at a time. Cancel or close the panel to interrupt a manual query. Factory Code attempts to stop unfinished queries once it has their IDs. Queries time out locally after 45 seconds. The panel requires a direct local connection and is unavailable through the HTTPS relay or on remote runners.

### Project actions

Open **Thread details** in a local project. Choose **New action** to save your first command. The first action in the list becomes the one-click command. Use the adjacent arrow to run another action, create one or choose **Manage actions** to reorder, edit or delete commands. **Settings → Projects** opens the same manager. Choose **Import t3.json** to review the repository's `scripts` array. Read every command and trigger before approving. **Actions run with the server user's shell permissions**, including in newly checked out pull requests. A trusted command such as `pnpm test` can execute code supplied by the checkout.

Factory Code stores up to 50 actions per project in its local database. It reads a regular `t3.json` in the project root up to 512 KiB. Editing the file has no effect until you approve another import. Matching names replace the saved definitions and retain their local shortcuts. Other actions stay in place. The importer ignores unrelated project settings.

```json
{
  "scripts": [
    {
      "name": "Check dependencies",
      "command": "pnpm install --frozen-lockfile",
      "icon": "configure",
      "runOnWorktreeCreate": true,
      "async": false
    },
    {
      "name": "Dev",
      "command": "pnpm dev",
      "previewUrl": "http://localhost:5173",
      "autoOpenPreview": true,
      "stopOnSettle": true
    }
  ]
}
```

- Run a saved action from the project menu, the thread details or the command palette. Assign **Cmd/Ctrl + Alt + Shift + 1–9** in the editor. Each action gets a terminal in the thread folder. Open **Project actions → Thread terminals** to return to a running process or inspect an exit code. Choose **Close action output** to release a finished terminal.
- **Run when a worktree is created** starts setup in list order for new local Git threads. PR checkouts skip automatic commands unless you choose **Create PR worktree with actions** after reviewing the commands. Changing any project action invalidates this PR approval. Setup runs in the background by default. Enable **Wait for success before starting the agent** to block subsequent steps and the first agent launch on failure. Follow-ups reuse the existing folder.
- **Stop when the thread settles** stops a running action. **Run in the worktree on settle** starts cleanup after those stops, skipping main checkouts, forks sharing a parent folder and workspaces with active runs. The server runs cleanup commands one at a time. Successful automatic commands close their terminals. Failed commands leave their output available.
- Use **Open action preview** to visit the configured HTTP or HTTPS address. **Open preview on launch** opens it for manual launches and active setup jobs in the current thread. If the server is still starting, reload the browser panel.

## Review a GitHub pull request

Open **Pull requests** from the top bar of a local workspace. The project picker lets you inspect another registered project without switching threads. Factory Code reads the project's GitHub.com `origin` and uses the GitHub CLI account on the server. A GitHub Actions workflow is optional.

- Filter by state and sort by update time, creation time or discussion. Search the loaded results by title, author or branch, or enter a number, `#123`, a GitHub PR URL or `gh pr checkout 123` and press Enter. Pasted commands are read as text. Use the project picker for another repository. Load more results in groups of 50. Name a view and save it to keep its query, filter and ordering on this device. Reuse its name to update it.
- **Overview** shows the description, requested reviewers and merge controls. **Discussion** combines reviews, line comments and general comments. **Commits** links to individual GitHub commits. **Checks** shows check runs and commit statuses. Missing permissions or partial results produce warnings.
- In **Code**, press **Cmd/Ctrl + F** to search the loaded patches. Click a line number or select a range and choose **Comment on selection**. Save each draft comment. **Mark viewed** immediately updates your GitHub viewed state and collapses the file. A subsequent push can reopen it as **Changed**.
- In **Review**, edit or remove comments, write a summary and choose whether to comment, approve or request changes. The browser stores drafts locally by repository and PR number. **Publish review** sends the review to GitHub. Reviewer requests and merges have separate confirmation dialogs. Merging can start remote workflows.
- The server rereads the PR before writing. If the head commit, base commit or target branch changed, choose **Load new commits**. Use **Keep as summary** to carry forward previous feedback without reusing stale line positions or an earlier approval. Check the new code and choose the review decision again.
- On an open PR, choose **Work on PR** and review the source repository, target and commit. **Create PR worktree** fetches that revision into a new local branch and thread. Your existing checkout stays in place. The thread starts idle. Inspect the files before running commands or sending the first request. If the project has a local factory, you can select it during setup.
- After committing in a same-repository PR thread, open **Changes → Source control → Update PR branch**. Check the destination and choose **Push to PR** to publish a fast-forward update. This can trigger GitHub workflows. **Push branch** publishes the separate thread branch. For a fork, **Update fork branch** requires write access and confirmation of the source repository and branch. **Pull PR updates** fetches GitHub’s current PR head into a clean checkout and permits only a fast-forward.
- **Work on PR → Use the original folder** switches a clean, unused project checkout to a new local branch at the verified PR revision. Inspect the code before running scripts. Automatic setup stays off.
- **Review guide** highlights large unviewed changes, tests and checks. Use **Discussion** to publish replies, resolve or reopen conversations. Controls cover the first 100 conversations with up to 20 recent comments per thread. **Review URL** saves a custom HTTPS template on this device with `{repo}`, `{number}` and `{head}`.
- **Overview** supports auto-merge and merge queue changes where GitHub repository rules allow them. These operations can trigger merges and deployments. **Stack pull request** opens another PR from a published branch against the current PR branch. Parent and child navigation uses the currently loaded PR list.
- PR links created by Factory Code open in the app by default. Hold **Cmd/Ctrl** while clicking to open externally, or change **Settings → Diffs & pull requests**. PR mentions also offer a review shortcut.

The panel requires a connection. It uses GitHub's available patch data and shows up to 100 check runs and 100 commit statuses. Check GitHub directly if a write fails after a network interruption before trying again.

## Preview a running app

Run `pnpm exec playwright install chromium` once if Chromium is missing. In a local thread, choose **Right panel → Browser** or **Toggle browser** in the command palette. Enter an HTTP or HTTPS address, or select a local URL found in the thread’s recent terminal output. These links come from printed text and can point to servers that have stopped. Open another tab with **+**. Use **Maximize right panel** for more room.

With the thread browser focused, use Cmd/Ctrl + L to select the address and Escape to discard edits. **Copy page URL** copies the loaded page even while you edit the address. On a tab title, use ← or → to switch tabs and Home or End to reach the first or last tab. Cmd/Ctrl + F opens **Find on page**. Use Enter or Shift + Enter to move between matches and Escape to close Find.

The web and Electron apps show frames from a separate Chromium session on the host. Click to focus the page, type, paste or scroll, and use Escape to return focus to the workspace. Try the phone and tablet presets, rotate the viewport, change the color scheme, search the page, read the console or inspect the accessibility tree. **Pick element to comment** adds the page URL, element details and your comment to a local agent draft. Check the content for sensitive data before sending.

**Save screenshot** downloads a PNG. **Record browser** captures the streamed page without audio. Stop to download a WebM in browsers with recording support. Hiding the panel or switching tabs ends recording. The frame rate depends on page speed and visibility.

Each thread has its own temporary site data and up to eight tabs. Hiding the panel leaves pages running. **Reset browser** closes the tabs, clears site data and revokes agent access. Reset an unused session to free one of the eight browser slots. Server shutdown clears all sessions. Pages can reach network services available to the host. Only open pages you trust.

**Agent access off** lets you opt into sharing the thread’s browser with subsequent local Codex or Claude Code invocations. The permission covers every tab in the thread, including authenticated pages. The `preview_*` MCP tools can read the page, console and local server links, interact with controls, navigate and take screenshots. During an invocation, choose **Take control** to pause tool access, then **Release control** to resume. **Revoke access** disables the tools for this thread. Closing the panel leaves the permission unchanged. These controls govern the shared browser tools only. They do not restrict the provider’s separate CLI permissions.

## Prototypes in chat

Ask a local Codex or Claude Code agent for a prototype in a regular thread or a **No project** scratch thread. For example, try “Prototype a searchable project picker with favorites.” The interactive HTML appears inline. Try it, then ask for changes in the same conversation. Each revision is a new reply. No design system, dedicated editor or project files are required.

**Source** shows the HTML. Expand the preview for more room and press Escape to return. Switching themes updates the frame without reloading it. **Add HTML** attaches your own page to an existing thread. The thread retains the HTML across restarts. Reloading resets interactions inside the page.

Factory Code instructs the agent to preview its work before publishing it. These local tools support the conversation.

- `html_preview` accepts inline HTML or a worktree HTML file and returns a Chromium screenshot, height and console output. The agent can check light and dark appearances and widths such as 390px. Install Chromium once with `pnpm exec playwright install chromium` if needed.
- `html_render` publishes a titled visual. A title alone reuses the most recent preview in that invocation. Up to five attachments per invocation share slots with factory proposals, PR links and watch requests.
- `html_read` lists previous visuals or reads one by index. This gives follow-up turns the original HTML even after a provider change. The tool uses a temporary private snapshot of the current thread and is available only when that thread already has HTML replies.

Each page can contain up to 256 KiB of self-contained HTML. Use inline scripts, CSS, SVG and data images. Sandboxed frames block external resources. Use natural content height, fluid widths and theme variables such as `var(--background)`, `var(--foreground)`, `var(--card)`, `var(--border)` and `var(--chart-1)` through `var(--chart-6)`.

## Optional project design system

Choose **Design system** below the new-thread composer or from the command palette. You can also open **Design** in the right panel. Choose Codex or Claude Code and select **Generate design system** to extract tokens, components and interaction patterns from the registered project folder. Research uses that folder even when a thread has its own worktree. The installed CLI sends project context to its AI provider and can incur charges. It does not write project files.

- **System** lets you search tokens, states and sources. Expand a token to inspect its location. **CSS declaration verified** means the local parser found the declaration. Simple aliases can resolve through relative CSS imports. Other findings and component previews are agent interpretations.
- **Check for updates** compares the current checkout with the saved catalog. Review the proposed changes, then choose **Apply update** or **Discard update**. A clean check refreshes source references. **Rebuild system** starts fresh. Work continues in **Agent activity** across threads, panel changes and reloads. Open a task there to stop it, inspect a result or retry a failure.
- **Guidance** records project design decisions. Local Codex and Claude Code agents can use saved guidance and tokens through the read-only `design_context` tool. Prototyping never starts research automatically. The tool is unavailable to ACP, remote runners and GitHub Actions.
- **Archive** appears for projects with previously saved prototypes. You can still open them, inspect the HTML or delete a saved version. New prototypes stay in the thread where you requested them.

The project catalog, guidance and archived prototypes live in workspace SQLite with a 6 MiB limit per project. Removing the project deletes its design history. The agent receives a private snapshot for its invocation.

Run `pnpm test tests/design.test.ts` for evidence, storage, job and MCP tests. After `pnpm build`, run `pnpm test:journeys design` to exercise the chat and optional design system with fixture agents.

## Use PStack without creating a factory

1. Open a Git project and start a new **Local** thread. Choose **PStack · Built-in** in **Workflow** above the composer. Choose Codex or Claude Code, a model and a reasoning effort independently. The bundled harness uses Codex when you explicitly choose **Factory defaults**. Describe the outcome you want. The intake model selects a playbook for each request and explains its choice. The workflow preview shows the available routes.
2. Choose **Set as project default** to reuse this selection for new local threads in that project. The server stores your choice in SQLite. Selecting a different workflow for one draft leaves the saved choice intact. **Reset project default** removes the saved choice for future drafts. Existing runs retain their own factory snapshot.
3. For a shared starting point, open **Settings → Global defaults** and choose **PStack · Projects without a factory** or **PStack · All projects**. Saved project choices take priority, including **Direct agent**. Fallback keeps invalid manifests visible. Plain folders, remote runners, GitHub Actions and the offline example keep their existing workflows.
4. Open the workflow preview to inspect workers, routes and approval gates. **Customize for project** and **Copy to Global Studio** open editable drafts when the corresponding destination is empty. Review and save to install the complete copy, then choose that copy under **Workflow**. Enabling the built-in version alone writes no factory files to your repository.

The [PStack blueprint](pstack/factory.yaml) works without a plugin install or network fetch. An explanation follows the investigation path. A bug goes through reproduction and root cause analysis before implementation. Larger changes use separate verification and review workers that can return a patch for rework. Built-in stages can report a checked outcome and skip a separate routing call. The draft estimates straight paths. Extra questions, fallback routing and rework can add calls. Written replies during feature design or refactoring can lead to plan review. Check remaining assumptions before approving. A **Blocked** report means the requested work is incomplete and pauses queued follow-ups. See [playbook mapping and runtime limits](pstack/README.md).

## Follow a local factory run

When a project ends at a stage with the ID `blocked` whose routes all lead to `end`, Factory Code marks the work **Blocked** and pauses queued follow-ups. Review the report before resuming the queue. An intermediate stage with a recovery route can still continue normally.

Without a saved or global override, new local threads select the detected factory by default. Existing direct chats keep using their original workflow. If a factory is detected, **Copy request to factory draft** opens the latest text request in a separate draft for review. It leaves the original worktree and conversation in place. Requests with attachments or thread references offer a blank draft instead. If the manifest fails validation, the chat shows the error and **Refresh factory** checks the project again after a fix.

Open a trusted Git project with a supported `factory/factory.yaml`. Choose **Local** and the project factory under the composer. The workflow button above the prompt opens the blueprint. Check its stages, workers and approval gates before sending a request. **Factory defaults** uses the configured harness per worker.

- **Watch the work.** The factory panel shows the active stage, next handoff, hooks and approval gates. Expand a hook receipt in the conversation to inspect its checks. In Sketchcast, preview the available blueprint routes before intake. Once the local runner chooses a route, the panel follows its size and selected stages as the plan changes. Expand a completed stage for its report. The local run ends by applying a patch to the worktree. Select a stage to inspect its instructions, inputs, expected output and reports. The expanded **Blueprint** view pairs the map with the decisions for this request. A follow-up starts a new path through the same saved blueprint.
- **Review a gate.** Inspect the changed files, add a decision note, then approve or reject. Reject stops the run. Approving a changed worktree refreshes its recorded changes and asks for another decision. The check compares a Git checkpoint when available and the recorded diff. Ignored files and external side effects are outside this review. A gate does not sandbox earlier workers.
- **Trace a branch.** The foreman reports matching rules. The first matching rule in manifest order wins. The selected route is marked on the map. A missing or malformed match stops execution.
- **Recover deliberately.** After a worker or foreman failure, expand **Retry stage** or **Retry routing**. Inspect the worktree first. Retry uses the saved request and blueprint, keeps earlier results and approvals and can incur new charges. It does not roll back partial edits or external actions. Only local runs with an unfinished recorded invocation are eligible. Rejection, cancellation and setup failures require a new decision about how to proceed. An interrupted worker is never restarted automatically.

The [local factory journey](tests/localFactory.ts) uses a disposable Git checkout and scripted provider responses. It runs the regression tests inside the new worktree and checks that the original stays clean. Run it with `pnpm build && pnpm test:journeys localFactory`.

### Hook profiles in Open Factory Spec 0.2.0

Factory Code reads the [0.2.0 hook declaration](vendor/open-factory-spec/SPEC.md#hook-sources-and-enforcement). A profile defines the events and the files inside the hook directory. For a project with a single attached GitHub repository, add these fields to the manifest. Replace the owner and name with the checkout's GitHub origin.

```yaml
schemaVersion: "0.2.0"
repositories: [{ owner: acme, name: editor }]
hooks:
  - format: factory-code
    repository: { owner: acme, name: editor }
    path: .github/factory/hooks/guard
    strict: true
```

Create `.github/factory/hooks/guard/hooks.yaml` in the same project.

```yaml
afterWorker:
  - name: Protect workflow files
    protect: [.github/workflows/, .github/factory/]
```

- **Order.** Each worker inherits `workerDefaults.hooks` unless its frontmatter sets `hooks`. The worker list replaces the defaults. An empty list clears them. Factory hooks always run last and cannot be cleared by a worker.
- **Edit rules.** The `factory-code` profile accepts an ordered `afterWorker` list. Each rule has a name and either `protect` or `allowOnly`. Values are literal, case-sensitive prefixes of Git paths. End a directory prefix with `/`. Use `allowOnly: []` for a read-only worker. A denial stops routing even when the source is non-strict. The worktree remains available for review. These checks compare Git trees at worker boundaries, including untracked files that Git sees. They cannot prevent a write, detect transient edits, or isolate external effects.
- **Loading.** Repository paths are relative to the project root. With no repository, use an absolute path inside this project. The local checkout is already prepared, so even deferred sources load immediately. Symlinks and traversal are rejected. Missing or invalid strict sources block execution. Non-strict load and checkpoint errors produce a diagnostic. Unsupported profiles block execution even without `strict`. Neither profile prompts for approval or accepts shell commands. Use blueprint gates for human decisions.
- **Inspection.** Select a stage in **Blueprint** to see its effective rules. The run history records hook activity. Each built-in run keeps its parsed rules with the workflow snapshot.

### Sketchcast local runner

When Intake or another stage asks questions, the thread shows **Needs input**. Review the questions in chat. Choose an option, type your own response, or add details to a selection. **Recommended** marks a suggestion from the worker. **Show full question** reveals its original wording. Unstructured questions accept a written answer.

**Send answers and rerun** starts a fresh pass at Intake in the same thread with the original request and all answers so far. The previous runner has exited, so earlier stages may run again and incur charges. **Stop run** cancels the request. Opening a pending question never starts an agent. If an earlier build reported a matching local clarification as a failure, reopening Factory Code can recover it from the saved runner output.

Sketchcast declares `x-factory-code.localRunner: sketchcast`. Opening the project reads its definition without launching code. Choose **Enable project runner** in a new local thread only after reviewing the checkout. This authorizes repository scripts, dependency installation and Claude Code with permission prompts bypassed. The local line runs without the CI network sandbox. It needs the project's tools, including the factory's YAML dependency, local Claude sign-in, pnpm, npm and ffmpeg. Approval persists for this checkout across restarts, new threads and changes to the blueprint, workers, hooks and scripts. A replacement checkout or different repository needs separate approval. If a stage is waiting, you can enable the runner from its question card. **Send answers and rerun** uses the displayed revision. Choose **Disable project runner** in a new thread to revoke access.

Send text with Enter. Sketchcast owns intake, size, model choices and rework. Intake chooses one of the blueprint routes declared in `blueprint.x-sketchcast.routes`. Its strict `sketchcast` profile maps `afterPass` stage IDs to ordered named checks (`cleanup`, `evidence`, `page`, `report`). The built-in runner cannot run these checks. The local adapter tracks progress in a disposable clone and applies the successful patch only if the thread worktree is unchanged. The final message shows the output directory. Review before publishing.

## Evaluate a factory

Open **Evaluations** (the flask in the sidebar or Studio) in a local Git project with its own factory. Use **Add task** or choose **Add to benchmark** from a completed local thread. Check the original request, choose the commit from before the fix and describe the outcome the judge should verify. Review the text for private information before saving. Saving writes YAML into your project. Commit the files when you’re ready to share the benchmark.

For example, create `benchmarks/checkout/suite.yaml` under the directory containing `factory.yaml`. Replace the candidate model with one available to your developer worker.

```yaml
name: Checkout regressions
scopeMode: task
tasks: [empty-cart]
configurations:
  - name: Current
  - name: Candidate
    workers:
      - worker: developer
        model: your-candidate-model
```

Create `benchmarks/checkout/tasks/empty-cart.yaml` under the same factory root.

```yaml
title: Empty cart
prompt: Fix checkout for a cart with zero items and verify the total.
successCriteria: An empty cart costs $0. Two items at $24 each cost $48.
```

Without a reference, the local interpreter takes the current HEAD at launch. For repeatable comparisons use `startingRepoRefs` with a matching GitHub origin and the full commit hash, or `x-factory-code.base` with a local commit hash. The capture form writes the appropriate pin. Each commit must already be available locally.

1. Choose **New evaluation**, select configurations, tasks and repetitions, and review the total. For a local blueprint you can include unsaved Studio YAML as a candidate. The first two selected configurations determine the improvement and regression labels.
2. Confirm the launch. One evaluation per project runs up to 60 trials in sequence. Each local trial runs the selected workflow in a fresh worktree at the task's commit. Approve gates in the trial thread. Closing the panel leaves the evaluation running. Use **Cancel evaluation** to stop it.
3. Inspect the matrix, open a task and compare evidence, traces and patches. Only complete groups with equal repetition counts receive a comparison label. **Rerun task** opens setup with that task selected. **Improve in Studio** puts the failed check in a brief you can edit before sending.

The local judge receives the task, success criteria, rubric, a bounded patch and selected workflow reports. It grades the supplied evidence without independently running the tests. It uses a separate Codex or Claude Code invocation. The default rubric requires evidence for every criterion. Customize it in `scorers/correctness/scorer.md` with a task-scoped rubric, scored labels and a passing threshold. Suite model overrides take precedence over the scorer's model and `scorerDefaults.model`.

Local history in `evaluations.sqlite` includes prompts, patches, verdicts and traces. The picker shows the most recent 25 local runs per project. Interrupted trials require review. Missing verdicts can be rescored against an unchanged definition without rerunning the worker. Live workers and judges can incur charges. The optional spending threshold is checked **between** trials using reported costs. A trial can exceed the threshold, and missing costs stop the next trial when a threshold is set.

Sketchcast uses its own trusted `bench.mjs` runner and shows existing local reports. **Offline** runs the project script with simulated workers and judges. Simulations receive no quality score. **Live** runs local project commands and paid Claude calls and writes reports under `.factory/bench` in that checkout. Imported reports can lack the original prompts, rubric and traces. If the historical threshold is missing, the current suite threshold is used.

### Compare models and control what they see

In **New evaluation**, choose one execution environment for the entire comparison.

- **Factory defaults** runs the workflow with its usual permissions. Under **Compare worker models**, enter a provider and model ID for each candidate. Each candidate uses the saved workflow and replaces every worker’s provider and model, including the foreman. The judge stays fixed. Deselect the saved configurations to compare just the models. **Factory skills → Omit** removes shared and worker skill text from the factory prompts, including drafts. Provider tools can still discover their own instructions, skills and files. Live runs may use the internet.
- **No internet** runs a narrower experiment with standalone JS or TypeScript tasks that have automatic examples. Choose **No agent** to score the untouched file at each starting commit. Add one or more local models to compare against it. A passing baseline means the checks already accept the original code. Strengthen them before crediting a model for a fix.

For the sandbox, start with **Root AGENTS.md → Exclude**. Each model sees the request, module path and pinned source, plus the root instructions at that commit only if enabled and present. It gets one attempt to replace a unique snippet in memory. It has no shell, Git, skills, provider tools, rubric, test cases or feedback loop. Keep the combined input under 20 KB. Give the worker a clear behavioral requirement in the request, then test edge cases and unchanged behavior privately.

A separate process runs the examples. The parent compares the returned JSON with the expected values. Every example must match. Invalid edits and broken submissions count as failures. Setup and runner errors remain visible outside the pass rate. Inspect **Trace** for the model identifier, seed and rejected responses, and **Patch** for applied edits. **Rerun task** restores the sandbox settings and selected models, using the current task definition. A missing model must be deselected or restored.

Use up to eight sandbox configurations and 60 trials total. Temperature and response timeout apply to inference only. Repetitions use the same seed sequence across models. A temperature of zero may repeat identical edits. There are no provider or judge charges.

#### Local sandbox requirements

The sandbox needs macOS with `/usr/bin/sandbox-exec` and permission to execute local examples. **No agent** works without a model. For inference, install a compatible `llama-completion` binary in a Homebrew bin directory or set `FACTORY_CODE_LLAMA` to its absolute path. Install models before the run. Factory Code looks for local Ollama library model blobs under `OLLAMA_MODELS` or `~/.ollama/models`, plus standalone `.gguf` files in the absolute directory set by `FACTORY_CODE_GGUF_DIR`. The app reads weights directly. It never needs an Ollama server or downloads a model. Only use trusted binaries and compatible text models.

Inference and verification use separate temporary directories and stripped environments. The macOS profile denies network connections, process forks, checkout and home directory reads, and writes outside the temporary directory except for the null device. It allows the selected executable and model. The host app reads the pinned Git blobs and stores the results. If isolation is unavailable, the run cannot switch to a live provider. This protects the evaluation from ordinary tool use and answer leakage. It is not a VM for hostile code. Review the project, model and instructions before running. A model can still know a public fix from training or guess behavior from the source.

### Check examples before paying for trials

A good regression task fails on a known broken version and passes on the fixed version. Add a second input that already works so you can catch changes that break existing behavior. Try the [Vue example suite](examples/vue/README.md) to see how one additional input changes the result.

In **Add task**, choose **Add example**. Enter a repository-relative module path, an exported function name, a JSON array of arguments and the expected JSON value. Use **Check examples** to compare each starting commit with the current committed HEAD without a worker or judge. Local edits to the source file are excluded. Review the inputs and only approve trusted code.

- **Passed both** means these examples alone cannot distinguish the versions. Try a boundary case in **Edit examples** and run the check again.
- If HEAD fails, check the expectation and the implementation. A missing file, unavailable import or execution failure is a separate error.
- If the commits are identical, choose a starting commit from before the fix. The comparison needs two different snapshots.

For example, the following optional Factory Code extension in a task YAML file checks a standalone checkout function.

```yaml
x-factory-code:
  examples:
    file: src/checkout.ts
    export: total
    cases:
      - args: [24, 0]
        expected: 0
      - args: [24, 2]
        expected: 48
```

Local checks support up to 12 cases per task and 30 tasks per replay. Use standalone JS or erasable TypeScript ES modules with JSON inputs and results. Each case gets fresh module state. Imports, package dependencies and browser APIs are unavailable. The runner limits time and memory. It still executes project code, so review the named functions and trust the checkout before running them.

A regular evaluation with examples also checks the worker’s resulting file before judging. A mismatch fails that trial and skips the judge. Matching examples still require the rubric judge to pass. Sketchcast uses its own runner and cannot run these checks.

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
2. Select **Projects without a factory** to let a project definition win, or **All projects** to override local definitions for new threads. **Project factories only** turns sharing off. An invalid project factory blocks fallback so errors remain visible. Saved project choices take priority over global modes.
3. Independently, edit **Global CLAUDE.md**, enable it and choose **Save defaults**. Factory Code stores the text in `global/CLAUDE.md` and the preferences in SQLite. It leaves Claude Code’s own user settings and your repositories untouched.

For new live threads, including direct conversations, both CLI adapters receive the enabled global instructions followed by any root-level project `CLAUDE.md`. The prompt gives project rules priority. The files are read from disk, including uncommitted changes, and must be regular files up to 64 KiB each. Native CLI configuration can also apply. Review the sources before sending. Keep secrets out of these files. Each thread stores its own plaintext snapshot in SQLite for approvals and follow-ups.

## Use your own repository

Press **Cmd/Ctrl + N** to search projects by name or path. Use ↑ or ↓ and press Enter, or press **Cmd/Ctrl + 1–9** to choose a numbered project. The pin beside a project keeps it near the top on this device. Choose **No project** for a scratch thread. With the search empty, Backspace returns to the command palette. Escape closes the picker.

The picker also suggests folders in your home directory, `~/Projects` and beside your projects. To start directly in the current project, press **Cmd/Ctrl + Shift + N** or Shift-click **New thread**.

To browse, type `~/`, `/`, `./` or `../` in the picker. Relative paths start at the current project. **Tab** completes a unique name, a common prefix or the highlighted folder. **Enter** opens the highlighted folder or adds the typed path when nothing is highlighted. **Cmd/Ctrl + Enter** adds the typed path even with a folder highlighted.

Choose **Add project → New project** to initialize a local project with a README on main. **Git URL** accepts an HTTPS URL without embedded credentials, a `git@host:path` address or a local absolute path. Enter a name to use the Factory Code data directory under `projects/`, or type an absolute or `~/` destination with an existing parent directory. In the folder picker, **Create & Add** offers to initialize a missing folder after you review the destination. Existing folders are preserved.

Type `/add-project` in the composer to open the picker. You can also ask a local Codex or Claude Code agent to add a folder, create a named project or clone a Git URL. The agent can offer a **Review project** button through the `add_project` tool. Check the prefilled details and confirm to open the project.

To open an existing project, choose **Add project → Local folder**. Enter a trusted Git root with an initial commit, or select it in the desktop picker. A factory in a folder without Git can be inspected. Factory execution needs a Git root. For direct agent work without Git, use [a plain folder or scratch thread](#work-without-a-repository). The app searches for exactly one of `factory.yaml`, `factory/factory.yaml`, `.factory/factory.yaml` and `.github/factory/factory.yaml`. The subfolders are discovery conventions. The containing folder is always the factory root.

In a Git project, use **New thread** for a fresh worktree from committed HEAD. A project without a local or inherited factory runs a direct conversation. If a factory is present, **Factory defaults** uses each worker's configured harness and model. Choose Codex or Claude Code to override the harness for this run. The optional model input uses a CLI model identifier. Sign in with the installed provider CLI first. Settings checks executable availability only.

Press **Enter** or click **Send request** to start a local thread or send a follow-up immediately. **Shift + Enter** inserts a new line. Factory gates and tool approvals still pause execution when required. Real agents can read files, edit the worktree and use their configured tools. A worktree separates Git changes but offers no OS sandbox. Only open trusted repositories. Model calls can transmit content and incur charges. Check the [permission mode](#choose-agent-permissions) in the composer before sending. Factory default uses workspace-write for Codex and acceptEdits for Claude. A process has a ten-minute timeout. A blocked tool or authentication error may require a new request.

Review the run's workspace menu to locate its branch, worktree and base. Use Source control or the terminal there to commit or integrate changes. Factory Code does not push, merge, or remove worktrees automatically. Removing a project deletes its local history while keeping the files. To remove an unused worktree, inspect it for changes first and use Git's normal worktree removal procedure.

### Manage projects

Open **Settings → Projects** or use **••• → Project settings** beside a project in the new thread picker or grouped sidebar. Right-clicking a project also opens its menu. Choose the project to manage from the dropdown. Check its folder path when two projects have similar names.

- Set a display name, icon and color, then choose **Save changes**. **Reset** followed by **Save changes** restores the folder name and automatic appearance. By default the project uses an icon from its own files, such as `favicon.svg`, `public/favicon.ico`, `assets/logo.png` or the `<link rel="icon">` in `index.html`. Projects without one show their initials. Choosing an icon or color overrides the image. The folder itself stays in place. Pins are local to this device.
- Manage the default workflow, factory, actions, models, permissions and worktree settings. **Refresh project** rereads the repository and keeps the display settings.
- **Change project folder** reconnects the project to an existing, unused folder of the same kind. Review the path and confirm. Local threads using the old root switch to direct chat with the new instructions, including archived threads. Their queues pause and PR watches stop. Existing worktrees keep their paths. Review saved actions and permissions before running commands. Scheduled automations pause until you resume them.
- **Archive project** hides it from new thread pickers. Conversations and settings remain available and automations keep running. Select it under **Archived projects** and choose **Restore project** to show it again.
- **Remove project** permanently deletes local threads including archived ones, designs, automations and project settings. Review the path and counts first. Finish or stop active runs before removing a project or changing its folder. Neither operation moves or deletes repository files or worktrees.

## Connected workspaces

Open **Settings → Connected workspaces**.

- **Workspaces** saves named sets of repositories on the workspace server. Select a set to start threads in its projects or group threads across machines. Each thread keeps its own checkout. Forgetting a set leaves files and projects intact. Agents can offer a group change with `group_thread` or request an isolated task with `request_worktree`. Review the task text in Activity before approving a new agent run.
- **Outbox** stores text follow-ups and group changes on this device. While the app is open, you can stage them even when the server is unreachable. Reconnect and review each item before choosing **Send now**. A stale target requires a new entry. If delivery is uncertain, check the thread before retrying. Browser storage holds these messages in plaintext.
- **Access** controls new runner requests. Read only allows inspection and blocks writes, launches and new terminal connections. Blocked also denies reads. Finish running tasks and close existing terminals first. These preferences complement the runner’s own access controls.
- **Services** lists local and linked CLI models, shows diagnostics and searches the selected Git origin. GitHub uses the authenticated `gh` CLI and supports opening PRs for review. GitLab.com search covers public issues and merge requests. Recently viewed GitHub lists and details are cached on this device within a size budget. A connection failure can reopen the cached copy. Refresh before publishing, and clear site data to remove local copies.

### Paired files, actions and previews

Set `FACTORY_CODE_RUNNER_WORKSPACE=1` on a trusted runner, restart it and refresh or reconnect the desktop. Anyone with the runner token can then inspect and modify registered paired worktrees. Use the thread’s file browser, fork and side chat controls, **Check again** after restoring a missing folder or **Edit and rewind** on an idle turn. A new remote side chat starts with text. Attach files in follow-ups. Thread references and merge-back stay local.

Add `FACTORY_CODE_RUNNER_TERMINAL=1` for remote shells and manual project actions. Review the destination and command before running one. The desktop stores the action definition. Worktree setup and automatic triggers remain local.

For HTTP previews, set an explicit runner port list such as `FACTORY_CODE_PREVIEW_PORTS=3000,5173`. In a paired thread use **Services → Open tunnel**, then open the thread browser and choose the forwarded URL. Only allow ports serving content you intend to share. Tunnels forward GET requests to the runner’s loopback interface, reject redirects, cap individual assets at 6 MB and close after one hour. WebSocket hot reload and submitted forms require a separate tunnel.

### Pair a device or share a snapshot

Set `FACTORY_CODE_RELAY_URL` to a dedicated HTTPS origin without a trailing slash. Reverse-proxy that origin to the workspace host at `127.0.0.1:4550` or the port in `FACTORY_CODE_RELAY_PORT`. Preserve the original Host and Origin headers, support WebSocket upgrades and disable response buffering for events. Keep the primary workspace port private. The relay is off by default.

Under **Access**, create a one-use pairing link and open it on a trusted device within five minutes. Confirm on that device. A paired device has full control of the workspace for 24 hours, including shell access and paid agent operations. Copy a thread link from the paired origin to open it on another paired device. Guest links expose a read-only snapshot of requests and results or the selected PR description and patches for one hour. Anyone with the link can read it. Review content for secrets first. Revoking all access or restarting the server expires the links and sessions.

### Browser profiles and recordings

Open **Browser settings** in a thread. Set the Markdown link destination, search engine, agent access policy, recording rate and cursor overlay for the repository and environment. Zoom applies to the current page. **Select region** accepts an optional label before dragging. On desktop choose **Float browser** or **Connected workspaces → New desktop tab**. Native tabs use macOS window tabbing. Other platforms open a window.

Save a named profile to keep a Playwright storage snapshot across restarts. To import, place a trusted storage-state JSON file in `<Factory Code home>/browser-profiles/<name>.json` and enter the name without the extension. Load and import close the thread’s tabs and revoke its agent grant. Snapshots can contain authentication cookies and are stored locally with restricted file permissions. Reset clears the current session. Remove saved files under `browser-profiles` separately.

### Automations, limits and clients

In **Settings → Automations**, choose a fresh worktree or continue an idle native session with standard permissions, the same provider and no queued turns or active goal. Keep native sessions enabled. A missed session can fall back to portable history. Installed GitHub Copilot CLI, OpenCode, Gemini CLI and custom ACP providers can run fresh tasks.

**Usage → Model prices → Import price catalog** accepts JSON arrays. Each entry has a provider, model and USD rates per million tokens for `input`, `read`, `write` and `output`. An optional `premium` of 25 adds 25 percent. The estimate changes only on this device.

**Services → Live Codex limits** reads subscription windows and credits from installed Codex profiles. Matching provider account IDs are shown once. A reset requires a detailed, available credit on the active account and explicit confirmation. Redeeming spends a real credit. Refresh limits before retrying an uncertain response. While the server stays running, retries for the same credit reuse the provider request key.

Use the [local TypeScript client](shared/client.ts) from trusted code on the workspace host. Its default origin is `http://127.0.0.1:4547`. It validates replies for state, actions, project scripts, reviews and connected services. For example, from the repository root with the app running, run the following command.

```sh
node --input-type=module -e 'import { factoryClient } from "./shared/client.ts"; console.log((await factoryClient().state()).projects.map(p => p.name))'
```

### macOS distribution

After installing dependencies, run `pnpm package:mac` on a Mac. The build reuses the pnpm store, bundles Node and Electron, checks the signature and verifies a disk image under `release/`. Open the image and drag Factory Code into Applications. The default ad hoc signature is for local testing. Distribution requires a signing identity, notarization and a compatible HTTPS update service. Configure `FACTORY_CODE_SIGN_IDENTITY` at build time and `FACTORY_CODE_UPDATE_URL` on the installed host. Use **Connected workspaces → Check for updates** to check manually. No release is published by the build.

## Choose where a task runs

Start a **New thread** and open **Local** in the composer. Each thread starts locally. The picker preserves your draft when you switch targets. You review the destination before starting work. The thread retains that destination in history.

- **Local** creates a new worktree in Git projects. Choose the project factory or **Direct agent**. When the local engine cannot execute the factory, you can still use an installed Codex or Claude Code CLI directly in a trusted Git project. Direct mode skips the factory’s stages, approvals, network rules and secret setup. It retains applicable CLAUDE.md instructions. A broken instructions file or missing Git checkout can still block a run.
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
5. Choose the runner from **Local**, compose a task and select **Review remote run**. Inspect the remote branch, commit, agent settings and attached filenames. The service uses its checkout as it stands. It only transfers files you attach and leaves the local checkout on your computer. Full factory runs require matching manifests, workers, skills and stage prompts. Recheck with **Verify and link** after changing the checkout or installing another CLI.

New threads on an updated runner support live previews, questions, steering, queued messages and follow-up turns in the original remote worktree. The review dialog shows the initial Codex and Claude input settings. Explicit permission modes use interactive input. Factory default uses the streaming settings from **Settings → Providers → Models** at thread creation. Threads started with older clients or runners keep their original controls.

- **Agent permissions** apply on the runner. New runners offer Factory default, Supervised, Auto-accept edits and Auto. Full access requires starting the runner with `FACTORY_CODE_RUNNER_ALLOW_FULL_ACCESS=1`. This lets anyone with its token request unsandboxed agent access across registered checkouts. Restart the runner without the flag to revoke it. Use **Verify and link** in the environment settings to update available choices. A thread in a revoked mode must switch to an available mode before continuing.
- **Tool approvals** show the runner and checkout beside the requested action. The runner sends pending details over the authenticated connection. These may contain sensitive data. The desktop holds the pending request in memory and saves the decision in the activity log. Lost connections clear the cards until the runner confirms what is still pending.
- **Files** travel over the authenticated runner connection after you submit. The runner saves a separate copy for that checkout and thread. Local previews and downloads use the desktop copy. Each file has a 30-minute timeout. Proxy upload limits can be lower. The progress bar shows how much of the current file the desktop has streamed. **Waiting for receipt** means the desktop still needs confirmation from the runner. Choose **Cancel transfer** from any open workspace tab during either step to stop the whole message and keep the draft. Files already received can remain on the runner. Once all receipts arrive and the message goes out, use **Stop** to interrupt an active worker. Unreferenced runner files become eligible for cleanup after 24 hours.
- **Questions and follow-ups** go to the linked runner. You can answer a waiting worker, steer an active turn or explicitly start a new one. Local thread references and local folder mentions are unavailable across machines. Switch providers between turns using a CLI installed on the runner.
- **Queues** live on the runner. Closing or restarting the desktop does not stop queued work. Stop or pause on the runner before disconnecting if you need to hold it. Restarting the runner recovers eligible work on registered checkouts and pauses queued messages by default.
- **Status** refreshes every second during an interactive run and every three seconds for older runs. When the saved conversation is unchanged, only live state such as previews, pending approvals and steering needs to travel back. A lost connection triggers status polling without automatically resending your command. Use **Refresh status** and check the thread before retrying an uncertain delivery. Activity, approvals, results and diffs sync back. Changes remain on the runner.

A private server or cloud service can host this same runner. Provision the checkout, persistent storage, credentials and network access separately. For example, configure [Claude Code on Amazon Bedrock](https://code.claude.com/docs/en/amazon-bedrock) on the runner before starting it. Factory Code reports the Bedrock setting when `CLAUDE_CODE_USE_BEDROCK=1`. It does not provision AWS resources or verify model access.

### Project configuration

These optional settings are a Factory Code extension to Open Factory Spec 0.2.0. Studio provides YAML completion and field descriptions. They never install a runner, specify credentials or automatically select a remote target.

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

1. The [composer](src/features/threads/Composer.ts) sends `Msg.Submit`. The [thread update](src/features/threads/update.ts) validates the draft and checks the selected environment. It can change the model or issue a [Request command](src/app/ports.ts).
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
| [Agent CLI](server/adapters/agents/cli.ts) | Invoke local workers. [Output decoding](server/adapters/agents/provider-output.ts) collects reports and [structured tool activity](server/adapters/agents/activity.ts). [Codex app-server](server/adapters/agents/codexServer.ts) and [Claude events](server/adapters/agents/claudeStream.ts) feed [live replies](server/features/runs/streaming.ts). |
| [Remote runs](server/features/runner/service.ts) | Verify connected checkouts, confirm requests and synchronize threads with the [private runner](server/adapters/http/runner.ts). |
| [GitHub Actions](server/features/cloud/service.ts) | Confirm submissions, save issue references and track remote status using the [GitHub CLI adapter](server/adapters/github.ts). |
| [Local API](server/adapters/http/workspace.ts) | Same-origin JSON commands validated with Effect Schema, loopback-only server, server-sent state updates. |
| [Effect UI](src/app/Workspace.ts) | Connect the model, update handlers, subscriptions and view. [Action results](src/app/actionResult.ts) map completed requests to model updates. |
| [Workspace views](src/features/threads) | Compose the sidebar, thread list, transcript and composer in the [workspace shell](src/app/view.ts). [Blueprint](src/features/studio/blueprint.ts) renders the graph and selected stage details. |
| [Shared components](src/components) | Use [view functions](src/components/controls.ts) for stateless controls. Use `Html.component` for local state such as [patch expansion](src/components/Patch.ts) or typed events such as [approval decisions](src/components/Approval.ts). |

[Tailwind CSS 4](vite.config.ts) utilities use the `tw:` prefix. The [palette](src/features/appearance/palette.ts) supplies shared colors to [CSS and Tailwind](src/style.css), CodeMirror, xterm and sandboxed HTML cards. Keep utility names complete in TypeScript so Tailwind can discover them during the build. The workspace layout, editor and blueprint retain their own CSS. The [theme editor](src/features/appearance/ThemeEditor.ts) owns the draft and [gallery](src/features/appearance/ThemeGallery.ts) owns search. Only explicit saves reach the persistence command. The [style mounts](src/features/appearance/runtime.ts) apply the committed workspace style and a temporary editor override. Use semantic variables for component surfaces and multiply fixed corner sizes by `var(--corner-scale, 1)` or use a named radius utility.

Local Git turns save checkpoints under `checkpoints/` in the data directory. They capture tracked and non-ignored untracked content with a disposable index. This can include private files, large files and edits made by other tools during a turn. Removing the project deletes its checkpoint directory. Historical review still depends on the worktree and original Git objects. Keep the Git history and reflog available for accurate branch and merge comparisons. Threads created before this feature have no checkpoints for old turns. The UI limits each patch to 180,000 characters.

New installs use `~/.factory-code/factory-code.sqlite`. Existing installs keep `~/.foundry-local/foundry.sqlite` and their worktrees in place. The former `FOUNDRY_HOME` and `FOUNDRY_PORT` settings remain valid. SQLite stores prompts, factory snapshots, reports, diffs and notes in plaintext. Keep that folder private. Paired runner threads also have a copy on the runner. General account sync and hosted accounts are unavailable. The server loads full snapshots for this small local prototype.

## Supported scope

- The [vendored spec and schemas](vendor/open-factory-spec/SPEC.md) are from [Warp revision cc7327b](https://github.com/warpdotdev/open-factory-spec/tree/cc7327b088b68f45a84b41153f2b9d6882b5b4cd), with [the upstream license](vendor/open-factory-spec/LICENSE). The local interpreter implements a subset of v0.2.0.
- Flat stages, inline or file-based prompts, one foreman, per-worker Codex and Claude Code harnesses, worker-scoped skill overrides, and report handoffs are supported. Skills are included as text. Providers receive recent handoff context rather than a persistent native session. Follow-ups reuse the worktree and start the blueprint again.
- Stage transitions can target sibling stages or `end`. Start must target a stage. The graph must contain a path from Start to End. Disconnected stages and loops are allowed. The foreman evaluates natural-language conditions and reports matching rule numbers. Factory Code chooses the earliest match in YAML order and stops on an invalid reply or no match. A request can start up to 32 worker attempts across approvals and manual retries.
- A single approve/reject gate per stage is supported. The literal condition “Manual review requested” always requests a review in this interactive client. Reject stops execution. Other conditional gates, nested scopes and factories without a blueprint cannot execute. Previously completed steps before a pending gate are not repeated. In-flight local runs left by server shutdown become interrupted and need review.
- Unsupported runners, setup commands, network policies, declared secrets, MCP setup and external repositories block the built-in local interpreter. Evaluations support whole-task suites and one correctness scorer. Worker and stage benchmarks, automatic sampling, webhooks, T3-operated hosting and native mobile clients remain outside the current implementation.

## Verification

GitHub Actions runs [CI and delivery](docs/testing.md#github-actions) on pull requests, merge queue commits and pushes to `main`. Require the **check** job on `main`. A successful main build includes a tested Apple silicon DMG. Matching version tags create draft GitHub releases. The landing page has a separate opt-in deployment.

Run `pnpm lint` for Oxlint with the [anti-slop](tools/oxlint/anti-slop/UPSTREAM.md) and Effect rules. The same lint check runs first in `pnpm check`. Keep `oxlint` and `@oxlint/plugins` at the same exact version when upgrading.

Run `pnpm exec playwright install chromium` once after installing dependencies. Use **`pnpm check`** for lint, strict types, Node tests, Chromium component tests, the production build and the web journeys. The [testing guide](docs/testing.md) explains how to choose a test layer, run one shard and inspect failures. On macOS, `pnpm test:package` also builds and mounts the disk image and runs the Electron smoke test from it.

The [pull request journey](tests/pulls.ts) uses a local GitHub CLI fixture to check saved views, review drafts, changed commits, viewed files, reviewer requests and merge confirmation. The [PR checkout journey](tests/pull-checkout.ts) uses a disposable bare Git remote to check stale revisions, worktree isolation, agent input, branch updates and fork handling. The [diff journey](tests/diffs.ts) checks turn selection, cross-file search, saved settings and review comments in the provider input. The [model journey](tests/models.ts) checks project defaults, multi-model launches on independent worktrees, draft recovery and background starts. The [terminal journey](tests/terminals.ts) exercises four stacked and side-by-side shells, resizing, separate groups, shared sessions across tabs and keyboard focus. The [worktree journey](tests/worktree.ts) exercises two real shells, wrapped file links, editor jumps, file conflicts, commits, a local bare remote, a simulated GitHub PR, thread organization and project creation and cloning. The [composer journey](tests/composer.ts) checks queued turns through a CLI fixture, model handoff, citations, stash recovery and links across browser sessions. The [thread browser journey](tests/browser.ts) exercises local pages, isolated storage, captures and a fixture that calls the real MCP server. The browser suite includes a second runner process and checks remote dispatch, approval after restart, cancellation and local fallback. The [paired input journey](tests/runnerInput.ts) checks transfer failure, cross-tab cancellation while awaiting a receipt, live previews, steering, answered questions, paused queue editing, restart recovery, file delivery and follow-ups. Run `pnpm test:desktop` for an Electron smoke test. These tests use disposable data directories, real Git and SQLite and deterministic CLI fixtures. No live model account is needed.

After building the app, run `node tests/evaluations.ts` for the [evaluation journey](tests/evaluations.ts). Scripted workers edit and execute checkout code, and a separate scripted judge checks the totals. Use `node tests/evaluations.ts /path/to/sketchcast` with the prepared Sketchcast project to run its six offline trials in a temporary clone.

To test the Sketchcast integration, prepare the factory dependencies and pinned pstack skills in Sketchcast, then run `pnpm test:sketchcast /path/to/sketchcast` here. The test copies the project factory into a temporary repository, walks the routes, enables its runner and applies two offline patches. Sketchcast's fake provider skips external checks. A simulated GitHub CLI covers confirmation, cancellation, issue creation, labeling and status recovery without publishing anything.
