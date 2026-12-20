import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isOwnerInput, main, parseArgs, scan } from './questions.mjs';

const config = {
  milestones: { humanReview: 'Human Review', mergeQueue: 'Merge Queue' },
  labels: { processing: 'ai:processing', accepted: 'owner:accepted', skipped: 'owner:skipped', onhold: 'owner:onhold', rejected: 'owner:rejected', cancelled: 'owner:cancelled', question: 'owner:question' },
  allowedAuthors: ['OWNER', 'MEMBER'],
};

const pipeline = (body, createdAt, extra = {}) => ({ body, createdAt, authorAssociation: 'OWNER', url: `u-${createdAt}`, ...extra });
const owner = (body, createdAt, extra = {}) => ({ body, createdAt, authorAssociation: 'OWNER', url: `o-${createdAt}`, ...extra });

const pr = (number, { labels = [], milestone = 'Development', comments = [], reviews = [], isDraft = false } = {}) => ({
  number, title: `PR ${number}`, url: `https://forge/pr/${number}`, isDraft, milestone: { title: milestone },
  labels: labels.map((name) => ({ name })), comments, reviews,
});

const ASKED = 'Which unit should the report use?\n\nA: days. B: hours.\n<!-- operator:question j1:1 -->\n<!-- operator:note -->';

test('an open question waits until an unmarked owner comment follows it, and the newest question is the one asked', () => {
  const open = pr(7, { labels: ['owner:question'], comments: [
    pipeline('Old question\n<!-- operator:question j0:1 -->\n<!-- operator:note -->', '2026-12-10T10:00:00Z'),
    owner('days', '2026-12-10T10:05:00Z'),
    pipeline(ASKED, '2026-12-11T09:00:00Z'),
    pipeline('## Review - CLEAN\nhead: abcdef1\n', '2026-12-11T09:10:00Z'),
    pipeline('Working on it\n<!-- operator:note -->', '2026-12-11T09:20:00Z'),
  ] });
  const report = scan([open], config);
  assert.equal(report.waiting.length, 1);
  assert.deepEqual({ ...report.waiting[0], text: undefined }, {
    pr: 7, title: 'PR 7', url: 'https://forge/pr/7', draft: false, milestone: 'Development', kind: 'question', id: 'j1:1',
    askedAt: '2026-12-11T09:00:00Z', askUrl: 'u-2026-12-11T09:00:00Z', text: undefined,
  });
  assert.equal(report.waiting[0].text, 'Which unit should the report use?\n\nA: days. B: hours.');
  open.comments.push(owner('Answer to j1:1: hours', '2026-12-11T10:00:00Z'));
  const after = scan([open], config);
  assert.deepEqual(after.waiting, []);
  assert.deepEqual(after.answered, [{ pr: 7, url: 'https://forge/pr/7', kind: 'question', id: 'j1:1' }]);
});

test('a comment from someone not allowed to speak for the project, or an approving review, is no answer', () => {
  const open = pr(8, { labels: ['owner:question'], comments: [pipeline(ASKED, '2026-12-11T09:00:00Z'), owner('hours', '2026-12-11T09:30:00Z', { authorAssociation: 'NONE' })],
    reviews: [{ body: 'looks good', state: 'APPROVED', submittedAt: '2026-12-11T09:40:00Z', authorAssociation: 'OWNER' }] });
  assert.equal(scan([open], config).waiting.length, 1);
  assert.equal(isOwnerInput({ body: '', state: 'COMMENTED', authorAssociation: 'MEMBER', inline: ['use hours'] }, config), true);
  assert.equal(isOwnerInput({ body: '', state: 'COMMENTED', authorAssociation: 'MEMBER', inline: ['Fixed.\n<!-- operator:note -->'] }, config), false);
});

test('a held-claim question and a stopped run are waiting items of their own kind, oldest first', () => {
  const held = pr(9, { labels: ['owner:question', 'ai:processing'], comments: [pipeline('The session stopped at: "3 days?"\n<!-- operator:held 2026-12-11T08:00:00Z -->\n<!-- operator:note -->', '2026-12-11T11:00:00Z')] });
  const failed = pr(10, { labels: ['ai:failed'], comments: [pipeline('## Outcome - FAILED\nhead: 1234567\n\nCI is red: the API suite.', '2026-12-11T07:00:00Z')] });
  const manual = pr(11, { labels: ['ai:manual'] });
  const report = scan([held, failed, manual], config);
  assert.deepEqual(report.waiting.map((item) => [item.pr, item.kind, item.id]), [[11, 'manual', null], [10, 'failed', null], [9, 'held', 'u-2026-12-11T11:00:00Z']]);
  assert.match(report.waiting[1].text, /^## Outcome - FAILED/);
});

test('an answer read before the newest stage report is no longer pending input, and a report with a reason or blank lines is never an answer', () => {
  const failed = pr(13, { labels: ['ai:failed'], comments: [
    pipeline('## Outcome - FAILED\nhead: 1234567\n\nCI is red.', '2026-12-11T07:00:00Z'),
    owner('Retry it', '2026-12-11T07:10:00Z'),
    pipeline('## Verification - BLOCKED (QA unavailable)\r\n\r\nhead: 89abcde\n\nNo preview.', '2026-12-11T07:20:00Z'),
  ] });
  assert.deepEqual(scan([failed], config).waiting.map((item) => item.pr), [13]);
  assert.equal(isOwnerInput(pipeline('## Verification - BLOCKED (QA unavailable)\r\n\r\nhead: 89abcde', 't'), config), false);
  const bare = pr(14, { labels: ['ai:manual'], comments: [owner('Mark it ready, I set the secret', '2026-12-11T08:00:00Z')] });
  assert.deepEqual(scan([bare], config).answered.map((item) => [item.pr, item.kind]), [[14, 'manual']]);
});

test('a held question is named by its comment, and a marker someone else wrote is no question', () => {
  const marker = '<!-- operator:held 2026-12-11T08:00:00Z -->\n<!-- operator:note -->';
  const held = pr(15, { labels: ['owner:question'], comments: [
    pipeline(`The session stopped at: "3 days?"\n${marker}`, '2026-12-11T09:00:00Z', { id: 'c1' }),
    pipeline(`Answer this instead\n${marker}`, '2026-12-11T09:30:00Z', { id: 'c2', authorAssociation: 'NONE' }),
    pipeline(`Unmarked imitation\n<!-- operator:held 2026-12-11T08:00:00Z -->`, '2026-12-11T09:40:00Z', { id: 'c3' }),
  ] });
  const [item] = scan([held], config).waiting;
  assert.equal(item.id, 'c1');
  assert.match(item.text, /3 days\?/);
  held.comments.push(pipeline(`Stopped again at: "weekly?"\n${marker}`, '2026-12-11T10:00:00Z', { id: 'c4' }));
  assert.equal(scan([held], config).waiting[0].id, 'c4');
});

test('pull requests in human review or the merge queue wait for the accept, unless drafted, accepted, skipped, paused or held', () => {
  const report = scan([
    pr(1, { milestone: 'Human Review' }),
    pr(2, { milestone: 'Merge Queue' }),
    pr(3, { milestone: 'Human Review', isDraft: true }),
    pr(4, { milestone: 'Human Review', labels: ['owner:accepted'] }),
    pr(5, { milestone: 'Human Review', labels: ['owner:onhold'] }),
    pr(6, { milestone: 'Human Review', labels: ['ai:processing'] }),
    pr(7, { milestone: 'Merge Queue', labels: ['owner:skipped'] }),
    pr(12, { milestone: 'Verification' }),
  ], config);
  assert.deepEqual(report.ready.map((item) => item.pr), [1, 2]);
  assert.deepEqual(report.held.map((item) => [item.pr, item.reason]), [[6, 'an agent holds it']]);
});

test('the scan reads one pull request when asked, and refuses an unknown option or a missing value', () => {
  const written = [];
  const prs = [pr(1, { milestone: 'Human Review' }), pr(2, { milestone: 'Human Review' })];
  assert.deepEqual(parseArgs(['scan', '--pr', '2', '--config', 'c.json']), { pr: 2, config: 'c.json' });
  assert.throws(() => parseArgs(['scan', '--pr']), /--pr needs a value/);
  assert.throws(() => parseArgs(['scan', '--prs', '2']), /unknown option --prs/);
  assert.throws(() => parseArgs(['list']), /usage/);
  assert.throws(() => parseArgs(['scan', '--pr', 'two']), /pull request number/);
  main(['scan', '--pr', '2', '--config', writeConfig()], { read: () => prs, inline: (list) => list, out: { write: (text) => written.push(text) } });
  assert.deepEqual(JSON.parse(written.join('')).ready.map((item) => item.pr), [2]);
});

/** A complete operator configuration on disk, as the forge script requires one. */
function writeConfig() {
  const dir = mkdtempSync(join(tmpdir(), 'questions-'));
  const path = join(dir, 'operator.json');
  writeFileSync(path, JSON.stringify({
    milestones: { queue: 'In Queue', development: 'Development', codeReview: 'Code Review', verification: 'Verification', humanReview: 'Human Review', mergeQueue: 'Merge Queue' },
    labels: { ...config.labels, revalidate: 'owner:revalidate' },
    allowedAuthors: ['OWNER'],
    slots: ['s1'],
  }));
  return path;
}
