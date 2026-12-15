# PStack for Factory Code

This directory is a self-contained Open Factory Spec 0.2.0 factory. It adapts [PStack for Claude Code at 84a747277b2c](https://github.com/alexanderop/pstack-claude/tree/84a747277b2c3cea93e151dd285d1ae972af3660) by Alexander Opalic from Lauren Tan’s PStack. The MIT [license](LICENSE) travels with each copy.

## What runs

The [blueprint](factory.yaml) starts with [intake](stages/intake.md). Intake reports the intended outcome, selects a playbook and identifies evidence. A built-in run checks the worker’s reported outcome against the available routes. The foreman evaluates ordered conditions when the report has no recognized outcome or the factory is a Studio copy. The first matching condition wins. Workers receive only their assigned principles, the stage prompt and the runner's conversation context. The 24 upstream principles are distributed across the workers. Links to other plugin folders have been removed from the bundled skill text. The investigator also carries the benchmark checklist.

| Upstream playbooks | Factory path and evidence |
| --- | --- |
| Investigation | Trace the answer to source or history and stop without implementing |
| Runtime forensics, trace forensics | Collect observations or interpret a supplied profile and report a diagnosis |
| Multi-phase plan | Map constraints, dependencies, alternatives and verifiable milestones |
| Session pickup, pause safely | Reconcile existing state and produce a handoff |
| Opening a PR, babysit, shipping, worktree cleanup | Check authority and targets, return status or seek approval before the operator acts |
| Prototype | Run a disposable experiment and report the decision |
| Eval | Compare isolated variants against a baseline and rubric |
| Bug fix | Reproduce and isolate the cause, then build or revisit the design |
| Perf issue, hillclimb | Measure a baseline, test one hypothesis per pass and compare the same workload |
| Refactoring | Pin the existing contract and prove equivalence |
| Visual parity | Capture stable references and compare rendered output |
| Authoring a skill | Define triggers and executable examples before implementation |
| Autonomous run, orchestrate, autopilot-full, autopilot-stack | Plan a bounded program with an exit condition and ownership, then pause for approval |
| Feature | Compare designs and request approval for significant decisions |

Small mechanical edits take a short path that includes a focused check. Substantial changes share implementation, independent verification, review and delivery. A concrete miss returns to the builder. Insufficient evidence leads to a blocker report. A completed workflow can end with that report while the requested work remains incomplete.

## Decisions and routing

Intake chooses the playbook from the request and project context. Describe the outcome in your own words. When a missing requirement matters, the worker can ask for it in the conversation. You never need to choose a playbook.

Local workers group related questions with `ask_user`. Give each decision a stable lowercase `decisionKey`, such as `invoice.currency`, and a meaningful header like “Invoice”. Without a key, identity includes both the header and the normalized question. Use separate headers for separate subjects. Reusing an explicit key for conflicting questions or changing the available answers while a card is open is an error.

The tool waits for the runner to acknowledge each question. It can open a card, promote an optional question to required, identify a pending card or return a previous reply. Matching stays within one request. Native questions can reuse a compatible reply, with the remaining questions presented together. The worker must respect the original scope even if a written reply leaves part of the decision unresolved. An invocation can have up to 12 open sets. Rejected required input prevents the worker report from advancing the run.

Use `optional: true` only for suggestions that can expire. Each required reply invalidates the provisional report, even when it arrives early. The runner persists a checkpoint before waiting and resumes the same stage with the original request, replies and files. For a feature or refactor, a written clarification during Intake or the design or contract stage requires plan review before Build. It must state unresolved assumptions and the observable consequences of any proposed exception or explain the blocker. Subsequent workers receive the plan and the explicit human decision together. Rejecting or stopping closes outstanding questions. A blocked report pauses queued follow-ups.

## Routing and review

Participating workers receive the exact outcomes available for their stage. Give evidence first and finish with one separate line such as `PSTACK_OUTCOME=passed`. The built-in adapter validates the outcome against the stage and pinned blueprint, then removes routing metadata from the saved report. Missing evidence and contradictory instructions can never establish a low-risk classification. An ambiguous Feature report goes to plan review. Other conflicting control lines stop the worker. If a single report needs fallback routing and the routing call cannot resolve it, use Retry stage to produce fresh evidence.

Features require plan review for public APIs, significant decisions and designs lacking an explicit low-risk internal outcome. Reproduction and refactoring workers can request approval before Build. Verify and Review report `passed`, `rework` or `blocked`. The model evaluates the evidence. The runner validates transitions and enforces the recorded gate.

A straight investigation takes two worker calls including intake. A localized bug fix or refactor normally uses six, and a feature with plan approval uses seven. These estimates exclude questions, fallback decisions, retries and rework. They are neither a spending cap nor a prediction of provider billing.

## Runtime boundaries

The blueprint adapts the playbooks into ordinary stage prompts. It does not install or invoke the plugin, its slash commands, sticky mode, UI hooks or scripts. The selected CLI supplies tools and any optional delegation. The factory uses sequential routes. Parallel work depends on the provider and permissions. Long-running program playbooks operate within one local request and the runner's 32-stage limit. They do not provision a persistent coordinator, automatically launch a fleet or schedule future work.

The operator path requires an explicit request and a human gate. Other stages instruct workers to leave patches local. The built-in runner checks the Git tree before and after read-only stages, including Intake, Investigation and plan approval. Unexpected edits stop the run and stay in the local worktree for inspection. This check cannot prevent external actions or validate every claim in a worker report. The CLI permission settings determine tool access. Review permissions before launching. Each stage and conditional routing decision can incur a model call.

To customize, copy the complete directory into an empty factory location using Studio. Keep the manifest, stage prompts, worker definitions, skills and license together. A saved copy follows its own revision and is independent of future built-in updates.
