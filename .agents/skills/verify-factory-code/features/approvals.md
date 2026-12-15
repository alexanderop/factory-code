# Approval decisions

A reviewer can leave a decision note, let verification run or stop the workflow. The conversation keeps the decision after reload.

## Sub-features

- `gate-open` presents the Review → Verify question.
- `gate-approve` records approval and runs the local tests.
- `gate-reject` records rejection and cancels the run before Verify.

## How to get to it (user POV)

- Open the pending thread and read the Approval required card.
- Open Blueprint with Ctrl+Shift+B and choose Review approval.
- From another thread use [Agent activity](activity.md) and choose Respond.

## Driving it with Playwright

Preconditions: Use the [baseline](README.md#baseline-preconditions). Each decision requires its own pending run.

- **Approve from the conversation.** Run `"$verify" approve`. The question reads “Run the verification suite?” The helper fills Approval note with “Ship the tests” and chooses Approve & continue. Compare `decision.png` with `reloaded.png`. Expect “Approved · Ship the tests” and “All 3 tests passed.” The completed run has one Verify result including the actual test output.
- **Reject from Blueprint.** Run `"$verify" reject`. Review approval returns to the card. The helper enters “Needs another review” and chooses Reject. After reload expect “Rejected · Needs another review”, a cancelled run and zero Verify entries in `result.json`.
- **Respond from elsewhere.** Run `"$verify" activity`. The pending row leads to the same decision card and a completed run. Check `pending.png` before `decision.png`.

## Gotchas

- Approval note and Follow-up serve different purposes. Use Decision note if the composer is in Follow-up mode.
- Both branches already have a regression test in `todos.test.mjs.txt` from the Fix stage. Its presence alone cannot prove Verify ran. Inspect the recorded results.
- The pending actions must disappear after either decision. Leave the worktree untouched while deciding.
