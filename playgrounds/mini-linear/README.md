# Mini Linear

A local issue board for exercising Factory Code. Twelve seeded issues total 35 points. Try moving a card, adding a comment and reloading the page. **Reset board** restores the original issues in this browser.

## First run

Use the Node and pnpm versions from the [Factory Code setup](../../README.md). This playground has its own lockfile. On macOS or Linux, start in the checkout root.

```sh
vp run factory:install
cd playgrounds/mini-linear
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm demo
```

Open [scripted Factory](http://127.0.0.1:4587). In a second terminal, run `pnpm dev` in this directory and open [the board](http://127.0.0.1:5187). **Test scenarios** has copyable prompts.

1. Choose **mini-linear** in Factory and start a local thread. Under **Workflow**, choose the **Mini Linear** project factory with its worker defaults.
2. Send `[feature] [rework] Add label search. Ask me how labels should match.`
3. Pick **Partial matches** or **Exact only**. Open **Plan**, inspect the proposal and approve it.
4. Watch **Verify** run a failing regression test and send the change back to **Implement**. Inspect the new diff, browser checks and final approval. Each run works in a separate Git worktree.
5. To see the patch, run `pnpm dev` in that run’s worktree and open the URL it prints. Search for `rese` or `research` to find ORB-112. The original board stays unchanged.

The scripted launcher uses the real local Factory engine, questions, approvals, Git operations, checks and hooks. A deterministic script supplies worker messages, routing decisions and edits for the scenarios below. Its review checks the diff for whitespace errors. It cannot assess product quality or handle arbitrary tasks. The scripts use local commands and may download dependencies. The supplied scenarios need no model account.

## Repeatable scenarios

Start a **new thread** for each case. Use **mini-linear** except for the bug. Use the project factory for the recovery scenarios.

If a request falls outside the demo or belongs in the other project, Intake offers a choice before editing anything. Stop the run and use a regular Factory session for custom work. The demo never switches to a real provider automatically.

| Prompt prefix        | What to check                                                                                                                                                                                                                 |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lets add dark mode` | In either project, choose **Verify dark mode**. The board already has a moon button beside your profile. The focused phone test checks that dark mode survives a reload without changing the source or fixing the seeded bug. |
| `[feature]`          | Specify exact or partial matching in the request, or answer Intake by typing or selecting an option. If the demo cannot interpret a reply, it asks you to choose.                                                             |
| `[bug]`              | In **mini-linear-bug**, reproduce the incorrect 47-point total. Verify the fix restores 35 points and keeps 12 issues.                                                                                                        |
| `[refactor]`         | Inspect the behavior contract and confirm priority sorting still breaks ties by newest issue first.                                                                                                                           |
| `[feature] [rework]` | A real failing test sends Verify back to Implement.                                                                                                                                                                           |
| `[feature] [retry]`  | The first implementation stops deliberately. Retry the stage and inspect the recovered run.                                                                                                                                   |
| `[guard]`            | Approve the plan in the project factory. Its hook should deny a probe file in the protected factory directory. PStack stops at **Blocked** before writing anything.                                                           |
| `[feature] [slow]`   | During the 45-second intake delay, switch projects, reload or stop the run.                                                                                                                                                   |

For a comparison, select **PStack** on a new thread and repeat the feature or refactor prompt. Its built-in approvals and handoff differ from the project factory’s two gates and browser checks.

## In the T3 Code shell

Run `pnpm sandbox` or `pnpm sandbox:bug` and add the **printed Git project path** in Electron. In the composer, click **Direct agent → Project factory** or **PStack**. Open a running stage, switch projects and return through **Agent activity**. Use **Blueprint** to compare the route to the spec.

- **Normal Electron uses your real providers and may consume credits.** Use the feature, bug or refactor request in plain language. The bracketed controls only simulate outcomes in the scripted session.
- For an isolated scripted Electron session, install the parent dependencies with `vp i` at the checkout root and run `pnpm demo:t3` here after closing any dev launcher using this checkout’s web client. Add the printed project path. This launcher uses a separate T3 home and prepends the scripted CLI directory to its own process tree. Stick to Factory with Codex worker defaults. Other providers and direct chat are outside the simulation.

## Reuse and verification

- `pnpm sandbox` and `pnpm sandbox:bug` reuse existing copies. Add `--fresh` to create a new copy after template changes without overwriting an earlier run. Add the new printed path to Factory.
- The tracked template belongs to the parent repository. Register only the generated projects under `.local/`. Each has its own initial Git commit, no remote and a generated `factory/factory.yaml` targeting Open Factory Spec 0.2.0. The hook path points to the original sandbox, so regenerate after moving the checkout.
- `pnpm check` runs unit tests, type checking, a production build and desktop and phone Chromium journeys. `pnpm test:factory` creates temporary repositories and a fresh Factory home, drives scripted runs through the server and removes those temporary copies on exit. Expected failures include the interruption and hook denial.
- Set `MINI_LINEAR_PORT` to change the standalone Factory port, `MINI_LINEAR_TEST_PORT` for the board tests, or `MINI_LINEAR_DELAY` for the scripted stage delay in milliseconds.
