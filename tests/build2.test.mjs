// Unit checks for build 2, from Brian's TestFlight test of build 1: the
// hand-over path (read only, the app's copy first, plain alerts, the same
// name shared again), the find bar on the keyboard, and backgrounds in the PDF.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const I = await import('../src/incoming.ts');
const L = await import('../src/layout.ts');
const P = await import('../src/page.ts');
const ROOT = new URL('..', import.meta.url).pathname;
const read = (f) => readFileSync(`${ROOT}${f}`, 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('hand-over locations: Documents/Inbox and a temporary folder ending in -Inbox; nothing else', () => {
  assert.ok(I.isHandOver('file:///private/var/mobile/Containers/Data/Application/A1/Documents/Inbox/test-page.html'));
  assert.ok(I.isHandOver('file:///private/var/mobile/Containers/Data/Application/A1/Documents/Inbox/test%20page-1.html'));
  assert.ok(I.isHandOver('file:///private/var/mobile/Containers/Data/Application/A1/tmp/com.bwk.htmlviewer-Inbox/test-page.html'));
  assert.ok(!I.isHandOver('file:///private/var/mobile/Containers/Data/Application/A1/Documents/library/d1/test-page.html'), 'the app’s own copy is never deleted as a hand-over');
  assert.ok(!I.isHandOver('file:///private/var/mobile/Containers/Data/Application/A1/Library/Caches/DocumentPicker/x.html'));
  assert.ok(!I.isHandOver('file:///a/Documents/Inbox'), 'the folder itself is not a file');
  assert.ok(!I.isHandOver('file:///a/Inbox/x.html'), 'only the Inbox inside Documents');
  assert.ok(!I.isHandOver('https://example.com/Documents/Inbox/x.html'));
});

test('alerts: a plain sentence for every step, never a native error; the step is named only in test builds', () => {
  for (const step of ['read', 'size', 'copy', 'check', 'record', 'picker']) {
    const s = I.keepAlert(step, null, false);
    assert.ok(s.length > 10 && /\.$/.test(s), step);
    assert.ok(!/Exception|permission|ExpoModulesCore|\.swift|Inbox|undefined/i.test(s), `${step}: ${s}`);
    assert.equal(I.keepAlert(step, null, true), `${s} (Step: ${step}.)`);
  }
  assert.equal(I.keepAlert('check', 'MHT files do not open here.', false), 'MHT files do not open here.', 'a refusal keeps its own reason');
  assert.equal(I.keepAlert('check', '  ', false), I.plainFor('check'));
  const app = read('App.tsx');
  assert.match(app, /Alert\.alert\('The file did not open', keepAlert\(step, e instanceof Refused \? e\.reason : null, testBuild\)\);/);
  assert.ok(!/e\?\.message \?\? 'Try once more\.'\);\s+\}\s+\},\s+\[data\.files\.length/.test(app), 'the keep path never shows e.message');
});

test('the same file shared three times: one delivery counts once, each later share is taken', () => {
  const seen = new Map();
  const url = 'file:///x/Documents/Inbox/test-page.html';
  assert.equal(I.takeDelivery(seen, url, 1_000), true, 'first share');
  assert.equal(I.takeDelivery(seen, url, 1_500), false, 'the launch URL and the open event of the same share');
  assert.equal(I.takeDelivery(seen, url, 20_000), true, 'second share, same name');
  assert.equal(I.takeDelivery(seen, url, 60_000), true, 'third share, same name');
  assert.equal(I.takeDelivery(seen, 'file:///x/Documents/Inbox/other.html', 60_100), true, 'another file at once');
  assert.ok(seen.size <= 2, 'old deliveries are forgotten');
  const app = read('App.tsx');
  assert.match(app, /takeDelivery\(seen\.current, url, Date\.now\(\)\)/);
  assert.ok(!/handled\.current/.test(app), 'no set that remembers a URL forever');
});

test('the hand-over copy is only read: no File.open, no write, copy, move or rename of it; the app’s copy is made first and checked', () => {
  const lib = strip(read('src/library.ts'));
  assert.ok(!/\.open\(/.test(lib), 'File.open() opens read and write');
  assert.ok(!/copySync\(new File\(dir|src\.copySync|from\.uri\)\.copySync|\.moveSync\(|\.rename\(/.test(lib));
  const keep = lib.slice(lib.indexOf('export function keepFiles('), lib.indexOf('export function keepIncoming('));
  const order = ["readOnly(src, 'read')", 'writeNew(dir, mainName, bytes)', 'copy.bytesSync()', "throw new Refused(null, 'size')", 'classify(pick.name, copyBytes', "throw new Refused(verdict.refuse, 'check')"];
  let at = -1;
  for (const o of order) {
    const i = keep.indexOf(o, at + 1);
    assert.ok(i > at, `out of order or missing: ${o}`);
    at = i;
  }
  assert.equal((keep.match(/removeDir\(dir\)/g) ?? []).length, 4, 'the new folder goes again on every refusal after it was made');
  assert.match(lib, /function readOnly\(f: File, step: KeepStep\): Uint8Array \{\s+try \{\s+return f\.bytesSync\(\);/);
  // Deleted only after the file is recorded, and a failed delete is ignored.
  const data = strip(read('src/data.tsx'));
  // (Dec 30: recording goes through storeOutside, which reuses a kept file when the same one is shared again.)
  assert.match(data, /const kept = await storeOutside\(lib\.keepIncoming\(url\)\);\s+lib\.releaseHandOver\(url\);\s+return kept;/);
  assert.match(data, /const storeOutside = useCallback\([\s\S]*?return await store\(row\);\s+\} catch \{\s+lib\.removeFolder\(row\);\s+throw new lib\.Refused\(null, 'record'\);/);
  assert.match(lib, /export function releaseHandOver\(url: string\): void \{\s+if \(!isHandOver\(url\)\) return;\s+try \{[\s\S]*?\} catch \{/);
});

test('find bar: right on the keyboard when it is up, clear of the home indicator when it is down; Done puts the keyboard away', () => {
  assert.equal(L.keyboardOverlap({ windowHeight: 852, screenY: 516, height: 336 }), 336);
  assert.equal(L.keyboardOverlap({ windowHeight: 852, screenY: 852, height: 336 }), 0, 'down');
  assert.equal(L.keyboardOverlap({ windowHeight: 852, screenY: 0, height: 300 }), 300, 'no top edge: its height');
  assert.equal(L.keyboardOverlap({ windowHeight: 852, screenY: 900, height: 0 }), 0, 'never negative');
  assert.equal(L.keyboardOverlap(null), 0);
  assert.equal(L.findBarBottom(336, 34), 8, 'on the keyboard, a small gap');
  assert.equal(L.findBarBottom(0, 34), 34, 'keyboard down: above the home indicator');
  assert.equal(L.findBarBottom(0, 0), 8);
  const bar = read('src/ui/FindBar.tsx');
  assert.match(bar, /Keyboard\.dismiss\(\);\s+onDone\(\);/);
  assert.match(bar, /keyboard != null && \{ marginBottom: keyboard \}/);
  const viewer = read('src/screens/Viewer.tsx');
  assert.match(viewer, /const keyboard = useKeyboardOverlap\(\);/);
  assert.match(viewer, /keyboard=\{keyboard\}/);
  assert.ok(!/KeyboardAvoidingView/.test(viewer), 'the screen does not also move');
  assert.match(read('src/ui/keyboard.ts'), /keyboardWillChangeFrame/);
});

test('PDF: backgrounds print exactly in the PDF copy only; the page view is unchanged', () => {
  const page = '<html><head><style>th{background:#e8eef5}.box{background:#fff3c4}</style></head><body><table><tr><th>Bed</th></tr></table><div class="box">x</div></body></html>';
  const print = P.pageCopy(page, { scripts: false, remote: false, dark: false, scale: 1, print: true }).html;
  assert.match(print, /-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important/);
  assert.ok(print.indexOf('hv-print') < print.indexOf('th{background'), 'ahead of the page’s own styles');
  const view = P.pageCopy(page, { scripts: false, remote: false, dark: false, scale: 1 }).html;
  assert.ok(!/print-color-adjust/.test(view));
  assert.match(P.svgPage('data:image/svg+xml;base64,AA', { scripts: false, remote: false, dark: false, scale: 1, print: true }), /print-color-adjust:exact/);
  assert.ok(!/print-color-adjust/.test(P.svgPage('a.svg', { scripts: false, remote: false, dark: false, scale: 1 })));
});

// ---------- after review of PR 2 ----------

const Fa = await import('../src/failures.ts');
const walkSrc = async () => {
  const { readdirSync, statSync } = await import('node:fs');
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(`${d}/${f}`).isDirectory() ? walk(`${d}/${f}`) : /\.(ts|tsx)$/.test(f) ? [`${d}/${f}`] : []));
  return [...walk(`${ROOT}src`), `${ROOT}App.tsx`];
};

test('share, PDF and save alerts: a plain title and one plain sentence, the step only in test builds', () => {
  for (const step of ['share-file', 'pdf-make', 'pdf-share', 'pdf-print', 'pdf-files', 'save-over', 'save-new']) {
    const a = Fa.failAlert(step, false);
    assert.ok(a.title.length > 5 && !/[.!]$/.test(a.title), `${step} title: ${a.title}`);
    assert.ok(/\.$/.test(a.message) && !/Exception|permission|\.swift|undefined|Error/i.test(a.message), `${step}: ${a.message}`);
    assert.ok(!/\(Step:/.test(a.message));
    assert.equal(Fa.failAlert(step, true).message, `${a.message} (Step: ${step}.)`);
  }
  assert.equal(I.withStep('Try once more.', 'copy', false), 'Try once more.');
  assert.equal(I.withStep('Try once more.', 'copy', true), 'Try once more. (Step: copy.)');
});

test('no alert outside the purchase and restore alerts shows an error’s own text', async () => {
  for (const f of await walkSrc()) {
    const s = readFileSync(f, 'utf8');
    const purchase = /Paywall\.tsx$|Settings\.tsx$/.test(f);
    for (const m of s.matchAll(/Alert\.alert\(([^;]*?)\);/gs)) {
      const call = m[1];
      if (purchase && /res\.error/.test(call)) continue; // the engine's purchase and restore alerts, left alone
      assert.ok(!/e\?\.message|e\.message|error\.message|\.description/.test(call), `${f}: Alert.alert(${call.slice(0, 80)})`);
    }
  }
  assert.match(read('src/screens/PdfExport.tsx'), /setFailed\(failAlert\('pdf-make', testBuild\)\.message\);/, 'the PDF screen’s own failure line is plain too');
  assert.match(read('src/screens/Editor.tsx'), /failAlert\(how === 'over' \? 'save-over' : 'save-new', testBuild\)/);
  assert.match(read('App.tsx'), /failAlert\('share-file', testBuild\)/);
});

test('editor and drawers: the same keyboard overlap as the Viewer; text, find and replace and fields clear the keyboard and the code-key row', async () => {
  assert.equal(L.editorBottom(384, 34, false), 384, 'keyboard plus the code-key row');
  assert.equal(L.editorBottom(0, 34, false), 34, 'keyboard down: above the home indicator');
  assert.equal(L.editorBottom(384, 34, true), 0, 'the find and replace bar sits on the keyboard itself');
  assert.equal(L.drawerMaxHeight(852, 0, 59), Math.round(852 * 0.9));
  assert.equal(L.drawerMaxHeight(852, 336, 59), 852 - 336 - 59 - 12, 'never taller than the room above the keyboard');
  assert.equal(L.drawerMaxHeight(600, 560, 59), 160, 'a floor');
  for (const f of await walkSrc()) assert.ok(!/KeyboardAvoidingView/.test(readFileSync(f, 'utf8')), `${f} still uses KeyboardAvoidingView`);
  const ed = read('src/screens/Editor.tsx');
  assert.match(ed, /const keyboard = useKeyboardOverlap\(\);/);
  assert.match(ed, /keyboard=\{keyboard\}>/, 'the find and replace bar sits on the keyboard');
  assert.match(ed, /<View style=\{\{ height: editorBottom\(keyboard, insets\.bottom, finding\)/, 'the text box ends above the keyboard, so its last lines scroll into view');
  assert.match(ed, /<InputAccessoryView nativeID=\{KEYS_ID\}>/, 'the code-key row stays as it was');
  assert.match(ed, /inputAccessoryViewID=\{KEYS_ID\}/);
  const kit = read('src/ui/Kit.tsx');
  assert.match(kit, /const keyboard = useKeyboardOverlap\(\);\s+return \(\s+<Modal/);
  assert.match(kit, /paddingBottom: keyboard \}\}/);
  assert.match(kit, /maxHeight: drawerMaxHeight\(height, keyboard, insets\.top\)/);
});
