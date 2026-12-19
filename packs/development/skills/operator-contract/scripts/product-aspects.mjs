#!/usr/bin/env node
// Product aspect labels (operator-contract > Product review): with `operator_config`
// `labels.productAspects` set, the product review's findings may carry per-aspect verdicts, and
// `operator-product-review` shows each aspect that passed at the reviewed head as its label. The labels
// are a view of one report about one head: discovery and the merge read only `labels.approved`.
//
//   product-aspects.mjs <findings file>   { set: [label], clear: [label] }
//
// `set` names the label of every configured aspect the findings pass; `clear` every other configured
// one - failed, or not judged this time. The skill writes each through profile `forge_cli factor
// set|clear`, so a label already standing or already absent is simply written again.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The label names every other role resolves to when the configuration leaves them unset. */
const ROLE_DEFAULTS = { approved: 'ai:approved', uxApproved: 'ai:ux-approved', admitted: 'owner:admitted' };
const ASPECT_NAME = /^[a-z][a-z0-9-]*$/;
const VERDICTS = ['pass', 'fail'];

/**
 * `labels.productAspects` as `{ <aspect>: <label> }`, or null when unset; throws naming the first value it
 * cannot use. A label is refused when another role already names it (`labels.approved` and
 * `labels.uxApproved` included, at their defaults), when two aspects share it, or when it is the queue
 * label or an issue gate stage label: one label, one writer.
 */
export function aspectSettings(config) {
  const aspects = config?.labels?.productAspects;
  if (aspects === undefined || aspects === null) return null;
  const fail = (what) => { throw new Error(`labels.productAspects: ${what} (references/operator-config.md)`); };
  if (typeof aspects !== 'object' || Array.isArray(aspects)) fail('must be an object');
  const roles = { ...ROLE_DEFAULTS, ...config.labels };
  delete roles.productAspects;
  const taken = new Set([...Object.values(roles), config.issues?.label, ...Object.values(config.issueGate?.labels ?? {})].filter((name) => typeof name === 'string' && name));
  for (const [aspect, label] of Object.entries(aspects)) {
    if (!ASPECT_NAME.test(aspect)) fail(`aspect ${JSON.stringify(aspect)} must be a lower-case name`);
    if (typeof label !== 'string' || !label) fail(`${aspect} must be a label name`);
    if (taken.has(label)) fail(`${aspect} ${label} is already a label the pipeline reads or writes`);
    taken.add(label);
  }
  return { ...aspects };
}

/** The findings' `aspects`, `[{ name, verdict: pass|fail, note? }]`; none when absent. Throws on any other shape. */
export function readAspects(findings) {
  const aspects = findings?.aspects;
  if (aspects === undefined || aspects === null) return [];
  if (!Array.isArray(aspects)) throw new Error('aspects must be a list');
  return aspects.map((item, index) => {
    if (typeof item?.name !== 'string' || !ASPECT_NAME.test(item.name)) throw new Error(`aspects[${index}].name must be a lower-case name`);
    if (!VERDICTS.includes(item.verdict)) throw new Error(`aspects[${index}].verdict must be pass or fail`);
    return { name: item.name, verdict: item.verdict, note: typeof item.note === 'string' ? item.note : '' };
  });
}

/**
 * The aspect labels to write for one report: an aspect's label is set only when the findings pass it and
 * none fails it; every other configured label is cleared. An aspect the configuration names no label for
 * writes nothing.
 */
export function aspectLabels(settings, aspects) {
  if (!settings) return { set: [], clear: [] };
  const passed = new Set(aspects.filter((a) => a.verdict === 'pass').map((a) => a.name));
  for (const a of aspects) if (a.verdict === 'fail') passed.delete(a.name);
  const set = [];
  const clear = [];
  for (const [aspect, label] of Object.entries(settings)) (passed.has(aspect) ? set : clear).push(label);
  return { set, clear };
}

function main() {
  const [file] = process.argv.slice(2);
  if (!file) throw new Error('usage: product-aspects.mjs <findings file>');
  if (!process.env.OPERATOR_CONFIG) throw new Error('OPERATOR_CONFIG must name the operator configuration file (profile operator_config)');
  const config = JSON.parse(readFileSync(process.env.OPERATOR_CONFIG, 'utf8'));
  const result = aspectLabels(aspectSettings(config), readAspects(JSON.parse(readFileSync(file, 'utf8'))));
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(2);
  }
}
