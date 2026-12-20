---
name: operator-implement
description: "Run one Development round for a pull request through the project's implementation skill, then hand the pushed head to review in `codeReview`, or a complete, reviewed, green head to `verification`. Runs as the runtime's implement operation, or by hand."
argument-hint: "[PR number when run by hand; the runtime passes $OPERATOR_INPUT]"
---

# Operator implement

The Development phase's wrapper, the `implement` operation of `operator.yaml`. The work itself is
profile `flow_implement` (core's `dev-deliver` runs the same skill for its Phase B); this skill owns when a
round runs, the claim, the hand-off to review and the move to `verification`. Load the
`operator-contract` skill first.

| Contract | |
|---|---|
| Trigger | A PR in the development milestone with implementation, CI, review, verification or owner work pending; a PR left in `codeReview` with no review running; a PR in any later milestone that conflicts with the integration branch |
| Work | one `flow_implement` round ending at profile `commit_skill` (default `git-commit-push`); profile `threads_skill` (default: the Threads procedure of `git-complete-pr`) for review threads |
| Evidence | pushed head SHA and PR URL |
| Next | pushed or unreviewed → `codeReview`, `review`; complete, reviewed and green → `verification`, `verify`, or first `codeReview`, `product-review` while `ai:approved` is declared and not fresh; CI pending → `noop` |

## Steps

1. **Re-check the PR.** Require OPEN and the development milestone, or the `codeReview` milestone with
   `input.reason: review` (discovery found its review chain stopped), or `input.reason: conflict` with
   the live PR still conflicting with the integration branch (profile `forge_cli pr view <n>`: `mergeable` reads `conflicting`), in
   any later milestone. A moved `input.head`, `owner:onhold`, or another run's `ai:processing` (a HELD report, `operator-contract`) ends
   `noop` (a stopped run's claim is taken over, `operator-contract`); rejected and cancelled attempts
   belong to intake. So does an `ai:manual` or `ai:failed` no owner input follows (profile
   `operator_discover --owner-input <n>` lists none after its `## Outcome` report): it waits for the owner.
2. **Claim the PR in its slot.** A PR in `codeReview` moves back to the development milestone in
   the claim edit, and step 5 hands its head to review again - or step 6 to the product review, when
   a code review of the head stands and the product review's chain stopped. A conflicting PR from a later milestone moves back to the
   development milestone in the claim edit, removing an obsolete `ai:completed`: the merged head is
   reviewed and verified again on its way back. The claim edit also removes an `ai:manual` or
   `ai:failed` the owner has answered. Reconcile the slot with the live head
   (`operator-contract` > The slot stays with its pull request): local commits ahead of it are this
   round's work to bring up to date, gate and push only after step 3's approval check. Read CI from the head's checks
   (profile `forge_cli checks <head>`, the latest attempt of each workflow), the latest `## Code review` and
   `## Verification` reports (profile `forge_cli notes <n>`), owner input newer than the last stage
   report (profile `operator_discover --owner-input <n>`) and every unresolved review thread
   (profile `forge_cli threads <n> --unresolved`).
3. **Name the pending work.** Any of: no implementation commits yet (the reservation and the plan
   commit do not count); CI red at the head; actionable findings in the latest `## Code review`
   report at the head; a fix verification sent back (`input.evidence`: a failing `## Verification`
   report, an owner comment or a QA ticket), or what `operator-product-review` sent back (its report
   and the owner input given during the review); owner input newer than the last stage report;
   unresolved review threads; plan slices not yet shipped; a conflict with the integration branch;
   a `## Product review (change) - RETURN` report at the head (`operator-contract` > Product review):
   fix each blocker and concern, and put one that needs a decision only the owner can make to the
   owner (`operator-contract` > Asking the owner) - never hand the same head to the product review
   again before they answer.
   For a folder, resolve the delivery key, entry, recorded answers and plan at this head
   (`operator-contract` > Repository queue). Before any implementation or push, recheck any plan
   approval profile `flow_queue` requires. Missing or stale approval goes back to the owner
   (`resume: implement`). Continue on this PR branch, preserving its reviewed commits and item.
   The plan is on the queue item (or profile `flow_plan`'s file); a pull request without a queue item
   keeps it in its body's `## Plan` section, and a handed-off one plans only the remaining work from
   its current head, whose existing commits count as implementation.
   A verification step sent back as defective is corrected only where core's `git-finalize-pr` >
   The round, step 5 allows: it names something that does not exist, or asks for what verification
   cannot do. A step that ran and failed is a code defect: fix the code. Changing a step's
   conditions - role, viewport, data, default state - or its expected result rewrites the
   expectation to fit the failure, and is the owner's decision, a question with `resume: implement`.
4. **Run one round, within the budget.** Count the heads `## Code review` reports judged since the
   newest of the last `## Verification - PASS` report, the last `## Outcome` report and the last
   hand-off label event (profile `forge_cli events <n>`): the first is the implementation, each later
   one a round. With rounds at profile `max_pr_rounds` (`unlimited`: no budget) and work pending, run
   none: profile `outcome_skill` ends the run on that stop rule, naming the rounds spent and the work
   left; result `done`, no next.
   Otherwise run `flow_implement` on this PR, naming the pending work; the round ends at one
   profile `commit_skill`, with no pre-commit review pass and no CI wait, which belong to this phase.
   Reply to and resolve review threads through profile `threads_skill`. An owner
   decision is a question with `resume: implement`.
   A review finding, a review thread or a product review blocker names one instance of its defect,
   not all of them: the round searches the repository for every other place where this change
   leaves the same defect - each restatement of a definition the change altered, each caller of a
   contract it corrected, each sibling of code it wrote - and fixes them in the same round, so the
   next review does not find the next one. A defect that exists without this change stays out of
   scope.
   Bring the integration branch in first (profile `update_strategy`, conflicts through profile
   `conflict_skill`) when the round will push anyway or the PR conflicts with it; never merge it
   in only because it moved, which restarts CI and the review with nothing else to judge.
   A check that reverts the fix to watch a test go red runs in a throwaway worktree at the same head,
   detached so it leaves no branch behind (`git worktree add --detach`, then `git worktree remove`),
   never in the slot: a run that stops midway must not leave the slot's tree half reverted.
5. **Hand the head to review** after a push, or when no review at the head is fresh for the current
   body (`operator-contract` > `references/pr-state.md`). When profile `pr_risk_size` is on, first
   recompute the body's Risk/Size line from the head's diff by profile `open_pr_skill`'s (default
   `git-open-pr`) rules (edit the live body, every other part intact, and write it back with profile
   `forge_cli pr edit <n> --body-file <file>`, the file beside the checkout, never in it), so the body the review judges
   is the one that moves on. The review judges the slot itself, read-only: leave it clean at the
   head (`git status --porcelain` empty, HEAD equal to the live head) and write the live PR body
   beside the checkout, profile `forge_cli pr body <n> > <slot-root>.review/pr-<n>-<head>.body.md`.
   Hand the PR over in one edit that moves it to the `codeReview` milestone and drops the claim
   (profile `forge_cli pr edit <n> --milestone "<codeReview title>" --remove-label ai:processing`), so
   the pull request shows its review running. When nothing but the review and CI stands between this
   head and step 6 - the plan complete, no unresolved thread, no owner input this round left open -
   the same edit sets step 6's title (`--title "<title>"`), and the input carries `final: true`: a
   clean review then moves the head to verification itself (`operator-review`). End `done` with
   `next: review`, subject `pr-<n>`, input
   `{ pr, head, checkout: <slot root, absolute>, body: <absolute path>, final }`, and key `review:<head>:oe-<id>`,
   where `<id>` is the latest `owner:*` label event on the PR other than `labels.skipped`'s (profile
   `forge_cli events <n>`, `none` when there is none): a review that a
   pause interrupted is then asked for again. When this round pushed nothing because the review
   standing at the head judged an older body, the key ends `:b-<body digest>` (profile
   `operator_discover --body-digest <n>`), so each body version is reviewed once; unless that call
   exits 0 with exactly one 12-hexadecimal-character digest on stdout there is no `:b-` key, and
   review freshness falls back to the head. When no report
   stands at the head because an earlier review's could not be posted, the key ends `:retry-<run.jobId>`,
   because the plain key names the finished review and would match it instead of reviewing again.
   The runtime keeps the review in this slot.
6. **Move a finished head on.** Nothing pending, the plan complete (documentation finalization
   included, as the project's rules require), a `## Code review` report at the head with no
   Critical, the review factor fresh when `pr_success_factors` declares it, and CI green → one call
   moves the PR to the verification milestone, drops `ai:processing`, and replaces the title intake
   reserved with what the change does (the project's one-line commit style - core's `git-commit-conventions` when installed - since the
   squash publishes it): profile `forge_cli pr edit <n> --milestone "<verification title>"
   --remove-label ai:processing --title "<title>"`. The body stays as the review judged it (step 5). Then the
   hand-off request (`operator-contract`). CI still running → release the claim, `noop` naming it.
   When profile `product_review_skill` is set and `ai:approved` is not fresh at the head, the
   finished head goes to the product review first instead: write the live body beside the checkout
   as step 5 does, make the same edit with the `codeReview` milestone in place of verification, and
   end `done` asking for it (`operator-contract` > Product review).
7. **Leave the slot on the PR branch** at the head this run pushed, or with what it could not push
   committed on top (`operator-contract`); keep the body file for the review.

## Run by hand

`/operator-implement <n>`. Step 5 then runs profile `review_skill` (default `git-review-pr`) itself, through profile `judge_runner`,
instead of handing the head to the runtime, and posts its report, label and body note as
`operator-review` step 3 does; a product review step 6 finds due runs profile `product_review_skill`
the same way and is recorded as `operator-product-review` step 3 does; repeat until step 6 moves the
PR on. By hand no runtime review is
coming, so step 5 leaves the PR in development, and step 1 takes a PR in `codeReview` without
`input.reason`.

## Verify

- After a round the pushed head is the pull request's head, the pull request sits in `codeReview`,
  and the result asks for `review` at it.
- A move to verification happens only with a review report at the head with no Critical finding,
  every declared factor but `ai:verified` fresh and CI green on that head - with profile
  `product_review_skill` set, `ai:approved` among them.
- No round ran past the budget; a spent one left an `## Outcome` report naming it.
- A round that answered a finding also fixed the other places where the change left the same
  defect, and its commit or thread reply names them.

## Scope / hand-off

- Review is the runtime's `review` job, posted by `operator-review`; the product review is its
  `product-review` job, posted by `operator-product-review`; verification is `operator-verify`; the
  work itself is profile `flow_implement`.

## Constraints

- In the runtime the review is the `review` job, posted by `operator-review`: never a reviewer of
  this session's own; when its engine is unavailable the manifest's `fallback` decides, never this
  session. By hand, step 5's review follows profile `judge_fallback` (`operator-contract` > Judging stages).
- Fix forward; never revert or rewrite pushed work. Never award a factor, merge, or promote a draft.
