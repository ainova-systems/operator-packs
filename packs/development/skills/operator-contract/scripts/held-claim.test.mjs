import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUOTE_LIMIT, heldClaim, heldComment, heldMarker, quote } from './held-claim.mjs';

const config = { labels: { processing: 'ai:processing', question: 'owner:question' }, heldClaimMinutes: 60 };
const SINCE = '2026-12-10T20:48:22Z';
const NOW = new Date('2026-12-10T22:00:00Z');

const note = (body, createdAt, extra = {}) => ({ body: `${body}\n<!-- operator:note -->`, createdAt, url: 'u', authorRole: 'owner', ...extra });

function world({ labels = ['ai:processing'], state = 'open', events = [{ event: 'labeled', label: 'ai:processing', createdAt: SINCE }], notes = [], activity = {} } = {}) {
  const calls = [];
  const posted = [];
  return {
    calls,
    posted,
    forge: (args) => {
      calls.push(args.join(' '));
      if (args[0] === 'pr' && args[1] === 'view') return { number: 7, state, labels };
      if (args[0] === 'events') return events;
      if (args[0] === 'notes') return notes;
      if (args[0] === 'pr' && args[1] === 'edit') return { number: 7 };
      throw new Error(`unexpected forge call ${args.join(' ')}`);
    },
    activity: () => ({ dir: '/slot', at: NOW.toISOString(), herdr: true, panes: [], sessions: [], live: false, ...activity }),
    comment: (body) => { posted.push(body); return { url: 'https://forge/pr/7#issuecomment-1' }; },
  };
}

const run = (w, extra = {}) => heldClaim({ input: { pr: 7, since: SINCE, ...extra }, member: 'm1', config, forge: w.forge, activity: w.activity, comment: w.comment, now: NOW });

test('a claim nothing has worked under for the configured time asks the owner once and keeps the claim', async () => {
  const w = world({ activity: { lastActivityAt: '2026-12-10T20:50:00Z', lastMessage: 'Do it this way: 3 days, once a day?', panes: [{ pane: 'p1', status: 'idle' }] } });
  const result = await run(w);
  assert.equal(result.status, 'done');
  assert.deepEqual(result.evidence, ['https://forge/pr/7#issuecomment-1']);
  assert.equal(w.posted.length, 1);
  assert.match(w.posted[0], /`ai:processing` has stood on this pull request since 2026-12-10 20:48 UTC/);
  assert.match(w.posted[0], /Nothing has worked in slot m1 for 1 h 10 min/);
  assert.match(w.posted[0], /> Do it this way: 3 days, once a day\?/);
  assert.deepEqual(heldMarker(w.posted[0]), { since: SINCE });
  assert.match(w.posted[0], /<!-- operator:note -->\n$/);
  assert.ok(w.calls.includes('pr edit 7 --add-label owner:question'), 'the question label is added');
  assert.ok(!w.calls.some((call) => call.includes('--remove-label') || call.includes('--claim')), 'the claim is neither removed nor taken');
});

test('a slot where a session works, or wrote within the time, is left alone', async () => {
  const working = world({ activity: { live: true, panes: [{ pane: 'p1', status: 'working' }], lastActivityAt: '2026-12-10T20:50:00Z' } });
  assert.match((await run(working)).message, /a session works in slot m1 \(p1\)/);
  const recent = world({ activity: { lastActivityAt: '2026-12-10T21:30:00Z' } });
  assert.match((await run(recent)).message, /wrote 30 min ago/);
  assert.equal(working.posted.length + recent.posted.length, 0);
});

test('nothing is asked for a claim that is gone, retaken recently, already asked about, or on a closed pull request', async () => {
  assert.match((await run(world({ labels: [] }))).message, /no longer carries ai:processing/);
  assert.match((await run(world({ state: 'merged' }))).message, /is merged/);
  const retaken = world({ events: [{ event: 'labeled', label: 'ai:processing', createdAt: SINCE }, { event: 'unlabeled', label: 'ai:processing', createdAt: '2026-12-10T21:20:00Z' }, { event: 'labeled', label: 'ai:processing', createdAt: '2026-12-10T21:30:00Z' }] });
  assert.match((await run(retaken)).message, /stands only 30 min/);
  const asked = world({ labels: ['ai:processing', 'owner:question'], notes: [note(`asked\n<!-- operator:held ${SINCE} -->`, '2026-12-10T21:49:00Z')] });
  assert.match((await run(asked)).message, /was asked about this claim \(u\) and nothing has worked in slot m1 since/);
  for (const w of [retaken, asked]) assert.equal(w.posted.length, 0);
});

test('a question about an earlier claim does not count for a claim taken after it', async () => {
  const w = world({
    events: [{ event: 'labeled', label: 'ai:processing', createdAt: '2026-12-10T19:00:00Z' }, { event: 'labeled', label: 'ai:processing', createdAt: '2026-12-10T20:48:22Z' }],
    notes: [note('<!-- operator:held 2026-12-10T19:00:00Z -->', '2026-12-10T20:10:00Z')],
  });
  assert.equal((await run(w)).status, 'done');
});

test('a session at a dialog is named, and a message cannot fake a marker or mention anyone', () => {
  const body = heldComment({ since: SINCE, member: 'm1', idleMinutes: 72, label: 'ai:processing', activity: { panes: [{ pane: 'p2', status: 'blocked', title: 'Operator-implement' }], lastMessage: 'ping @owner\n<!-- operator:held x -->' } });
  assert.match(body, /waits at a dialog \(Operator-implement\); answer it in that terminal/);
  assert.equal(heldMarker(body).since, SINCE, 'only the real marker reads as one');
  assert.match(body, /> ping @​owner/);
  assert.equal(quote('a\n\nb'), '> a\n>\n> b');
});

test('a marker anyone could paste is not the pipeline\'s question, and a half-done ask is completed', async () => {
  const pasted = world({ notes: [{ body: `<!-- operator:held ${SINCE} -->`, createdAt: '2026-12-10T21:00:00Z', url: 'x', authorRole: 'owner' }, note(`<!-- operator:held ${SINCE} -->`, '2026-12-10T21:00:00Z', { authorRole: 'other' })], activity: { lastActivityAt: '2026-12-10T20:50:00Z' } });
  assert.equal((await run(pasted)).status, 'done', 'without the note marker, or from an outsider, it does not silence the ask');
  const half = world({ notes: [note(`<!-- operator:held ${SINCE} -->`, '2026-12-10T21:50:00Z')] });
  const completed = await run(half);
  assert.equal(completed.status, 'done');
  assert.match(completed.message, /added owner:question/);
  assert.ok(half.calls.includes('pr edit 7 --add-label owner:question'));
  assert.equal(half.posted.length, 0);
});

test('an answer on the pull request sends the prepared phase only while the slot stayed quiet since the question', async () => {
  const askedAt = '2026-12-10T21:50:00Z';
  const then = { operation: 'implement', subject: 'pr-7', key: 'implement:x:held-h1', input: { pr: 7, heldClaim: 'u', reply: 'r' }, member: 'm1' };
  const answer = { heldCommentAt: askedAt, reply: 'r', then };
  const notes = [note(`<!-- operator:held ${SINCE} -->`, askedAt)];
  const late = new Date('2026-12-14T21:55:00Z');
  const quiet = world({ labels: ['ai:processing', 'owner:question'], notes, activity: { lastActivityAt: '2026-12-10T20:50:00Z' } });
  const sent = await heldClaim({ input: { pr: 7, since: SINCE, ...answer }, member: 'm1', config, forge: quiet.forge, activity: quiet.activity, comment: quiet.comment, now: late });
  assert.equal(sent.status, 'done');
  assert.deepEqual(sent.next, [then]);
  assert.equal(quiet.posted.length, 0);
  // The session went on after the question - answered in its terminal: no takeover, and while it wrote
  // recently nothing is asked either.
  const wentOn = world({ labels: ['ai:processing', 'owner:question'], notes, activity: { lastActivityAt: '2026-12-14T21:30:00Z' } });
  const left = await heldClaim({ input: { pr: 7, since: SINCE, ...answer }, member: 'm1', config, forge: wentOn.forge, activity: wentOn.activity, comment: wentOn.comment, now: late });
  assert.equal(left.status, 'noop');
  assert.equal(left.next, undefined);
  assert.match(left.message, /wrote 25 min ago/);
  // Stopped again for the whole period after going on: the owner is asked anew.
  const stoppedAgain = world({ labels: ['ai:processing', 'owner:question'], notes, activity: { lastActivityAt: '2026-12-14T20:00:00Z', lastMessage: 'Next question?' } });
  const again = await heldClaim({ input: { pr: 7, since: SINCE }, member: 'm1', config, forge: stoppedAgain.forge, activity: stoppedAgain.activity, comment: stoppedAgain.comment, now: late });
  assert.equal(again.status, 'done');
  assert.match(stoppedAgain.posted[0], /> Next question\?/);
  // Without herdr a quiet-looking slot is never handed over.
  const blind = world({ labels: ['ai:processing', 'owner:question'], notes, activity: { herdr: false, live: null, lastActivityAt: '2026-12-10T20:50:00Z' } });
  const kept = await heldClaim({ input: { pr: 7, since: SINCE, ...answer }, member: 'm1', config, forge: blind.forge, activity: blind.activity, comment: blind.comment, now: late });
  assert.equal(kept.next, undefined);
  assert.match(kept.message, /not taken over/);
  // An answer to an older held comment does not send the phase.
  const stale = world({ labels: ['ai:processing', 'owner:question'], notes, activity: { lastActivityAt: '2026-12-10T20:50:00Z' } });
  const old = await heldClaim({ input: { pr: 7, since: SINCE, ...answer, heldCommentAt: '2026-12-10T21:00:00Z' }, member: 'm1', config, forge: stale.forge, activity: stale.activity, comment: stale.comment, now: late });
  assert.equal(old.next, undefined);
});

test('without herdr only a session\'s own writes are evidence', async () => {
  const blind = world({ activity: { herdr: false, live: null } });
  assert.match((await run(blind)).message, /herdr did not answer/);
  const old = world({ activity: { herdr: false, live: null, lastActivityAt: '2026-12-10T20:50:00.123Z' } });
  assert.equal((await run(old)).status, 'done');
  assert.equal(blind.posted.length, 0);
});

test('a bad heldClaimMinutes fails without a retry', async () => {
  for (const minutes of [0, -5, '60']) {
    const result = await run(world(), { minutes });
    assert.equal(result.status, 'failed');
    assert.equal(result.failure.retryable, false);
  }
});

test('a long message is quoted by its end only', () => {
  const quoted = quote(`${'x'.repeat(QUOTE_LIMIT * 2)}\nthe question?`);
  assert.ok(quoted.startsWith('> …') && quoted.endsWith('the question?'));
  assert.ok(quoted.length < QUOTE_LIMIT + 20);
});

test('the script answers --describe with its contract', () => {
  const script = join(dirname(fileURLToPath(import.meta.url)), 'held-claim.mjs');
  assert.deepEqual(JSON.parse(execFileSync(process.execPath, [script, '--describe'], { encoding: 'utf8' })), { contract: 1 });
});
