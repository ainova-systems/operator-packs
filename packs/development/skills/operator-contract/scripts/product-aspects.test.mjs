import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aspectLabels, aspectSettings, productVerdict, readAspects } from './product-aspects.mjs';

const ASPECTS = { architecture: 'ai:architecture-ok', ux: 'ai:ux-ok', compatibility: 'ai:compatibility-ok' };
const LABELS = { processing: 'ai:processing', accepted: 'owner:accepted', question: 'owner:question' };
const config = (productAspects, over = {}) => ({ labels: { ...LABELS, productAspects }, ...over });
const SETTINGS = aspectSettings(config(ASPECTS));
const findings = (...aspects) => readAspects({ verdict: 'APPROVE', aspects });

test('unset, the product review writes only labels.approved: no aspect label is set or cleared', () => {
  assert.equal(aspectSettings({ labels: LABELS }), null);
  assert.deepEqual(aspectLabels(null, findings({ name: 'architecture', verdict: 'pass' })), { set: [], clear: [] });
});

test('each passed aspect gets its label; a failed one and one not judged this time are cleared', () => {
  const { set, clear } = aspectLabels(SETTINGS, findings(
    { name: 'architecture', verdict: 'pass', note: 'Fits the module boundaries.' },
    { name: 'ux', verdict: 'fail', note: 'The empty state is missing.' },
  ));
  assert.deepEqual(set, ['ai:architecture-ok']);
  assert.deepEqual(clear, ['ai:ux-ok', 'ai:compatibility-ok'], 'compatibility was not judged on this head');
  // A report without aspects clears every aspect label an earlier head earned.
  assert.deepEqual(aspectLabels(SETTINGS, readAspects({ verdict: 'RETURN' })), { set: [], clear: Object.values(ASPECTS) });
  // An aspect the configuration names no label for writes nothing; a fail outranks a pass of the same aspect.
  assert.deepEqual(aspectLabels(SETTINGS, findings({ name: 'security', verdict: 'pass' }, { name: 'ux', verdict: 'pass' }, { name: 'ux', verdict: 'fail' })),
    { set: [], clear: Object.values(ASPECTS) });
});

test('ai:approved means every configured aspect passed: an APPROVE with one failed or unjudged is a RETURN', () => {
  const pass = (name) => ({ name, verdict: 'pass' });
  const all = productVerdict(SETTINGS, { verdict: 'APPROVE', route: 'none', aspects: [pass('architecture'), pass('ux'), pass('compatibility')] });
  assert.deepEqual([all.verdict, all.overruled, all.set.length, all.clear], ['APPROVE', false, 3, []]);
  // The reviewer approved although an aspect failed: overruled to development, and only the passed labels stand.
  const failed = productVerdict(SETTINGS, { verdict: 'APPROVE', route: 'none', aspects: [pass('architecture'), { name: 'ux', verdict: 'fail' }, pass('compatibility')] });
  assert.deepEqual([failed.verdict, failed.route, failed.overruled, failed.failed, failed.missing], ['RETURN', 'development', true, ['ux'], []]);
  assert.deepEqual([failed.set, failed.clear], [['ai:architecture-ok', 'ai:compatibility-ok'], ['ai:ux-ok']]);
  // An aspect without a verdict is never read as passed: the owner decides on a review of the same head.
  const missing = productVerdict(SETTINGS, { verdict: 'APPROVE', route: 'none', aspects: [pass('architecture'), pass('ux')] });
  assert.deepEqual([missing.verdict, missing.route, missing.missing], ['RETURN', 'owner', ['compatibility']]);
  assert.match(missing.owner_question, /without a verdict on `compatibility`/);
  assert.equal(productVerdict(SETTINGS, { verdict: 'APPROVE', route: 'none' }).missing.length, 3, 'no aspects at all');
  // A RETURN keeps the reviewer's route, and without the setting an APPROVE stands as before.
  const returned = productVerdict(SETTINGS, { verdict: 'RETURN', route: 'plan', aspects: [] });
  assert.deepEqual([returned.verdict, returned.route, returned.overruled], ['RETURN', 'plan', false]);
  assert.deepEqual([productVerdict(null, { verdict: 'APPROVE', route: 'none' }).verdict, productVerdict(null, { verdict: 'APPROVE' }).overruled], ['APPROVE', false]);
});

test('a label another role names, the queue label, a stage label, or a shared one is refused', () => {
  assert.throws(() => aspectSettings(config({ product: 'ai:approved' })), /already a label/, 'the product review factor at its default');
  assert.throws(() => aspectSettings(config({ ux: 'ai:ux-approved' })), /ux ai:ux-approved is already a label/, 'the UX review factor at its default');
  assert.throws(() => aspectSettings(config({ ux: 'ai:ux-approved' }, { labels: { ...LABELS, uxApproved: 'ui:ok', productAspects: { ux: 'ui:ok' } } })), /already a label/);
  assert.throws(() => aspectSettings(config({ ux: 'pipeline:queue' }, { issues: { source: 'I', label: 'pipeline:queue' } })), /already a label/);
  assert.throws(() => aspectSettings(config({ ux: 'operator:flagged' }, { issueGate: { labels: { flagged: 'operator:flagged' } } })), /already a label/);
  assert.throws(() => aspectSettings(config({ ux: 'aspect:ok', architecture: 'aspect:ok' })), /architecture aspect:ok is already/);
  assert.throws(() => aspectSettings(config({ UX: 'ai:ux-ok' })), /lower-case name/);
  assert.throws(() => aspectSettings(config({ ux: '' })), /ux must be a label name/);
  assert.throws(() => aspectSettings(config([])), /must be an object/);
});

test('the findings\' aspects must be named pass or fail verdicts', () => {
  assert.deepEqual(readAspects({}), []);
  assert.deepEqual(readAspects({ aspects: [{ name: 'ux', verdict: 'pass' }] }), [{ name: 'ux', verdict: 'pass', note: '' }]);
  assert.throws(() => readAspects({ aspects: {} }), /must be a list/);
  assert.throws(() => readAspects({ aspects: [{ name: 'ux', verdict: 'ok' }] }), /verdict must be pass or fail/);
  assert.throws(() => readAspects({ aspects: [{ verdict: 'pass' }] }), /name must be/);
});

test('the script prints the labels to set and clear for one findings file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'product-aspects-'));
  try {
    writeFileSync(join(dir, 'config.json'), JSON.stringify(config(ASPECTS)));
    writeFileSync(join(dir, 'findings.json'), JSON.stringify({ verdict: 'APPROVE', aspects: [{ name: 'compatibility', verdict: 'pass' }] }));
    const script = join(dirname(fileURLToPath(import.meta.url)), 'product-aspects.mjs');
    const run = spawnSync(process.execPath, [script, join(dir, 'findings.json')], { encoding: 'utf8', env: { ...process.env, OPERATOR_CONFIG: join(dir, 'config.json') } });
    assert.equal(run.status, 0, run.stderr);
    const result = JSON.parse(run.stdout);
    assert.deepEqual([result.verdict, result.route, result.set, result.clear], ['RETURN', 'owner', ['ai:compatibility-ok'], ['ai:architecture-ok', 'ai:ux-ok']]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
