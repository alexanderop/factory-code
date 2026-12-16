# Agent activity across workspaces

A user writing an unrelated scratch draft can rediscover a waiting project thread, respond, and return to the draft without losing work.

## Sub-features

- `activity-pending` keeps a pending request visible away from its project and after reload.
- `activity-respond` opens the correct decision from the activity list.
- `activity-return` preserves the draft and keeps the finished outcome reachable.

## How to get to it (user POV)

- From the waiting project thread press Ctrl+Alt+N to start a scratch draft. Open Agent activity in the header and choose the thread’s Respond action.
- After completing the run, return to the scratch draft and use Run history to reopen the result.

## Driving it with Playwright

Preconditions: Start from the [baseline](README.md#baseline-preconditions) with one thread needing input and no scratch draft.

- **Work elsewhere.** Run `"$verify" activity`. In Scratch workspace the helper fills Message with “Keep this draft” and reloads. In `pending.png` expect both the unsent draft and the Agent activity row for “todo-app · Thread”, “Fix duplicate todos”, “Needs input” and “Respond”.
- **Respond.** In the same `"$verify" activity` run, selecting that row restores the project approval. Check `decision.png` for the note and `reloaded.png` for the saved approval and passing tests.
- **Return.** The final part of `"$verify" activity` reopens the scratch composer with Ctrl+Alt+N. Confirm “Keep this draft” in `draft.png`. Choosing Fix duplicate todos from Run history brings back the test results in `returned.png`. Expect just the original run in the workspace.

## Gotchas

- The button and popover share the name Agent activity. Scope Respond to the region. Once a completed thread has been read it may leave this list.
- Leave the draft unsent. This path checks a pending human decision. For running design jobs, cancellation, failure recovery or completion while editing, also run the separate `pnpm test:journeys design` journey.
