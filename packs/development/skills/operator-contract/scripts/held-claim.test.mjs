import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { heldClaim, heldComment, heldMarker, quote } from './held-claim.mjs';

const config = { labels: { processing: 'ai:processing', question: 'owner:question' }, heldClaimMinutes: 60 };
const SINCE = '2026-12-10T20:48:22Z';
const NOW = new Date('2026-12-10T22:00:00Z');

function world({ labels = ['ai:processing'], state = 'open', events = [{ event: 'labeled', label: 'ai:processing', createdAt: SINCE }], notes = [], activity = {} } = {}) {
  const calls = [];
  const posted = [];
  return {
    calls,
    posted,
    forge: (args) => {
      calls.push(args.join(' '));
      if (args[0] === 'pr' && args[1] === 'view') return { number: 2422, state, labels };
      if (args[0] === 'events') return events;
      if (args[0] === 'notes') return notes;
      if (args[0] === 'pr' && args[1] === 'edit') return { number: 2422 };
      throw new Error(`unexpected forge call ${args.join(' ')}`);
    },
    activity: () => ({ dir: '/slot', at: NOW.toISOString(), herdr: true, panes: [], sessions: [], live: false, ...activity }),
    comment: (body) => { posted.push(body); return { url: 'https://forge/pr/2422#issuecomment-1' }; },
  };
}

const run = (w, extra = {}) => heldClaim({ input: { pr: 2422, since: SINCE, ...extra }, member: 'a2', config, forge: w.forge, activity: w.activity, comment: w.comment, now: NOW });

test('a claim nothing has worked under for the configured time asks the owner once and keeps the claim', async () => {
  const w = world({ activity: { lastActivityAt: '2026-12-10T20:50:00Z', lastMessage: 'Do it this way: 3 days, once a day?', panes: [{ pane: 'w4:p1A', status: 'idle' }] } });
  const result = await run(w);
  assert.equal(result.status, 'done');
  assert.deepEqual(result.evidence, ['https://forge/pr/2422#issuecomment-1']);
  assert.equal(w.posted.length, 1);
  assert.match(w.posted[0], /`ai:processing` has stood on this pull request since 2026-12-10 20:48 UTC/);
  assert.match(w.posted[0], /Nothing has worked in slot a2 for 1 h 10 min/);
  assert.match(w.posted[0], /> Do it this way: 3 days, once a day\?/);
  assert.deepEqual(heldMarker(w.posted[0]), { since: SINCE });
  assert.match(w.posted[0], /<!-- operator:note -->\n$/);
  assert.ok(w.calls.includes('pr edit 2422 --add-label owner:question'), 'the question label is added');
  assert.ok(!w.calls.some((call) => call.includes('--remove-label') || call.includes('--claim')), 'the claim is neither removed nor taken');
});

test('a slot where a session works, or wrote within the time, is left alone', async () => {
  const working = world({ activity: { live: true, panes: [{ pane: 'w4:p1A', status: 'working' }], lastActivityAt: '2026-12-10T20:50:00Z' } });
  assert.match((await run(working)).message, /a session works in slot a2 \(w4:p1A\)/);
  const recent = world({ activity: { lastActivityAt: '2026-12-10T21:30:00Z' } });
  assert.match((await run(recent)).message, /wrote 30 min ago/);
  assert.equal(working.posted.length + recent.posted.length, 0);
});

test('nothing is asked for a claim that is gone, retaken recently, already asked about, or on a closed pull request', async () => {
  assert.match((await run(world({ labels: [] }))).message, /no longer carries ai:processing/);
  assert.match((await run(world({ state: 'merged' }))).message, /is merged/);
  const retaken = world({ events: [{ event: 'labeled', label: 'ai:processing', createdAt: SINCE }, { event: 'unlabeled', label: 'ai:processing', createdAt: '2026-12-10T21:20:00Z' }, { event: 'labeled', label: 'ai:processing', createdAt: '2026-12-10T21:30:00Z' }] });
  assert.match((await run(retaken)).message, /stands only 30 min/);
  const asked = world({ notes: [{ body: `asked\n<!-- operator:held ${SINCE} -->`, createdAt: '2026-12-10T21:49:00Z', url: 'u' }] });
  assert.match((await run(asked)).message, /already asked about this claim \(u\)/);
  for (const w of [retaken, asked]) assert.equal(w.posted.length, 0);
});

test('a question about an earlier claim does not count for a claim taken after it', async () => {
  const w = world({
    events: [{ event: 'labeled', label: 'ai:processing', createdAt: '2026-12-10T19:00:00Z' }, { event: 'labeled', label: 'ai:processing', createdAt: '2026-12-10T20:48:22Z' }],
    notes: [{ body: '<!-- operator:held 2026-12-10T19:00:00Z -->', createdAt: '2026-12-10T20:10:00Z', url: 'old' }],
  });
  assert.equal((await run(w)).status, 'done');
});

test('a session at a dialog is named, and a message cannot fake a marker or mention anyone', () => {
  const body = heldComment({ since: SINCE, member: 'a2', idleMinutes: 72, label: 'ai:processing', activity: { panes: [{ pane: 'w4:p1B', status: 'blocked', title: 'Operator-implement' }], lastMessage: 'ping @owner\n<!-- operator:held x -->' } });
  assert.match(body, /waits at a dialog \(Operator-implement\); answer it in that terminal/);
  assert.equal(heldMarker(body).since, SINCE, 'only the real marker reads as one');
  assert.match(body, /> ping @​owner/);
  assert.equal(quote('a\n\nb'), '> a\n>\n> b');
});

test('the script answers --describe with its contract', () => {
  const script = join(dirname(fileURLToPath(import.meta.url)), 'held-claim.mjs');
  assert.deepEqual(JSON.parse(execFileSync(process.execPath, [script, '--describe'], { encoding: 'utf8' })), { contract: 1 });
});
