// Checks on how a few screens are wired (read as text, since they need React Native to run).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('trial wait: the App Store answer about a free trial has a time limit on every screen that asks', () => {
  const trial = read('src/trial.ts');
  assert.match(trial, /const TRIAL_WAIT_MS = 5000;/);
  assert.match(trial, /export function withTrialWait<T>\(answer: Promise<T>, none: T\): Promise<T> \{\s*return Promise\.race\(/);
  assert.match(read('src/screens/Intro.tsx'), /return withTrialWait\(offerPromise, null\);/);
  assert.match(read('src/screens/Paywall.tsx'), /await withTrialWait\(getTrialEligibleIds\([^;]*\), new Set<string>\(\)\)/);
});

test('upgrade screen headline: "free first" only while Weekly, the plan with the trial, is picked', () => {
  const pay = read('src/screens/Paywall.tsx');
  assert.match(pay, /const headline = shownTrial \? \(selected\?\.identifier === weeklyPkg\?\.identifier \? /);
});

test('the same file shared again: the kept one is reused when the bytes match, and only then', async () => {
  const I = await import('../src/incoming.ts');
  const row = (id, o = {}) => ({ id, name: 'statement.html', size: 5, origin: 'outside', openedAt: 1, ...o });
  const files = [row('a', { openedAt: 10 }), row('b', { openedAt: 30 }), row('made', { origin: 'made' }), row('longer', { size: 6 }), row('other', { name: 'report.html' })];
  assert.deepEqual(
    I.repeatCandidates(files, row('new')).map((f) => f.id),
    ['b', 'a'],
    'same name, same size, from outside, newest first'
  );
  assert.deepEqual(I.repeatCandidates(files, row('a')).map((f) => f.id), ['b'], 'never the file itself');
  assert.deepEqual(I.repeatCandidates(files, row('new', { name: 'Statement.html' })), [], 'the name is compared as it is');
  const bytes = (t) => new TextEncoder().encode(t);
  assert.equal(I.sameBytes(bytes('<p>1</p>'), bytes('<p>1</p>')), true);
  assert.equal(I.sameBytes(bytes('<p>1</p>'), bytes('<p>2</p>')), false, 'same size, one byte apart: a new file');
  assert.equal(I.sameBytes(bytes('<p>1</p>'), bytes('<p>1</p> ')), false);
  assert.equal(I.sameBytes(new Uint8Array(0), new Uint8Array(0)), true);

  const lib = read('src/library.ts');
  assert.match(lib, /export function findRepeat\(row: FileRow, files: readonly FileRow\[\]\): FileRow \| null \{/);
  assert.match(lib, /if \(sameBytes\(mainFile\(f\)\.bytesSync\(\), mine\)\) return f;/);
  const data = read('src/data.tsx');
  // The new copy goes, the kept row moves to the top, and nothing is counted as newly kept.
  assert.match(data, /if \(repeat\) again = await update\(repeat\.id, \(f\) => \(\{ \.\.\.f, openedAt: Date\.now\(\) \}\)\);/);
  assert.match(data, /if \(again\) \{\s*lib\.removeFolder\(row\);\s*return again;\s*\}/);
  assert.match(data, /const kept = await storeOutside\(lib\.keepIncoming\(url\)\);\s*lib\.releaseHandOver\(url\);/, 'the hand-over copy still goes after the file is recorded');
  // A file that was already kept opens with no upgrade screen first.
  assert.match(read('App.tsx'), /await show\(row, had\.has\(row\.id\) \? 0 : before\);/);
});
