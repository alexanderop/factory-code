---
name: verify-factory-code
description: Drive Factory Code’s local web workspace in Chromium to verify approvals, Agent activity, Factory Studio, thread search and run history. Use when a change needs reproducible UI evidence or a focused regression check.
---

# Verify Factory Code

Read the [feature index](features/README.md) and the affected recipes first. Use the shared web UI for workspace behavior. Native window, preload and OS integration changes also need the separate macOS `pnpm test:desktop` journey. A browser pass covers only the web surface.

## Launch

Run from the checkout root on macOS or Linux with Node 24.12+ (CI uses 26), pnpm and Git on the system path. On a fresh checkout run `pnpm install --frozen-lockfile` and `pnpm exec playwright install chromium` once. Then run:

```sh
pnpm build
verify=.agents/skills/verify-factory-code/scripts/verify.ts
"$verify" doctor
```

[verify.ts](scripts/verify.ts) starts `node tests/fixtureServer.ts` for each invocation. It runs the real workspace server with a fresh HOME, FACTORY_CODE_HOME and Git repository, using FACTORY_CODE_PORT=0. Wait for `Factory Code ready at http://127.0.0.1:…` and `Doctor passed`. The process owns the session through teardown. No account or API key is needed. The example worker prepares a pending review using the repository’s offline todo fixture.

Normal `pnpm dev` builds and serves port 4547 by default. Never attach to a personal workspace or reuse its data. Separate helper processes can share a finished build, each with a private port, browser profile and data directory. Finish rebuilding before starting any drives. Rebuild after UI edits.

## Doctor

Run `"$verify" doctor` first when anything looks wrong. The probe only reads the newly started instance. It compares GET / to the local dist/index.html and uses [factoryClient](../../../shared/client.ts) to read GET /api/v1/state with the loopback Origin and X-Factory-Code headers. Require exactly one example project under the generated home, its single `Fix duplicate todos` run, a disposable worktree and `review waiting`. A standalone doctor exits after this check. Every drive repeats it on its own instance.

A matching index cannot detect unbuilt source edits. If startup fails, check the build, Git, Node and stderr. For a failed UI step inspect the last screenshot and trace, fix the cause and rerun from a fresh instance. A healthy server alone cannot prove UI behavior.

## Drive

Keep the shell variable above or use the full script path. Run all commands in the affected recipe. To exercise the whole map:

```sh
for scenario in approve reject activity studio search history; do
  "$verify" "$scenario" || exit 1
done
```

The helper drives Chromium at 1366 × 850. It waits for the `Approve & continue` button before acting. Follow [the existing journey](../../../tests/journey.ts) when extending `exercise`. Use exact roles and names, scope to the active dialog or region, and wait for an observable result. For example, `field("Approval note").fill("Ship the tests")` precedes `button("Approve & continue").click()`. Await both actions. Use the actual keyboard shortcut for shortcut coverage.

For additional surfaces, see [testing.md](../../../docs/testing.md) and [the journey list](../../../tools/journeys.mjs). For example, `pnpm test:journeys design evaluations sideChats` exercises background work with scripted providers. Those journeys own separate fixtures and normally keep traces only on failure. Extend the mapped drive for success evidence before claiming new coverage.

## Evidence

Use the absolute directory printed after `Evidence`, under `test-results/verify-factory-code/`. Each command gets a unique directory. Keep artifacts private. Traces can include request bodies and local paths.

- Check `doctor.json` for instance and build identity. For browser drives review `trace.zip` for actions, named PNGs and matching `.aria.txt` snapshots for the before and after states, and `result.json` for the same run’s status and entries. Open the trace with `pnpm exec playwright show-trace` followed by its absolute path.
- Prove mutations through the UI, then reload and check independent evidence such as the saved YAML or worktree test and recorded test output. For read-only paths compare the original and final run entries. Capture failure evidence even if the last action fails.
- Keep fixture setup separate from proof. Never use internal setters, database writes or test endpoints to stand in for user actions. Substitute only at existing external boundaries. The example worker edits real files and approval runs real Node tests. It provides no live provider assurance. For any dry-run claim check relevant files, Git refs and outbound requests directly. A browser trace alone cannot exclude server-side traffic.
- Report each entry point exercised, result, artifact location and any skipped path with its attempted command and unmet prerequisite. Do not count a different path as coverage.

## Cleanup

Let each command finish, including on failure. For a manual stop use Ctrl+C once. The helper closes Chromium, signals only its own server, waits for exit and removes only its generated home. Look for `Server closed` and `Removed`. A successful command checks retained files before printing `PASS`. After failures check the printed directory for surviving artifacts. An early startup failure may precede tracing. Never kill processes by name or remove the evidence directory.
