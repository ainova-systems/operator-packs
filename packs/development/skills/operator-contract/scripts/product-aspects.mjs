#!/usr/bin/env node
// Product review aspects (operator-contract > Product review, *Every aspect*): with `operator_config`
// `productReview.aspects` set, the product review judges each named aspect, `pass` or `fail`, and no
// aspect is ignorable: `ai:approved` means every configured aspect passed at that head, so an APPROVE
// with an aspect failed or not judged is recorded as a RETURN. The aspects are parts of one stage's
// verdict, so they live in its report as a table, never as labels.
//
//   product-aspects.mjs <findings file>
//     { verdict, route, owner_question, failed: [aspect], missing: [aspect], overruled, report }
//
// `operator-product-review` posts `report` and records `verdict`, `route` and `owner_question`.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ASPECT_NAME = /^[a-z][a-z0-9-]*$/;
const VERDICTS = ['pass', 'fail'];
const REVIEW_KEYS = ['aspects'];

/** `productReview.aspects`, the configured aspect names in order, or null when unset; throws naming the first value it cannot use. */
export function aspectSettings(config) {
  const review = config?.productReview;
  if (review === undefined || review === null) return null;
  const fail = (what) => { throw new Error(`productReview: ${what} (references/operator-config.md)`); };
  if (typeof review !== 'object' || Array.isArray(review)) fail('must be an object');
  for (const key of Object.keys(review)) if (!REVIEW_KEYS.includes(key)) fail(`unknown key ${key}`);
  if (review.aspects === undefined) return null;
  const aspects = review.aspects;
  if (!Array.isArray(aspects) || aspects.length === 0) fail('aspects must list aspect names');
  for (const name of aspects) if (typeof name !== 'string' || !ASPECT_NAME.test(name)) fail(`aspect ${JSON.stringify(name)} must be a lower-case name, written in full`);
  if (new Set(aspects).size !== aspects.length) fail('aspects must not repeat a name');
  return [...aspects];
}

/** The findings' `aspects`, `[{ name, verdict: pass|fail, note }]`; none when absent. Throws on any other shape. */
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

/** One configured aspect's verdict: a `fail` anywhere outranks a `pass`; null when none was given. */
function verdictOf(aspects, name) {
  const given = aspects.filter((a) => a.name === name);
  return given.find((a) => a.verdict === 'fail') ?? given[0] ?? null;
}

const cell = (text) => String(text ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();

/** The aspect table for the report: one row per configured aspect, `none` where the review gave no verdict. */
export function aspectTable(configured, aspects) {
  const rows = configured.map((name) => {
    const given = verdictOf(aspects, name);
    return `| ${name} | ${given ? given.verdict : 'none'} | ${cell(given?.note)} |`;
  });
  return ['| Aspect | Verdict | Note |', '|---|---|---|', ...rows].join('\n');
}

/**
 * The verdict the poster records and the report it posts. The reviewer's verdict stands unless it is
 * `APPROVE` while a configured aspect failed or has no verdict: then `RETURN` (`overruled`), to
 * `development` when an aspect failed, otherwise to the owner, whose answer has the head reviewed again.
 * The report keeps the reviewer's text after its first two lines; the aspect table, and for an overruled
 * approval one finding per aspect not passed, follow the `head:` line.
 */
export function productVerdict(configured, findings) {
  const aspects = readAspects(findings);
  const failed = configured.filter((name) => verdictOf(aspects, name)?.verdict === 'fail');
  const missing = configured.filter((name) => !verdictOf(aspects, name));
  const overruled = findings?.verdict === 'APPROVE' && failed.length + missing.length > 0;
  const verdict = overruled ? 'RETURN' : findings?.verdict;
  const route = overruled ? (failed.length > 0 ? 'development' : 'owner') : (findings?.route ?? 'none');
  const owner_question = overruled
    ? (failed.length > 0 ? '' : `The product review approved this head without a verdict on ${missing.map((m) => `\`${m}\``).join(', ')}, and every configured aspect must pass for \`ai:approved\`. Review it again?`)
    : (findings?.owner_question ?? '');
  const [, head = '', ...rest] = String(findings?.report ?? '').split('\n');
  const notes = overruled
    ? ['', ...failed.map((name) => `- Aspect \`${name}\` failed, so the review cannot approve this head.`), ...missing.map((name) => `- Aspect \`${name}\` has no verdict, so the review cannot approve this head.`)]
    : [];
  const report = [`## Product review (change) - ${verdict}`, head, '', aspectTable(configured, aspects), ...notes, ...rest].join('\n');
  return { verdict, route, owner_question, failed, missing, overruled, report };
}

function main() {
  const [file] = process.argv.slice(2);
  if (!file) throw new Error('usage: product-aspects.mjs <findings file>');
  if (!process.env.OPERATOR_CONFIG) throw new Error('OPERATOR_CONFIG must name the operator configuration file (profile operator_config)');
  const configured = aspectSettings(JSON.parse(readFileSync(process.env.OPERATOR_CONFIG, 'utf8')));
  if (!configured) throw new Error('operator_config sets no productReview.aspects');
  const result = productVerdict(configured, JSON.parse(readFileSync(file, 'utf8')));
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
