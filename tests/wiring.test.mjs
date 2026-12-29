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
