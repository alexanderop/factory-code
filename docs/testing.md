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

The [journey runner](../tools/journeys.mjs) uses the current build. Register new journeys there. Each runs in a separate Node process with its own data directory. Two processes run at once locally. CI runs four web shards with one process each, two Node shards, a Chromium component job, a build and quality job, and a packaged macOS smoke test. The final check requires all jobs to pass. The [Sketchcast integration](../README.md#verification) requires a separate checkout and stays opt-in.

Journey failures save screenshots under `test-results/<journey>/`. CI and `FACTORY_CODE_TRACE=1` also record Playwright traces, retained only on failure. Markdown traces omit DOM snapshots because the preview blocks injected scripts. CI retains failure artifacts for five days. Treat artifacts as private because they may include page content and requests.

## Reference

The approach follows [T3 Code at the roadmap snapshot](https://github.com/pingdotgg/t3code/blob/6f35d512671ebe3d1b00b62d43bb1298da11ecdf/.github/workflows/ci.yml). Factory Code uses its existing Effect UI components, pnpm and Node test processes. Keep the [Vitest projects](../vitest.config.ts) and browser provider on matching versions. When updating the pinned GitHub schema, run the schema tests and the pull request journeys together. Schema validation checks document compatibility. Fixture journeys verify the submitted values and the UI behavior.
