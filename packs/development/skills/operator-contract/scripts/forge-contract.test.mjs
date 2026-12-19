import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHAPE_KINDS, assertShape } from './forge-contract.mjs';

const PR = { number: 7, url: 'u', title: 't', body: '', draft: false, state: 'open', head: { ref: 'b', sha: 'abc' }, base: { ref: 'main' }, mergeable: 'clean', labels: [], milestone: null, createdAt: 'x', author: 'a', closes: [12] };
const ISSUE = { number: 12, url: 'u', title: 't', body: '', state: 'open', stateReason: null, labels: ['queue'], author: 'a', authorRole: 'other', createdAt: 'x', revisedAt: 'x', trusted: false, trust: 'why', closingPrs: [{ number: 7, state: 'open', editedAfterMerge: false }] };

test('every answer shape accepts a conforming answer', () => {
  const samples = {
    pr: PR,
    issue: { ...ISSUE, comments: [{ id: 'c', author: 'a', authorRole: 'owner', body: 'b', createdAt: 'x', url: null }], gate: { digest: '0123456789ab', step: 'wait', reason: 'why', role: 'read', judged: { screen: 'flag' } } },
    issueComment: { issue: 12, url: 'u' },
    issueClose: { issue: 12, state: 'closed', changed: false },
    issueEdit: { issue: 12, labels: ['owner:question'] },
    checks: { sha: 'abc', state: 'success', runs: [{ name: 'build', state: 'success', url: 'u' }] },
    thread: { id: 't', resolved: false, path: 'a.js', line: 3, comments: [{ author: 'a', body: 'b', createdAt: 'x' }] },
    note: { id: 'n', kind: 'review', author: 'a', authorRole: 'owner', state: 'commented', body: '', inline: ['x'], createdAt: 'x', url: null },
    claim: { pr: 7, claimed: false, held: true },
    factor: { pr: 7, factor: 'ai:reviewed', set: true },
    comment: { pr: 7, url: 'u' },
    merge: { pr: 7, state: 'merged', mergeCommit: 'abc' },
    files: { pr: 7, files: ['a.js'] },
    event: { id: 1, event: 'labeled', label: 'l', createdAt: 'x' },
  };
  assert.deepEqual(Object.keys(samples).sort(), [...SHAPE_KINDS].sort());
  for (const [kind, value] of Object.entries(samples)) assert.equal(assertShape(kind, value), value);
});

test('a field outside the contract fails naming it', () => {
  assert.throws(() => assertShape('pr', { ...PR, mergeable: 'MERGEABLE' }), /pr\.mergeable/);
  assert.throws(() => assertShape('pr', { ...PR, state: 'OPEN' }), /pr\.state/);
  assert.throws(() => assertShape('checks', { sha: 'a', state: 'green', runs: [] }), /checks\.state/);
  assert.throws(() => assertShape('note', { id: 'n', kind: 'comment', author: 'a', authorRole: 'OWNER', body: '', createdAt: 'x', url: null }), /note\.authorRole/);
  assert.throws(() => assertShape('claim', { pr: 7, claimed: false, held: false }), /claim\.held/);
  assert.throws(() => assertShape('pr', { ...PR, closes: ['#12'] }), /pr\.closes/);
  assert.throws(() => assertShape('issue', { ...ISSUE, trusted: 'yes' }), /issue\.trusted/);
  assert.throws(() => assertShape('issue', { ...ISSUE, closingPrs: [{ number: 7, state: 'MERGED' }] }), /issue\.closingPrs\[0\]\.state/);
  assert.throws(() => assertShape('issue', { ...ISSUE, gate: { digest: '0123456789ab', step: 'admit', reason: 'r', role: 'admin' } }), /issue\.gate\.step/);
  assert.throws(() => assertShape('issue', { ...ISSUE, gate: { digest: '0123456789ab', step: 'wait', reason: 'r', role: 'admin', judged: { screen: 'fit' } } }), /issue\.gate\.judged\.screen/);
  assert.throws(() => assertShape('nope', {}), /no contract shape/);
});
