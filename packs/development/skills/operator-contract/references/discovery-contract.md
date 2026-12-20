# The discovery contract

Discovery decides which operation each pull request and each queue waits for. It is the project's
own command, profile `operator_discover`; this page is what it must decide, so a project can write
its own. It reads the code host only through profile `forge_cli`, its settings from
`operator_config` (`operator-config.md`), and the runtime's state and jobs. The result it writes,
and `operator trigger` that delivers an answer, are the runtime's operation contract
(`@ainova-systems/operator` README).

## Calls

| Call | Answer (stdout) |
|---|---|
| (none) | The runtime's discovery operation: a contract result whose `next` holds every request below and whose `endSubjects` names the work that is over (Ended work); owner answers to open waits are delivered with `operator trigger` |
| `--standalone` | Text, one line per subject: `pr-<n>: /operator-<operation> <n>`, `#<n> waits: <reason>`, or `waits: <reason>`; `nothing to do` when empty. Reads only |
| `--request <n>` | JSON `{ "next": [request] }` for pull request `<n>` now, or `{ "skip": "<reason>" }`. Reads only |
| `--steps-digest <n>` | One line: the steps digest of pull request `<n>`, or `none` |
| `--body-digest <n> [--body <path>]` | One line: the body digest of pull request `<n>`, or of the body file `<path>` |
| `--owner-input <n>` | JSON `{ "report": null \| { id, createdAt, url, title }, "input": [{ id, kind: comment\|review, createdAt, url, body, inline? }] }` |

A request is `{ operation, subject: pr-<n> | queue | clarify-queue | issue-<n>, key, member: <slot>, input }`.
The key is `<route>:<head>` followed by every value that changes the answer (CI state and run
attempts, QA state, the latest owner input id, the steps and body digests, the latest owner-label change - never an event of
`labels.skipped`, which discovery writes itself (Skipped review) -, `stale-<job>`), so an unchanged state asks once and a changed one asks again. The development route
also carries the id of the latest stage report (`none` when there is none) - the same report
`--owner-input` returns as its cutoff, of any stage, `HELD` included: the runtime keeps one job per key,
so without it a review or verification handing a head back to implementation on unchanged CI and
owner input would repeat the key of the run before it and be dropped. Each new report asks once; an
implementation run that finds nothing left after a route back ends `noop`.

## Routing a pull request

The first row that matches decides. Labels are roles (`operator_config` `labels`); milestones are
roles (`operator_config` `milestones`). A pull request a queued or running job, or an open wait,
already covers is skipped.

| # | When | Operation | Key route |
|---|---|---|---|
| 1 | not in a pipeline milestone; `onhold`; `processing` (unless stale, or a held claim's, below); `handoff` without `cancelled` or `rejected` (intake adopts it, Queues) | skip | - |
| 2a | `cancelled` or `rejected`, in a delivery slot | `intake` | `close:<label>:<head>` |
| 2b | `cancelled` or `rejected`, in a clarification slot | `clarify`, `step: close` | `close:<label>:<head>` |
| 3 | conflicts with the integration branch, past `queue` and `planReview` | `implement`, `reason: conflict` | `conflict:<head>` |
| 4 | carries a `sendBack` label, past `queue` and `planReview`, and is that label's oldest takeable PR | the label's operation, `reason: sendback`, `label` | `sendback:<label>:<head>` |
| 5 | `revalidate`, not a draft in `verification` | `verify` | `revalidate:<head>:…` |
| 6 | in `humanReview`/`mergeQueue` and the steps digest differs from the last passing verification's, or the body digest from the last passing review's (verify then returns the stale review to development) | `verify` | `steps:<head>:s-<digest>`, `body:<head>:b-<digest>` |
| 7 | in `humanReview`/`mergeQueue` and the head is not the one the last verification judged | `verify` | `moved:<head>` |
| 8 | owner QA feedback (owner input or a QA ticket) newer than the last stage report, in `humanReview`/`mergeQueue` | `verify` | `feedback:<head>:…` |
| 8a | in `humanReview`/`mergeQueue`, profile `pr_success_factors` declares `labels.approved` and it is not fresh: the label missing, or the newest `## Product review (change)` report not an `APPROVE` naming this head and body | `product-review` | `product-review:<head>:<body digest>:<owner input>` |
| 8b | in `humanReview`/`mergeQueue`, not a draft, profile `pr_success_factors` declares `labels.uxApproved` and it is not fresh: the label missing, or the newest `## UX review` report not an `APPROVE` naming this head | `verify` | `ux:<head>:qa-<state>:<owner input>` |
| 9 | `accepted`, or `skipped` fresh at the head after this pass's Skipped review, in `humanReview`/`mergeQueue` | `merge` | `merge:<head>:…` |
| 10 | `queue` | `plan` | `plan:<head>:<owner input>` |
| 10a | `planReview` (a job covering it is skipped above, so the plan review chain stopped) | `plan`, `reason: review` | `plan-review-lost:<head>:<owner input>:<latest stage report id>` |
| 11 | `development`; skip while CI runs after a `CLEAN` review of this head with no newer owner input and no unresolved thread, and while `ai:manual` or `ai:failed` stands with no owner input after its `## Outcome` report (waiting for the owner) | `implement` | `implement:<head>:<ci>:<owner input>:<latest stage report id>` |
| 11a | `codeReview` (a job covering it is skipped above, so the review chain stopped - the code review's or the product review's) | `implement`, `reason: review` | `review-lost:<head>:<ci>:<owner input>:<latest stage report id>` |
| 12 | `verification`, draft: only the oldest draft, only while fewer than `readyLimit` PRs are ready | `verify` (it promotes) | `admit:<head>:<ready count>` |
| 13 | `verification`, ready: skip while CI runs and QA does not serve this head yet | `verify` | `verify:<head>:<ci>:qa-<state>:…` |
| 14 | `humanReview` or `mergeQueue` otherwise | skip (waiting for the owner) | - |

A pull request in a clarification slot routes instead: `clarification` → `clarify` (step
`clarify`); owner input after its last report → `clarify` (`revise`); a `## Clarification - READY`
report at the head or `accepted`, with CI decided → `clarify` (step `merge`).

Not discovery's: `plan-review` is requested by `operator-plan`'s result and `plan-review-verdict` by
the plan review job's result (`operator-contract` > Plan review); `review` is requested by `operator-implement`'s result; `review-verdict` by the
review job's result (the manifest chains it); `product-review`, besides row 8a, by `operator-review`'s
or `operator-implement`'s result (`operator-contract` > Product review); `product-review-verdict` by
the product review job's result; an owner answer resumes the asking operation. A product review
report is a stage report like any other: it moves row 11's key and the owner-input cutoff.

## Queue admission

Read `operator_config` on each pass. With `queueAdmission: paused`, emit neither a `queue` nor
a `clarify-queue` request, including issue intake and hand-off adoption, even with free slots, nor the
issue gate's `issue-<n>` requests.
Keep routing every `pr-<n>`, including close, resumed answers, clarification in progress, QA
admission and merge. The same guard applies by hand and just before a queued selection writes.
A pause leaves slots, rankings and `quotas` unchanged. The default `open` uses the ordinary gates
below. When reopening, include the project's last admission-change revision in selection keys
so a job that yielded to the pause cannot suppress an unchanged candidate.

Apply `admitQueueRequests(next, config, revision)` from `scripts/queue-items.mjs` to the final request list.
Pass the same revision on each pass until admission changes. It adds `:admit-<revision>` only to
selection keys. Projects without pause support can omit the revision and keep their keys.
The runtime does not read this setting. Wire it into project discovery before relying on the pause.

## Queues

| Subject | When | Request |
|---|---|---|
| `queue` | a free delivery slot, or the slot the pull request already lives in, and an open pull request carrying `labels.handoff`, in any milestone, without `processing`, `onhold`, `cancelled` or `rejected`, whose head is not on a fork and which no job or wait covers | `intake`, `input: { handoff: <n>, head }` for the oldest such pull request by creation, `member` its slot (`operator-contract` > The slot stays with its pull request), a manual slot included, when it has one no other pull request holds, else the first free delivery slot; key `handoff:<n>:<head>:<member>:e-<id of the label's latest labeled event>`, so a label the owner applies again asks again. Ahead of every queue item; `quotas` do not count it |
| `queue` | a free delivery slot (`slots`, never `manualSlots`, that no open pipeline PR has as its slot, `operator-contract` > The slot stays with its pull request) and at least one queue item eligible under profile `flow_queue`, or one queue issue (below) | `intake`, `member` the first free slot, key `intake:<fingerprint of the candidates, open PRs and quotas>`; an issue's entry carries its number and `revisedAt` |
| `issue-<n>` | `operator_config` `issueGate` set, and an open queue issue no open pull request closes whose `gate.step` is `screen` or `assess` (`forge-contract.md` > Trust) | that operation, `input: { issue: <n>, digest }`, key `<step>:<n>:<digest>`, no slot: `issueGateRequests` (`scripts/discovery-contract.mjs`). An edit is a new digest, so it is judged again (`operator-contract` > Issue gate) |
| `clarify-queue` | a free clarification slot (`clarifySlots`) and at least one item waiting on an owner decision | `clarify`, step `select`, `candidates`: the top `clarifyCandidates` ranked items, key `clarify-queue:<fingerprint>` |

The label means the hand-over is done: the adoption keeps the branch name and binds the
pull request to its slot with a comment (`operator-contract` > The slot stays with its pull request). A pull request already in a
pipeline milestone, Merge Queue included, is adopted on purpose and returns to `queue`; its factors
are left to the freshness rules (`pr-state.md`). The adopting run removes `labels.handoff` in the edit
that claims it and moves it to `queue`, so from then on it is an ordinary queue pull request, stale
claim recovery included. It is converted to a draft only when `readyLimit` is set. A cancelled or
rejected pull request carrying the label takes its close route instead.

With `operator_config` `issues` set, `forge_cli issue list` gives the queue issues, and one is a candidate
while `issueCandidates` (`scripts/discovery-contract.mjs`) keeps it: trusted, and closed by no open or merged
pull request, neither one the platform links nor an open one whose `closes` names it. An open queue issue
`issueCleanup` keeps - a merged pull request whose body has not changed since the merge closes it, merged
into a branch the platform closes no issue from - is never a candidate, but it asks intake all the same,
which closes it. One whose only merged closing pull request was edited after its merge is neither taken nor
closed: the owner decides. An issue that cannot be
read fails the discovery run like any other forge read.

Clarification candidates rank by: the queue item field `clarifyFirst: true` first, then the
`flow_queue` folder order, then the item's priority, then how many items wait on it.

## Repository items

A project opts in through profile `flow_queue` and its discovery command. Existing file queues and
issue sources keep their selection rules. The project supplies the active roots, archive roots,
key and entry naming rules, metadata, eligibility, order, approval policy and archive procedure.
Use the same resolver for discovery, intake and clarification.

- Each direct child of an active root is a potential item. A file is its own entry. A folder has
  exactly one direct requirements entry. Its plan, decision notes, evidence and subfolders belong
  to that item. Never glob those documents as independent candidates. Read the full integration
  tree, including unchanged entries. Fail on ambiguous identity or a missing entry.
- Bind each item to a unique, durable `key`. Moving it or editing its plan keeps the key. Record
  the key, entry link and purpose (delivery or clarification) on its pull request and in the
  project's trusted record. Resolve by key on each retry. A path or editable body alone cannot
  prove a delivery. Include the key and changes to selection inputs in the queue fingerprint.
- Exclude archive roots and archived keys from both queues. Any open attempt holds the key.
  A merged **delivery** retires it immediately, even while archival waits. A merged clarification
  preserves the item for delivery. A closed attempt follows the project's rejection or cancellation
  rules. If the record cannot be read, stop selection.
- An item waiting for a decision goes to clarification only. Record the question and its answer
  with the same item, preserving original requirements. Readiness allows selection. Where the
  project requires plan approval, check the approval for the current plan separately. Neither a
  queue state, a clarification answer nor a merged documentation PR grants it.

`scripts/queue-items.mjs` exports `queueCandidates(files, options)` for that resolver. Pass the
repository-relative file paths (forward slashes), `roots` and optional `archiveRoots` (the most
specific active root wins, an archive always wins), `archivedKeys` and trusted `links` as below.
The project supplies the following functions.

| Function | Returns |
|---|---|
| `keyOf(path, kind)` | Stable key for this `file` or `folder`, or null to ignore it |
| `isEntry(file, key)` | Whether this direct child is the folder's requirements entry |
| `route({ key, path, entry })` | `intake`, `clarify` or null from the project's queue metadata and eligibility rules |

The result is `{ intake, clarify }`, two lists of `{ key, path, entry }`. Rank them by project
policy before selecting. For path-based clarification input send the entry paths and resolve
each back to the same key before acting. A file's `path` and `entry` coincide.

### After delivery merges

The project maintains trusted links `{ key, kind: delivery|clarification, pr, state: open|closed|merged,
mergeCommit }` from the reservation and live forge evidence. Keep the delivery link across the
merge, including a merge outside the pipeline. Only a confirmed delivery into the intended base
can trigger archival. Record its merge SHA. Missing confirmation stops archival.

When configured in `flow_queue`, project maintenance reads
`pendingArchives(links, { archivedKeys, pendingKeys })` from the same script. It returns one
`{ key, pr, mergeCommit }` per merged delivery still due. Recheck the key and merge on the updated
integration branch. Move the entire item with its history and answers, keeping its key resolvable.
Reuse a matching archive or pending maintenance PR. Refuse a different item at the destination or
a source changed since delivery. Serialize by key and recheck before writing. Follow the project's
branch policy for this separate change. Never push to the reviewed branch or reopen the delivery.
If the write fails, report the merge SHA and pending archive separately. Retry only maintenance.

## Skipped review

With `labels.skipped` set, the project's discovery owns that label and the skip rule behind it, which
the project records in its own configuration: which pull requests may merge without the owner's
review - by the queue source of their item, the paths and size of their diff, their labels, their
deployment notes. The rule is deterministic: the same pull request at the same head always gets the
same answer, and no agent judges it. The review reads every open pull request that carries the label
or is in `humanReview` or `mergeQueue`, before routing; one a queued or running job covers is left as
it stands. Only the runtime's call (no argument) writes; `--standalone` and `--request` evaluate the
same rule and gates, write nothing, and route no `merge` on a label this pass would remove.

- **Markers** count only in a comment by an `allowedAuthors` account that carries the note marker:
  `<!-- operator:skipped <head> -->` and `<!-- operator:unskipped <head> -->` from discovery's notes,
  and `<!-- operator:merge-refused <head> -->` from `operator-merge`'s refusal of a merge on the label.
- **The gates** hold when the pull request is in `humanReview` or `mergeQueue`, not a draft, carries
  `ai:completed` and every declared factor fresh at the head, CI decided green, no unresolved thread,
  no standing change request and no `merge-refused` marker naming the head, no `accepted`, `onhold`,
  `processing`, `rejected`, `cancelled`, `revalidate` or `question` label and no `sendBack` label,
  and routing rows 1-8b ask for nothing: without the label, the pull request would wait for the owner
  (row 14).
- **Fresh** means the label stands and the newest `skipped` or `unskipped` marker is a `skipped` one
  naming the current head.
- **Write** when the rule admits the pull request, the gates hold and the label is absent: re-read the
  live head first and write nothing if it moved; add the label, then post one note naming the head and
  each rule check that passed, ending with `<!-- operator:skipped <head> -->` and the note marker. The
  merge follows on a later pass (row 9); a write that stopped between the two leaves a label that is not
  fresh, which the next pass removes and writes again.
- **The owner's removal stands**: a label absent while the newest `skipped` or `unskipped` marker is a
  `skipped` one naming the current head was taken off by the owner, or by a hand-over, so discovery
  never writes it again at that head.
- **Remove** when the label stands but is not fresh, or the rule or a gate stops holding - in any
  milestone, so a pull request sent back or returned to draft loses it: one note naming what stopped
  holding, ending with `<!-- operator:unskipped <head> -->` and the note marker, then the edit.
- A failed read of anything the rule needs writes nothing and removes nothing; the pass reports it.

## Send-back order

Per `sendBack` label, discovery sends back one pull request at a time: the oldest by creation that
its operation can take now. One it cannot take (paused, closing, held by a live claim, without a
slot) does not hold the younger ones back and reports its own reason. One whose operation already
failed at this head waits for a new head, or for the owner to enqueue it again.

## Stale claims

A `processing` label is stale when the runtime's `claims` record for the pull request names a job
that is neither queued nor running (`operator jobs`), whatever subject that job runs under - an
intake or clarification select run claims the pull request it opened under `queue` or
`clarify-queue` - and the label was not applied after the record was written. Discovery then
routes the pull request as if unclaimed, adds `stale-<job>` to the key, and sets `input.staleClaim`
to that job; the skill takes the claim over (`operator-contract` > Holding a pull request). A claim
without a record is someone else's and is never stale.

## Held claims

A `processing` label is **held** when no runtime run is behind it: no `claims` record was written for
it (a record written more than 5 s before the label was applied belongs to an earlier claim; one written
for it is a live claim or a stale one, above), no job of the pull request is queued or running, and the label was
applied at least `heldClaimMinutes` ago (`operator_config`, default 60). It is usually a person's own
session in the slot that took the pull request and stopped at a question it asked only in its
terminal; discovery cannot see such a session, so nothing else would ever ask. A held claim is
decided where a stale one is, before the phase rows; a standalone run, which knows no claims record,
decides none. A manual slot's pull request is judged like any other: an answer on it hands the owner's
checkout to the phase, as `operator-finalize-manual` does.

Discovery asks for `held-claim` in the pull request's slot - so it runs on that slot's host - with `pr`,
`since` (when the label was last applied) and `minutes`, under the key `held:<since>:<the number of
whole periods of heldClaimMinutes since then>`, so the slot is looked at again once a period. The
script (`scripts/held-claim.mjs`) reads the slot with `operator activity`: herdr's panes there and the
writes of the Claude sessions started there. That is all it sees - a person editing by hand with no
agent session reads as quiet. While a pane there works, or a session wrote within the period, it ends
`noop`. Otherwise:

- **Ask.** With no held comment about this claim - or one the session went on after, answered in its
  terminal, and has since stopped again for the whole period - it posts one note comment quoting the
  end of the newest session's last message (at most 1500 characters; the quote is published on the pull
  request), marked `<!-- operator:held <since> -->` beside the note marker, and adds the `question`
  label. The claim stays, so an answer given in the terminal goes on as before.
- **Asked.** The pipeline's newest held comment about this claim (the marker names the current `since`
  and the comment carries the note marker) waits for the owner; while nothing works in the slot the
  script only completes a missing `question` label.
- **Answered.** Owner input after that comment (> Owner input) answers it. Discovery asks for
  `held-claim` at once - its key adds `:a-<the number at the end of the answer's URL>` - and prepares the
  phase request as if the pull request were unclaimed, with `held-<the number at the end of the held
  comment's URL>` added to its key and `input.heldClaim` and `input.reply` set to the comment's and the
  answer's URLs, passed as `then` beside `heldCommentAt` and `reply`. Only when herdr answers in the
  slot and no session there wrote since the comment does the script end `done` with that request as
  its `next`: the phase skill takes the claim over (`operator-contract` > Holding a pull request) and
  reads the answer. A slot herdr cannot see is never handed over. When the unclaimed route asks for
  nothing, or for an operation that takes no claim (a merge), there is no `then`: `held-claim` only
  looks, and the owner decides - removing the label, say. A session that wrote after the comment and
  then stopped for a whole period is asked about anew, and an earlier answer on the pull request does
  not answer the new comment.

A label applied again after the comment is a new claim, judged afresh.

## Ended work

Discovery is the sweep for work that ended outside the pipeline: a pull request merged or closed by
hand, or one whose closing run died before its result. Each pass's result names in `endSubjects` every
`pr-<n>` subject the runtime still keeps whose pull request is no longer open, so its per-subject tabs
close, its sessions are forgotten, its open waits end and its slot hold, if any, ends. The subjects the
runtime keeps are read from:

- `slotHolds` in the run's input, present when the manifest has a `hold: subject` pool;
- the open waits (`operator waits --json`);
- the kept per-subject tabs (`operator tabs --json`);
- the pack's claims records (`operator state list claims`, keyed `pr-<n>`).

Open means in the forge's list of open pull requests (profile `forge_cli pr list`), in any milestone or
none. Never end `queue`, `clarify-queue`, an `issue-<n>` or the subject of an open pull request. A read
that fails - the open pull requests, or any of the runtime's records - ends nothing that pass: a missed
subject is named on a later pass, while a wrong one closes live work. `endedSubjects(kept, open)`
(`scripts/discovery-contract.mjs`) computes the list; a discovery passes it what it read rather than
deciding this itself. Under `--standalone` and `--request` discovery ends nothing.

**Slot holds.** The runtime's `hold: subject` pool option keeps a slot for its subject until a result
names that subject in `endSubjects`, and nothing else ends it but `operator slot release` by hand. A
project turns the option on only once its discovery returns `endSubjects` as above; otherwise a pull
request merged or closed by hand keeps its slot for good. `operator-intake` and `operator-clarify` hand
their slot to the pull request they open (`slotSubject`, `operator-contract` > The result), so the
queue subjects hold a slot only while their run takes nothing; discovery names the slot of every
request it makes, so such a hold delays no pipeline work.

## QA readiness

`verify` needs a QA deployment serving the head: discovery reads it through profile `qa_status` and
puts it in `input.qa` (`passed`, `pending`, `failed`, `none`), and asks for rows 12-13 only as above.

## Stalled CI

A deciding run the forge took but never gave a job stays `queued`, so `ci` reads `pending` for good and
the head waits forever. A deciding run still `queued` (or `requested`) longer than `ciStallMinutes` after
its latest start, with no job at all, has stalled; a run with queued jobs is waiting for busy runners and
keeps its place, and `waiting` (an approval) and `pending` (a concurrency group) are never stalls.
Discovery restarts a stalled head one step per pass, each recorded once made with a comment that
opens with `<!-- operator:ci-restart <head> <step> -->` (the forge script's
`stalledRuns`, `unscheduledRuns`, `ciRestartStep` and `restartCi`):

1. `reopen`: close and reopen the pull request, which makes the forge create fresh runs that supersede
   the stalled ones. Whatever the project runs on close and on open runs with it - a preview's cleanup,
   and so the verification of a head that had one. A close that fails records nothing and is tried again on
   the next pass; a reopen that keeps failing is reported, since a closed pull request leaves the pipeline.
2. `owner`: the fresh runs never started either, so tell the owner once and try nothing more at that head.

A new head starts over. The marker is the pipeline's own writing, never owner input.

## The input

| Field | Type | Set by | Read by |
|---|---|---|---|
| `pr` | number | discovery, every PR request | every phase skill |
| `head` | sha | discovery; a hand-off `next` | every phase skill |
| `ci` | `none\|pending\|success\|failure` | discovery: `forge-contract.md` > Workflow evidence, including `requiredWorkflows` at this head | implement, verify, merge, clarify |
| `qa` | QA state | discovery | verify |
| `milestone` | title | discovery | every phase skill |
| `handoff` | number | discovery, a hand-off adoption (Queues) | intake |
| `reason` | `conflict` \| `sendback` \| `review` | discovery, rows 3-4, 10a and 11a | implement, plan, the send-back operation |
| `issue`, `digest` | number, digest | discovery, the issue gate; `digest` is the judged text's (`issue.gate.digest`) | the gate's `screen` and `assess` operations, `assess-verdict` |
| `label` | label name | discovery, row 4 | the send-back operation |
| `staleClaim` | job id | discovery, stale claims | every phase skill (takeover) |
| `heldClaim` | URL | discovery, an answered held claim: the held comment; `reply` then holds the owner's answer | every phase skill (takeover) |
| `since`, `minutes`, `heldCommentAt`, `then` | ISO time, number, ISO time, request | discovery, a held claim (Held claims) | `held-claim` |
| `step` | `select\|clarify\|revise\|close\|merge` | discovery, clarification | clarify |
| `candidates` | `[path]` | discovery, `clarify-queue` | clarify |
| `evidence` | URL, or a list of URLs | `operator-verify`'s route back to development; `operator-product-review`'s and `operator-plan-review`'s routes back, with the report and the owner input given during the review | implement, plan |
| `checkout` | absolute path | `operator-implement`'s `review` request; a `product-review` or `plan-review` request a phase skill makes | the review jobs and their verdicts |
| `body` | absolute path | `operator-implement`'s `review` request; a `product-review` or `plan-review` request a phase skill makes: the PR body for the review to read | the verdicts (which remove it) |
| `final` | boolean | `operator-implement`'s `review` request: only review and CI stand between the head and verification | review-verdict |
| `output` | absolute path | the review, product review, plan review or assessment job: the findings file | review-verdict, product-review-verdict, plan-review-verdict, assess-verdict |
| `question`, `reply` | id, URL | the runtime, resuming a wait; `reply` also discovery, an answered held claim | the asking skill; every phase skill for a held claim |
| `member` | slot name | the runtime, from the request's `member` (discovery sets it there, not in `input`) | intake, clarify, every slot-bound skill |

## The steps digest

Both digests are stated here in full because core is optional; their algorithm is core's
definition, `git-verify-pr` > Digests, and must match it wherever both packs are installed, so a
digest discovery prints and one a core stage writes on its report's `head:` line are the same digest.

1. From the pull request body remove every block profile `digest_exclude` names. Its value lists
   blocks separated by `;`, each a start marker and an end marker in backticks joined by `..`;
   `none` removes nothing. Remove each `start` through the next `end`, both markers included, every
   occurrence, scanning left to right and resuming after each removed `end`; a `start` with no `end`
   after it removes nothing. A status block CI rewrites inside the body would otherwise change the
   digest after every CI run.
2. The verification section runs from the line that is exactly `## <profile verify_section>` to
   the line before the next line starting `## `, or the end. No such line: the steps digest is
   `none`, and the body digest covers the whole body.
3. Take the lines of that section after its heading, then each standing check profile `qa_checks`
   matches to the pull request's files, as that file writes it - from its glob line to the line
   before its *Why* line - in the file's order; join with `\n`; trim.
4. The digest is the first 12 hexadecimal characters of that text's SHA-256 (UTF-8).

`operator_config` `digestExclude` is deprecated: the blocks are profile `digest_exclude`'s. While a
configuration still sets `digestExclude`, it names the same blocks in the same order, and discovery
refuses to print a digest when the two differ, naming both (`digestExclusions`, Contract test).

## The body digest

The steps digest's step 1, then the body without its verification section (step 2), heading
included - the whole body when there is none - joined with `\n` and trimmed, digested as its
step 4. A checked box in that section or a CI-written block therefore does not re-run the review.
`--body <path>` digests that file instead of the live body (`operator-review`). A passing
review's body digest is the one its `<!-- operator:reviewed <digest> -->` note names. A passing
review at the head without that note is fresh by head alone, its body being unknown: that is review
freshness for a project whose discovery does not answer `--body-digest` yet. A body digest counts only
when the call exits 0 and its stdout is exactly one 12-hexadecimal-character digest; anything else
means not available.

## Owner input

- **Stage report:** a comment or review whose trimmed body starts `## <Stage> - <VERDICT>` with
  `head: <sha>` on the next non-empty line (`pr-state.md`). The latest is the cutoff.
- **Owner input:** a comment or review after the cutoff (all, without a report) whose author
  association is in `allowedAuthors`, that is not a stage report and contains none of
  `pipelineMarkers`. A review counts only when commented or requesting changes; an empty commented
  review counts by its inline comments; a change request without a body counts as it stands.

## Contract test

`scripts/discovery-contract.mjs` holds what a discovery's own tests check against this page.
`assertStaleClaims(staleClaim)` runs the project's stale-claim decision on every case of
`STALE_CLAIM_CASES` and throws naming the first it answers wrongly; `assertHeldClaims(heldClaim)` does
the same for the held-claim decision and `HELD_CLAIM_CASES`; `digestExclusions(<profile
digest_exclude value>, <operator_config>)` returns the blocks a digest removes and throws when
`digestExclude` names others; `assertPlanReviewRoutes(route)` runs the routing of rows 10 and 10a on
`PLAN_REVIEW_CASES`; `issueGateRequests(issues, prs, config)` returns the issue gate's requests; `endedSubjects(kept, open)` returns the `endSubjects` of Ended work. `scripts/queue-items.test.mjs` exercises repository items, paused admission and archive retries against a sample project policy.
