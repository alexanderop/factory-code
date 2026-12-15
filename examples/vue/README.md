# Can a benchmark detect a real Vue regression?

This Open Factory Spec 0.2.0 suite uses three tasks from two changes to Vue’s shared helpers. Each task pins the commit before the relevant change. The reference checkout is Vue 3.5.41 at `d2c458be`. The examples run locally without Vue dependencies or a model account.

## Try it in Factory Code

From the Factory Code repository, create a **fresh** lab checkout. Use a directory that does not already exist. Keep Git history available so the earlier source files can be read.

```sh
git clone --branch v3.5.41 --single-branch https://github.com/vuejs/core.git ../vue-evaluation-lab
cp -R starter ../vue-evaluation-lab/factory
cp -R examples/vue/benchmarks ../vue-evaluation-lab/factory/
pnpm dev
```

1. **Add project** and select `vue-evaluation-lab`. Open the flask in the sidebar.
2. Select **Check examples**, review the code being run and choose **Run examples locally**. Only use trusted code. This reads committed source files. It does not start an agent, install dependencies or change branches.
3. In **Reversed source ranges**, compare the expected empty string with the caret printed by the old implementation. The ordinary selection passes on both versions.
4. In **Quotes in CSS variable names**, compare the server and client inputs. Only the server case distinguishes the two commits.
5. In **Multiline source ranges**, both versions pass. The example uses a valid range even though the request mentions a reversed range. Choose **Edit examples** and **Add example**. Enter `["one\ntwo", 5, 1]` for the arguments and `""` for the expected result.
6. **Save examples** and **Run examples locally**. Three tasks now distinguish the versions, up from two. The history picker still shows the original check. Only the lab task file changed.

That last result demonstrates improved coverage of one change. The suite still represents two historical changes. It measures the usefulness of the examples, not how reliably an agent can fix Vue.

The upstream changes are [code frame bounds](https://github.com/vuejs/core/commit/80e402975b80702cc4a61c29af65fe5309bd65ce) and [CSS variable quoting](https://github.com/vuejs/core/commit/7b5b6e0275f35748dca6d7eb842f8ab2364c6b9a).

## Compare local models on the same bugs

After adding the multiline example, choose **New evaluation → No internet** on a Mac. Keep **No agent** selected and add installed local models. Exclude root instructions and keep the same temperature and repetitions for all candidates. Review the requests and hidden cases, then choose **Run in sandbox**. The unchanged file should fail all three tasks. If it passes one, inspect the examples before interpreting a model score.

Try changing the reversed-range request to “Fix generateCodeFrame when the start offset is greater than the end offset.” Keep the cases fixed. Compare that run with the request that explicitly says what to return. The rubric is hidden, so an ambiguous request can punish a reasonable interpretation of the task. Compare patches and check that forward selections still work. These are single-edit trials on two historical bugs, too few to rank models generally.

## Repeat the experiment automatically

With Factory Code dependencies and Playwright Chromium installed, run the following from the Factory Code repository.

```sh
pnpm build
node tests/evaluations.ts --vue /path/to/vuejs/core
```

The test creates a disposable clone, opens the app, runs the checks, adds the missing example and verifies both histories of behavior. The supplied clone must include the 3.5.41 commit and history. A partial clone may fetch missing files from Vue’s GitHub origin. The test removes its temporary project and data after closing the browser.
