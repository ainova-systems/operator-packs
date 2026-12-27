# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.31.1] - 2026-12-27

Every question a run asks the owner carries the task, each option's cost and a recommendation.

### Fixed

- Every question a run asks the owner now carries the same content: what the task is with an example of what goes wrong today, each option's cost and the recommended one - including a plan or product review's question to the owner and the release's question about open manual steps.

**Updating:** nothing to configure.

## [0.31.0] - 2026-12-23

Every question to the owner has one form: an explanation with links first, then the choice.

### Changed

- `operator-answer-questions` asks every question in one form: first a short message for someone new to the task - the task, the links profile `question_links` names (new key; by default where the question stands, the running environment and the source record, whichever the project has), what is asked, what the run recommends, and whether the session agrees - then the question tool with only the choice. A question a run posts on its pull request opens with what the task is and names the recommended option; one asked without a pull request, and one `operator-clarify` asks, carry the same content.
- A clarification pull request opens on why it reached the owner: its body starts with who waits for the item, what stays blocked until the decision, and why this item was picked first, then links the records it settles, in place of the former Task section; `operator-clarify` passes it to `git-open-pr` as `--template`, so it replaces the repository's own pull request template.

**Updating:** optionally set profile `question_links` to the links a question should open with; the default takes what the project has.

## [0.30.1] - 2026-12-21

A clarification pull request merges again under a current core.

### Fixed

- `operator-clarify` merges a clarification pull request under core 0.18.2 or later, which requires every declared success factor even without a state label: its merge step passes `--skip-factors` to profile `merge_skill`, on the owner's standing decision that these pull requests carry no factors. An older core ignores the flag.

**Updating:** nothing to configure.

## [0.30.0] - 2026-12-20

A scheduled run publishes the prepared release, and a project can let a rule merge what needs no owner review.

### Added

- `operator-release`, the scheduled release: a `cron` trigger in a workflow of its own starts it in a slot of its own (`runtime-manifest.md` > Scheduled release), and with the new profile key `scheduled_release: on` - the owner's standing authorization - it publishes the release the default branch already prepared, through the new delegated step `release_skill` (default `git-create-release`), once CI is green there. Nothing pending ends `noop`; a manual step a merged pull request declared and no note marked `<!-- operator:release-step-done -->` closes is asked of the owner first, on subject `release`.
- `owner:skipped` (`operator_config` `labels.skipped`, optional), the owner's standing decision to merge a pull request without their review: the project records a deterministic skip rule, and its discovery writes the label on a pull request waiting for the owner that the rule admits, with a note marking the head, and removes it when the rule or a gate stops holding (`discovery-contract.md` > Skipped review). `operator-merge` takes it as the accept while its newest marker names the head and discovery still routes the pull request to merge; it still refuses a manual step, an open question or an unmet business gate.

**Updating:** `owner:skipped` is opt-in. Create the label, name it in `labels.skipped`, and make the project's discovery apply its rule as Skipped review states, reading the markers from the pull request's notes: write and remove the label from the runtime's call only, never write it again at a head where the owner removed it or a merge was refused, and leave its events out of the owner-label change in request keys. A project setting it makes its `merge_skill` take a fresh `owner:skipped` as the owner's accept. Unset, every merge waits for `owner:accepted` as before.

## [0.29.0] - 2026-12-19

The runtime learns when a pull request's work is over, so its tabs close and its waits end.

### Added

- The run that ends a pull request's work tells the runtime so (`operator-contract` > The result): `operator-merge` after a confirmed merge, `operator-intake` after closing a rejected or cancelled attempt, and `operator-clarify` after merging or closing its pull request return `endSubjects: ["pr-<n>"]`, so that pull request's per-subject tabs close, its sessions are forgotten and its open waits end. A run that finds its pull request already merged or closed ends `noop` naming it the same way.
- Discovery names work ended outside the pipeline (`discovery-contract.md` > Ended work): every `pr-<n>` subject the runtime still keeps - in the input's `slotHolds`, its open waits, kept tabs and claims records - whose pull request is no longer open, through the new helper `endedSubjects(kept, open)` in `discovery-contract.mjs`. A failed read ends nothing.
- `operator-intake` and `operator-clarify` hand the slot to the pull request they open or adopt (`slotSubject: "pr-<n>"`), so a slot is held for that pull request rather than for the queue.

**Updating:** a project's discovery adds `endedSubjects` to its result as `endSubjects`. Turn on the runtime's `hold: subject` pool option only after that (`runtime-manifest.md` > Slot holds): a hold ends only through `endSubjects`, so without it a pull request merged or closed by hand keeps its slot for good.

## [0.28.0] - 2026-12-19

An issue's stage in the issue gate shows in the issue list, and the product review judges every configured aspect before it approves.

### Added

- Issue gate stage labels (`operator_config` `issueGate.labels`, `operator-contract` > Issue gate): `{ screened, flagged, rejected }`, recommended `operator:screened`, `operator:flagged`, `operator:rejected`. After each verdict the gate keeps exactly one of them on the issue - the worst verdict on its current text, `decline` counting as rejected and `concerns` as flagged - and removes the others. The labels are a view: discovery and admission still read only the verdict comments. The forge's `gate` gains `judged`, the current text's newest verdict per stage.
- Product review aspects (`operator_config` `productReview.aspects`, `operator-contract` > Product review, *Every aspect*): the aspects the product review must judge, such as `architecture`, `user-experience`, `compatibility`. The review's findings carry a `pass` or `fail` and a note per aspect, and `operator-product-review` shows them as a table in the review report. No aspect is ignorable: `ai:approved` is written only when every configured aspect passed at that head, and an `APPROVE` that leaves one failed or unjudged is recorded as a `RETURN` (`product-aspects.mjs`).
- `pr-state.md` > Label families: a label marks only a gate on the way to acceptance (a dedicated stage's verdict), a run's state or the owner's decision; parts of one stage's verdict go in its report. `ai:*` for runs and what a stage judged, `owner:*` for the person's decisions, `operator:*` for where an issue stands.

**Updating:** both are opt-in. For stage labels, create them in the repository, then name them in `issueGate.labels`. Set `productReview.aspects` only once the project's product reviewer returns a verdict for each named aspect: from then on a review without one is never approved. Unset, nothing changes.

## [0.27.0] - 2026-12-19

An optional issue gate admits queue issues, an optional plan review judges each plan, and the spec pack decides where a plan lives.

### Added

- Issue gate (`operator_config` `issueGate`, `operator-contract` > Issue gate): a queue issue's text is screened by deterministic checks and decision models behind the project's own command, assessed by an agent (`operator-judge-issue` by default), and admitted - straight in for an author holding a configured repository role on a clean screen and a `fit`, otherwise by the owner's `labels.admitted` (recommended `owner:admitted`). Verdicts are bound to the text they judged, count only from the pipeline's own account or a gate role, and an edit is judged again. `issue-gate.mjs` runs the `screen` and `assess-verdict` operations; the forge contract gains `issue edit` and the issue's `gate`.
- Plan review (profile `plan_review_skill`, `operator_config` `milestones.planReview`): an independent reviewer judges each plan before implementation; `operator-plan-review` posts `APPROVE`, `REVISE` (back to planning, within profile `plan_review_rounds`) or `OWNER`. `operator-judge-plan` is the pack's reviewer. Discovery row 10a and `assertPlanReviewRoutes` cover a stopped review chain.

### Changed

- `operator-contract` > Owner labels states who writes an `owner:*` label: the owner, or an agent on the owner's instruction or by a rule the contract documents, never on its own judgement.
- `operator-plan` hands every plan to profile `flow_plan` when it is set, which decides the plan's record - none (the plan in the pull request body), a single file or a folder - and its place; without it, plans go where they did.

**Updating:** both features are opt-in. A project with `flow_plan` set now has it called for every plan rather than only feature-sized ones, so update the spec pack first: the release that lets it choose no record, a single file or a folder ships before this one, and an earlier spec pack writes a full record for each plan.

## [0.26.0] - 2026-12-18

A folder item keeps one key from clarification to delivery, and a project can pause both queues.

### Added

- Project discovery can select files and folders by stable key, pause both queues while pull requests progress, and retire delivered items before archival.
- `requiredWorkflows` lets projects require an explicit success at the current head for each named workflow.

**Updating:** both are opt-in. To use the queue helpers, import `queue-items.mjs` into the project's discovery and write the queue rules in profile `flow_queue`. A project setting `requiredWorkflows` passes the full head to `ciFromRuns`, which otherwise reports `none`.

## [0.25.0] - 2026-12-15

The person answers every open pipeline question in one sitting.

### Added

- `operator-answer-questions`: run by hand, it takes the pipeline's open questions, held-claim questions and MANUAL / FAILED outcomes one at a time, posts each answer as the person's unmarked comment on its pull request, and lists the pull requests waiting for the accept. Its `scripts/questions.mjs scan` reads them through the forge script.
- The forge script's pull request listing includes the title.

## [0.24.0] - 2026-12-15

A claim no pipeline run holds no longer stands unnoticed.

### Added

- Held claims (`discovery-contract.md` > Held claims): when `ai:processing` has stood for `heldClaimMinutes` (default 60) with no runtime run behind it, discovery asks for `held-claim` in the pull request's slot once a period. The script (`held-claim.mjs`, beside the forge script) reads the slot with `operator activity`; while a session there works or wrote within the period it does nothing, and otherwise it quotes the end of the newest session's last message to the owner on the pull request, marked `<!-- operator:held <since> -->`, and adds the `question` label. The claim stays, so an answer in the terminal goes on as before, and a session that went on and stopped again is asked about anew.
- An owner answer to that comment: discovery prepares the phase with `input.heldClaim` and hands it to `held-claim`, which sends it only when no session in the slot wrote since the comment; every phase skill takes such a claim over, as it does a stale one, and reads the answer.
- `HELD_CLAIM_CASES` and `assertHeldClaims` in `discovery-contract.mjs`; `operator_config` `heldClaimMinutes`.

**Updating:** declare `held-claim` as the reference `operator.yaml` shows (runtime 0.12.0 or later), and make the project's discovery pass `assertHeldClaims` and ask for it.

## [0.23.1] - 2026-12-11

A gateway error from the forge no longer fails a discovery run.

### Fixed

- The forge script asks a read again when the forge answers a GraphQL page with a gateway error (`non-200 OK status code: 504`); only the `HTTP 504` wording of the same error was retried.

## [0.23.0] - 2026-12-10

A task the owner starts by hand can be handed to the runtime and finished in the same checkout.

### Added

- `operator-finalize-manual`: run by hand in a manual slot (`operator_config` `manualSlots`), it opens or reuses the task's pull request, binds it to that slot and puts it in the queue milestone; the runtime then runs every phase there until it merges or closes.
- `operator_config` `manualSlots`: slots intake never fills, whose pull requests run every phase like any slot's; the forge script refuses a manual slot that is also a delivery or clarification slot.

**Updating:** list the manual slots in `manualSlots` and in the pool the delivery operations run in; the project's discovery binds a pull request to a manual slot like to any slot and keeps intake and hand-offs out of them.

## [0.22.1] - 2026-12-10

A forge call that never answers no longer uses up a discovery run.

### Fixed

- The forge script stops a read the forge leaves unanswered for 30 seconds and asks it once more, so one hung read no longer uses up a whole discovery; a call slower than 10 seconds is named on stderr.

## [0.22.0] - 2026-12-08

A pull request whose CI never starts is restarted instead of waiting for good.

### Added

- The forge script's `stalledRuns`, `unscheduledRuns`, `ciRestartStep` and `restartCi`: a deciding run still queued longer than `operator_config` `ciStallMinutes` (default 90) with no job at all makes discovery close and reopen the pull request, then tell the owner once; each step is a marker comment on the pull request (`discovery-contract.md` > Stalled CI).
- `readRuns` reads each run's `startedAt`, so a re-run starts the wait again.

**Updating:** a project discovery calls `stalledRuns`, `unscheduledRuns` and `ciRestartStep` for each pipeline head and `restartCi` for the step they name; set `ciStallMinutes` to change the wait, or `0` to turn it off.

## [0.21.4] - 2026-12-07

An issue queue may name no label.

### Added

- `operator_config` `issues` may leave out `label`: every open issue is then a queue item of its source, and only one an `allowedAuthors` account opened is taken.

**Updating:** nothing to configure; to take every open issue, drop `label` from `issues` and add a `quotas` limit for its source.

## [0.21.3] - 2026-11-25

A forge read answered with a server error no longer fails the run.

### Fixed

- A forge read answered with any HTTP 5xx, or with a GraphQL answer reporting that the query went wrong on the forge's side, is asked again up to three times; only 502, 503 and 504 were. A write is still never repeated.

**Updating:** nothing to configure.

## [0.21.2] - 2026-11-24

A forge read refused once with HTTP 401 no longer fails the run.

### Fixed

- A forge read refused once with HTTP 401 is asked again like a network fault, up to three times, instead of failing the run; a token the forge keeps refusing still fails it. A write is still never repeated.

**Updating:** nothing to configure.

## [0.21.1] - 2026-11-24

A forge read answered with something other than JSON no longer fails the run.

### Fixed

- A forge read answered with something other than JSON (a gateway's plain text, HTML page or empty body) is asked again like a network fault, up to three times, instead of failing the run. A write is still never repeated.

**Updating:** nothing to configure.

## [0.21.0] - 2026-11-21

A change that renders screens differently can be judged on its running deployment, as a success factor.

### Added

- Profile key `ux_review_skill` (default `none`: nothing changes). Set, together with `ai:ux-approved` in `pr_success_factors`, `operator-verify` runs that skill through profile `judge_runner` once the QA deployment serves the head and its verification passed (step 6a), posts its `## UX review - APPROVE|RETURN` report unchanged, and writes `ai:ux-approved` on `APPROVE` (`operator-contract` > UX review). The product review judges the diff before a deployment exists; this review judges the screens the deployment renders, against their closest shipped sibling and their look before the change.
- `RETURN` clears `ai:ux-approved` and routes like a failed verification: to development for each finding, or to the owner, resumed by `verify`, when only a new design decision would settle one. A defect the screen had before the change is never a reason to return it.
- Discovery row 8b asks `verify` for a ready pull request in Human Review or Merge Queue without a fresh `ai:ux-approved`, so no head merges unjudged; `operator-verify` step 7 takes a missing or stale `ai:ux-approved` to step 6a instead of development. A deployment reset makes it stale, as it does `ai:verified`.
- The `uxApproved` label role (`operator_config` `labels.uxApproved`, default `ai:ux-approved`) names the factor for discovery.

**Updating:**

- Nothing changes while `ux_review_skill` is unset. To turn the review on: set the key, add `ai:ux-approved` to `pr_success_factors`, create the `ai:ux-approved` label, and add row 8b and the factor's freshness to the project's discovery. A branch started before the update runs the verify skill it started with: the project's runtime manifest decides how its slot reaches the new step, as it did for the product review's verdict.

## [0.20.1] - 2026-11-14

### Fixed

- `operator-implement` now fixes every place where the change leaves the same defect as a review finding, a review thread or a product review blocker, not only the lines it names: each restatement of a definition the change altered, each caller of a contract it corrected, each sibling of code it wrote. A defect that exists without the change stays out of scope.
- Why: a reviewer names one instance of a defect. A round that fixed only that instance met the next one in the following review, one round each time.

**Updating:** nothing to configure. Branches started before the update keep the skills they started with.

## [0.20.0] - 2026-11-13

A labelled issue can be a queue item: the pipeline takes it, reports on it, and closes it when the work merges.

### Added

- `operator_config` `issues` (`{ "label", "source" }`, unset by default: nothing changes). Set, an open issue carrying the label is a queue item of that source, in the place profile `flow_queue` gives it and within its `quotas` limit. `operator-intake` takes it like any item, and the pull request it opens carries `Closes #<n>` and the issue's text as taken.
- Only a trusted issue becomes a task: opened by an account in `allowedAuthors`, or labelled by an account that can triage the repository, with neither the text nor the title edited since (an edit in the same second counts as after). An issue template applying the label for its author trusts nothing; applying the label again trusts an edited text. Intake reads the issue again before it takes it and copies exactly the text it validated. Only owner and member comments count as requirements, and an issue's questions are always asked on its pull request: intake never holds an issue for a decision, and its plan goes in the pull request body.
- The issue gets one line at each step while the work and every question stay on the pull request: taken (naming the pull request), waiting for the owner's answer (pointing at it), rejected (the reason; the issue stays eligible and the next plan answers it), cancelled (closed as not planned). `operator-merge` closes it after the merge when the platform did not, which it does only on its default branch; discovery asks intake to close an open queue issue a merged pull request already closes (`issueCleanup`) instead of taking it again, unless that pull request's body changed after its merge. With `issues` unset no skill writes to an issue.
- Forge subcommands `issue list`, `issue view <n>`, `issue comment <n> --body-file <f>` and `issue close <n> --reason completed|not_planned --body-file <f>`, the `issue` answer shape with its `trusted` verdict, `revisedAt` and `closingPrs` (pull requests whose body closes it on any base), and a `closes` field on every pull request: the issues of this repository its body closes outside code (`#12`, `owner/name#12` or the issue URL), read from the body because the platform links them only on its default branch. `issueCandidates` and `issueCleanup` (`scripts/discovery-contract.mjs`) are the rules discovery and intake share.

**Updating:**

- Nothing changes while `issues` is unset. To turn the issue queue on: create the label, set `issues` and, if wanted, a `quotas` entry for its source, place the source in the document profile `flow_queue` names, and make the project's discovery count `issueCandidates` and `issueCleanup` of `forge_cli issue list` as reasons to ask intake, keyed by each issue's number and `revisedAt` (`discovery-contract.md` > Queues). The forge token needs read and write access to issues. A project's own forge implementation adds the `issue` subcommands and the `closes` field. Branches started before the update keep the skills they started with.

## [0.19.0] - 2026-11-13

A finished change can be judged as product before verification, as a success factor.

### Added

- Profile key `product_review_skill` (default `none`: no stage, nothing changes). Set, together with `ai:approved` in `pr_success_factors`, the runtime's `product-review` operation runs that skill read-only in another engine on every finished, code-reviewed head before verification, and the new `operator-product-review` skill (the `product-review-verdict` operation) posts its `## Product review (change) - APPROVE|RETURN` report unchanged (`operator-contract` > Product review).
- `APPROVE` writes the success factor `ai:approved` and the head goes on to verification. `RETURN` clears it and sends the pull request back by the route the review names: to development for rework, to the queue when the plan itself is wrong, or to the owner as a question that `implement` resumes. Like a code review, the next finished head is reviewed again; owner input given while the review ran goes on with the route as evidence.
- `operator-review` and `operator-implement` ask for the product review where a finished head would otherwise move to verification, with the pull request waiting in `codeReview`; a stopped chain is asked again through discovery row 11a. Discovery row 8a asks for it for a pull request in Human Review or Merge Queue without a fresh `ai:approved`, so no head merges unjudged. `operator-verify` returns a head without a fresh `ai:approved` to development, and `operator-plan` re-plans a pull request the review sent back to the queue.
- The `approved` label role (`operator_config` `labels.approved`, default `ai:approved`) names the factor for discovery.

**Updating:**

- Nothing changes while `product_review_skill` is unset. To turn the stage on: set the key, add `ai:approved` to `pr_success_factors`, add the `product-review` (with `then: product-review-verdict`) and `product-review-verdict` operations to `operator.yaml` (`operator.example.yaml` shows both), create the `ai:approved` label, add discovery row 8a to the project's discovery, and add `operator-product-review` wherever the project lists the skills that claim a pull request. Branches started before the update carry neither the verdict skill nor the new factor: discovery row 8a still judges their heads before a merge, and the project's runtime manifest decides how their slots run the verdict.

## [0.18.0] - 2026-11-10

A pull request under review says so: the review runs in its own milestone.

### Added

- The `codeReview` milestone role. `operator-implement` hands a pushed head over by moving the pull request to it, and `operator-review` moves it on: to verification after a `CLEAN` review of a head handed over `final` (the plan complete, nothing left but review and CI), to development otherwise. A finished head therefore waits for CI in verification, where `operator-verify` already waits for it and returns a red head to development; before, it waited in development.
- Discovery row 11a: a pull request left in `codeReview` with no job covering it asks `implement` (`reason: review`), which moves it back to development and hands its head to review again.

**Updating:**

- Add `"codeReview": "<title>"` to `operator_config` `milestones` (it is required) and create that milestone; a project discovery routes it as row 11a says. A pull request already handed to review in development finishes its round there.

## [0.17.2] - 2026-11-10

### Fixed

- Adopting a handed-off pull request no longer closes it. The platform closes a pull request whose head branch is renamed, so `operator-intake` keeps the branch name and binds the pull request to its slot with an `<!-- operator:slot <slot> -->` comment; a pull request's slot is the one that comment names, else the one its branch names. The forge script's `branch rename` is removed.

## [0.17.1] - 2026-11-10

### Fixed

- Profile `sync_base_skill` defaults to core's `git-to-base`, the name core 0.17.0 gave `git-sync-base`; with the old default, intake, merge and clarification called a skill core no longer ships.

**Updating:**

- On core before 0.17.0, set profile `sync_base_skill: git-sync-base`.

## [0.17.0] - 2026-11-10

Implementation rounds have a budget, the digests match core's, and a reference manifest says what each operation runs on.

### Added

- `operator-implement` runs at most profile `max_pr_rounds` rounds (default 3, `unlimited` for none), counted from the pull request's review reports since its last passing verification, outcome or hand-off; a spent budget ends through profile `outcome_skill` with an `## Outcome` report, and a comment from the owner after it starts a new budget. Discovery skips such a pull request until then.
- A reference manifest (`operator-contract/references/operator.example.yaml`) and `references/runtime-manifest.md`: model, effort and retries per operation, with why; the values are judgment, not yet measured.
- `operator-contract` > The manifest: an operation names one skill and passes its input, never a procedure, and a pipeline branch runs the skills and rules it was created with.
- `scripts/discovery-contract.mjs`: contract cases a discovery's tests run - a claim whose job is queued or running is never stale, whatever subject the job runs under - and `digestExclusions`, which refuses an `operator_config` `digestExclude` that differs from profile `digest_exclude`.
- `ROADMAP.md`: work recorded and not built, and known defects.

### Changed

- The steps and body digests, still stated here in full so the pack runs without core, match core's `git-verify-pr` > Digests again: the steps digest includes the standing checks profile `qa_checks` matches, and the blocks removed are profile `digest_exclude`'s (both keys restated with core's defaults).
- A verification step sent back as defective may also be corrected where it asks for what verification cannot do, as core's `git-finalize-pr` > The round, step 5 allows; a step that ran and failed is a code defect, and changing its conditions or expected result stays the owner's decision.
- `references/pr-state.md` is the state page core's `git-workflow` lets a scenario pack keep for its own runs, and its `claims` record is the runtime claims record core recognises; it no longer calls the takeover an operator extension.
- Profile `draft_ready` is restated with core's default and meaning: in the operator flow a draft is marked ready only by `operator-verify`'s QA admission, so a project that sets `readyLimit` sets `draft_ready: owner`.

### Deprecated

- `operator_config` `digestExclude`: while set it must name the same blocks as profile `digest_exclude`, in the same order.

### Fixed

- The forge script's command-line tests run against a stand-in for `gh` on every platform and can no longer reach the installed `gh`; on Windows one of them ran it against the checkout's repository. CI runs the pack scripts' tests on Windows too.

**Updating:**

- Set profile `digest_exclude` to the blocks `digestExclude` lists, in the same order, in core's format (`` `<start>` .. `<end>` ``, blocks separated by `;`); keep `digestExclude` until the project's discovery reads the profile, then remove it.
- Where profile `qa_checks` matches a pull request's files, its steps digest now includes those checks, so a verification report recorded before the update reads as stale and that pull request is verified again.
- Have the discovery's tests run `assertStaleClaims` and `digestExclusions` from `scripts/discovery-contract.mjs`.
- To keep rounds unbounded, set `max_pr_rounds: unlimited`; a pull request already past three reviewed rounds otherwise ends `ai:manual` on its next round.
- A project whose `operator_config` sets `readyLimit` sets profile `draft_ready: owner`, so no core skill run on its pull requests marks a draft ready ahead of QA admission.

## [0.16.1] - 2026-11-10

### Fixed

- The forge script asks a read again, up to three times, when the call meets a network fault between the host and the forge (connection reset, TLS handshake timeout, a 502/503/504 gateway error); a write is never repeated, so a dropped connection no longer fails a whole discovery run.

## [0.16.0] - 2026-11-10

A judging stage can go on while its engine is unavailable.

### Added

- Profile key `judge_fallback` (development pack): `native` lets a fresh subagent of the session's own engine run a judging stage a skill runs through `judge_runner` (verification, and review by hand) while that engine is unavailable, instead of failing the run until it returns; the report names the engine that judged. The runtime's `review` job follows its manifest `fallback`.

## [0.15.0] - 2026-11-07

Clarification is its own flow and its own pack.

### Changed

- `operator-clarify` moved from the development pack to the new `@ainova-systems/operator-clarification` (`packs/clarification`). It builds on the development pack: the run contract, forge script, state labels and profile keys stay there, so install both. The skill itself is unchanged.
- The validator checks a pack without its own profile schema against the schema and label page of the pack holding `operator-contract`.

**Updating:** a project that runs clarification adds the pack, then syncs:

```bash
intelligence package add @ainova-systems/operator-development@^0.15.0
intelligence package add @ainova-systems/operator-clarification@^0.15.0
```

- In `intelligence.yaml` `sources.skills`, add `.intelligence/packages/@ainova-systems/operator-clarification/skills`.
- Run `intelligence sync`.

## [0.14.0] - 2026-11-07

Packs are named after the flow they run, so later flows sit beside this one.

### Changed

- The pull-request delivery pack is `@ainova-systems/operator-development` in `packs/development`; `@ainova-systems/operator` stays the name of the Operator runtime's npm package only. Skill names are unchanged.

**Updating:**

```bash
intelligence package remove @ainova-systems/operator
intelligence package add @ainova-systems/operator-development@^0.14.0
```

- In `intelligence.yaml` `sources.skills`, replace `.intelligence/packages/@ainova-systems/operator/skills` with `.intelligence/packages/@ainova-systems/operator-development/skills`.
- Point profile `forge_cli`, and any project script importing the forge script, at `.intelligence/packages/@ainova-systems/operator-development/skills/operator-contract/scripts/forge-github.mjs`.
- Run `intelligence sync`.

## [0.13.0] - 2026-11-06

The operator pack has its own repository, its profile keys live in the pack, and queue documents go through a pull request unless `direct_lane` names them.

The operator pack moved here from intelligence-dev-packs 0.12.1 with its history.

### Changed

- The operator profile keys moved from core's profile template into the operator pack (`packs/operator/templates/operator-project-profile.md`), together with `flow_plan` and `judge_runner`, which only the operator skills read; a project that already has them in its profile changes nothing.
- The pack validator checks the operator pack's `ai:*` labels against its own `pr-state` page and its profile keys against its own schema, so the pack validates without core.
- The new profile key `direct_lane` names the documents that need no reviewed pull request. Intake and clarify commit a queue record straight to the integration branch only when it matches, and clarify merges a clarification pull request on its own only when every changed path matches. The default `none` matches nothing: queue records go through a pull request, and clarify asks the owner to set the key instead of merging.

**Updating:** a project that took the operator pack from intelligence-dev-packs switches its source:

```bash
intelligence registry add https://github.com/ainova-systems/operator-packs.git
intelligence package remove @ainova-systems/operator   # only when it was installed by that name from intelligence-dev-packs
intelligence package add @ainova-systems/operator@^0.13.0
```

- In `intelligence.yaml` `sources.skills`, replace the old operator skills path with `.intelligence/packages/@ainova-systems/operator/skills`, then run `intelligence sync`.
- Point profile `forge_cli` at `.intelligence/packages/@ainova-systems/operator/skills/operator-contract/scripts/forge-github.mjs`.
- Set `direct_lane` to keep committing queue documents directly to the integration branch; left at `none`, they go through a pull request.
