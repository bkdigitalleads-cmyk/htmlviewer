// Unit checks for what goes to the App Store and the website: names,
// subtitles and keywords in both listings, the promotional text, the
// description's order, the review note, the screenshot plan, the product
// ids, the privacy label, and the website pages with the FAQ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const meta = readFileSync(`${ROOT}store/metadata.md`, 'utf8');
const section = (h) => meta.split(/\n## /).find((s) => s.startsWith(h)).split('\n').slice(1).join('\n').trim();
const words = (s) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const site = (f) => readFileSync(`${ROOT}docs/${f}`, 'utf8');

test('English name, subtitle and keywords as briefed: 24, 29 and 95, no word from the name or subtitle, no repeats', () => {
  const name = section('Name').split('\n')[0];
  const sub = section('Subtitle').split('\n')[0];
  assert.equal(name, 'HTML Viewer: Code Editor');
  assert.equal(sub, 'Text Editor, View Page Source');
  assert.equal(name.length, 24);
  assert.equal(sub.length, 29);
  assert.match(meta, /## Name \(24\/30\)/);
  assert.match(meta, /## Subtitle \(29\/30\)/);
  const kw = section('Keywords, English').split('\n')[0];
  assert.equal(kw, 'file,reader,opener,web,css,javascript,js,htm,preview,open,inspect,xml,json,markdown,pdf,convert');
  assert.equal(Buffer.byteLength(kw), 95);
  assert.match(meta, /## Keywords, English \(U\.S\.\) \(95\/100\)/);
  const banned = new Set(words(`${name} ${sub}`));
  const list = kw.split(',');
  assert.equal(new Set(list).size, list.length);
  for (const w of list) assert.ok(!banned.has(w), w);
  assert.ok(!/\s/.test(kw));
});

test('Spanish (Mexico) listing with its own English name, subtitle and keywords for the extra indexed words', () => {
  const es = section('Spanish (Mexico) listing');
  assert.match(es, /Name \(24\/30\): HTML Editor: File Reader\n/);
  assert.match(es, /Subtitle \(30\/30\): Open HTM Files, Convert to PDF\n/);
  const kw = es.match(/Keywords \((\d+)\/100\): (\S+)/);
  assert.equal(kw[2], 'viewer,code,text,source,web,page,css,javascript,js,preview,inspect,xml,json,markdown,txt,document');
  assert.equal(Buffer.byteLength(kw[2]), Number(kw[1]));
  const banned = new Set(words('HTML Editor: File Reader Open HTM Files, Convert to PDF'));
  for (const w of kw[2].split(',')) assert.ok(!banned.has(w), w);
  const promo = es.match(/Promotional text \(es-MX, (\d+)\/170\): (.+)/);
  assert.equal(promo[2].length, Number(promo[1]));
});

test('promotional text fits; the description leads with outcomes in the brief’s order', () => {
  const promo = section('Promotional text').split('\n')[0];
  assert.ok(promo.length <= 170);
  assert.match(meta, new RegExp(`## Promotional text \\(${promo.length}/170\\)`));
  const d = section('Description');
  assert.match(d.split('\n')[0], /^Open the \.html file you were sent/);
  const heads = ['READ IT LIKE A PAGE', 'SEE AND SEARCH THE CODE', 'FIX IT AND PREVIEW THE CHANGE', 'SAVE IT AS A PDF', 'NOTHING LEAVES THE PHONE'];
  let at = -1;
  for (const h of heads) {
    const i = d.indexOf(h);
    assert.ok(i > at, h);
    at = i;
  }
  assert.match(d, /Terms of Use \(EULA\): https:\/\/www\.apple\.com\/legal\/internet-services\/itunes\/dev\/stdeula\//);
  assert.match(section("What's New (1.0.0)"), /^First version\./);
});

test('review note: what is free, what Pro adds, the paywall close button, no account, the sample file; category and age', () => {
  const n = section('App Review note');
  for (const s of ['does not browse the web', 'no address bar', 'Free: opening and previewing any file', 'Pro adds editing', 'the close button (X, top right) appears after 3 seconds', 'closes with the X', 'no account', 'How to test with the bundled sample file', 'Sample page', 'email any .html file']) assert.ok(n.includes(s), s);
  assert.match(meta, /Primary: Developer Tools\. Secondary: Productivity\./);
  assert.match(meta, /^4\+\. Every content question is None\./m);
});

test('products and RevenueCat ids exactly as briefed; privacy label Purchases only, not linked, not tracking', () => {
  for (const id of ['html_pro_weekly', 'html_pro_yearly', 'html_pro_lifetime', '$rc_weekly', '$rc_annual', '$rc_lifetime', 'entitlement `pro`', 'offering `default`']) assert.ok(meta.includes(id), id);
  const p = section('App Privacy');
  assert.match(p, /^Purchases \(Purchase History\), used for App Functionality, not linked to the user's identity, not used for tracking\./);
  assert.match(p, /Nothing else is collected/);
});

test('screenshot plan: six shots in the brief’s order', () => {
  const s = section('Screenshots');
  const shots = [...s.matchAll(/^\d\. "([^"]+)": ([^(]+)/gm)].map((m) => m[2].trim());
  assert.equal(shots.length, 6);
  for (const [i, w] of ['a previewed page', 'the source view', 'the editor with the live page', 'onboarding screen, an attachment shared', 'the PDF export', 'the recent list'].entries()) assert.ok(shots[i].includes(w), `${i + 1}: ${shots[i]}`);
});

test('website: landing, privacy, support with the FAQ whose first question is how to open an HTML file on iPhone, sitemap and robots', () => {
  for (const f of ['index.html', 'privacy.html', 'support.html', 'sitemap.xml', 'robots.txt', 'style.css', 'icon-512.png', 'apple-touch-icon.png', 'og-image.png']) assert.ok(existsSync(`${ROOT}docs/${f}`), f);
  const sup = site('support.html');
  const first = sup.match(/<details[^>]*><summary>([^<]+)<\/summary>/)[1];
  assert.equal(first, 'How do I open an HTML file on iPhone?');
  assert.match(sup, /"name": "How do I open an HTML file on iPhone\?"/);
  assert.match(sup, /mailto:bkdigitalleads@gmail\.com/);
  const priv = site('privacy.html');
  assert.match(priv, /Purchases, not linked to you/);
  assert.match(priv, /makes no network calls of its own/);
  for (const f of ['', 'support.html', 'privacy.html']) assert.match(site('sitemap.xml'), new RegExp(`<loc>https://bkdigitalleads-cmyk\\.github\\.io/htmlviewer/${f.replace('.', '\\.')}</loc>`));
  assert.match(site('robots.txt'), /Sitemap: https:\/\/bkdigitalleads-cmyk\.github\.io\/htmlviewer\/sitemap\.xml/);
  for (const f of ['index.html', 'privacy.html', 'support.html']) assert.match(site(f), /href="(support|privacy)\.html"/);
  assert.match(site('index.html'), /apps\.apple\.com\/app\/id6840171425/, 'the App Store link uses the app id from Cowork');
});

test('all ten listings: the eight extra ones as entered, each name and subtitle at most 30, keywords at most 100 bytes, no word from its own name or subtitle', () => {
  const t = section('Extra listings indexed for US search');
  assert.match(t, /in English on purpose/);
  assert.match(t, /ASOMobile check on Nov 29, 2026/);
  for (const p of ['file viewer 307', 'json viewer 248', 'xml viewer 215', 'plain text editor 215', 'html preview 186', 'json editor 186', 'code viewer 135', 'text file editor 135']) assert.ok(t.includes(p), p);
  const rows = [...t.matchAll(/^\| ([^|]+) \| (.+?) \((\d+)\/30\) \| (.+?) \((\d+)\/30\) \| (\S+) \((\d+)\/100\) \|$/gm)];
  assert.deepEqual(rows.map((r) => r[1].trim()), ['Arabic', 'French', 'Korean', 'Portuguese (Brazil)', 'Russian', 'Vietnamese', 'Chinese (Simplified)', 'Chinese (Traditional)']);
  const want = {
    Arabic: ['Plain Text Editor: TXT & Code', 'Text File Editor, Find & Save'],
    French: ['File Viewer: HTML, JSON, XML', 'Open and Read Source Files'],
    Korean: ['JSON Viewer & XML Viewer', 'Code Viewer with Syntax Colors'],
    'Portuguese (Brazil)': ['HTML Preview: Live Code Editor', 'See the Page as You Edit'],
    Russian: ['JSON Editor: Code & Text Files', 'Edit, Find and Replace, Save'],
    Vietnamese: ['HTML Reader & File Opener', 'Open HTM & TXT Attachments'],
    'Chinese (Simplified)': ['TXT Reader & Text File Editor', 'Markdown, JSON & XML Viewer'],
    'Chinese (Traditional)': ['SVG Viewer & HTML File Reader', 'Zoom, Search & Save as PDF'],
  };
  for (const [, lang, name, nl, sub, sl, kw, kl] of rows) {
    const l = lang.trim();
    assert.deepEqual([name, sub], want[l], l);
    assert.equal(name.length, Number(nl), `${l} name count`);
    assert.equal(sub.length, Number(sl), `${l} subtitle count`);
    assert.ok(name.length <= 30 && sub.length <= 30, l);
    assert.equal(Buffer.byteLength(kw), Number(kl), `${l} keyword count`);
    assert.ok(Buffer.byteLength(kw) <= 100, l);
    const list = kw.split(',');
    assert.equal(new Set(list).size, list.length, `${l} repeats`);
    const banned = new Set(words(`${name} ${sub}`));
    for (const w of list) assert.ok(!banned.has(w), `${l}: ${w}`);
  }
  // English (U.S.) and Spanish (Mexico) are unchanged (checked above).
  assert.match(meta, /## Name \(24\/30\)\nHTML Viewer: Code Editor/);
});

test('prices as set in App Store Connect; the tested build', () => {
  assert.match(meta, /`html_pro_weekly`: auto-renewing weekly, \$4\.99\/week, 3-day free trial/);
  assert.match(meta, /`html_pro_yearly`: auto-renewing yearly, \$14\.99\/year\./);
  assert.match(meta, /`html_pro_lifetime`: non-consumable, \$19\.99 one time\./);
  assert.match(meta, /Tested build: 1\.0\.0 build 2/);
});

test('screenshots: six in each size, RGB with no alpha and sRGB, from the app’s own 4x screens; the paywall review shot at 1179x2556', () => {
  const png = (f) => {
    const b = readFileSync(`${ROOT}store/screenshots/${f}`);
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), depth: b[24], color: b[25], srgb: b.includes(Buffer.from('iCCP')) || b.includes(Buffer.from('sRGB')) };
  };
  for (const [dir, w, h] of [['67', 1320, 2868], ['61', 1206, 2622]]) {
    for (let i = 1; i <= 6; i++) {
      const p = png(`${dir}/${i}.png`);
      assert.deepEqual([p.w, p.h, p.depth, p.color], [w, h, 8, 2], `${dir}/${i}.png: size, 8 bit, RGB no alpha`);
      assert.ok(p.srgb, `${dir}/${i}.png sRGB`);
    }
  }
  const pay = png('paywall.png');
  assert.deepEqual([pay.w, pay.h, pay.color], [1179, 2556, 2]);
  const js = readFileSync(`${ROOT}store/screenshots.js`, 'utf8');
  assert.match(js, /if \(sw > meta\.width\) throw new Error/, 'never upscaled');
  for (const f of ['page', 'source-find', 'editor', 'open-from-mail', 'pdf', 'recent']) {
    const b = readFileSync(`${ROOT}store/screens/${f}.png`);
    assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [1572, 3408], `${f}: 393x852 at 4x`);
  }
  const caps = [...js.matchAll(/caption: '([^']+)'/g)].map((m) => m[1]);
  const plan = [...section('Screenshots').matchAll(/^\d\. "([^"]+)"/gm)].map((m) => m[1]);
  assert.deepEqual(caps, plan, 'captions match the plan');
  assert.match(section('Screenshots'), /2\. "See and Search the Code": .*find bar as build 2 has it/);
  assert.match(section('Screenshots'), /\$4\.99 a week \(3 days free, then \$4\.99 a week, No payment now\), \$14\.99 a year and \$19\.99 once/);
});
