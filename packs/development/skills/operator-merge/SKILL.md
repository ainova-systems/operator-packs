---
name: operator-merge
description: "Merge one owner-accepted pull request, or one whose review the project's skip rule waived, only while its checks, factors and business gates still hold on the accepted head. Runs as the runtime's merge operation, or by hand."
argument-hint: "[PR number when run by hand; the runtime passes $OPERATOR_INPUT]"
---

# Operator merge

Merge applies the owner's acceptance to one verified head; it is the `merge` operation of
`operator.yaml`. Load the `operator-contract` skill first.

| Contract | |
|---|---|
| Trigger | `owner:accepted`, or a fresh `owner:skipped` (`operator_config` `labels.skipped`), on a `humanReview` or `mergeQueue` PR |
| Work | validate the acceptance and the live evidence; profile `merge_skill` (default `git-merge-pr`); profile `sync_base_skill` (default `git-to-base`) |
| Evidence | confirmed merge commit SHA and PR URL |
| Next | merged → `done` with `endSubjects: ["pr-<n>"]`; stale or blocked → one marked refusal comment, `noop` |

## Steps

1. **Re-check the PR.** Require OPEN, `humanReview` or `mergeQueue`, and `owner:accepted` - or, with `labels.skipped`
   set, `owner:skipped` fresh at `input.head`: the newest `skipped` or `unskipped` marker, counted as
   `discovery-contract.md` > Skipped review counts it, is `<!-- operator:skipped <input.head> -->`; one that
   already reads merged or closed ends `noop` with `endSubjects: ["pr-<n>"]` (`operator-contract` > The result). A moved
   `input.head`, changed milestone, `owner:onhold`, or another run's `ai:processing` (a HELD report, `operator-contract`) ends `noop`.
   Rejection, cancellation, a requested revalidation or a send-back label (`operator_config`
   `sendBack`) blocks the merge.
2. **Check out the accepted head** in a clean slot; local HEAD, upstream and the live PR head must
   agree. Slot work ahead of or diverged from that head is set aside on a local leftover branch first
   (`operator-contract` > The slot stays with its pull request), never pushed through
   profile `commit_skill`: the merge takes only the accepted head. Read the live body and files (profile `forge_cli pr view <n>` and `pr files <n>`), every
   stage report, owner comment and review (`forge_cli notes <n>`), and every unresolved thread
   (`forge_cli threads <n> --unresolved`).
3. **Validate the evidence.** Require `ai:completed`, the acceptance or skip label, and every factor profile
   `pr_success_factors` declares fresh (`operator-contract` > `references/pr-state.md`: verification's steps digest, review's body
   digest and any QA invalidation included). Every
   required check green on this head, no unresolved thread, no outstanding change request, and
   profile `merge_skill`'s guards. Discovery's input and an aggregate status do not prove a required check
   passed. Re-read `forge_cli checks <head>` and the latest verification report. Require a current
   success for each mandatory workflow and a passing observation for each mandatory step
   (`operator-contract` > `references/pr-state.md`). Skipped, unreadable, missing, cancelled,
   stale or pending evidence cannot pass. A token that cannot
   read a check never leads to a new login or a bypass.
4. **Validate the business gates** profile `merge_gates` names, against the diff, the plan and the
   deployment notes, with their stated owner-acceptance exceptions; neither `owner:accepted` nor
   `owner:skipped` accepts a listed manual step, and `owner:skipped` accepts no owner-acceptance
   exception either. Confirm no newer owner input awaits triage. Where QA serves the PR,
   read its tickets (profile `qa_feedback`): an open ticket created or changed after the last verification report,
   or a read that fails, refuses the merge. A merge on `owner:skipped` also runs profile
   `operator_discover --request <n>`, which evaluates the project's skip rule and writes nothing, and
   refuses unless it still asks for `merge` at `input.head`. This is the last read before the merge.
5. **Hand the PR to the merger.** No `ai:processing` claim: profile `merge_skill` requires `ai:completed`
   as the state, and the runtime runs one operation per PR at a time. Move `humanReview` to `mergeQueue`
   when needed, re-read acceptance, head, milestone and claims, then invoke profile `merge_skill`
   with the label that stands - `owner:accepted`, or `owner:skipped` and the skip rule it applied - as
   the owner's standing authorization. Record its confirmed merge SHA;
   a command that exited zero is not a confirmation. Profile `merge_skill` deletes the local branch, so the
   slot then returns with profile `sync_base_skill` unscoped; then delete the local
   `operator/leftover/*` branches the PR's notes name (`operator-contract`). Last, when
   `operator_config` sets `issues`, close each issue the pull request `closes` that is still open: the
   platform closes one only on a merge into its default branch. `forge_cli issue close <n> --reason completed` with the comment `Closed by the merge of
   #<pr> (<merge SHA>).` and the note marker; one already closed is left as it is.
   For a repository item, preserve the confirmed delivery link and merge SHA for project
   maintenance (`operator-contract` > `references/discovery-contract.md` > After delivery merges).
   Where profile `flow_queue` enables archival, hand off the key and merge evidence after sync.
   Report an archive failure separately. Never retry the merge or push to the reviewed branch.
   Result `done` with the merge SHA and the pull request URL as evidence and
   `"endSubjects": ["pr-<n>"]`, the merge being confirmed: the pull request's work is over
   (`operator-contract` > The result). A failure after the confirmed merge - a cleanup, an issue or an
   archive hand-off - still names the subject, since the merge stands; a slot hold, which a failed
   result leaves as it is, then ends through discovery (`discovery-contract.md` > Ended work).
6. **Report a refusal.** Stale evidence or an unmet gate → one comment naming exactly what is stale
   and which stage must refresh it, ending with the note marker, then `noop`. A refusal of a merge on
   `owner:skipped` also carries `<!-- operator:merge-refused <input.head> -->`, so discovery takes the
   label off and the pull request waits for the owner's accept at that head - for any refusal, a
   passing one included, since the skip rule never decides twice for one head; a standing refusal
   without that marker is not reused there. Reuse an identical
   standing refusal instead of repeating it. A command or cleanup failure is `failed` with its
   error, never a stale-evidence verdict.

## Run by hand

`/operator-merge <n>` on an owner-accepted or review-skipped PR; outside the pipeline, profile `merge_skill` is the
owner's own merge.

## Verify

- The pull request reads merged with the merge commit this run recorded, every issue it closes reads
  closed when the project has an issue queue, the slot is back on the integration branch, and the
  result names `pr-<n>` in `endSubjects`; a refusal left exactly one marked comment naming what blocked it.

## Scope / hand-off

- The merge itself is profile `merge_skill`; the reset is profile `sync_base_skill`; anything that changed after
  the acceptance goes back to `operator-verify`.

## Constraints

- Never write `owner:*` (the skip label is discovery's), use `--admin`, relax protection, force-push or delete a remote branch.
- No new review, implementation or thread fixes here. The acceptance authorizes this merge only;
  releases are a separate flow.
