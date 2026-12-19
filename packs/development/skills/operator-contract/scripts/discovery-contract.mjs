// What a project's discovery must decide, as checks its own tests apply (references/discovery-contract.md).
// Each check throws naming the first case or value that differs from the contract.

/**
 * Stale claims (discovery-contract.md > Stale claims). Each case is one discovery input and the answer
 * the contract requires: the job whose claim discovery takes over, or null. `jobs` lists the runtime's
 * queued and running jobs (`operator jobs`); `labeledAt` is when the processing label was last applied.
 */
export const STALE_CLAIM_CASES = [
  {
    name: "a stopped run's claim is stale",
    input: { claimed: true, record: { job: 'j1', at: '2026-11-01T10:00:00Z' }, labeledAt: '2026-11-01T09:59:58Z', jobs: [] },
    stale: 'j1',
  },
  {
    name: "a running job's claim is never stale",
    input: { claimed: true, record: { job: 'j1', at: '2026-11-01T10:00:00Z' }, labeledAt: '2026-11-01T09:59:58Z', jobs: [{ id: 'j1', subject: 'pr-7', status: 'running' }] },
    stale: null,
  },
  {
    name: "a running job's claim is never stale, whatever its subject: a clarification select run claims the pull request it opened",
    input: { claimed: true, record: { job: 'j1', at: '2026-11-01T10:00:00Z' }, labeledAt: '2026-11-01T09:59:58Z', jobs: [{ id: 'j1', subject: 'clarify-queue', status: 'running' }] },
    stale: null,
  },
  {
    name: "a queued job's claim is never stale, whatever its subject: an intake run claims the pull request it opened",
    input: { claimed: true, record: { job: 'j1', at: '2026-11-01T10:00:00Z' }, labeledAt: '2026-11-01T09:59:58Z', jobs: [{ id: 'j1', subject: 'queue', status: 'queued' }] },
    stale: null,
  },
  {
    name: "a claim without a record is someone else's and never stale",
    input: { claimed: true, record: null, labeledAt: '2026-11-01T09:59:58Z', jobs: [] },
    stale: null,
  },
  {
    name: "a label applied after the record is a newer claim, not the stopped run's",
    input: { claimed: true, record: { job: 'j1', at: '2026-11-01T10:00:00Z' }, labeledAt: '2026-11-01T11:00:00Z', jobs: [] },
    stale: null,
  },
  {
    name: 'without the processing label there is no claim to take over',
    input: { claimed: false, record: { job: 'j1', at: '2026-11-01T10:00:00Z' }, labeledAt: null, jobs: [] },
    stale: null,
  },
];

/** Runs a discovery's stale-claim decision on every case; throws naming the first it answers wrongly. */
export function assertStaleClaims(staleClaim) {
  for (const { name, input, stale } of STALE_CLAIM_CASES) {
    const answer = staleClaim(structuredClone(input));
    if ((answer ?? null) !== stale) throw new Error(`stale claim "${name}": expected ${JSON.stringify(stale)}, got ${JSON.stringify(answer)}`);
  }
  return STALE_CLAIM_CASES.length;
}

/**
 * Held claims (discovery-contract.md > Held claims). Each case is one discovery input for pull request 7
 * (`subject` pr-7; times are ISO) and the decision the contract requires: null (not a held claim),
 * `wait` (younger than `minutes`), `ask` (no held comment about this claim), `asked` (one, not answered)
 * or `answered` (owner input after it). `record` is the runtime's claims record, `jobs` its queued and
 * running jobs, `held` the newest held comment `{ since, at }` or null, `answeredAt` the owner input
 * after it or null.
 */
const HELD_BASE = { subject: 'pr-7', claimed: true, record: null, labeledAt: '2026-11-01T10:00:00Z', jobs: [], now: '2026-11-01T11:30:00Z', minutes: 60, held: null, answeredAt: null };
const ASKED = { since: '2026-11-01T10:00:00Z', at: '2026-11-01T11:05:00Z' };
export const HELD_CLAIM_CASES = [
  { name: 'a claim no run holds, standing past the time, is looked at', input: {}, decision: 'ask' },
  { name: 'a claim younger than the time waits', input: { now: '2026-11-01T10:30:00Z' }, decision: 'wait' },
  { name: 'a claim standing exactly the time is looked at', input: { now: '2026-11-01T11:00:00Z' }, decision: 'ask' },
  { name: "a claim with a record written for it is a run's: live, or stale and taken over (Stale claims)", input: { record: { job: 'j1', at: '2026-11-01T10:00:01Z' } }, decision: null },
  { name: "a record written before the label was applied is an earlier claim's, not this one's", input: { record: { job: 'j1', at: '2026-11-01T09:00:00Z' } }, decision: 'ask' },
  { name: "a claim while a job of the pull request is queued is that run's", input: { jobs: [{ id: 'j2', subject: 'pr-7', status: 'queued' }] }, decision: null },
  { name: "a claim while a job of the pull request is running is that run's", input: { jobs: [{ id: 'j2', subject: 'pr-7', status: 'running' }] }, decision: null },
  { name: 'a job of another subject without a record holds nothing here', input: { jobs: [{ id: 'j3', subject: 'pr-8', status: 'running' }] }, decision: 'ask' },
  { name: 'without the processing label there is no claim', input: { claimed: false, labeledAt: null }, decision: null },
  { name: 'a held comment about this claim, not answered, waits for the owner', input: { held: ASKED }, decision: 'asked' },
  { name: 'owner input after the held comment answers it', input: { held: ASKED, answeredAt: '2026-11-01T11:20:00Z' }, decision: 'answered' },
  { name: 'owner input before the held comment does not answer it', input: { held: ASKED, answeredAt: '2026-11-01T11:00:00Z' }, decision: 'asked' },
  { name: 'a held comment about an earlier claim does not count for a label applied again', input: { held: { since: '2026-11-01T08:00:00Z', at: '2026-11-01T09:10:00Z' }, answeredAt: '2026-11-01T09:20:00Z' }, decision: 'ask' },
];

/** Runs a discovery's held-claim decision on every case; throws naming the first it answers wrongly. */
export function assertHeldClaims(heldClaim) {
  for (const { name, input, decision } of HELD_CLAIM_CASES) {
    const answer = heldClaim(structuredClone({ ...HELD_BASE, ...input }));
    if ((answer ?? null) !== decision) throw new Error(`held claim "${name}": expected ${JSON.stringify(decision)}, got ${JSON.stringify(answer)}`);
  }
  return HELD_CLAIM_CASES.length;
}

const BLOCK = /`([^`]+)`\s*\.\.\s*`([^`]+)`/g;

/**
 * The blocks profile `digest_exclude` names, in order, as [{ start, end }] - core's format
 * (git-verify-pr > Digests): a backticked start marker, `..`, a backticked end marker, blocks separated
 * by `;`, or `none`. `operator_config` `digestExclude`, while a configuration still sets it, must name the
 * same blocks in the same order: a difference throws naming both, so the two never disagree silently.
 */
export function digestExclusions(profileValue, config = {}) {
  const value = String(profileValue ?? 'none').trim();
  const blocks = [...value.matchAll(BLOCK)].map(([, start, end]) => ({ start, end }));
  if (blocks.length === 0 && !/^none\b/.test(value)) throw new Error(`profile digest_exclude names no block and is not none: ${value}`);
  if (config.digestExclude !== undefined) {
    const configured = (config.digestExclude ?? []).map(({ start, end }) => ({ start, end }));
    if (JSON.stringify(configured) !== JSON.stringify(blocks)) {
      throw new Error(`profile digest_exclude and operator_config digestExclude name different blocks: ${JSON.stringify(blocks)} and ${JSON.stringify(configured)}`);
    }
  }
  return blocks;
}

/**
 * The queue issues a free slot may take (discovery-contract.md > Queues): trusted, and closed by no
 * open or merged pull request - neither one the platform links (`closingPrs`) nor an open one whose
 * body names it (`prs[].closes`, the contract's pull request field). Discovery and intake decide alike.
 */
export function issueCandidates(issues, prs = []) {
  const taken = new Set(prs.flatMap((pr) => pr.closes ?? []));
  return issues.filter((issue) => issue.trusted && !taken.has(issue.number) && !(issue.closingPrs ?? []).some((pr) => pr.state !== 'closed'));
}

/**
 * Open queue issues a merged pull request closes (discovery-contract.md > Queues): a merge the platform
 * closes no issue from left them open. None is a candidate; discovery asks intake for them all the same,
 * and intake closes each one naming that pull request. A pull request whose body changed at or after its
 * merge is no evidence: its author may have added the reference later, so that issue is left to the owner.
 */
export function issueCleanup(issues) {
  return issues.filter((issue) => issue.state === 'open' && (issue.closingPrs ?? []).some((pr) => pr.state === 'merged' && !pr.editedAfterMerge));
}

/**
 * The issue gate's requests (discovery-contract.md > Queues, operator-contract > Issue gate): one per
 * open queue issue whose `gate.step` is `screen` or `assess` and that no open pull request has taken -
 * once taken, the pull request carries the text it took. None while `queueAdmission` is `paused`: the
 * gate only leads to selection.
 */
export function issueGateRequests(issues, prs = [], config = {}) {
  if ((config.queueAdmission ?? 'open') === 'paused') return [];
  const taken = new Set(prs.flatMap((pr) => pr.closes ?? []));
  return issues
    .filter((issue) => ['screen', 'assess'].includes(issue.gate?.step) && !taken.has(issue.number) && !(issue.closingPrs ?? []).some((pr) => pr.state === 'open'))
    .map((issue) => ({ operation: issue.gate.step, subject: `issue-${issue.number}`, key: `${issue.gate.step}:${issue.number}:${issue.gate.digest}`, input: { issue: issue.number, digest: issue.gate.digest } }));
}

/**
 * The plan review's routes (discovery-contract.md > Routing a pull request, rows 10 and 10a). Each case is
 * one pull request at head `h1` - its milestone role, whether a queued or running job or an open wait
 * covers it, the newest owner input id and stage report id (`none` without) - and the request the
 * contract requires `{ operation, reason?, key }`, or null for a skip.
 */
const PLAN_BASE = { milestone: 'queue', covered: false, head: 'h1', ownerInput: 'none', report: 'none' };
export const PLAN_REVIEW_CASES = [
  { name: 'a queued pull request is planned, with or without a plan review', input: {}, request: { operation: 'plan', key: 'plan:h1:none' } },
  { name: 'a pull request waiting for its plan review that a job covers is skipped', input: { milestone: 'planReview', covered: true }, request: null },
  { name: 'a pull request waiting for its plan review that no job covers lost its review chain: plan asks for it again', input: { milestone: 'planReview', report: 'r1' }, request: { operation: 'plan', reason: 'review', key: 'plan-review-lost:h1:none:r1' } },
  { name: 'owner input given while it waits asks again', input: { milestone: 'planReview', ownerInput: 'c9', report: 'r1' }, request: { operation: 'plan', reason: 'review', key: 'plan-review-lost:h1:c9:r1' } },
];

/** Runs a discovery's routing of the queue and plan review milestones on every case; throws naming the first it answers wrongly. */
export function assertPlanReviewRoutes(route) {
  for (const { name, input, request } of PLAN_REVIEW_CASES) {
    const answer = route(structuredClone({ ...PLAN_BASE, ...input }));
    const got = answer ? { operation: answer.operation, ...(answer.reason ? { reason: answer.reason } : {}), key: answer.key } : null;
    if (JSON.stringify(got) !== JSON.stringify(request)) throw new Error(`plan review route "${name}": expected ${JSON.stringify(request)}, got ${JSON.stringify(got)}`);
  }
  return PLAN_REVIEW_CASES.length;
}

const PR_SUBJECT = /^pr-([1-9][0-9]*)$/;

/** A kept record's subject: a subject string, a record's `subject`, or a state item's `key` (`operator state list`). */
const subjectOf = (record) => (typeof record === 'string' ? record : record?.subject ?? record?.key);

/**
 * The pull request subjects whose work is over (discovery-contract.md > Ended work), for discovery's
 * `endSubjects`: every `pr-<n>` the runtime still keeps whose pull request is no longer open - merged or
 * closed by hand, outside the pipeline. `kept` holds the runtime's records, each list optional: `slotHolds`
 * (the run input's `slotHolds`), `waits` (`operator waits --json`), `tabs` (`operator tabs --json`) and
 * `claims` (`operator state list claims`); a record is a subject string, `{ subject }` or `{ key }`. `open`
 * is every open pull request of the repository (`forge_cli pr list`), as numbers or `{ number }`. Only
 * `pr-<n>` subjects are ever returned, never `queue`, `clarify-queue` or `issue-<n>`; the answer is sorted
 * by number. Without a readable list of open pull requests it throws, so a failed read ends nothing.
 */
export function endedSubjects(kept = {}, open) {
  if (!Array.isArray(open)) throw new TypeError('endedSubjects: open must list every open pull request; without it nothing ends');
  const openNumbers = new Set(open.map((pr) => {
    const number = typeof pr === 'number' ? pr : pr?.number;
    if (!Number.isInteger(number) || number < 1) throw new TypeError(`endedSubjects: not a pull request number: ${JSON.stringify(pr)}`);
    return number;
  }));
  const ended = new Map();
  for (const list of ['slotHolds', 'waits', 'tabs', 'claims']) {
    const records = kept?.[list] ?? [];
    if (!Array.isArray(records)) throw new TypeError(`endedSubjects: ${list} must be a list`);
    for (const record of records) {
      const match = PR_SUBJECT.exec(String(subjectOf(record) ?? ''));
      if (match && !openNumbers.has(Number(match[1]))) ended.set(Number(match[1]), match[0]);
    }
  }
  return [...ended.keys()].sort((a, b) => a - b).map((number) => ended.get(number));
}
