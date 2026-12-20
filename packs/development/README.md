# Development pack

Phase skills for the operator runtime (`@ainova-systems/operator`). The runtime is generic: it runs
the operations a project's `operator.yaml` declares, on timers and triggers, and holds pools, jobs
and waits. This pack is what those operations run. Each phase skill owns *when* a pull request
moves and *who* holds it, and hands the work of each step to the skill a profile key names
(`operator-contract` > Delegated steps): capturing criteria, committing, opening the pull request,
review, verification, review threads, the outcome, merging and returning a slot to the integration
branch, plus profile `flow_implement` for the implementation itself.

## Core: recommended, optional via profile keys

For a clean start install the core pack beside this one: every delegated-step key defaults to a
core skill, and core's `git-workflow` rule states the same label, factor and report vocabulary.
A project that already has its own equivalents points the keys at them instead. What a replacement
must honour is the contract this pack owns - the state labels and their single writer, the
success factors and their freshness at head (the verification steps and review body digests included), the stage
report envelope and the claim (`operator-contract` > `references/pr-state.md`, which wins for operator
runs when both packs are installed) - and the duty each key's row in the Delegated steps table names.

Without the runtime the same flow runs by hand, with neither `operator` nor herdr (an optional
terminal multiplexer the runtime can place its runs in): profile
`operator_discover --standalone` names the next skill for each PR, and each skill runs from a
session (`operator-contract` > Run by hand). `dev-deliver-next` (core, when installed) delivers a
queue item in one session instead of phase by phase.

## Skills

| Skill | Milestone role (default title) | Leaves when |
|---|---|---|
| `operator-contract` | - | the run contract every phase skill loads first |
| `operator-intake` | the work queue, a queue issue, or a handed-off pull request → `queue` (In Queue) | a queue item has its pull request, or the handed-off one sits in a slot |
| `operator-finalize-manual` | a task the owner started in a manual slot → `queue` (In Queue), run by hand | its pull request sits in the queue milestone, bound to that slot |
| `operator-plan` | `queue` (In Queue) | the plan and its verification steps are committed, in the record profile `flow_plan` chooses |
| `operator-plan-review` | `planReview` | with profile `plan_review_skill` set, the runtime's plan review is posted: `APPROVE` goes on to Development, `REVISE` back to In Queue, `OWNER` or a spent budget to the owner (runtime only) |
| `operator-implement` | `development` (Development) | a pushed head goes to review; the plan is complete, the head is reviewed and CI is green |
| `operator-review` | `codeReview` (Code Review) | the runtime's review is posted: findings return it to Development, a clean review of a finished head sends it to Verification (runtime only) |
| `operator-product-review` | `codeReview` (Code Review), or a later milestone discovery found unapproved | with profile `product_review_skill` set, the runtime's product review is posted: `APPROVE` writes `ai:approved` and the head goes on to Verification; `RETURN` sends it back to Development, In Queue or the owner. With `operator_config` `productReview.aspects` set, the report shows each aspect's verdict as a table, and `ai:approved` needs every configured aspect passed (runtime only) |
| `operator-verify` | `verification` (Verification), or a later milestone discovery found without a fresh UX review | profile `verify_skill` passed, profile `ux_review_skill` approved when it is set, and profile `outcome_skill` wrote `ai:completed` |
| - (the owner) | `humanReview` (Human Review) | feedback returns it to Verification; `owner:accepted` sends it to merge, as does `owner:skipped`, which discovery writes when the project's skip rule waives the owner's review |
| `operator-merge` | `mergeQueue` (Merge Queue) | merged |

`operator-judge-plan` and `operator-judge-issue` are the pack's read-only judges for the plan review
and the issue gate's assessment; a project may name its own.

`operator-release` is the scheduled release, outside the milestones: a timer starts it, and with
profile `scheduled_release: on` it publishes the release the default branch already prepared once CI
is green and no manual step of the merged pull requests stands open; an open step is asked first.

`operator-answer-questions` is the person's side: run by hand, it goes through every open question
and stopped run the pipeline waits on, one at a time, posts each answer on its pull request where
discovery reads it, and lists the pull requests waiting for the accept.

## Profile keys

Every profile key the skills read, its default and its meaning is defined once in
[`templates/operator-project-profile.md`](templates/operator-project-profile.md): the operator's own
keys, the delegated-step skills, and the keys it shares with the core pack's profile schema (same
default and meaning, stated there so the pack runs without core). A project adds the keys it sets to
its project profile; a key left out takes its default.

## The flow

```mermaid
sequenceDiagram
    autonumber
    actor Owner
    participant GH as GitHub
    participant RT as Runtime
    participant D as Discovery
    participant C as Agent slot
    participant J as Judge engine

    RT->>D: operator_discover, on a timer
    D->>GH: open PRs, milestones, labels, comments, workflow runs
    D-->>RT: next requests, keyed by head, CI, QA, owner input and owner-label change

    opt issueGate set, each queue issue's text
        RT->>RT: screen (deterministic checks, decision models)
        RT->>J: assess, read-only
        Owner->>GH: owner:admitted, unless a role author's issue passed clean and fit
    end
    RT->>C: operator-intake (queue)
    C->>GH: next queue item, its PR from the integration branch, In Queue
    RT->>C: operator-plan
    opt a planning question
        C->>GH: one marked question
        Owner->>GH: reply on the PR
        D->>RT: answer (resumes plan)
    end
    C->>GH: plan (in the record flow_plan chooses), verification steps
    opt plan_review_skill set
        RT->>J: plan_review_skill, read-only
        RT->>C: operator-plan-review (REVISE back to plan, OWNER to the owner)
    end
    C->>GH: Development

    loop each round, until the plan is complete, reviewed and green
        RT->>C: operator-implement (flow_implement, commit_skill)
        C->>GH: Code Review
        RT->>J: review_skill, read-only
        RT->>C: operator-review (report, ai:reviewed)
        C->>GH: Development, or Verification after a clean final review
    end
    opt product_review_skill set, each finished head
        RT->>J: product review of the change, read-only
        RT->>C: operator-product-review (report, ai:approved; RETURN goes back to implement, plan or the owner)
    end

    RT->>C: operator-verify
    C->>J: verify_skill on QA (judge_runner)
    opt ux_review_skill set
        C->>J: UX review of the changed screens on QA (judge_runner)
    end
    C->>GH: reports, ai:verified, ai:ux-approved, ai:completed, Human Review

    Owner->>GH: QA
    alt a comment or a QA ticket
        D-->>RT: verify (feedback)
    else owner:accepted, or owner:skipped from the skip rule
        RT->>C: operator-merge (gates, merge_skill, sync_base_skill)
    end
```

## Repository queues and admission

For file and folder queues, project discovery can import the [queue helpers](skills/operator-contract/scripts/queue-items.mjs).
The [discovery contract](skills/operator-contract/references/discovery-contract.md#repository-items)
describes the durable key, the requirements entry, the project's approval rules and how a delivery
leaves both queues before the project archives it. Set `queueAdmission` to `paused` in a project
that enforces the admission guard to stop selection while existing pull requests continue.
The [configuration](skills/operator-contract/references/operator-config.md) also lists
`requiredWorkflows` for checks that must run successfully at the current head.

## Issues as a queue source

With `operator_config` `issues` set (`{ "label": "<label>", "source": "<name>" }`, `label` optional), an open issue
carrying the label - or, without a label, every open issue - is a queue item of that source, in the place profile `flow_queue` gives it and within its
`quotas` limit. Only a trusted issue is taken: opened by an account in `allowedAuthors`, or labelled by
someone who can triage the repository and not edited since (`operator-contract` >
`references/forge-contract.md` > Trust). An issue template that applies the label for its author makes
nothing a task. Without a label only the author counts, so every open issue a trusted account opens is
taken: keep the source to a `quotas` limit, and close an issue that is not a task.

With `operator_config` `issueGate` set, trust is the issue gate's instead (`operator-contract` > Issue
gate): the text is screened (deterministic checks and decision models), assessed by an agent, and
admitted - straight in for an author holding one of `issueGate.roles` on a clean screen and a `fit`,
otherwise by `owner:admitted` (`labels.admitted`) applied after the newest verdict. Every verdict is
bound to the text it judged, so an edit is judged and admitted again. With `issueGate.labels` set, the
gate also keeps one stage label on each issue - recommended `operator:screened`, `operator:flagged`,
`operator:rejected` - so the issue list shows where each issue stands; the label is a view, and the
verdict comments stay what admission reads.

The issue holds the request and its outcome; the pull request holds the work and every question:

| When | On the issue |
|---|---|
| intake takes it | one comment naming the pull request, whose body carries `Closes #<n>` and the issue's text as taken |
| a question waits on the owner | one line pointing at the pull request, where the answer is given |
| the pull request merges | closed: by the platform on its default branch, otherwise by `operator-merge` |
| `owner:rejected` | one comment with the reason; the issue stays open and eligible, and the next plan answers the reason |
| `owner:cancelled` | closed as not planned, with the reason |

To stop an issue from being taken, remove the label (without one, close the issue) or cancel its pull request.

## Clarification

Queue items waiting on an owner decision are settled by the separate clarification pack
(`@ainova-systems/operator-clarification`), which builds on this pack's contract.

## What the owner does

- **Queues an issue** with the `operator_config` `issues.label` label, or by opening it when the queue names no label.
- **Admits an issue** past the issue gate with `owner:admitted`, applied after its newest verdict.
  `owner:accepted` stays the pull request's merge label and admits nothing.
- **Hands a pull request to the pipeline** with the `operator_config` `labels.handoff` label: the
  next free slot adopts it ahead of every queue item, plan revises its scope from what it already
  carries, and it follows the regular flow from there.
- **Starts a task by hand** in a manual slot (`operator_config` `manualSlots`) and runs
  `/operator-finalize-manual` there: the pull request stays in that slot, and the runtime runs every
  phase of it there until it merges or closes. One task per manual slot at a time.
- **Answers questions** in the PR conversation; discovery resumes the asking skill.
- **Answers a held claim.** A session in a slot that took a pull request and stopped at a question
  asked only in its terminal leaves `ai:processing` with no run behind it. After `heldClaimMinutes`
  (default 60) of nothing working in the slot, `held-claim` quotes the end of that session's last
  message on the pull request - so it is published there - and adds `owner:question`. Answer in that
  terminal, and the session goes on; answer on the pull request, and the pipeline takes the claim over
  in the slot with the answer, keeping what was left there (`operator-contract` >
  `references/discovery-contract.md` > Held claims). A slot herdr cannot see is only asked about, never
  taken over, and a person editing by hand with no agent session there reads as quiet.
- **Answers a spent round budget**: a pull request whose rounds ran out carries `ai:manual` and an
  `## Outcome - MANUAL` report; a comment after it sends it back to implementation with a new budget
  (profile `max_pr_rounds`).
- **Tests on QA** in Human Review; a comment or a QA ticket sends the PR back.
- **Steers with labels**: `owner:accepted`, `owner:skipped` (written by the project's skip rule), `owner:onhold`, `owner:revalidate`, `owner:rejected`,
  `owner:cancelled` (`operator-contract` > Owner labels); `owner:question` marks a pull request
  that waits on an owner's answer (`operator-contract` > Asking the owner).
