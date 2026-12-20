#!/usr/bin/env node
// What the open pull requests wait on the person for: the pipeline's unanswered questions
// (operator-contract > Asking the owner, and the held-claim question), the MANUAL and FAILED outcomes
// still standing, and the pull requests waiting for the person's accept. Read-only.
//
//   node questions.mjs scan [--pr <n>] [--config <operator_config>]
//
// The configuration is `--config`, else $OPERATOR_CONFIG (profile `operator_config`). It prints JSON:
// `waiting` (oldest first: pr, title, url, draft, milestone, kind question|held|manual|failed, id,
// askedAt, askUrl, text), `answered` (an owner comment already follows; the pipeline picks it up by
// itself), `ready` (in the humanReview or mergeQueue milestone, not a draft, not accepted) and `held`
// (the same, while an agent holds it). Exit 2 on a usage error.

import { pathToFileURL } from 'node:url';
import { UsageError, operatorConfig, readInlineReviews, readPullRequests } from '../../operator-contract/scripts/forge-github.mjs';

const QUESTION_DEFAULT = 'operator:question';
const HELD = 'operator:held';
const PIPELINE_DEFAULT = ['<!-- operator:'];
/**
 * A stage report or an outcome: `## <Stage> - <VERDICT>` (a verdict may carry a reason, `BLOCKED (...)`),
 * then, after any blank lines, `head: <sha>` (references/pr-state.md > Stage reports).
 */
const STAGE_REPORT = /^## [^\n]+ - [A-Z][A-Z-]*\b[^\n]*\r?\n(?:[ \t]*\r?\n)*head: [0-9a-f]{7,40}/;
const NOTE = '<!-- operator:note -->';
const OUTCOME = /^## Outcome - (MANUAL|FAILED)\b/;
const OUTCOME_LABELS = { 'ai:manual': 'manual', 'ai:failed': 'failed' };
const INPUT_REVIEW_STATES = new Set(['COMMENTED', 'CHANGES_REQUESTED']);

const at = (item) => Date.parse(item?.createdAt ?? item?.submittedAt ?? '') || 0;
const labelsOf = (pr) => new Set((pr.labels ?? []).map((label) => label.name));
const conversation = (pr) => [...(pr.comments ?? []), ...(pr.reviews ?? [])].sort((a, b) => at(a) - at(b));
const plain = (text) => (text ?? '').replace(/<!--[\s\S]*?-->/g, '').trim();
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Text the pipeline did not write: not empty, not a stage report, and carrying no pipeline marker. */
function ownerText(text, config) {
  const body = (text ?? '').trim();
  return body !== '' && !STAGE_REPORT.test(body) && !(config.pipelineMarkers ?? PIPELINE_DEFAULT).some((marker) => body.includes(marker));
}

/** A comment or review in which someone allowed to speak for the project says something (operator-contract > Marking). */
export function isOwnerInput(item, config) {
  if (!config.allowedAuthors.includes(item.authorAssociation)) return false;
  if ('state' in item && !INPUT_REVIEW_STATES.has(item.state)) return false;
  const body = (item.body ?? '').trim();
  if (body === '' && item.state === 'CHANGES_REQUESTED') return true;
  if (body === '' && item.state === 'COMMENTED') return item.inline ? item.inline.some((text) => ownerText(text, config)) : true;
  return ownerText(body, config);
}

function describe(pr) {
  return { pr: pr.number, title: pr.title ?? '', url: pr.url, draft: Boolean(pr.isDraft), milestone: pr.milestone?.title ?? null };
}

/**
 * The newest pipeline question on the pull request: an owner question or a held-claim question, posted
 * as a note by an account allowed to speak for the project - anyone else's marker is no question. A
 * held question is named by its comment, since the same claim can ask again under the same marker.
 */
function latestQuestion(talk, config) {
  const marker = new RegExp(`<!-- (${escape(config.questionMarker ?? QUESTION_DEFAULT)}|${escape(HELD)}) ([^ ]+) -->`);
  let found = null;
  for (const [index, item] of talk.entries()) {
    const body = item.body ?? '';
    const match = marker.exec(body);
    if (!match || !config.allowedAuthors.includes(item.authorAssociation) || !body.includes(NOTE)) continue;
    const held = match[1] === HELD;
    found = { index, item, kind: held ? 'held' : 'question', id: held ? item.id ?? item.url ?? match[2] : match[2] };
  }
  return found;
}

/** Where the newest stage report stands: owner input before it has been read by the stage that wrote it. */
const lastReport = (talk) => talk.findLastIndex((item) => STAGE_REPORT.test((item.body ?? '').trim()));

/** What one pull request waits on the person for, each item marked answered once owner input follows it. */
export function personItems(pr, config) {
  const labels = labelsOf(pr);
  const talk = conversation(pr);
  // An answer counts only after both the item and the newest stage report, as discovery reads new input.
  const answered = (index) => talk.slice(Math.max(index, lastReport(talk)) + 1).some((later) => isOwnerInput(later, config));
  const items = [];
  if (labels.has(config.labels.question)) {
    const asked = latestQuestion(talk, config);
    items.push({
      ...describe(pr), kind: asked?.kind ?? 'question', id: asked?.id ?? null, askedAt: asked?.item.createdAt ?? asked?.item.submittedAt ?? null,
      askUrl: asked?.item.url ?? null, text: asked ? plain(asked.item.body) : null, answered: asked ? answered(asked.index) : false,
    });
  }
  const outcomeLabel = Object.keys(OUTCOME_LABELS).find((label) => labels.has(label));
  if (outcomeLabel) {
    const index = talk.findLastIndex((item) => OUTCOME.test((item.body ?? '').trim()));
    const report = index >= 0 ? talk[index] : null;
    items.push({
      ...describe(pr), kind: report ? OUTCOME.exec(report.body.trim())[1].toLowerCase() : OUTCOME_LABELS[outcomeLabel], id: report?.id ?? null,
      askedAt: report?.createdAt ?? null, askUrl: report?.url ?? null, text: report ? plain(report.body) : null, answered: answered(index),
    });
  }
  return items;
}

/** Everything open that waits on the person, for the pull requests given (all open ones, or one). */
export function scan(prs, config) {
  const paused = [config.labels.onhold, config.labels.rejected, config.labels.cancelled];
  const report = { waiting: [], answered: [], ready: [], held: [] };
  for (const pr of prs) {
    const labels = labelsOf(pr);
    if (paused.some((label) => labels.has(label))) continue;
    for (const { answered, ...item } of personItems(pr, config)) {
      if (answered) report.answered.push({ pr: item.pr, url: item.url, kind: item.kind, id: item.id });
      else report.waiting.push(item);
    }
    const offered = [config.milestones.humanReview, config.milestones.mergeQueue].includes(pr.milestone?.title);
    if (!offered || pr.isDraft || labels.has(config.labels.accepted) || (config.labels.skipped && labels.has(config.labels.skipped))) continue;
    if (labels.has(config.labels.processing)) report.held.push({ ...describe(pr), reason: 'an agent holds it' });
    else report.ready.push(describe(pr));
  }
  report.waiting.sort((a, b) => (Date.parse(a.askedAt ?? '') || 0) - (Date.parse(b.askedAt ?? '') || 0));
  return report;
}

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (command !== 'scan') throw new UsageError('usage: questions.mjs scan [--pr <n>] [--config <operator_config>]');
  const options = {};
  for (let i = 0; i < rest.length; i += 1) {
    const flag = rest[i];
    const value = rest[i + 1];
    if (flag !== '--pr' && flag !== '--config') throw new UsageError(`unknown option ${flag}`);
    if (value === undefined || value.startsWith('--')) throw new UsageError(`${flag} needs a value`);
    if (flag === '--pr' && !/^[1-9][0-9]*$/.test(value)) throw new UsageError('--pr needs a pull request number');
    options[flag.slice(2)] = flag === '--pr' ? Number(value) : value;
    i += 1;
  }
  return options;
}

export function main(argv = process.argv.slice(2), { read = readPullRequests, inline = readInlineReviews, out = process.stdout } = {}) {
  const options = parseArgs(argv);
  const config = operatorConfig(options.config);
  const prs = read().filter((pr) => options.pr === undefined || pr.number === options.pr);
  out.write(`${JSON.stringify(scan(inline(prs), config), null, 2)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(error instanceof UsageError ? 2 : 1);
  }
}
