import { test } from 'node:test';
import assert from 'node:assert/strict';
import { admitQueueRequests, pendingArchives, queueCandidates } from './queue-items.mjs';

// The project owns names and eligibility. Tests use an integration tree and trusted PR links.
const file = 'queue/fix.md';
const folder = 'queue/change';
const entry = folder + '/change-requirements.md';
const plan = folder + '/change-plan.md';
const files = [file, entry, plan, folder + '/notes.md', folder + '/evidence/other-requirements.md'];
const options = {
  roots: ['queue'], archiveRoots: ['queue/archive'],
  keyOf: (path, kind) => kind === 'file' && !path.endsWith('.md') ? null : path.split('/').at(-1).replace(/\.md$/, ''),
  isEntry: (path) => path.endsWith('-requirements.md'),
  route: ({ key }) => key === 'fix' ? 'intake' : 'clarify',
};
const delivery = { key: 'change', kind: 'delivery', pr: 7, state: 'merged', mergeCommit: 'abc1234' };
const clarification = { ...delivery, kind: 'clarification', pr: 6 };
const empty = { intake: [], clarify: [] };

test('one file and one folder each yield one item, regardless of plan changes or other documents', () => {
  const result = {
    intake: [{ key: 'fix', path: file, entry: file }],
    clarify: [{ key: 'change', path: folder, entry }],
  };
  assert.deepEqual(queueCandidates(files, options), result);
  assert.deepEqual(queueCandidates([file, entry], options), result);
  assert.deepEqual(queueCandidates([...files, folder + '/another-plan.md', 'queue/ignored.txt'], options), result);
  // A plan-only change is evaluated against the whole tree, never as a new candidate.
  assert.deepEqual(queueCandidates(files, { ...options, links: [{ ...delivery, state: 'open' }] }).clarify, []);
});

test('missing or ambiguous entries, duplicate keys and unsafe paths fail before selection', () => {
  assert.throws(() => queueCandidates([plan], options), /one entry file, found 0/);
  assert.throws(() => queueCandidates([...files, folder + '/other-requirements.md'], options), /found 2/);
  assert.throws(() => queueCandidates([...files, 'queue/change.md'], options), /Duplicate active queue key/);
  assert.throws(() => queueCandidates(['queue/../archive/file.md'], options), /repository-relative/);
  assert.throws(() => queueCandidates(files, { ...options, route: () => 'approved' }), /Unknown queue route/);
  assert.deepEqual(queueCandidates(files, { ...options, route: () => null }), empty);
});

test('archived and merged delivery items stay out of both queues even after a move', () => {
  const moved = ['other/change/change-requirements.md', 'queue/archive/fix.md'];
  for (const phase of ['intake', 'clarify']) {
    const current = { ...options, roots: ['queue', 'other'], route: () => phase };
    assert.deepEqual(queueCandidates(moved, { ...current, links: [delivery] }), empty);
    assert.deepEqual(queueCandidates(moved, { ...current, archivedKeys: ['change'] }), empty);
    for (const kind of ['delivery', 'clarification']) {
      assert.deepEqual(queueCandidates(moved, { ...current, links: [{ ...delivery, kind, state: 'open' }] }), empty);
    }
    assert.equal(queueCandidates(moved, { ...current, links: [{ ...delivery, state: 'closed' }] })[phase].length, 1);
  }
});

test('a clarification merge leaves delivery eligible and only a confirmed delivery asks for archival once', () => {
  const links = [clarification, { ...delivery, state: 'closed' }, { ...delivery, state: 'open' }];
  assert.deepEqual(pendingArchives(links), []);
  const ready = queueCandidates([entry, plan], { ...options, links: [clarification], route: () => 'intake' });
  assert.deepEqual(ready.intake, [{ key: 'change', path: folder, entry }]);
  assert.throws(() => pendingArchives([{ ...delivery, mergeCommit: null }]), /confirmed merge commit/);
  assert.deepEqual(pendingArchives([delivery, delivery]), [{ key: 'change', pr: 7, mergeCommit: 'abc1234' }]);
  assert.deepEqual(pendingArchives([delivery], { pendingKeys: ['change'] }), []);
  assert.deepEqual(pendingArchives([delivery], { archivedKeys: ['change'] }), []);
});

test('paused admission suppresses both free slots with waiting work while open PRs progress, reopening restores selection', () => {
  const { intake, clarify } = queueCandidates(files, options);
  const work = [
    { subject: 'queue', member: 'd1', operation: 'intake', key: 'intake:' + intake[0].key, input: {} },
    { subject: 'clarify-queue', member: 'c1', operation: 'clarify', key: 'clarify-queue:' + clarify[0].key,
      input: { step: 'select', candidates: clarify.map((item) => item.entry) } },
    { subject: 'queue', member: 'd2', operation: 'intake', key: 'handoff:8', input: { handoff: 8 } },
  ];
  const active = [
    { subject: 'pr-1', operation: 'implement' },
    { subject: 'pr-2', operation: 'clarify', input: { step: 'revise' } },
    { subject: 'pr-3', operation: 'intake', input: { pr: 3 } },
    { subject: 'pr-4', operation: 'merge' },
  ];
  const requests = [...work, ...active];
  assert.deepEqual(admitQueueRequests(requests), requests);
  assert.deepEqual(admitQueueRequests(requests, { queueAdmission: 'paused', quotas: { fixes: 2 } }), active);
  assert.deepEqual(admitQueueRequests(requests, { queueAdmission: 'open' }), requests);
  const reopened = admitQueueRequests(requests, { queueAdmission: 'open' }, 'r2');
  assert.deepEqual(reopened.slice(work.length), active);
  assert.deepEqual(reopened.slice(0, work.length).map((item) => item.key), work.map((item) => item.key + ':admit-r2'));
  assert.throws(() => admitQueueRequests(requests, { queueAdmission: false }), /queueAdmission/);
});
