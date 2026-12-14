#!/usr/bin/env node
// A held claim: `processing` stands on a pull request, no runtime run holds it, and it has stood
// longer than `operator_config` `heldClaimMinutes` - typically a person's own session in the slot,
// stopped at a question asked only in its terminal (references/discovery-contract.md > Held claims).
//
// Discovery asks for this script in the pull request's slot, so it runs on that slot's host. It reads
// what works there (`operator activity`), and when nothing has worked for the configured time it asks
// the owner on the pull request: one note comment quoting the session's last message, marked
// `<!-- operator:held <since> -->`, and the `question` label. The claim stays: an answer in the
// terminal goes on as before, and an answer on the pull request lets discovery send the phase again,
// which takes the claim over (operator-contract > Holding a pull request).
//
// Contract 1 script: `--describe` answers {"contract": 1}; otherwise it reads $OPERATOR_INPUT and
// writes $OPERATOR_RESULT. Input: `pr`, `since` (when `processing` was applied), `minutes`; for an
// answered held comment also `heldCommentAt` (when it was posted), `reply` and `then` (the phase request).

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { UsageError, operatorConfig } from './forge-github.mjs';

export const HELD_MARKER = 'operator:held';
const NOTE = '<!-- operator:note -->';
export const HELD_CLAIM_MINUTES = 60;
/** The quoted message keeps its end, where a question is; the session's text is published, so briefly. */
export const QUOTE_LIMIT = 1500;
const FORGE = join(dirname(fileURLToPath(import.meta.url)), 'forge-github.mjs');

const ms = (iso) => Date.parse(iso ?? '');

/** The held marker of a comment the pipeline wrote (it also carries the note marker), `{ since }`, or null. */
export function heldMarker(body) {
  const text = body ?? '';
  const match = new RegExp(`<!-- ${HELD_MARKER} (\\S+) -->`).exec(text);
  return match && text.includes(NOTE) ? { since: match[1] } : null;
}

/** The pipeline's newest held comment about the claim applied at `since`, or undefined. */
export function heldCommentFor(notes, since) {
  return notes.filter((note) => ['owner', 'member'].includes(note.authorRole) && ms(heldMarker(note.body)?.since) === ms(since)).sort((a, b) => ms(a.createdAt) - ms(b.createdAt)).at(-1);
}

const minutesBetween = (from, to) => Math.floor((ms(to) - ms(from)) / 60_000);

function duration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}

const utc = (iso) => `${new Date(iso).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** A message quoted so that nothing in it reads as a marker, a mention or the end of the quote; its end is kept. */
export function quote(text) {
  const kept = text.length > QUOTE_LIMIT ? `…${text.slice(-QUOTE_LIMIT)}` : text;
  return kept
    .replaceAll('<!--', '&lt;!--')
    .replace(/@(?=[A-Za-z0-9])/g, '@​')
    .split(/\r?\n/)
    .map((line) => `> ${line}`.trimEnd())
    .join('\n');
}

/** The owner question for a held claim. */
export function heldComment({ since, member, idleMinutes, activity, label }) {
  const blocked = activity.panes.filter((pane) => pane.status === 'blocked');
  const lines = [
    `**Held without a pipeline run.** \`${label}\` has stood on this pull request since ${utc(since)}, and no pipeline run holds it.`,
    activity.lastActivityAt
      ? `Nothing has worked in slot ${member} for ${duration(idleMinutes)}: no session there is working, and the newest one last wrote at ${utc(activity.lastActivityAt)}.`
      : `Nothing has worked in slot ${member} since then: no session there is working.`,
  ];
  if (blocked.length > 0) lines.push('', `A session there waits at a dialog (${blocked.map((pane) => pane.title || pane.pane).join(', ')}); answer it in that terminal.`);
  if (activity.lastMessage) lines.push('', 'Its last message:', '', quote(activity.lastMessage));
  lines.push(
    '',
    `Answer here to continue: the pipeline takes the pull request over in slot ${member} with your answer and keeps the work left there. Answering in that session's terminal instead needs nothing more here.`,
    '',
    `<!-- ${HELD_MARKER} ${since} -->`,
    NOTE,
  );
  return `${lines.join('\n')}\n`;
}

/**
 * Decides and acts for one held claim. `forge(args)` answers the forge script's JSON, `activity()`
 * the slot's `operator activity --json`, `comment(body)` posts and answers `{ url }`.
 *
 * The slot is quiet when no pane there works and no session wrote since the last thing that happened -
 * the label, or the newest held comment. A quiet slot with an answered comment (`input.reply`, posted
 * after it) asks for the phase discovery prepared (`input.then`), which takes the claim over. A slot
 * whose session went on after the comment was answered in its terminal; once it stops again for the
 * whole period, the owner is asked anew.
 */
export async function heldClaim({ input, member, config, forge, activity, comment, now = new Date() }) {
  const n = input.pr;
  const labels = config.labels;
  const minutes = input.minutes ?? config.heldClaimMinutes ?? HELD_CLAIM_MINUTES;
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) {
    return { status: 'failed', failure: { reason: `heldClaimMinutes must be a positive number of minutes (got ${JSON.stringify(minutes)})`, retryable: false } };
  }
  const pr = forge(['pr', 'view', String(n)]);
  if (pr.state !== 'open') return { status: 'noop', message: `#${n} is ${pr.state}` };
  if (!pr.labels.includes(labels.processing)) return { status: 'noop', message: `#${n} no longer carries ${labels.processing}` };
  // The claim discovery saw may have been taken again since: the newest application is the one judged.
  const applied = forge(['events', String(n)]).filter((e) => e.event === 'labeled' && e.label === labels.processing).map((e) => e.createdAt);
  const since = applied.sort((a, b) => ms(a) - ms(b)).at(-1) ?? input.since;
  if (!since) return { status: 'noop', message: `#${n}: when ${labels.processing} was applied is unknown` };
  const at = now.toISOString();
  if (minutesBetween(since, at) < minutes) return { status: 'noop', message: `#${n}: ${labels.processing} stands only ${duration(minutesBetween(since, at))}` };
  const asked = heldCommentFor(forge(['notes', String(n)]), since);
  const seen = activity();
  if (seen.live) return { status: 'noop', message: `#${n}: a session works in slot ${member} (${seen.panes.filter((p) => p.status === 'working').map((p) => p.pane).join(', ')})` };
  // Without herdr nobody can tell whether a session works; only a session's own writes are evidence.
  if (seen.live === null && !seen.lastActivityAt) return { status: 'noop', message: `#${n}: herdr did not answer in slot ${member} and no session there wrote anything, so nothing tells whether someone works there` };
  const wroteSinceAsked = asked && seen.lastActivityAt && ms(seen.lastActivityAt) > ms(asked.createdAt);
  if (asked && !wroteSinceAsked) {
    const answered = input.reply && input.then && ms(input.heldCommentAt) === ms(asked.createdAt);
    // Only a slot herdr can see is handed over: without it a session there may be working unseen.
    if (answered && seen.live === null) return { status: 'noop', message: `#${n}: herdr did not answer in slot ${member}, so the answered claim is not taken over while a session there may still work` };
    if (answered) return { status: 'done', evidence: [asked.url, input.reply], next: [input.then], message: `#${n}: slot ${member} stayed quiet since the held comment and the owner answered it; ${input.then.operation} takes the claim over` };
    // A run stopped between its comment and its label: the label is the half still missing.
    if (!pr.labels.includes(labels.question)) {
      forge(['pr', 'edit', String(n), '--add-label', labels.question]);
      return { status: 'done', evidence: [asked.url], message: `#${n}: added ${labels.question}, missing beside the held comment` };
    }
    return { status: 'noop', message: `#${n}: the owner was asked about this claim (${asked.url}) and nothing has worked in slot ${member} since` };
  }
  const lastAt = [seen.lastActivityAt, since].filter(Boolean).sort((a, b) => ms(a) - ms(b)).at(-1);
  const idleMinutes = minutesBetween(lastAt, at);
  if (idleMinutes < minutes) return { status: 'noop', message: `#${n}: a session in slot ${member} wrote ${duration(idleMinutes)} ago` };
  const posted = comment(heldComment({ since, member, idleMinutes, activity: seen, label: labels.processing }));
  forge(['pr', 'edit', String(n), '--add-label', labels.question]);
  return { status: 'done', evidence: [posted.url], message: `#${n}: held ${duration(minutesBetween(since, at))} without a pipeline run, nothing worked in slot ${member} for ${duration(idleMinutes)}; asked the owner` };
}

function forgeCall(args) {
  return JSON.parse(execFileSync(process.execPath, [FORGE, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));
}

async function main() {
  if (process.argv.includes('--describe')) {
    process.stdout.write('{"contract": 1}\n');
    return;
  }
  const run = JSON.parse(readFileSync(process.env.OPERATOR_INPUT, 'utf8'));
  const member = run.member ?? '(this slot)';
  let result;
  try {
    result = await heldClaim({
      input: run.input ?? {},
      member,
      config: operatorConfig(),
      forge: forgeCall,
      activity: () => JSON.parse(execFileSync('operator', ['activity', process.cwd(), '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], shell: process.platform === 'win32' })),
      comment: (body) => {
        const dir = mkdtempSync(join(tmpdir(), 'held-claim-'));
        try {
          writeFileSync(join(dir, 'body.md'), body);
          return forgeCall(['comment', String(run.input.pr), '--body-file', join(dir, 'body.md')]);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      },
    });
  } catch (error) {
    // A configuration this script cannot use stays unusable on a retry.
    result = { status: 'failed', failure: { reason: String(error?.message ?? error).split('\n')[0], retryable: !(error instanceof UsageError) } };
  }
  writeFileSync(process.env.OPERATOR_RESULT, `${JSON.stringify({ contract: 1, ...result }, null, 2)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
