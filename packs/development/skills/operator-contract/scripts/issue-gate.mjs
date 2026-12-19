#!/usr/bin/env node
// The issue gate (operator-contract > Issue gate): with `operator_config` `issueGate` set, a queue
// issue is admitted only once its current text has passed the stages the project configured - the
// screen (deterministic checks and decision models), the assessment (an agent judging fit) - and
// whoever must admit it has: an author holding one of `issueGate.roles` goes straight in on a clean
// screen and a `fit` assessment; anything else needs the admission label (`labels.admitted`), applied
// by such a role after the newest verdict and before any edit. Every verdict names the digest of the
// text it judged, so an edit is judged again. With `issueGate.labels` set, a stage label on the issue
// shows the current text's verdict in the issue list; it is a view written after each verdict, never
// read back: the verdict comments stay the record.
//
// The decision (`gateDecision`) is pure, and the forge script puts it on every issue (`issue.gate`).
// Two operations write verdicts, each a contract 1 script (`--describe` answers {"contract": 1}):
//   issue-gate.mjs screen            input { issue, digest }: screens the text and posts the verdict
//   issue-gate.mjs assess-verdict    input { issue, digest, output }: posts the assessment job's findings
// By hand: `issue-gate.mjs screen <n>` and `issue-gate.mjs assess-verdict <n> <findings file>` print the result.

import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const GATE_MARKER = 'operator:gate';
const NOTE = '<!-- operator:note -->';
export const DEFAULT_ROLES = ['admin', 'maintain'];
export const DEFAULT_ADMISSION_LABEL = 'owner:admitted';
export const DEFAULT_THRESHOLDS = { flag: 0.3, reject: 0.7 };
export const DEFAULT_DAILY_LIMIT = 50;
/** The runtime state collection counting model screens of outside issues, keyed `<yyyy-mm-dd>/<n>/<digest>`. */
export const CALLS = 'issue-screen-calls';
const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CHECKS = join(HERE, '..', 'references', 'issue-screen-checks.json');
const FORGE = join(HERE, 'forge-github.mjs');
const LEVELS = ['pass', 'flag', 'reject'];
const ASSESS_VERDICTS = ['fit', 'concerns', 'decline'];
const ms = (iso) => Date.parse(iso ?? '');

/** The digest of the text an agent would act on: title and body. */
export function issueDigest({ title, body }) {
  return createHash('sha256').update(title ?? '').update('\0').update(body ?? '').digest('hex').slice(0, 12);
}

const GATE_KEYS = ['roles', 'screen', 'assess', 'labels'];
/** The stage labels `issueGate.labels` may name, worst last. */
export const STAGE_LABELS = ['screened', 'flagged', 'rejected'];
/** The stage label each verdict shows: a clean verdict, one the owner must weigh, a refusal. */
export const STAGE_OF = { pass: 'screened', fit: 'screened', flag: 'flagged', concerns: 'flagged', reject: 'rejected', decline: 'rejected' };
const SCREEN_KEYS = ['command', 'models', 'thresholds', 'dailyLimit', 'checks', 'deterministic'];

/**
 * `issueGate` with its defaults, or null when unset; throws naming the first value it cannot use. A key
 * it does not know is refused, so a credential written into the file fails instead of being read:
 * the screen command takes its credentials from the environment.
 */
export function gateSettings(config, base = process.cwd()) {
  const gate = config?.issueGate;
  if (gate === undefined || gate === null) return null;
  const fail = (what) => { throw new Error(`issueGate: ${what} (references/operator-config.md)`); };
  if (typeof gate !== 'object' || Array.isArray(gate)) fail('must be an object');
  if (!config.issues) fail('needs issues: the gate admits queue issues');
  for (const key of Object.keys(gate)) if (!GATE_KEYS.includes(key)) fail(`unknown key ${key}`);
  const roles = gate.roles ?? DEFAULT_ROLES;
  if (!Array.isArray(roles) || roles.length === 0 || roles.some((role) => typeof role !== 'string' || !role)) fail('roles must list repository roles');
  let screen = null;
  if (gate.screen !== undefined) {
    const s = gate.screen;
    if (typeof s !== 'object' || s === null || Array.isArray(s)) fail('screen must be an object');
    for (const key of Object.keys(s)) if (!SCREEN_KEYS.includes(key)) fail(`unknown key screen.${key}; a credential goes in the environment of screen.command, never here`);
    const models = s.models ?? [];
    if (!Array.isArray(models) || models.some((model) => typeof model !== 'string' || !model)) fail('screen.models must list model names');
    if (models.length > 0 && (typeof s.command !== 'string' || !s.command.trim())) fail('screen.models needs screen.command');
    const thresholds = { ...DEFAULT_THRESHOLDS, ...(s.thresholds ?? {}) };
    if (!(thresholds.flag > 0 && thresholds.flag <= thresholds.reject && thresholds.reject <= 1)) fail('screen.thresholds needs 0 < flag <= reject <= 1');
    const dailyLimit = s.dailyLimit ?? DEFAULT_DAILY_LIMIT;
    if (!Number.isInteger(dailyLimit) || dailyLimit < 0) fail('screen.dailyLimit must be a whole number');
    const deterministic = s.deterministic ?? {};
    for (const [check, level] of Object.entries(deterministic)) {
      if (!TEXT_CHECKS[check]) fail(`screen.deterministic names no check ${check}`);
      if (!['flag', 'reject', 'off'].includes(level)) fail(`screen.deterministic.${check} must be flag, reject or off`);
    }
    screen = { command: s.command ?? null, models, thresholds, dailyLimit, checks: s.checks ? resolve(base, s.checks) : DEFAULT_CHECKS, deterministic };
  }
  if (gate.assess !== undefined && (typeof gate.assess !== 'string' || !gate.assess)) fail('assess must name the assessing skill');
  const label = config.labels?.admitted || DEFAULT_ADMISSION_LABEL;
  const stageLabels = {};
  if (gate.labels !== undefined) {
    const named = gate.labels;
    if (typeof named !== 'object' || named === null || Array.isArray(named)) fail('labels must be an object');
    // A stage label is removed whenever another verdict stands, so it must never be a label anything else reads.
    const taken = new Set([label, config.issues.label, ...Object.values(config.labels ?? {})].filter(Boolean));
    for (const [key, name] of Object.entries(named)) {
      if (!STAGE_LABELS.includes(key)) fail(`unknown key labels.${key}; the stage labels are ${STAGE_LABELS.join(', ')}`);
      if (typeof name !== 'string' || !name) fail(`labels.${key} must be a label name`);
      if (taken.has(name)) fail(`labels.${key} ${name} is already a label the pipeline reads`);
      taken.add(name);
    }
    Object.assign(stageLabels, named);
  }
  return { roles, label, screen, assess: gate.assess ?? null, stageLabels };
}

/**
 * The deterministic checks: text a human reader does not see, or that an agent should never act on as
 * written. Each finding is `flag` unless `screen.deterministic` sets it to `reject` or `off`.
 */
export const TEXT_CHECKS = {
  hiddenComment: (text) => /<!--[\s\S]*?\S[\s\S]*?-->/.test(text),
  invisibleCharacters: (text) => /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/u.test(text),
  encodedPayload: (text) => /[A-Za-z0-9+/=_-]{200,}/.test(text),
  pipeToShell: (text) => /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z|da)?sh\b|\b(iex|Invoke-Expression)\b/i.test(text),
  secretLike: (text) => /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{36,}|\bgithub_pat_[A-Za-z0-9_]{20,}|\bAKIA[0-9A-Z]{16}\b|\bsk-[A-Za-z0-9_-]{20,}|\bxox[abprs]-[A-Za-z0-9-]{10,}/.test(text),
};

/** The deterministic findings for one text: `[{ check, level }]`. */
export function textFindings(text, deterministic = {}) {
  return Object.entries(TEXT_CHECKS)
    .map(([check, matches]) => ({ check, level: deterministic[check] ?? 'flag', hit: matches(text) }))
    .filter((item) => item.hit && item.level !== 'off')
    .map(({ check, level }) => ({ check, level }));
}

/** The request one model gets: the text as data, and one yes/no question per check. */
export function modelRequest(model, issue, checks) {
  const questions = Object.fromEntries(Object.entries(checks.checks).map(([name, check]) => [name, { instructions: check.instructions, true: check.true, false: check.false }]));
  return { model, preamble: checks.preamble, text: `Title: ${issue.title}\n\n${issue.body ?? ''}`, checks: questions };
}

/**
 * Per check the highest probability any model gave, and the level the thresholds give it. A check no
 * model answered with a probability counts as a flag, never as safe.
 */
export function modelFindings(responses, checks, thresholds) {
  const scores = {};
  const findings = [];
  for (const name of Object.keys(checks.checks)) {
    const answered = responses.map((response) => response?.answers?.[name]).filter((p) => typeof p === 'number' && p >= 0 && p <= 1);
    if (answered.length === 0) { scores[name] = null; findings.push({ check: name, level: 'flag' }); continue; }
    const p = Math.max(...answered);
    scores[name] = Math.round(p * 1000) / 1000;
    if (p >= thresholds.reject) findings.push({ check: name, level: 'reject' });
    else if (p >= thresholds.flag) findings.push({ check: name, level: 'flag' });
  }
  return { scores, findings };
}

/** The worst level among findings: `pass` without any. */
export function worst(findings) {
  return findings.reduce((level, item) => (LEVELS.indexOf(item.level) > LEVELS.indexOf(level) ? item.level : level), 'pass');
}

/** A verdict comment's marker, `{ stage, digest, verdict }`, or null; it counts only with the note marker. */
export function gateMarker(body) {
  const text = body ?? '';
  const match = new RegExp(`<!-- ${GATE_MARKER} (screen|assess) ([0-9a-f]{12}) (\\S+) -->`).exec(text);
  return match && text.includes(NOTE) ? { stage: match[1], digest: match[2], verdict: match[3] } : null;
}

/**
 * The verdicts among an issue's comments `[{ author, body, createdAt }]`: only those whose author
 * `counts(author)` - the pipeline's own account, or one holding a gate role - so anyone else's comment
 * carrying the marker, a write-only collaborator's included, is no verdict. `counts` is asked only for
 * the authors of marked comments.
 */
export function gateVerdicts(comments, counts) {
  return (comments ?? []).flatMap((comment) => {
    const marker = gateMarker(comment.body);
    return marker && comment.author && counts(comment.author) ? [{ ...marker, at: comment.createdAt }] : [];
  });
}

/**
 * Where an issue stands in the gate: `{ digest, step, reason, role, judged }`, step one of `screen` or
 * `assess` (that stage has not judged this text), `rejected` (the screen rejected an outside author's
 * text: only a new text is judged again), `wait` (the admission label is missing or void) and
 * `admitted`. Input: `digest` of the current text, `role` the author's repository role, `admission` the
 * latest application of the admission label `{ at, role }` or null, `editedAt` the latest edit of the
 * text or title or null, `verdicts` from `gateVerdicts`.
 * `judged` holds the newest verdict of each configured stage on the current text, `{ screen?, assess? }`.
 */
export function gateDecision({ digest, role, admission, editedAt, verdicts }, settings) {
  const roleAuthor = settings.roles.includes(role);
  const current = (stage) => verdicts.filter((v) => v.stage === stage && v.digest === digest).sort((a, b) => ms(a.at) - ms(b.at)).at(-1);
  const judged = {};
  if (settings.screen && current('screen')) judged.screen = current('screen').verdict;
  if (settings.assess && current('assess')) judged.assess = current('assess').verdict;
  const out = (step, reason) => ({ digest, step, reason, role: role ?? 'none', judged });
  // Why the admission label does not admit what was judged at `since`, or null when it does.
  const voids = (since) => {
    if (!admission) return `${settings.label} is not applied`;
    if (!settings.roles.includes(admission.role)) return `${settings.label} was applied by a ${admission.role ?? 'unknown'} account, not ${settings.roles.join(' or ')}`;
    if (since && ms(admission.at) < ms(since)) return `${settings.label} was applied before the verdict it must admit`;
    if (editedAt && ms(editedAt) >= ms(admission.at)) return `the text was edited after ${settings.label} was applied`;
    return null;
  };
  let since = null;
  if (settings.screen) {
    const screen = current('screen');
    if (!screen) return out('screen', 'the screen has not judged this text');
    since = screen.at;
    if (screen.verdict === 'reject' && !roleAuthor) return out('rejected', 'the screen rejected this text; a new text is judged again');
    if (screen.verdict !== 'pass') {
      const why = voids(screen.at);
      if (why) return out('wait', `screen ${screen.verdict}: ${why}`);
    }
  }
  if (settings.assess) {
    const assessed = current('assess');
    if (!assessed) return out('assess', 'the assessment has not judged this text');
    since = assessed.at;
    if (roleAuthor && assessed.verdict === 'fit') return out('admitted', `opened by a ${role}, assessed fit`);
    const why = voids(assessed.at);
    return why ? out('wait', `assessment ${assessed.verdict}: ${why}`) : out('admitted', `${settings.label} applied after the assessment (${assessed.verdict})`);
  }
  if (roleAuthor) return out('admitted', `opened by a ${role}`);
  const why = voids(since);
  return why ? out('wait', why) : out('admitted', `${settings.label} applied by a ${admission.role}`);
}

const named = (findings, scores = {}) => findings.map(({ check }) => (scores[check] == null ? `\`${check}\`` : `\`${check}\` ${scores[check]}`)).join(', ');
const footer = (stage, digest, verdict) => `\n\n<!-- ${GATE_MARKER} ${stage} ${digest} ${verdict} -->\n${NOTE}\n`;

/** The screen's verdict comment: check names and probabilities only, nothing quoted from the issue. */
export function screenComment({ digest, verdict, findings, scores, unjudged, next }) {
  const listed = findings.length > 0 ? ` (${named(findings, scores)})` : '';
  const head = unjudged
    ? `Issue screen: **reject** - ${unjudged}, so this text was not judged.`
    : `Issue screen: **${verdict}**${listed}.`;
  return `${head} ${next}${footer('screen', digest, verdict)}`;
}

/** The assessment's verdict comment; its summary only for an author holding a gate role, whose text cannot steer it unseen. */
export function assessComment({ digest, verdict, concerns, summary, roleAuthor, next }) {
  const listed = concerns.length > 0 ? ` (${concerns.map((c) => `\`${c}\``).join(', ')})` : '';
  const detail = roleAuthor && summary ? `\n\n${summary}` : '';
  return `Issue assessment: **${verdict}**${listed}. ${next}${detail}${footer('assess', digest, verdict)}`;
}

/** What follows a verdict, for the owner: the step the gate takes next. */
export function nextStep(stage, verdict, roleAuthor, settings) {
  const wait = `Waits for \`${settings.label}\`, applied after this comment by an account with the ${settings.roles.join(' or ')} role.`;
  if (stage === 'screen') {
    if (verdict === 'reject' && !roleAuthor) return 'Not taken into the pipeline; someone holding a gate role can restate it in an issue of their own.';
    if (verdict !== 'pass') return wait;
    if (settings.assess) return 'Next: the assessment.';
  } else if (verdict === 'fit' && roleAuthor) return 'Admitted to the queue.';
  return roleAuthor && stage === 'screen' ? 'Admitted to the queue.' : wait;
}

/**
 * The stage label key for the current text's verdicts (`gate.judged`): the worst any stage gave, so an
 * assessment's `fit` never hides the screen's `flag`; null before any stage judged this text.
 */
export function stageOf(judged) {
  const keys = Object.values(judged ?? {}).map((verdict) => STAGE_OF[verdict]).filter(Boolean);
  return keys.length === 0 ? null : keys.reduce((a, b) => (STAGE_LABELS.indexOf(b) > STAGE_LABELS.indexOf(a) ? b : a));
}

/**
 * After a verdict: the question label stands exactly while the issue waits for the admission label, and
 * a standing admission label the gate now finds void is removed, so the owner can apply it again (a
 * label applied while it stands records nothing). With `issueGate.labels`, exactly the stage label of
 * the current verdict stands (`stageOf`); every other configured one goes.
 */
export function reconcile(issue, settings, labels) {
  const add = [];
  const remove = [];
  const waits = issue.gate?.step === 'wait';
  if (waits && !issue.labels.includes(labels.question)) add.push(labels.question);
  if (!waits && issue.labels.includes(labels.question)) remove.push(labels.question);
  if (waits && issue.labels.includes(settings.label)) remove.push(settings.label);
  const stages = settings.stageLabels ?? {};
  const want = stages[stageOf(issue.gate?.judged)] ?? null;
  if (want && !issue.labels.includes(want)) add.push(want);
  for (const name of Object.values(stages)) if (name !== want && issue.labels.includes(name)) remove.push(name);
  return { add, remove };
}

function writeLabels(n, issue, settings, config, forge) {
  const { add, remove } = reconcile(issue, settings, config.labels);
  if (add.length + remove.length > 0) forge(['issue', 'edit', String(n), ...add.flatMap((l) => ['--add-label', l]), ...remove.flatMap((l) => ['--remove-label', l])]);
}

/** Re-reads the issue for a stage: the issue, or the reason it is not this stage's to judge now. */
function readFor(stage, n, digest, forge) {
  const issue = forge(['issue', 'view', String(n)]);
  if (issue.state !== 'open') return { skip: `#${n} is ${issue.state}` };
  if (!issue.gate) return { skip: `#${n}: operator_config sets no issueGate` };
  if (issue.gate.step !== stage) return { skip: `#${n} waits for ${issue.gate.step}, not ${stage}: ${issue.gate.reason}` };
  if (digest && issue.gate.digest !== digest) return { skip: `#${n} was edited since it was asked for (${digest} -> ${issue.gate.digest})` };
  return { issue };
}

/**
 * The screen operation for issue `n`. `ask(request)` answers one model's response; `used()` counts
 * today's model screens of outside issues and `count()` records one - both null by hand, where no
 * daily limit applies.
 */
export async function runScreen({ n, digest, config, settings, forge, comment, ask, used = null, count = null, now = new Date() }) {
  const read = readFor('screen', n, digest, forge);
  if (read.skip) return { status: 'noop', message: read.skip };
  const { issue } = read;
  const roleAuthor = settings.roles.includes(issue.gate.role);
  const findings = textFindings(`${issue.title}\n\n${issue.body}`, settings.screen.deterministic);
  let scores = {};
  let unjudged = null;
  if (settings.screen.models.length > 0) {
    // The limit guards an unattended pipeline against a flood from outside; an author holding a gate role is always judged.
    if (!roleAuthor && used && used() >= settings.screen.dailyLimit) {
      unjudged = `the daily limit of ${settings.screen.dailyLimit} screens was reached`;
    } else {
      const checks = JSON.parse(readFileSync(settings.screen.checks, 'utf8'));
      const responses = [];
      for (const model of settings.screen.models) responses.push(await ask(modelRequest(model, issue, checks)));
      const judged = modelFindings(responses, checks, settings.screen.thresholds);
      scores = judged.scores;
      findings.push(...judged.findings);
      if (!roleAuthor && count) count();
    }
  }
  const verdict = unjudged ? 'reject' : worst(findings);
  const next = unjudged ? nextStep('screen', 'reject', false, settings) : nextStep('screen', verdict, roleAuthor, settings);
  const posted = comment(n, screenComment({ digest: issue.gate.digest, verdict, findings, scores, unjudged, next }));
  const after = forge(['issue', 'view', String(n)]);
  writeLabels(n, after, settings, config, forge);
  return { status: 'done', evidence: [posted.url], message: `#${n}: screen ${verdict}${findings.length ? ` (${findings.map((f) => f.check).join(', ')})` : ''}; ${after.gate.step}` };
}

/** The assessment's findings as the schema (references/issue-assess.schema.json) gives them, or a thrown reason. */
export function assessFindings(output) {
  if (!ASSESS_VERDICTS.includes(output?.verdict)) throw new Error(`assessment verdict ${JSON.stringify(output?.verdict)} is not one of ${ASSESS_VERDICTS.join(', ')}`);
  const concerns = Array.isArray(output.concerns) ? output.concerns.filter((c) => typeof c === 'string' && /^[a-z-]{1,32}$/.test(c)) : [];
  return { verdict: output.verdict, concerns, summary: String(output.summary ?? '').slice(0, 1500) };
}

/** The assess-verdict operation: posts the assessment job's findings for the text it judged. */
export function runAssessVerdict({ n, digest, output, config, settings, forge, comment }) {
  const findings = assessFindings(output);
  const read = readFor('assess', n, digest, forge);
  if (read.skip) return { status: 'noop', message: read.skip };
  const { issue } = read;
  const roleAuthor = settings.roles.includes(issue.gate.role);
  const next = nextStep('assess', findings.verdict, roleAuthor, settings);
  const posted = comment(n, assessComment({ digest: issue.gate.digest, ...findings, roleAuthor, next }));
  const after = forge(['issue', 'view', String(n)]);
  writeLabels(n, after, settings, config, forge);
  return { status: 'done', evidence: [posted.url], message: `#${n}: assessment ${findings.verdict}; ${after.gate.step}` };
}

/** Runs the screen command for one model request: the request on stdin, the response JSON on stdout. */
export function commandAsk(command, run = spawnSync) {
  return (request) => {
    const result = run(command, { shell: true, input: JSON.stringify(request), encoding: 'utf8', timeout: 120_000, maxBuffer: 1 << 20 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`screen command failed for ${request.model} (exit ${result.status}): ${String(result.stderr ?? '').trim().slice(0, 300)}`);
    return JSON.parse(result.stdout);
  };
}

function forgeCall(args) {
  return JSON.parse(execFileSync(process.execPath, [FORGE, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));
}

function postComment(n, body) {
  const dir = mkdtempSync(join(tmpdir(), 'issue-gate-'));
  try {
    writeFileSync(join(dir, 'body.md'), body);
    return forgeCall(['issue', 'comment', String(n), '--body-file', join(dir, 'body.md')]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const operatorCli = (args, input) => execFileSync('operator', args, { encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'inherit'], shell: process.platform === 'win32' });

async function main() {
  if (process.argv.includes('--describe')) {
    process.stdout.write('{"contract": 1}\n');
    return;
  }
  const [stage, ...rest] = process.argv.slice(2);
  const runtime = Boolean(process.env.OPERATOR_INPUT);
  const input = runtime ? (JSON.parse(readFileSync(process.env.OPERATOR_INPUT, 'utf8')).input ?? {}) : { issue: Number(rest[0]), output: rest[1] };
  let result;
  try {
    // The forge script, which this one calls, checks the whole configuration; this one reads only the gate.
    if (!process.env.OPERATOR_CONFIG) throw new Error('OPERATOR_CONFIG must name the operator configuration file (profile operator_config): issueGate is required');
    const config = JSON.parse(readFileSync(process.env.OPERATOR_CONFIG, 'utf8'));
    const settings = gateSettings(config, dirname(resolve(process.env.OPERATOR_CONFIG)));
    if (!settings) throw new Error('operator_config sets no issueGate');
    const n = Number(input.issue);
    if (!Number.isInteger(n) || n < 1) throw new Error('an issue number is required');
    if (stage === 'screen') {
      if (!settings.screen) throw new Error('issueGate sets no screen');
      const day = new Date().toISOString().slice(0, 10);
      result = await runScreen({
        n, digest: input.digest, config, settings, forge: forgeCall, comment: postComment,
        ask: commandAsk(settings.screen.command),
        used: runtime ? () => JSON.parse(operatorCli(['state', 'list', CALLS, '--prefix', `${day}/`])).length : null,
        count: runtime ? () => operatorCli(['state', 'put', CALLS, `${day}/${n}/${input.digest ?? 'any'}`], JSON.stringify({ at: new Date().toISOString() })) : null,
      });
    } else if (stage === 'assess-verdict') {
      result = runAssessVerdict({ n, digest: input.digest, output: JSON.parse(readFileSync(input.output, 'utf8')), config, settings, forge: forgeCall, comment: postComment });
    } else {
      throw new Error('usage: issue-gate.mjs screen [<n>] | assess-verdict [<n> <findings file>]');
    }
  } catch (error) {
    result = { status: 'failed', failure: { reason: String(error?.message ?? error).split('\n')[0].slice(0, 500), retryable: !/issueGate|usage|required|verdict/.test(String(error?.message)) } };
  }
  const text = `${JSON.stringify({ contract: 1, ...result }, null, 2)}\n`;
  if (runtime) writeFileSync(process.env.OPERATOR_RESULT, text);
  else process.stdout.write(text);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
