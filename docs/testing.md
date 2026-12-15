# Testing Factory Code

Use Node 26 and pnpm 12.29.0 to match [CI](../.github/workflows/ci.yml). Install with `pnpm install --frozen-lockfile` and `pnpm exec playwright install chromium`. On Linux, add `--with-deps` to the Playwright install command if system libraries are missing. Run `pnpm check` before submitting work. The packaged desktop test runs separately on macOS.

## Choose a test by the behavior at risk

| Behavior | Where to test | Local command |
| --- | --- | --- |
| Pure logic, schemas and boundaries | Vitest and [architecture checks](../tests/architecture.test.ts) | `pnpm test` |
| Delays, overlapping work or cancellation | [Effect test clock](../tests/maintenance.test.ts) and [deferred operations](../tests/connected.test.ts) | `pnpm test maintenance connected` |
| Provider and network protocols | [Fixture CLI](../tests/credits.test.ts), real loopback adapters and [GitHub schema validation](../tests/github-schema.test.ts) | `pnpm test credits github-schema` |
| Persistence after an interrupted request | [SQLite and paired runner](../tests/environments.test.ts) | `pnpm test environments.test.ts` |
| Effect UI messages and rendered content | [HtmlScene component tests](../tests/components.test.ts) | `pnpm test components.test.ts` |
| Real keyboard, focus and pointer interactions | [Effect UI in Chromium](../tests/components.browser.test.ts) | `pnpm test:browser` |
| App startup, multiple tabs, terminals and complete tasks | Playwright against the production build | `pnpm test:e2e` |
| Electron, preload and packaging | [Desktop smoke test](../tests/desktop.ts) | `pnpm test:desktop` or `pnpm test:package` on macOS |

Start a regression with a failing test that observes the user-visible result or external request. Keep the fixture at the boundary. For example, the credit test starts a disposable executable that records the actual request key and exits without replying. It can detect duplicate consumption attempts without spending credits. Never use live credentials or a personal workspace in CI.

For timing tests, advance `TestClock` and pass the simulated time to the scheduler. Use `Deferred` to hold work at a known point, then cancel, restart or retry and verify the resulting state. For browser tests, use role and label locators and wait for the outcome. A component disappearing can precede worker shutdown. [The PDF journey](../tests/pdf.ts) waits for both.

## Run and debug a subset

```sh
pnpm build
pnpm test:journeys daily environments
pnpm test:journeys --shard=1/4
pnpm test --shard=1/2
FACTORY_CODE_TRACE=1 JOURNEY_WORKERS=1 pnpm test:journeys pulls
pnpm exec playwright show-trace test-results/pulls/trace.zip
```

The [journey runner](../tools/journeys.mjs) uses the current build. Register new journeys there. Each runs in a separate Node process with its own data directory. Two processes run at once locally. The [Sketchcast integration](../README.md#verification) requires a separate checkout and stays opt-in.

Journey failures save screenshots under `test-results/<journey>/`. CI and `FACTORY_CODE_TRACE=1` also record Playwright traces, retained only on failure. Markdown traces omit DOM snapshots because the preview blocks injected scripts. CI retains failure artifacts for five days. Treat artifacts as private because they may include page content and requests.

## GitHub Actions

In a GitHub branch ruleset for `main`, require **check** from GitHub Actions. Keep the name stable when adding jobs or changing shard counts. The [workflow](../.github/workflows/ci.yml) runs for PRs, merge groups, main pushes, version tags and manual dispatches. A newer PR commit supersedes the older run.

- Quality always checks workflow syntax, shell scripts, security findings of medium severity or higher, delivery logic, direct site asset links, lint and strict types.
- The [planner](../.github/scripts/plan.sh) allows a shorter run only for PRs confined to `README.md`, Markdown under `docs/` and `site/`. An unavailable diff triggers all jobs. The final check fails on missing planner output, cancellation, failure or an unexpected skip.
- Full runs split Node tests in two, run Chromium components and share one production build across four single-worker journey shards. On Ubuntu, the [runner setup](../.github/scripts/chromium-sandbox.sh) grants Playwright's headless shell access to user namespaces and checks a sandboxed launch before testing. macOS runs the offline evaluation tests and launches Electron from the mounted DMG.
- To exercise delivery rules locally, run `node --test .github/scripts/*.test.mjs` after installing dependencies. This needs Bash, jq and sha256sum. The tests use a temporary Git repository and a fake GitHub CLI. Run `actionlint`, `shellcheck .github/scripts/*.sh tools/smoke-mac.sh` and `zizmor --offline --min-severity medium .github` for the static checks.

### Desktop previews and releases

For a preview, run **Verify Factory Code** manually on a branch. Download **macos-arm64** from a green run within seven days, unzip it and run `shasum -a 256 -c SHA256SUMS` in the extracted folder. Main pushes also produce previews. Treat these ad hoc signed, unnotarized images as test builds.

1. Restrict creation and updates of `v*` tags to release maintainers in a repository ruleset. Configure the `release` environment for those tags and add any required reviewers.
2. Merge the version change to `main`. Push a tag such as `v1.2.3` on that commit when `package.json` contains `1.2.3`. A mismatched tag or a commit outside main history fails preflight.
3. The tag runs the full suite. Only the draft job has repository write access. It checks the tested image digest, rejects moved or duplicate tags, and creates a draft with generated notes, the DMG and its checksum. Review any partial draft before retrying. The workflow never overwrites an existing release.
4. Keep the draft private until [distribution signing and notarization](../README.md#macos-distribution) are in place. Signing changes the image bytes, so repeat verification and generate fresh checksums for any replacement.

### Landing page

The existing `gh-pages` branch remains independent. Compare it with `site/` before switching. In **Settings → Pages**, choose **GitHub Actions** as the source, restrict the `github-pages` environment to `main` and set the repository Actions variable `DEPLOY_PAGES=true`. Run **Verify Factory Code** on `main` for the first deployment. Green main pushes then deploy only `site/`. The deploy job checks the current main SHA again after any approval wait.

To pause deployment, remove the variable. To roll back, revert the site change on main and run the checks again, or switch the Pages source back to the existing branch.

## Reference

This follows T3 Code's [change detection and required check](https://github.com/pingdotgg/t3code/blob/59557c97061664f82027bd8da72804a0af42aacd/.github/workflows/ci.yml), [release preflight](https://github.com/pingdotgg/t3code/blob/59557c97061664f82027bd8da72804a0af42aacd/.github/workflows/release.yml) and [desktop verification](https://github.com/pingdotgg/t3code/blob/59557c97061664f82027bd8da72804a0af42aacd/.github/workflows/release-desktop.yml). Keep the [Vitest projects](../vitest.config.ts) and browser provider on matching versions. When updating the pinned GitHub schema, run the schema tests and the pull request journeys together. Schema validation checks document compatibility. Fixture journeys verify the submitted values and the UI behavior.
