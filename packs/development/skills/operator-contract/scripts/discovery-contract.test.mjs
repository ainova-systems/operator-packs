import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HELD_CLAIM_CASES, PLAN_REVIEW_CASES, STALE_CLAIM_CASES, assertHeldClaims, assertPlanReviewRoutes, assertStaleClaims, digestExclusions, endedSubjects, issueCandidates, issueCleanup, issueGateRequests } from './discovery-contract.mjs';

// The rule as discovery-contract.md > Stale claims states it: the record's job is neither queued nor
// running, whatever its subject, and the label was not applied after the record was written.
const contract = ({ claimed, record, labeledAt, jobs }) => {
  if (!claimed || !record?.job) return null;
  if (labeledAt && Date.parse(labeledAt) > Date.parse(record.at)) return null;
  return jobs.some((job) => job.id === record.job) ? null : record.job;
};

test('every stale-claim case names its input and the answer the contract requires', () => {
  for (const { name, input, stale } of STALE_CLAIM_CASES) {
    assert.equal(typeof name, 'string');
    assert.equal(typeof input.claimed, 'boolean');
    assert.ok(Array.isArray(input.jobs));
    assert.ok(stale === null || typeof stale === 'string');
  }
  assert.equal(assertStaleClaims(contract), STALE_CLAIM_CASES.length);
});

test('a discovery that judges a job live only under its pull request subject fails the clarification case by name', () => {
  const bySubject = (input) => contract({ ...input, jobs: input.jobs.filter((job) => job.subject.startsWith('pr-')) });
  assert.throws(() => assertStaleClaims(bySubject), /whatever its subject: a clarification select run/);
});

// The rule as discovery-contract.md > Held claims states it.
const held = ({ subject, claimed, record, labeledAt, jobs, now, minutes, held: comment, answeredAt }) => {
  if (!claimed) return null;
  if (record?.job && Date.parse(labeledAt) <= Date.parse(record.at) + 5000) return null;
  if (jobs.some((job) => job.subject === subject && ['queued', 'running'].includes(job.status))) return null;
  if (comment && Date.parse(comment.since) === Date.parse(labeledAt)) return answeredAt && Date.parse(answeredAt) > Date.parse(comment.at) ? 'answered' : 'asked';
  return Date.parse(now) - Date.parse(labeledAt) >= minutes * 60_000 ? 'ask' : 'wait';
};

test('the held-claim cases pass the rule as stated', () => {
  assert.equal(assertHeldClaims(held), HELD_CLAIM_CASES.length);
});

test('a discovery that counts a held comment about an earlier claim fails that case by name', () => {
  const anyComment = (input) => (input.held ? (input.answeredAt && Date.parse(input.answeredAt) > Date.parse(input.held.at) ? 'answered' : 'asked') : held(input));
  assert.throws(() => assertHeldClaims(anyComment), /about an earlier claim does not count/);
});

test('digest_exclude lists its blocks in order, and none lists nothing', () => {
  assert.deepEqual(digestExclusions('none'), []);
  assert.deepEqual(digestExclusions(undefined), []);
  const two = '`<!-- ci-status:start -->` .. `<!-- ci-status:end -->`; `<!-- SUMMARY -->` .. `<!-- /SUMMARY -->`';
  const blocks = [{ start: '<!-- ci-status:start -->', end: '<!-- ci-status:end -->' }, { start: '<!-- SUMMARY -->', end: '<!-- /SUMMARY -->' }];
  assert.deepEqual(digestExclusions(two), blocks);
  // Text after the blocks, a lone backticked word included, adds no block.
  assert.deepEqual(digestExclusions(`${two}   (kept equal to \`digestExclude\`)`), blocks);
  assert.throws(() => digestExclusions('ci status block'), /names no block and is not none/);
});

test('operator_config digestExclude must name the same blocks as digest_exclude, in the same order', () => {
  const two = '`<!-- a -->` .. `<!-- /a -->`; `<!-- b -->` .. `<!-- /b -->`';
  const a = { start: '<!-- a -->', end: '<!-- /a -->' };
  const b = { start: '<!-- b -->', end: '<!-- /b -->' };
  assert.deepEqual(digestExclusions(two, { digestExclude: [a, b] }), [a, b]);
  assert.deepEqual(digestExclusions(two, {}), [a, b]);
  assert.throws(() => digestExclusions(two, { digestExclude: [b, a] }), /name different blocks/);
  assert.throws(() => digestExclusions(two, { digestExclude: [a] }), /name different blocks/);
  assert.throws(() => digestExclusions('none', { digestExclude: [a] }), /name different blocks/);
  assert.deepEqual(digestExclusions('none', { digestExclude: [] }), []);
});

test('a queue issue is a candidate only while trusted and closed by no open or merged pull request', () => {
  const issue = (number, fields = {}) => ({ number, trusted: true, closingPrs: [], ...fields });
  const issues = [
    issue(1),
    issue(2, { trusted: false }),
    issue(3, { closingPrs: [{ number: 30, state: 'open' }] }),
    issue(4, { closingPrs: [{ number: 31, state: 'merged' }] }),
    // A closed attempt does not hold the issue: a rejection leaves it eligible.
    issue(5, { closingPrs: [{ number: 32, state: 'closed' }] }),
    issue(6),
  ];
  assert.deepEqual(issueCandidates(issues, [{ number: 33, closes: [6] }]).map((item) => item.number), [1, 5]);
  assert.deepEqual(issueCandidates([], []), []);
  // An open issue a merged pull request closes is never taken again, but it is cleaned up.
  assert.deepEqual(issueCleanup(issues.map((item) => ({ state: 'open', ...item }))).map((item) => item.number), [4]);
  assert.deepEqual(issueCleanup([issue(7, { state: 'closed', closingPrs: [{ number: 34, state: 'merged' }] })]), []);
  // A body edited at or after the merge is no evidence of what the merge closed.
  assert.deepEqual(issueCleanup([issue(8, { state: 'open', closingPrs: [{ number: 35, state: 'merged', editedAfterMerge: true }] })]), []);
});

test('the gate asks to screen or assess each untaken issue at the step it stands, and nothing while paused', () => {
  const gate = (step, digest = 'aaaaaaaaaaaa') => ({ step, digest, reason: 'r', role: 'read' });
  const issues = [
    { number: 1, gate: gate('screen') },
    { number: 2, gate: gate('assess', 'bbbbbbbbbbbb') },
    { number: 3, gate: gate('wait') },
    { number: 4, gate: gate('screen'), closingPrs: [{ number: 40, state: 'open' }] },
    { number: 5, gate: gate('screen') },
    { number: 6 },
  ];
  assert.deepEqual(issueGateRequests(issues, [{ number: 50, closes: [5] }]), [
    { operation: 'screen', subject: 'issue-1', key: 'screen:1:aaaaaaaaaaaa', input: { issue: 1, digest: 'aaaaaaaaaaaa' } },
    { operation: 'assess', subject: 'issue-2', key: 'assess:2:bbbbbbbbbbbb', input: { issue: 2, digest: 'bbbbbbbbbbbb' } },
  ]);
  assert.deepEqual(issueGateRequests(issues, [], { queueAdmission: 'paused' }), []);
});

// The rows as discovery-contract.md > Routing a pull request states them for queue and planReview.
const planRoute = ({ milestone, covered, head, ownerInput, report }) => {
  if (covered) return null;
  if (milestone === 'queue') return { operation: 'plan', key: `plan:${head}:${ownerInput}` };
  if (milestone === 'planReview') return { operation: 'plan', reason: 'review', key: `plan-review-lost:${head}:${ownerInput}:${report}` };
  return null;
};

test('the plan review routes pass the rule as stated, and a discovery that drops a stopped review chain fails by name', () => {
  assert.equal(assertPlanReviewRoutes(planRoute), PLAN_REVIEW_CASES.length);
  const drops = (input) => (input.milestone === 'planReview' ? null : planRoute(input));
  assert.throws(() => assertPlanReviewRoutes(drops), /lost its review chain/);
});

test('the subjects whose pull request is no longer open end, from every record the runtime keeps, and nothing else', () => {
  const kept = {
    slotHolds: [{ pool: 'development-slot', member: 'd1', subject: 'pr-12', since: '2026-12-01T00:00:00Z' }, { pool: 'development-slot', member: 'd2', subject: 'queue', since: '2026-12-01T00:00:00Z' }],
    waits: [{ id: 'w1', subject: 'pr-7' }, { id: 'w2', subject: 'pr-30' }],
    tabs: [{ subject: 'pr-12', operation: 'implement' }, { subject: 'issue-4', operation: 'assess' }, { subject: 'clarify-queue', operation: 'clarify' }],
    claims: [{ key: 'pr-3', value: { job: 'j1' } }, { key: 'pr-30', value: { job: 'j2' } }],
  };
  // pr-30 is open in any milestone, so it is kept; merged pr-12, closed pr-7 and pr-3 end, each once, by number.
  assert.deepEqual(endedSubjects(kept, [{ number: 30 }, { number: 41 }]), ['pr-3', 'pr-7', 'pr-12']);
  assert.deepEqual(endedSubjects(kept, [3, 7, 12, 30]), []);
  // Subject strings are read as they stand; only pr-<n> is ever a pull request subject.
  assert.deepEqual(endedSubjects({ slotHolds: ['pr-5', 'queue', 'pr-05', 'pr-', 'issue-5', 'pr-5x'] }, []), ['pr-5']);
  assert.deepEqual(endedSubjects({}, []), []);
  assert.deepEqual(endedSubjects(undefined, []), []);
});

test('without a readable list of open pull requests nothing ends', () => {
  const kept = { slotHolds: [{ subject: 'pr-12' }] };
  assert.throws(() => endedSubjects(kept), /open must list every open pull request/);
  assert.throws(() => endedSubjects(kept, null), /open must list every open pull request/);
  assert.throws(() => endedSubjects(kept, [{ title: 'no number' }]), /not a pull request number/);
  assert.throws(() => endedSubjects({ waits: { subject: 'pr-12' } }, []), /waits must be a list/);
});
