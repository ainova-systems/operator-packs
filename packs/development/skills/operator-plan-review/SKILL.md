---
name: operator-plan-review
description: "Post a finished runtime plan review of one pull request head as its report, then send the PR on to development, back to planning with the findings, or to the owner. Runs as the runtime's plan-review-verdict operation."
argument-hint: "(runtime only; by hand run profile plan_review_skill instead)"
---

# Operator plan review verdict

The runtime runs profile `plan_review_skill` read-only in the engine `operator.yaml` names, so it
cannot post; this run records its verdict without judging again. It is the `plan-review-verdict`
operation of `operator.yaml`. Load the `operator-contract` skill first; the stage is its *Plan review*.

| Contract | |
|---|---|
| Trigger | The runtime's `plan-review` job finished; `input.output` is its findings file at `input.head` |
| Work | post the report unchanged; route by the verdict and profile `plan_review_rounds` |
| Evidence | the `## Plan review - …` comment at `head:` |
| Next | `APPROVE` → development, `implement`; `REVISE` → queue, `plan`; `OWNER` or a spent budget → an owner question resuming `plan` |

## Steps

1. **Re-check the head.** The PR must be open, in `planReview`, without `owner:onhold` or another
   run's `ai:processing` (a HELD report, `operator-contract`), and its head must equal `input.head`
   and the findings file's `head`. Anything else ends `noop`.
2. **Claim the PR in its slot**, which stands on the PR branch at that head once reconciled
   (`operator-contract` > The slot stays with its pull request).
3. **Record.** A report whose first line is not `## Plan review - <verdict>` (`APPROVE`, `REVISE` or
   `OWNER`), whose next line does not start `head: <input.head>`, or an `OWNER` without
   `owner_question` ends `failed`. Read the owner input (profile `operator_discover --owner-input <n>`)
   into a file beside `input.output` first, as `operator-product-review` step 3 does, then post
   `report` unchanged unless the newest plan review report already is this one.
4. **Route** in one edit that drops `ai:processing`, and end `done` (`needs-input` for the owner):
   - `APPROVE` with no owner input from step 3: to the development milestone with the hand-off
     request (`operator-contract`);
   - `REVISE`, or `APPROVE` with owner input from step 3: to the queue milestone, asking `plan` keyed
     `plan:<head>:plan-review-<report id>` with `evidence`: the report's URL and each owner input's URL;
   - `REVISE` when the `## Plan review - REVISE` reports since the owner's last answer, the one just
     posted excluded, already reach profile `plan_review_rounds` (default 2; `unlimited`: no budget), or `OWNER`: to the queue
     milestone, asking the owner (`operator-contract` > Asking the owner) `owner_question`, or for a
     spent budget whether to implement the plan as it stands or what to change, naming the findings
     still open; its wait resumes `plan`.
5. **Remove the body file** (`input.body`, when the input names one) once the report is posted or
   the run ends `noop`; the slot stays on the PR branch (`operator-contract`).

## Run by hand

Nothing to post without a runtime review: run profile `plan_review_skill` by hand on the plan, post its
report, and move the pull request as step 4 does.

## Verify

- The `## Plan review` comment names the head and body it judged, once per review.
- The pull request sits where step 4 sends it, with no claim left on it, and owner input given during
  the review went with it as evidence.

## Scope / hand-off

- A revised plan belongs to `operator-plan`; the judgment itself is profile `plan_review_skill`
  (the pack's is `operator-judge-plan`).

## Constraints

- No judgment of its own, no edit of the plan, and no factor: a plan review earns no label.
