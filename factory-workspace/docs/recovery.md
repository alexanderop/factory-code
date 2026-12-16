# Restart recovery

Open **Settings → Threads → Restart recovery** on the host that runs your agents. Automatic recovery can start a paid provider turn and change files. Set **Maximum recoveries per request** to **Off** to require manual intervention after a restart.

| Work | Default after the host restarts |
| --- | --- |
| Local conversation | Continue the interrupted request in the same thread if the workspace and account still match. Reopen a compatible native session when available. |
| Local factory | Reuse completed reports, saved routing choices and recorded approvals. An undecided gate stays open. |
| Delegated task or side chat | Check the parent thread and apply the corresponding conversation or factory setting. |
| Active goal | Pause. Enable **Continue active goals** to allow recovery under the normal checks. |
| Queued messages | Pause. Enable **Continue queued messages after recovery** to drain an already active queue after the recovered request succeeds. |
| Paired or GitHub-hosted run | The desktop reconnects to its existing run. A paired host can recover work only for a checkout still registered there. |

The default limit is three recoveries for one request, including repeated restarts. At most three recovered requests start together. If the previous provider may still be alive, Factory Code checks again after 2, 8 and 30 seconds before leaving the request interrupted. **Stop** cancels a pending recovery. Closing a browser tab leaves the host running.

## When recovery stops

Read the last activity entry for the reason. Inspect the worktree and any external systems before sending another message or using **Resume checkpoint**, **Retry stage** or **Retry routing**. A saved decision requires the same workspace and account. A retry can repeat an unfinished operation. Neither action discards partial edits.

Automatic continuation requires verifiable Git state or an empty private scratch directory. Plain folders, unavailable providers, changed accounts, elevated access, temporary thread grants, interrupted setup, compaction, design sessions and project-specific Sketchcast runners require review. A recorded command or edit during an unfinished provider call can also require review. A live permission callback cannot survive process death. Human workflow gates are stored separately and remain actionable.

## How it works

The host holds an exclusive SQLite lease for its data directory. Each run stores one execution cursor alongside its events. The cursor identifies the request, event position, phase, recovery count, provider account and workspace snapshot. Repeated visits to the same stage have separate event positions. The saved blueprint drives subsequent transitions.

An Effect workflow owns the current live segment. The durable record is the SQLite transaction that saves the run and its events. Provider replies are saved before parsing a route or computing a diff. A restart can consume a saved reply without another provider call. If no reply was saved, a continuation asks the agent to inspect previous work and verify uncertain actions. External commands and provider billing cannot be made atomic with the local database.

The [crash tests](../tests/recovery.test.ts) kill a child process at committed boundaries and open the same database with a fresh engine. Run them with `pnpm test tests/recovery.test.ts`.

## Keep the host running on macOS

In **Settings → Threads**, enable **Keep running after closing the last window on macOS**. Reopen from the Dock. **Quit** still shuts down the desktop host.

For a separate browser-accessible host at login, use a stable checkout. Quit the desktop app first. Only one host can use the same data directory.

```sh
pnpm build
pnpm service plan
pnpm service install
pnpm service status
```

Open <http://127.0.0.1:4547> unless you set a different port. The per-user LaunchAgent records the current Node executable, checkout, PATH, port and optional data directory. It restarts after an unsuccessful exit. Logs go to `~/Library/Logs/Factory Code`. Run `pnpm service restart` after rebuilding or `pnpm service uninstall` to remove the login service. Uninstall leaves user data intact. The installer does not copy token variables into the plist.

## Optional offline trigger inbox

Recovery works entirely locally. To deliver a trigger while the host is offline, deploy the [inbox worker](../infra/inbox/worker.mjs) with its [Wrangler configuration](../infra/inbox/wrangler.jsonc) and two distinct random secrets of at least 32 printable non-space characters, `SEND_TOKEN` and `READ_TOKEN`. Use a separate deployment per host. Only give the sender the send token.

1. Choose one enabled local automation. Expand **Automation ID** in its settings. Its normal schedule remains active.
2. Start the server with `FACTORY_CODE_INBOX_URL` set to the HTTPS origin without a trailing slash, `FACTORY_CODE_INBOX_TOKEN` set to the read token and `FACTORY_CODE_INBOX_JOB` set to that ID. Use a host that supplies these variables securely.
3. Have the sender POST to `/notify` with `Authorization: Bearer <send token>` and an `Idempotency-Key` of 1–128 letters, digits or characters from `._:-`. Reuse the key on retries. The request body is ignored. The sender cannot provide instructions, choose a project or read results.

A Cloudflare Durable Object buffers delivery IDs for 24 hours, with a limit of 1,000 distinct keys including acknowledged deliveries. The host checks the oldest pending ID every 30 seconds. A busy, disabled or stale job can block later deliveries until it becomes eligible or the delivery expires. The host records a claim before dispatch. A lost acknowledgement triggers another acknowledgement for the same claim. If the host crashes during dispatch, check automation history and the thread list before running the job manually.

To test locally, use a disposable directory with the two worker files, a fresh Wrangler state directory and a local-only `.dev.vars` containing the fake read and send values from [the smoke test](../infra/inbox/smoke.mjs). Run `wrangler dev --local --ip 127.0.0.1 --port 19263` there and `node infra/inbox/smoke.mjs` from the repository. Never deploy those test credentials.
