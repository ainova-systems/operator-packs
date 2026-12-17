# Operator configuration

Profile `operator_config` names one JSON file. The phase skills, the forge script
(`scripts/forge-github.mjs`, through `OPERATOR_CONFIG`) and the project's discovery read it.
A complete example: `operator-config.example.json`.

## Required

The forge script refuses a file without these, naming the missing key (exit 2).

| Key | Shape | Meaning |
|---|---|---|
| `milestones` | `{ queue, development, codeReview, verification, humanReview, mergeQueue }`, each a milestone title | The milestone for each phase role; `clarification` too when `clarifySlots` is set |
| `labels` | `{ processing, accepted, onhold, revalidate, rejected, cancelled, question }`, each a label name | The label for each role; the defaults below are the names the skills show |
| `allowedAuthors` | array of author associations (on GitHub `OWNER`, `MEMBER`, `COLLABORATOR`) | Who may speak for the project: their unmarked comments are owner input; `OWNER` reads as the owner, the rest as members |
| `slots` | non-empty array of slot names | The agent slots delivery runs in; a pull request's slot is the one its slot comment names, else its branch (`operator-contract` > The slot stays with its pull request) |

Default label names: `processing` `ai:processing`, `accepted` `owner:accepted`, `onhold`
`owner:onhold`, `revalidate` `owner:revalidate`, `rejected` `owner:rejected`, `cancelled`
`owner:cancelled`, `question` `owner:question`.

## Optional

| Key | Default | Meaning |
|---|---|---|
| `labels.handoff` | unset (no hand-off) | The label that hands an open pull request to the pipeline: intake adopts it into a free slot ahead of every queue item and removes the label (`discovery-contract.md` > Queues) |
| `labels.approved` | `ai:approved` | The success factor the product review earns, with profile `product_review_skill` set (`operator-contract` > Product review); discovery reads its name here |
| `labels.uxApproved` | `ai:ux-approved` | The success factor the UX review earns, with profile `ux_review_skill` set (`operator-contract` > UX review); discovery reads its name here |
| `manualSlots` | `[]` (no manual slots) | Slots the owner starts work in by hand and hands to the runtime with `operator-finalize-manual`; intake never fills one, and a pull request bound to one runs every phase there like in a slot of `slots`. The pool the delivery operations run in lists them too |
| `clarifySlots` | `[]` (no clarification) | Slots that only clarify queue items waiting on an owner decision; requires `milestones.clarification` |
| `clarifyCandidates` | `5` | How many ranked clarification candidates discovery offers |
| `readyLimit` | unset (no QA admission: pull requests open ready) | How many ready pull requests may hold a QA environment at once; intake then opens drafts and `operator-verify` promotes the oldest |
| `queueAdmission` | `open` | `paused` stops both queue selections, leaving operations on existing pull requests running. Discovery and the phase skills enforce it independently of quotas (`discovery-contract.md` > Queue admission) |
| `quotas` | `{}` | Open pipeline pull requests allowed per queue source, `{ "<source>": <n> }`; the issue source counts the pull requests that close a queue issue |
| `issues` | unset (no issue queue) | `{ "label": "<label>", "source": "<name>" }`: open issues carrying the label are queue items of that source, in the place profile `flow_queue` gives the source (last when it names none). Only a trusted issue is taken (`forge-contract.md` > Trust); `source` is required once the key is set. Without `label`, every open issue is a queue item, and only one an `allowedAuthors` account opened is trusted; a `quotas` entry for the source keeps issues from taking every slot |
| `ciWorkflows` | every workflow run on the head | The workflow names whose runs decide CI for a head |
| `requiredWorkflows` | `[]` | Workflow names that must each run successfully on the current head, even outside `ciWorkflows`. See `forge-contract.md` > Workflow evidence |
| `ciStallMinutes` | `90` | Minutes a deciding run may stay queued with no job before discovery restarts it (`discovery-contract.md` > Stalled CI); `0` turns the restart off |
| `heldClaimMinutes` | `60` | Minutes, a positive number, a `processing` label no runtime run holds may stand, with nothing working in its slot, before the owner is asked on the pull request (`discovery-contract.md` > Held claims); `held-claim` fails on any other value |
| `questionMarker` | `operator:question` | The marker an owner question carries (`operator-contract` > Asking the owner) |
| `pipelineMarkers` | `["<!-- operator:"]` | Substrings that mark a comment as the pipeline's own, never owner input; add the markers your CI comments carry, and keep `<!-- operator:` |
| `sendBack` | `[]` | `[{ "label": "<label>", "operation": "<project-operation>" }]`: a label an automated check sets sends the pull request to that operation, one at a time per label, oldest first (`discovery-contract.md`); the merge waits while it stands. See below |
| `digestExclude` | unset | Deprecated: the blocks removed from the pull request body before a digest is computed are profile `digest_exclude`'s (`discovery-contract.md` > The steps digest). While set, `[{ "start": "<marker>", "end": "<marker>" }]` names exactly those blocks in the same order, and discovery refuses a digest when the two differ; remove it once the project's discovery reads the profile |
| `workflow` | `development` | The runtime workflow name in `operator.yaml` that discovery triggers |

The verification heading is profile `verify_section`, not a key here.

## A send-back operation

`sendBack` names an operation the project defines in `operator.yaml`, with a skill of its own. It
follows `operator-contract` like a phase skill:

| Step | Must |
|---|---|
| Take | re-check that the pull request still carries `input.label` at `input.head`; claim it (`forge_cli claim take`, or the takeover for `input.staleClaim`) |
| Work | do the work the label stands for in the pull request's slot, and push |
| Hand back | in one edit: move to `development` and remove `processing` and every factor the push made stale; the label stays for the check that set it to clear on the new head |
| End | the contract result: `done` with the pushed SHA as evidence; `failed` when the work cannot be done, leaving no claim behind |
