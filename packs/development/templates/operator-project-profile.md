---
description: Project profile keys the operator packs' skills read, with their defaults
---

# Operator profile keys (schema)

> The one definition of every project profile key the development pack and the packs built on it read. A project adds the keys
> it sets to its project profile - the always-on rule its other skills read their profile from
> (with the core pack installed, its `dev-project-profile.md`); a key left out takes the default
> below. Keep entries as plain `key: value` lines so both humans and agents parse them reliably.

## Operator

- operator_config: none              <!-- the operator configuration JSON: milestone and label roles, owner author associations, slots, QA admission, CI workflows, markers and send-back routes; schema and defaults operator-contract > references/operator-config.md, example references/operator-config.example.json -->
- operator_discover: none            <!-- the project's discovery command: --standalone names the next skill per PR, --request <n> the request for one PR, --steps-digest <n>, --body-digest <n>, --owner-input <n>, and its runtime pass; contract operator-contract > references/discovery-contract.md -->
- forge_cli: none                    <!-- the forge contract command every code-host call goes through (operator-contract > references/forge-contract.md); on GitHub: OPERATOR_CONFIG=<operator_config> node <development pack>/skills/operator-contract/scripts/forge-github.mjs -->
- qa_status: none                    <!-- how to read whether a QA deployment serves a head, and its address; none = no QA environment -->
- question_links: auto               <!-- the links a question to the owner opens with, besides the item and the question itself, which it always links: auto = the running environment and the source record, whichever this project has | <a list in words, e.g. the issue, the staging page>, which replaces what auto adds -->
- qa_feedback: none                  <!-- command listing QA tickets for a PR; none = no tickets -->
- qa_feedback_status: none           <!-- command moving one QA ticket to in progress or completed with a note for its submitter; none = tickets stay as their submitter left them -->
- merge_gates: none                  <!-- project rules that block a merge besides checks and factors -->
- clarify_priority: none             <!-- the business priority operator-clarify weighs among discovery's top candidates -->
- clarify_branch_prefix: docs/       <!-- branch prefix for a clarification pull request, which changes documents only -->
- direct_lane: none                  <!-- the documents that need no reviewed pull request, as gitignore-style patterns, comma-separated, no brace expansion, **/ also matching the root: operator-intake and operator-clarify commit a queue record straight to the integration branch only when every path it changes matches, and operator-clarify merges a clarification pull request on its own only when every path it changes matches; none = no path matches: queue records go through a pull request, and clarify never merges on its own but asks the owner to set this key -->
- flow_plan: none                    <!-- the skill that writes every plan and decides its record by its own profile keys: none (the plan goes in the pull request body under ## Plan), a single file or a folder, and where it lives (the spec pack's spec-plan); operator-plan never chooses (operator-contract > Delegated steps); none = the plan goes on the repository queue item, or in the pull request body -->
- plan_review_rounds: 2              <!-- with plan_review_skill set, the REVISE verdicts that return a plan to operator-plan before the owner is asked, counted since the owner's last answer; unlimited = no budget -->
- judge_runner: none                 <!-- where review_skill and verify_skill run: none = in the session | <skill> that runs them read-only in another engine -->
- judge_fallback: none               <!-- when judge_runner's engine is unavailable: none = the run fails retryable and waits | native = a fresh subagent of the session's engine judges with the engine's inputs and write limits, and the report says so -->
- scheduled_release: off            <!-- the owner's standing authorization for operator-release: on = a scheduled run publishes the release the default branch already prepared, when CI is green and no manual step stands open | off = it releases nothing -->

## Delegated steps

> The skill each step runs (operator-contract > Delegated steps states each one's input, output and
> what a replacement must do). Unset, a key names the core pack's skill; a project without core
> points every key it uses at its own equivalent.

- commit_skill: none                 <!-- commit and push; none = git-commit-push -->
- open_pr_skill: none                <!-- open a pull request (operator-intake, operator-finalize-manual, operator-clarify); none = git-open-pr -->
- review_skill: none                 <!-- the review stage; none = git-review-pr -->
- verify_skill: none                 <!-- the verification stage; none = git-verify-pr -->
- threads_skill: none                <!-- answer and resolve review threads; none = the Threads procedure of git-complete-pr -->
- outcome_skill: none                <!-- write a run's terminal state label; none = git-complete-pr -->
- merge_skill: none                  <!-- the merge behind its guards; none = git-merge-pr -->
- sync_base_skill: none              <!-- return a slot to the integration branch; none = git-to-base (core 0.17.0 on; with an earlier core set git-sync-base) -->
- release_skill: none               <!-- tag and publish a prepared release (operator-release); none = git-create-release -->
- product_review_skill: none         <!-- the product review of a finished change before verification, run read-only by the runtime's product-review operation and posted by operator-product-review, which writes ai:approved; set it together with ai:approved in pr_success_factors (operator-contract > Product review); none = no product review stage -->
- plan_review_skill: none            <!-- the independent review of a plan before implementation, run read-only by the runtime's plan-review operation in the engine operator.yaml names, and posted by operator-plan-review (operator-contract > Plan review); operator-judge-plan is the pack's; set it together with operator_config milestones.planReview; none = plans go straight to development -->
- ux_review_skill: none              <!-- the UX review of the screens a change renders differently, run by operator-verify through judge_runner once the QA deployment serves the head, which writes ai:ux-approved; set it together with ai:ux-approved in pr_success_factors (operator-contract > UX review); none = no UX review -->

## Shared with core

> Keys the core pack's profile schema also defines, with the same default and meaning; they are
> stated here so this pack runs without core.

- integration_branch: none           <!-- the base every pipeline branch starts from and returns to; none = the default branch -->
- branch_prefixes: feature/, bugfix/, hotfix/   <!-- the prefix of a pipeline branch, which also names its slot -->
- update_strategy: merge             <!-- how the integration branch comes into a pull request's branch: merge | rebase -->
- conflict_skill: git-resolve-conflicts   <!-- the skill a conflict with the integration branch goes to -->
- verify_section: Manual Verification     <!-- the verification heading, and the section the steps digest covers -->
- qa_checks: auto                    <!-- the standing checks the steps digest takes after the verification section (core's git-verify-pr > Digests): auto = docs/qa-checks.md when it exists | <repo-relative file> | none -->
- digest_exclude: none               <!-- blocks removed from a pull request body before a digest is computed, in core's format (git-verify-pr > Digests): each block a backticked start marker, `..`, a backticked end marker, blocks separated by `;`; none = nothing removed -->
- pr_risk_size: off                  <!-- whether the body carries a Risk/Size line to recompute: off | on -->
- pr_success_factors: ai:verified, ai:reviewed   <!-- the factors accept-ready requires fresh at head -->
- max_pr_rounds: 3                   <!-- the rounds operator-implement runs before it ends through outcome_skill on that stop rule, counted from the pull request's review reports (operator-implement step 4); unlimited = no round budget -->
- draft_ready: finalize              <!-- who marks a draft pull request ready for review, as core defines it: finalize = git-finalize-pr, before its first round | owner = not this run - the owner, or a runtime that owns readiness, marks it; the run then ends ai:manual saying so. In the operator flow operator-verify's QA admission marks drafts ready (references/pr-state.md), so a project whose operator_config sets readyLimit sets owner -->
- merge_method: squash               <!-- how merge_skill merges: squash | merge | rebase -->
- flow_intake: auto                  <!-- the capture step operator-plan runs: auto = the project's intake skill, else the core pack's dev-deliver Phase A interview | <skill name> -->
- flow_implement: auto               <!-- the implementation: auto = the project's own execution skill when one is installed, else one subagent working to the plan's slices | <skill name> -->
- release_review: pr-section: Deployment notes   <!-- where merged pull requests declare steps no pipeline performs, as core defines it: pr-section: <heading> | none -->
- manual_apply_globs: none           <!-- paths whose changes a person applies outside the pipeline, as core defines it -->
- drift_check: none                  <!-- a read-only command reporting what is not applied in the live system, as core defines it -->
- flow_queue: none                   <!-- where the project defines queue order, eligibility, grouping and retirement, including optional entry and key resolution, plan approval and post-merge archival; it places the issue source (operator_config issues) when the project has one -->
