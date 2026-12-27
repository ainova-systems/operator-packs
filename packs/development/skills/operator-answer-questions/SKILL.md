---
name: operator-answer-questions
description: "Go through what the pipeline waits on the person for - its open questions and stopped runs - one at a time, post each answer where the run reads it, then list the pull requests waiting for the person's accept. Run by hand, one pass per run; with a PR number, only that pull request."
argument-hint: "[PR number to take only that pull request]"
---

# Answer the pipeline's questions

The pipeline never waits on the person in a terminal: a run asks on its pull request
(`operator-contract` > Asking the owner) - or, with no pull request to ask on, only through the
runtime (*Without a pull request*: `operator-release`'s question on subject `release`) - a stopped run leaves an `## Outcome - MANUAL` or
`## Outcome - FAILED` report, and discovery resumes the run once the person answers there. This
skill is how the person answers several of them in one sitting, without opening each pull request.
It runs only when the person starts it, and makes one pass over what waits, including what arrives
while the person answers; whatever arrives after the run ends waits for the next one.

## Steps

1. **Scan.** `node <this skill's folder>/scripts/questions.mjs scan --config <profile operator_config>`,
   with `--pr <n>` when a number was given. It prints `waiting` (oldest first), `answered` (an
   answer already stands; the pipeline picks it up by itself), `ready` and `held`. A failed scan is
   reported with its error, and the run ends there.

   A question asked without a pull request is not on the forge, so the scan cannot see it: where
   `operator` is installed, `operator waits --json` lists it. Add each open wait whose subject is not
   `pr-<n>` to `waiting`; its text is not in the wait but in the result of the run that asked,
   `outcome.message` in `operator job <the wait's jobId>`. Its answer goes back with
   `operator trigger <workflow> answer --subject <subject> --key <key> --input '{"answer": "<text>"}'`
   instead of a comment.

2. **Ask, one item at a time, oldest first.** For each `waiting` item:

   a. Explain it first, in an ordinary message in the person's language, written for someone who has
      never heard of the task. These parts, in this order, each one to three short sentences:
      - **The task**: what the thing is, what is wrong with it today with an example, what the change is for.
      - **Links**, as full URLs: always the item (`url`) and the question itself (`askUrl`) where it
        has them, then those profile `question_links` names. `auto` (default) adds the running
        environment that shows the change, unless profile `qa_status` is `none`, and the records the
        item names as its source (an issue, a task, a card, a user's feedback). Any other value
        replaces what `auto` adds. A named link this item lacks is said to be missing, with the reason.
      - **What is asked**: the decision in plain words, with each option on one line with its cost.
        When `text` alone does not make it clear, read the item and the files it names.
      - **What the run recommends**, and why, in one sentence.
      - **What you think**: agree or disagree with that recommendation, with your own reason or the
        risk it leaves out. Check it against the item; never only repeat it.
        Where the item holds no recommendation, say so and give your own.

      Leave out everything the decision does not need: file names, commits, checks, the item's history;
      its milestone and draft state appear only when the decision depends on them. An item with `text: null` is named
      with a request to read its latest comments. `kind: held` is a run stopped at a question in its
      own terminal, quoted in the comment; `manual` and `failed` are stopped runs whose report names
      what they need: their question is what the person has to do.

   b. Then ask with the host's question tool, as a separate step after that message. It holds one
      short sentence and the options, the run's recommended one first and marked so (yours, where the
      run gives none), each with its cost in a few words,
      then **Skip** while the options stay within the tool's limit. No explanation and no link goes
      into it: links there cannot be opened, and a long text hides the choice. The message never
      replaces it: a question written only as text leaves nothing to answer with.
      Free text covers anything else. For a report that names one action profile `forge_cli` can take
      on the pull request (`pr ready`, or `pr edit --add-label` / `--remove-label`), offer
      **Do it now** and **I will do it**.

   c. Act on the answer:
      - an option, or free text that settles the question: post it (step d);
      - free text that leaves it open or asks something: answer from the pull request and the
        repository, then ask again with
        refined options: a message of one or two sentences with what changed, then the question tool;
      - **Skip**: post nothing; the next run asks it again;
      - **Do it now**: take that one action through profile `forge_cli` as the person's own act, then
        post what was done (step d);
      - a request to stop: end the run with the report (step 4).

   d. Post the answer:
      - Scan again with `--pr <n>` first. When the item is no longer `waiting` with the same `id`, the
        pipeline moved or someone answered on the forge: say so and post nothing.
      - Write the comment to a scratch file and post it with profile `forge_cli comment <n> --body-file <file>`,
        in the language the repository's pull requests are written in: first line
        `Answer to <id>: <the decision>` (an outcome: `Answer to the <MANUAL|FAILED> outcome: <the decision>`),
        then the person's conditions or reasons as they gave them - nothing they did not say.
      - Nothing of profile `operator_config` `pipelineMarkers` (default `<!-- operator:`) anywhere in
        it - reword the person's text when it holds one: discovery reads only an unmarked comment as
        the person speaking, and resumes the run that asked. The resumed run removes the question label.
      - Give the comment's link in one line.

3. **Scan again before ending.** The pipeline acts on an answer within minutes, so a new question
   can arrive while the person is still answering. Ask each `waiting` item this run has not asked yet
   (step 2), each once; the run ends when a scan finds none.

4. **Report.** One line: answered, skipped. Then every `ready` pull request (linked title), one
   carrying `labels.skipped` excepted, since discovery merges it: each waits for the person to test it and accept it with the `accepted` label (`operator_config`
   `labels`), which this session adds through profile `forge_cli pr edit <n> --add-label` on their
   explicit word for that pull request. Then each `held` pull request with its reason. Nothing
   ready: one line says so.

## Scope / hand-off

- Asking: the phase skills, through `operator-contract` > Asking the owner; resuming the run that
  asked: discovery, once the answer stands.
- Merging an accepted pull request: `operator-merge`.

## Constraints

- Post only what the person decided in this session. Never answer on your recommendation alone.
- Never write an `ai:*` label, never merge, and write an owner label only on the person's explicit
  word for that pull request in this session; merging stays with `operator-merge`.
- No question tool opens without a message before it: the full explanation for an item's first question, or when the
  person asks to see it again, and what changed for a question asked again.
- One question on screen at a time, and nothing posted while the person is still deciding.
- A failed forge call is reported with its error; never start a login.

## Verify

- Each answered item left exactly one unmarked comment on its pull request, and a scan shows it under
  `answered`.
- The last scan found nothing waiting that this run did not ask.
