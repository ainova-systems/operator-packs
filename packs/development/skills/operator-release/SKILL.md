---
name: operator-release
description: "Publish the release already prepared on the default branch on the project's schedule, under the owner's standing authorization: nothing pending ends quietly, an open manual step asks the owner first. Runs as the runtime's scheduled release operation, or by hand."
argument-hint: "[nothing when run by hand; the runtime passes $OPERATOR_INPUT]"
---

# Operator release

The scheduled release: a timer in `operator.yaml` starts it, and it publishes what merged since the
last release when the project prepared it and nothing a person must do stands open. Load the
`operator-contract` skill first.

| Contract | |
|---|---|
| Trigger | the project's `cron` trigger on subject `release`, or the owner's answer to its question |
| Work | find the pending release; review its window; profile `release_skill` (default: `git-create-release`'s tag-and-publish steps) under the standing authorization |
| Evidence | the release URL and the tagged commit |
| Next | released → `done`; nothing pending, not authorized or not green → `noop`; an open step → `needs-input`; a broken release → `failed` |

## The standing authorization

Release timing is the owner's decision (`git-workflow` > Ready, delivered, released). Profile
`scheduled_release: on` is that decision taken once for every scheduled run: the owner sets it, and a
project records why where it keeps decisions. Any other value ends the run `noop` before it reads
anything. The authorization covers publishing a release whose version and changelog the default
branch already carries; it never covers choosing a version, writing a changelog, landing a release
change-set or accepting a manual step.

## Steps

1. **Authorized?** Profile `scheduled_release` must read `on`; otherwise `noop` naming the key.
2. **Read the default branch fresh.** In the run's slot, fetch and check out `origin/<default branch>`
   detached, clean. That commit is the candidate; nothing else is.
3. **Find the pending release.** The version and its tag are those the project's release policy
   reads at the candidate (`git-create-release` > Policy: where the version lives and the tag format). Pending means: that tag does not exist (locally after a tag fetch,
   and on the forge), the window `<last tag>..<candidate>` holds commits, and the changelog carries
   that version's section. A tag that exists, an empty window → `noop`, nothing to release. Commits
   with no prepared version or section → `noop` naming what is missing: preparing a release is a
   change-set's work, never this run's.
4. **Green?** CI green on the candidate (`git-finalize-pr` > CI green). Pending or failed → `noop`
   with the state; the next scheduled run looks again.
5. **Review the window** as profile `release_skill`'s pending-release review does (`git-create-release`
   step 2): every merged pull request's `release_review` section, the paths profile
   `manual_apply_globs` matches, profile `drift_check`. A step is closed when the pull request carries a
   note marked `<!-- operator:release-step-done -->`, posted after its merge by an `owner` or `member`
   author or by the run that applied it, naming the step. Every step closed, or none → step 7.
6. **Ask about an open step.** Ask the owner once, on subject `release`, as `operator-contract` >
   Asking the owner > Without a pull request says: no pull request carries a release. The question carries what that section lists: the version and what is left open before it,
   each open step with its pull request and target system, the two options with their cost - accept
   the listed steps as post-release steps and release, or wait - and the one it recommends and why. End
   `needs-input` with `"wait": { "on": "answer", "subject": "release", "key": "<run.id>:1",
   "resume": "release", "input": { "version": "<version>", "commit": "<candidate>" } }` and the
   question as `message`. The resumed run reads `input.answer`, runs steps 2-5 again, and releases only
   when the candidate, the version and the open steps are those it asked about and the answer accepts
   them; record the accepted steps in the release's summary. Anything changed → ask again.
7. **Release.** Steps 2-6 are this run's pre-flight, pending-release review and owner gate, and the
   change-set is already on the default branch, so only the publication is left: profile
   `release_skill` for the version at the candidate (`operator-contract` > Delegated steps). Unset, that
   is `git-create-release` steps 7-9 alone - its `scripts/release.mjs` with `--commit <candidate>
   --branch <default branch>` and the project's release artifact and notes, `--dry-run` first, then
   the release pipeline watched to its end - never its steps 1-6, which would derive a version or land
   a change-set. Result `done` with the release URL and the commit as evidence.
8. **A failure after the tag** is `failed` with the pipeline's failure, never retried by retagging: the
   fix ships as a new version (`git-create-release` > Constraints).

## Run by hand

`/operator-release` takes the same steps in the session's checkout, writes no result file, and asks
an open step's question in the session. By hand the owner may also release with `git-create-release`
at any time; the next scheduled run then finds that tag and ends `noop`.

## Verify

- A `done` run's version has its release published at the candidate commit, and its pipeline
  finished; a `noop` names why nothing was released; a question names each open step.

## Scope / hand-off

- Choosing a version and writing its changelog: the pull requests that land on the default branch.
- Tagging, publishing and the release pipeline: profile `release_skill`.

## Constraints

- Releases only the candidate it read in step 2, never a later commit, and only on `scheduled_release: on`.
- Never chooses a version, writes a changelog, lands a commit, opens a pull request, moves a tag or
  accepts a manual step for the owner.
