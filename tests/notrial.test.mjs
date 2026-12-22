// Unit checks for 1.0.1: the weekly plan's free trial is ended in the store
// on the day 1.0.1 is approved. Before and after, the app says only what
// StoreKit reports for the Apple ID: with no introductory offer nothing
// promises a trial, nothing asks for notifications and no reminder is
// scheduled. The store text names the three plans with no trial.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';

const O = await import('../src/offer.ts');
const ROOT = new URL('..', import.meta.url).pathname;
const read = (f) => readFileSync(`${ROOT}${f}`, 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(`${dir}/${f}`).isDirectory() ? walk(`${dir}/${f}`) : /\.tsx?$/.test(f) ? [`${dir}/${f}`] : []));
const SRC = [...walk(`${ROOT}src`), `${ROOT}App.tsx`].map((f) => f.slice(ROOT.length));
const TRIAL_WORDS = /\btrial\b|free for|days? free|no payment|\bremind|try it free|day before/i;
const meta = read('store/metadata.md');
const section = (h) => meta.split(/\n## /).find((s) => s.startsWith(h)).split('\n').slice(1).join('\n').trim();

test('no introductory offer from StoreKit: no trial length, no label, eligible or not; a paid intro offer is not a trial', () => {
  for (const intro of [null, undefined]) {
    assert.equal(O.trialLength(intro), null);
    assert.equal(O.trialLabelFrom(intro, true), null);
    assert.equal(O.trialLabelFrom(intro, false), null);
  }
  assert.equal(O.trialLength({ price: 0.99, periodNumberOfUnits: 1, periodUnit: 'WEEK' }), null);
  assert.equal(O.trialLength({ price: 0, periodNumberOfUnits: 0, periodUnit: 'DAY' }), null);
  // With the trial in the store but this Apple ID unable to get it, the plain price too.
  assert.equal(O.trialLabelFrom({ price: 0, periodNumberOfUnits: 3, periodUnit: 'DAY' }, false), null);
});

test('no trial: the plan order and preselection do not change', () => {
  for (const onb of [true, false]) {
    assert.deepEqual(O.planOrder(onb), ['LIFETIME', 'ANNUAL', 'WEEKLY']);
    assert.equal(O.preselect(['WEEKLY', 'ANNUAL', 'LIFETIME'], onb), 'LIFETIME');
  }
  assert.deepEqual(['WEEKLY', 'ANNUAL', 'LIFETIME'].map(O.planTitle), ['Weekly', 'Yearly', 'Lifetime, pay once']);
});

test('no trial: the disclosure names all three plans with their store prices and says nothing of a trial', () => {
  for (const trial of [null, undefined]) {
    const d = O.disclosureText({ weekly: '$4.99', yearly: '$14.99', lifetime: '$19.99', trial });
    assert.match(d, /Weekly \$4\.99\/week is an auto-renewing subscription billed once a week until cancelled\./);
    assert.match(d, /Yearly \$14\.99\/year is an auto-renewing subscription/);
    assert.match(d, /Lifetime \$19\.99 is a one-time purchase, not a subscription\./);
    assert.ok(!TRIAL_WORDS.test(d), d);
    assert.ok(!/charged until/.test(d));
  }
  // The store did not answer: still no trial.
  assert.ok(!TRIAL_WORDS.test(O.disclosureText({})));
  // With a trial the same sentence carries it.
  assert.match(O.disclosureText({ weekly: '$4.99', trial: '3 days free' }), /starts with 3 days free and you are not charged until the trial ends\./);
});

test('every on-screen or notification line about a trial or reminder is in the trial screens, the paywall or the reminder; nowhere else', () => {
  const found = [];
  for (const f of SRC) {
    const strings = strip(read(f)).match(/'[^'\n]*'|"[^"\n]*"|`[^`]*`|>[^<>{}]+</g) ?? [];
    for (const t of strings) {
      if (/^'\.\.?\//.test(t) || /^'(trial|remind|TRIAL)'$/.test(t)) continue; // imports and internal step names
      if (TRIAL_WORDS.test(t)) found.push(`${f}: ${t.replace(/\s+/g, ' ')}`);
    }
  }
  const files = [...new Set(found.map((x) => x.split(':')[0]))].sort();
  assert.deepEqual(files, ['src/offer.ts', 'src/reminder.ts', 'src/screens/Intro.tsx', 'src/screens/Paywall.tsx'], found.join('\n'));
  const settings = strip(read('src/screens/Settings.tsx'));
  assert.ok(!/trial/i.test(settings.replace(/cancelTrialReminder/g, '')), 'Settings says nothing of a trial');
});

test('first launch: the trial and reminder screens come only from an offer StoreKit reports and this Apple ID can get; otherwise straight to the paywall', () => {
  const intro = strip(read('src/screens/Intro.tsx'));
  assert.match(intro, /const pkg = off\?\.weekly;\s*if \(!pkg\) return null;\s*if \(!trialLabel\(pkg, await getTrialEligibleIds\(\[pkg\]\)\)\) return null;\s*const length = trialLength\(pkg\.product\.introPrice\);\s*if \(!length\) return null;/);
  assert.match(intro, /if \(o\) setOffer\(o\);\s*else onDone\(\);/, 'no offer: TrialSteps hands straight on to the paywall');
  assert.match(intro, /if \(!offer\) \{\s*return \(\s*<View[^>]*>\s*<ActivityIndicator/, 'nothing about a trial shows while it waits');
  assert.match(intro, /offerPromise = loadTrialOffer\(\)\.catch\(\(\) => null\)/, 'a failed check counts as no offer');
  // Every trial line sits inside TrialSteps, after the offer is known.
  const steps = intro.indexOf('export function TrialSteps');
  const page = intro.indexOf('function Page(');
  for (const s of ['Try Pro free for', 'Try it free', 'The day before it ends', 'One reminder', 'We’ll remind you', 'noPayment\n']) {
    const i = intro.indexOf(s);
    assert.ok(i > steps && i < page, s);
  }
  assert.match(intro, /\{noPayment && \(/, '"No payment now" only on the trial screen');
  assert.equal(intro.match(/^\s+noPayment$/gm)?.length, 1);
});

test('notifications: asked only on the reminder screen, scheduled only for an Apple ID in a free trial that renews', () => {
  const callers = SRC.filter((f) => /requestReminderPermission\(\)/.test(strip(read(f))) && !f.endsWith('reminder.ts'));
  assert.deepEqual(callers, ['src/screens/Intro.tsx']);
  const intro = strip(read('src/screens/Intro.tsx'));
  assert.ok(intro.indexOf('await requestReminderPermission()') > intro.indexOf('We’ll remind you the day before it ends.'));
  assert.deepEqual(SRC.filter((f) => /requestPermissionsAsync|scheduleNotificationAsync/.test(strip(read(f)))), ['src/reminder.ts']);
  const r = strip(read('src/reminder.ts'));
  assert.equal(r.match(/scheduleNotificationAsync\(/g).length, 1);
  assert.match(r, /if \(!ent \|\| ent\.periodType !== 'TRIAL'\) return \{ active: false, willRenew: false, expiresMs: null \};/);
  const sched = r.slice(r.indexOf('export async function scheduleTrialReminderIfTrial'));
  assert.ok(sched.indexOf('if (!trial?.active || !trial.willRenew) return false;') < sched.indexOf('scheduleNotificationAsync('));
  assert.match(sched, /if \(!perm\.granted\) return false;/, 'never asks from here');
  assert.match(r, /if \(trial && \(!trial\.active \|\| !trial\.willRenew\)\) await cancelTrialReminder\(\);/, 'a reminder left over from a finished trial is dropped');
});

test('upgrade screens: trial wording only from the weekly package StoreKit reports and this Apple ID can get', () => {
  const p = strip(read('src/screens/Paywall.tsx'));
  const t = strip(read('src/trial.ts'));
  assert.match(t, /const ids = pkgs\.filter\(\(p\) => trialLength\(p\.product\.introPrice\) != null\)/);
  assert.match(t, /if \(!isBillingAvailable\(\) \|\| ids\.length === 0\) return new Set\(\);/, 'no offer, no eligibility call, no trial');
  assert.match(t, /\} catch \{\s*return new Set\(\);/, 'unknown counts as no');
  assert.match(p, /const weeklyTrial = trialLabel\(weeklyPkg, trialEligible\);/);
  assert.match(p, /const shownTrial = onboarding \? weeklyTrial : null;/);
  assert.match(p, /const headline = shownTrial \? .* : copy\.title;/);
  assert.match(p, /: weeklyTrial\s*\? `\$\{weeklyTrial\}, then \$\{p\.product\.priceString\} a week`\s*: `\$\{p\.product\.priceString\} a week`;/);
  assert.match(p, /\{selected && trialLabel\(selected, trialEligible\) \? \(\s*<View style=\{styles\.checkLine\}>/);
  assert.match(p, /trial: weeklyTrial \}\);/);
  assert.match(p, /const reminded = await scheduleTrialReminderIfTrial\(\);/);
  assert.match(p, /\$\{reminded \? ' You will get a reminder the day before the trial ends\.' : ''\}/);
  const reasons = p.slice(p.indexOf('const REASON'), p.indexOf('};', p.indexOf('const REASON')));
  assert.ok(!TRIAL_WORDS.test(reasons), 'the headlines and their lines never promise a trial');
});

test('store text: the description and the review note name the three plans with no trial; What’s New for 1.0.1', () => {
  assert.match(meta, /^# HTML Viewer, App Store metadata \(1\.0\.1\)/);
  const d = section('Description');
  assert.match(d, /Pro comes as a Weekly or Yearly subscription, or Lifetime with one payment\./);
  assert.ok(!/trial|introductory/i.test(d), 'the description says nothing of a trial');
  assert.ok(!/trial/i.test(section('Promotional text')));
  const n = section('App Review note');
  assert.ok(!/trial/i.test(n), 'the review note says nothing of a trial');
  assert.match(n, /three plans: Weekly and Yearly \(auto-renewing subscriptions\) and Lifetime \(one payment\), each with its price from the App Store/);
  assert.match(n, /With no such offer they are skipped and nothing asks for notifications\./);
  const w = section("What's New (1.0.1)");
  assert.equal(w, 'A small maintenance update. Opening files, reading pages, Source, find and PDF work as before.');
  assert.ok(!TRIAL_WORDS.test(w));
  assert.ok(meta.indexOf("## What's New (1.0.1)") < meta.indexOf("## What's New (1.0.0)"));
  assert.match(meta, /3-day free trial \(introductory offer\) is ended in App Store Connect on the day 1\.0\.1 is approved/);
  for (const s of [d, n, w]) assert.ok(!/\u2014|!/.test(s));
});

test('renders: first launch and the upgrade screen with and without a weekly trial, light and dark, with the checks that made them', () => {
  const sets = {
    'with-trial': ['01-intro-1', '02-intro-2', '03-intro-3', '04-trial', '05-reminder', '06-paywall-onboarding', '07-paywall-in-app'],
    'no-trial': ['01-intro-1', '02-intro-2', '03-intro-3', '04-paywall-onboarding', '05-paywall-in-app'],
  };
  for (const [dir, names] of Object.entries(sets)) {
    for (const n of names) {
      for (const scheme of ['light', 'dark']) {
        const f = `${ROOT}docs/design/1.0.1/${dir}/${n}-${scheme}.png`;
        assert.ok(existsSync(f), f);
        const b = readFileSync(f);
        assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [786, 1704], `${dir}/${n}-${scheme}: 393x852 at 2x`);
      }
    }
  }
  const res = read('docs/design/1.0.1/results.txt');
  assert.equal(res.match(/^ok /gm).length, 26);
  assert.ok(!/^FAIL/m.test(res));
  for (const scheme of ['light', 'dark']) {
    assert.match(res, new RegExp(`no trial, ${scheme}: first launch went from the third screen straight to the paywall`));
    assert.match(res, new RegExp(`no trial, ${scheme}: no notification permission asked`));
    assert.match(res, new RegExp(`no trial, ${scheme}: buying Weekly with no trial scheduled no reminder`));
  }
});
