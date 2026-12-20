---
name: operator-finalize-manual
description: "Hand a task the owner started by hand in a manual slot to the runtime: open or reuse its pull request there, bind it to that slot and let the runtime run every phase in it until it merges or closes. Run only by hand; the runtime's own pick is operator-intake."
argument-hint: "[the task in the owner's words, or nothing to hand over the branch already checked out]"
---

# Operator: finalize a manual task

A manual slot (`operator_config` `manualSlots`) is a checkout where the owner starts work in a
session: the task in their words, or a branch they already began. This skill hands it over; once
its pull request sits in the queue milestone, the
runtime treats it like any slot's pull request: plan, implement, review, verify, owner questions and
the merge on the owner's accept all run in that slot. The session ends at the hand-over. Load the
`operator-contract` skill first: claims, markers and the slot rule follow it.

| Contract | |
|---|---|
| Trigger | Run by hand in a manual slot, with the task in the owner's words or on the branch the session already works on |
| Work | Open the pull request, or reuse the open one, bind it to this slot and put it in the queue milestone |
| Evidence | PR URL and its slot |
| Next | the runtime's `plan`, in this slot |

## Steps

1. **Check the slot.** `<slot>` is the checkout's own name. It must be one of `operator_config`
   `manualSlots`; otherwise stop and name the manual slots. It must be free: no open pull request
   in a pipeline milestone has it as its slot (`operator-contract` > The slot stays with its pull
   request), the checked-out branch's own pull request excepted, so a retry recovers its own work;
   otherwise stop and name that pull request. A manual slot holds one task until its pull request
   merges or closes.
2. **Settle the task with the owner.** Take the task as the owner states it and ask now, while the
   owner is here, what is unclear, one question at a time. Write it as a queue item reads: what the
   owner wants, why, and what they expect to observe. Never widen it. A task that is a queue item
   (profile `flow_queue`, or a queue issue) is linked as intake links it, so intake's conflict gate
   sees it represented and never takes it into another slot.
3. **Open the pull request.**
   - On the integration branch (profile `integration_branch`): uncommitted changes stop the run
     and are named. Otherwise run profile `sync_base_skill` (default `git-to-base`), create
     `<prefix><slot>-<slug>` (profile `branch_prefixes`: the bugfix prefix for a defect) from the
     freshly fetched integration branch with `git checkout --no-track -b`, verify HEAD equals it, make
     one reservation commit, `git commit --allow-empty -m "Took <task title> into the development pipeline"`,
     and push with `-u origin <branch>`.
   - On another branch: that branch carries the task. Uncommitted changes stop the run and are
     named; the owner commits or drops them. Push the branch as it is.
   - Open its pull request through profile `open_pr_skill` (default `git-open-pr`), as a draft
     whenever `operator_config` sets `readyLimit`, or reuse the one already open for the branch. The
     body carries the task from step 2, verification steps from what the owner expects to observe,
     and what the branch already does; it claims no passing gates.
   - A reused pull request must be OPEN, without `owner:onhold`, `owner:cancelled` or
     `owner:rejected`, and without another run's `ai:processing` (the contract's HELD report). In a
     pipeline milestone, its slot must be `<slot>` or none: a pull request another slot holds stays
     there, and the run stops naming that slot.
4. **Bind and hand over.** Unless the branch names the slot (`<prefix><slot>-<slug>`) or the pull
   request's latest slot comment does, post one comment (`forge_cli comment`) saying the owner started
   it by hand in `<slot>`, whose last lines are `<!-- operator:slot <slot> -->` and the note marker.
   Re-read the pull request, claim it under the contract, then one edit sets the queue milestone and
   removes `ai:processing`, also removing a terminal state label an earlier run left,
   `labels.accepted` and `labels.skipped`: an acceptance given before the hand-over is not one for the runtime's work. When
   `readyLimit` is set and the pull request is ready, `forge_cli pr draft <n>`: QA capacity comes only
   from `operator-verify`'s admission.
5. **Report and stop.** Name the pull request and the slot, say that the runtime plans it next and
   that its questions arrive on the pull request, and that the slot's checkout belongs to the runtime
   until the pull request merges or closes: the next manual task starts in another manual slot.

## Verify

- The pull request is open, in the queue milestone, without `ai:processing`, draft whenever
  `readyLimit` is set, and its slot is `<slot>`.
- The next discovery asks for `plan` on it with member `<slot>`.

## Scope / hand-off

- Every phase after the hand-over is the runtime's, in this slot. The runtime's own pick from the
  queue is `operator-intake`; handing a pull request to whichever delivery slot is free is the
  `operator_config` `labels.handoff` label.
- A whole delivery in one session without the runtime is `dev-deliver` (core, when installed).

## Constraints

- Only in a free manual slot; never in a slot of `slots` or `clarifySlots`.
- No planning or implementation here: those are the runtime's runs.
- Never rename a branch, rewrite history or force-push.
- After the hand-over the session edits nothing in the slot's checkout, branch or pull request:
  each run starts by reconciling the slot with the pull request's head and commits what it finds.
