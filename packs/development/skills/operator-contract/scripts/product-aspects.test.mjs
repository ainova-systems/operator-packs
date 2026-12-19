import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aspectSettings, aspectTable, productVerdict, readAspects } from './product-aspects.mjs';

const ASPECTS = ['architecture', 'ux', 'compatibility'];
const HEAD = 'head: 0123abc - body: 456def';
const report = (verdict) => `## Product review (change) - ${verdict}\n${HEAD}\n\nThe change fits.`;
const pass = (name, note = '') => ({ name, verdict: 'pass', note });
const approve = (...aspects) => ({ verdict: 'APPROVE', route: 'none', owner_question: '', report: report('APPROVE'), aspects });

test('unset, nothing changes: no aspect list is read', () => {
  assert.equal(aspectSettings({}), null);
  assert.equal(aspectSettings({ productReview: {} }), null);
  assert.deepEqual(aspectSettings({ productReview: { aspects: ASPECTS } }), ASPECTS);
});

test('an APPROVE with every configured aspect passed stands, with the aspects as a table in the report', () => {
  const result = productVerdict(ASPECTS, approve(pass('architecture', 'Fits the module boundaries.'), pass('ux'), pass('compatibility', 'Old | new configs both load')));
  assert.deepEqual([result.verdict, result.route, result.overruled, result.failed, result.missing], ['APPROVE', 'none', false, [], []]);
  assert.equal(result.report.split('\n').slice(0, 2).join('\n'), `## Product review (change) - APPROVE\n${HEAD}`);
  assert.match(result.report, /\| Aspect \| Verdict \| Note \|\n\|---\|---\|---\|\n\| architecture \| pass \| Fits the module boundaries\. \|\n\| ux \| pass \| {2}\|\n\| compatibility \| pass \| Old \\\| new configs both load \|/);
  assert.match(result.report, /The change fits\.$/);
});

test('an APPROVE with a failed aspect is recorded as a RETURN to development, so ai:approved is never written', () => {
  const result = productVerdict(ASPECTS, approve(pass('architecture'), { name: 'ux', verdict: 'fail', note: 'The empty state is missing.' }, pass('compatibility')));
  assert.deepEqual([result.verdict, result.route, result.overruled, result.failed], ['RETURN', 'development', true, ['ux']]);
  assert.match(result.report, /^## Product review \(change\) - RETURN\n/);
  assert.match(result.report, /\| ux \| fail \| The empty state is missing\. \|/);
  assert.match(result.report, /- Aspect `ux` failed, so the review cannot approve this head\./);
  // A fail outranks a pass of the same aspect.
  assert.deepEqual(productVerdict(ASPECTS, approve(...ASPECTS.map((n) => pass(n)), { name: 'ux', verdict: 'fail' })).failed, ['ux']);
});

test('an APPROVE with an aspect missing is a RETURN to the owner, never read as passed', () => {
  const result = productVerdict(ASPECTS, approve(pass('architecture'), pass('ux')));
  assert.deepEqual([result.verdict, result.route, result.missing], ['RETURN', 'owner', ['compatibility']]);
  assert.match(result.owner_question, /without a verdict on `compatibility`/);
  assert.match(result.report, /\| compatibility \| none \| {2}\|/);
  assert.deepEqual(productVerdict(ASPECTS, approve()).missing, ASPECTS, 'no aspects at all');
});

test('a RETURN keeps the reviewer\'s route and question', () => {
  const result = productVerdict(ASPECTS, { verdict: 'RETURN', route: 'plan', owner_question: '', report: report('RETURN'), aspects: [pass('ux')] });
  assert.deepEqual([result.verdict, result.route, result.overruled], ['RETURN', 'plan', false]);
  assert.doesNotMatch(result.report, /cannot approve/);
});

test('the aspect list and the findings\' aspects are checked', () => {
  assert.throws(() => aspectSettings({ productReview: { aspects: ['arch', 'UX'] } }), /"UX" must be a lower-case name/);
  assert.throws(() => aspectSettings({ productReview: { aspects: [] } }), /must list aspect names/);
  assert.throws(() => aspectSettings({ productReview: { aspects: ['ux', 'ux'] } }), /must not repeat/);
  assert.throws(() => aspectSettings({ productReview: { labels: {} } }), /unknown key labels/);
  assert.deepEqual(readAspects({}), []);
  assert.throws(() => readAspects({ aspects: {} }), /must be a list/);
  assert.throws(() => readAspects({ aspects: [{ name: 'ux', verdict: 'ok' }] }), /verdict must be pass or fail/);
  assert.equal(aspectTable(['ux'], []).split('\n').at(-1), '| ux | none |  |');
});

test('the script answers the recorded verdict and the report for one findings file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'product-aspects-'));
  try {
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ productReview: { aspects: ASPECTS } }));
    writeFileSync(join(dir, 'findings.json'), JSON.stringify(approve(pass('architecture'), { name: 'compatibility', verdict: 'fail' })));
    const script = join(dirname(fileURLToPath(import.meta.url)), 'product-aspects.mjs');
    const run = spawnSync(process.execPath, [script, join(dir, 'findings.json')], { encoding: 'utf8', env: { ...process.env, OPERATOR_CONFIG: join(dir, 'config.json') } });
    assert.equal(run.status, 0, run.stderr);
    const result = JSON.parse(run.stdout);
    assert.deepEqual([result.verdict, result.route, result.failed, result.missing], ['RETURN', 'development', ['compatibility'], ['ux']]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
