# Factory Code verification map

Use this index to select the required drives. Each feature file describes the user paths covered in the local todo workspace.

## Baseline preconditions

Follow [Launch and Doctor](../SKILL.md#launch) in the repository root. Set `verify=.agents/skills/verify-factory-code/scripts/verify.ts` in the same shell. Each command creates its own `todo-app` with the Bug fix factory, a Git worktree and one pending `Fix duplicate todos` review. This is a seeded workspace. An ordinary first launch starts empty.

## Driving conventions

Run each command once per recipe. Multiple bullets for one command describe successive checks inside it. Use the default desktop viewport and bindings. The commands send Control in Chromium. A palette query starting with `>` restricts results to commands. Wait for the named control or state before continuing.

## Proof and skip reporting

Retain the per-command directory printed by the helper. Pair each named capture with its ARIA snapshot and the action in the trace. Match the run ID in `doctor.json` and `result.json`. Check the side effects specified in the recipe after teardown. Report failed and skipped entry points separately, including the attempted command and reason.

## Feature entry contract

Keep one file per feature and link it below. Begin with a title and user outcome, then use the four sections shown in the recipes. Update selectors, commands, entry points and evidence together. Re-run changed recipes against a fresh build.

## Features

- [Approval decisions](approvals.md) covers the conversation and Blueprint, approval, rejection and persistence.
- [Agent activity](activity.md) covers finding a waiting thread from an unrelated scratch draft and returning after completion.
- [Project Factory Studio](studio.md) covers five ways to open the editor, review before writing and reopening a saved gate.
- [Thread search and run history](search.md) covers sidebar, dialog, shortcut and palette lookup by title and message.
