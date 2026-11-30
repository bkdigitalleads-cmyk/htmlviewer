const sharp = require('sharp');
const opentype = require('opentype.js');
const fs = require('fs');
const path = require('path');

// App Store screenshots, from the app's own screens (Cash Counter's method).
//
// Sources (store/screens/): the real app screens of 1.0.0 build 2 rendered at
// 393x852 points and 4x (1572x3408) from a throwaway react-native-web copy of
// the app (the same one that makes docs/design/after), light theme, with
// made-up sample content (a monthly statement with no bank name, the garden
// club sample page, made-up file names); the in-app paywall alone is rendered
// at exactly 3x (1179x2556) with the prices as set in App Store Connect
// ($4.99 a week with 3 days free, $14.99 a year, $19.99 once). Nothing is
// upscaled: every screen is scaled down onto its canvas.
//
// `node store/screenshots.js` writes store/screenshots/:
//   67/1.png to 67/6.png at 1320x2868 (6.9 inch)
//   61/1.png to 61/6.png at 1206x2622 (6.3 inch)
//   paywall.png at 1179x2556, the in-app paywall alone, for the purchase review screenshot
// All PNG, RGB with no alpha channel, sRGB.
//
// Each screenshot is the app's paper color, a short caption at the top in the
// app's monospace, bold (drawn as outlines, so it looks the same anywhere),
// a short teal rule under it, and the screen under that with rounded corners,
// or a cut of it (`crop`, top and height as shares of the screen). No device
// frames, gradients, emoji or brand names.

const ROOT = path.join(__dirname, '..');
const SRC = path.join(__dirname, 'screens');
const OUT = path.join(__dirname, 'screenshots');
const BOLD = opentype.loadSync(path.join(ROOT, 'assets/fonts/JetBrainsMonoNL-Bold.ttf'));

const T = { bg: '#F6F5F2', ink: '#16171A', rule: '#0B6E66', edge: 'rgba(22,23,26,0.16)' };

// The plan in store/metadata.md, in order.
const SHOTS = [
  { file: 'page', caption: 'Open Any HTML File' },
  { file: 'source-find', caption: 'See and Search the Code' },
  { file: 'editor', caption: 'Edit and Preview Live' },
  { file: 'open-from-mail', caption: 'Open From Mail or Files', crop: { top: 0.19, height: 0.66 } },
  { file: 'pdf', caption: 'Save as PDF' },
  { file: 'recent', caption: 'Your Recent Files' },
];

const SIZES = [
  { dir: '67', width: 1320, height: 2868 },
  { dir: '61', width: 1206, height: 2622 },
];

/** One line, or two balanced lines, at the largest size up to `max` that fits `maxW`. */
function captionLines(text, maxW, max) {
  const w = (t, s) => BOLD.getAdvanceWidth(t, s);
  if (w(text, max) <= maxW) return { lines: [text], size: max };
  const words = text.split(' ');
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const wide = Math.max(w(a, max), w(b, max));
    if (!best || wide < best.wide) best = { lines: [a, b], wide };
  }
  return { lines: best.lines, size: Math.min(max, Math.floor((max * maxW) / best.wide)) };
}

function centered(font, text, cx, y, size, fill) {
  const x = cx - font.getAdvanceWidth(text, size) / 2;
  return `<path d="${font.getPath(text, x, y, size).toPathData(2)}" fill="${fill}"/>`;
}

async function shot(s, size) {
  const { width: W, height: H } = size;
  const k = W / 1320;
  // The caption sits in the same band on every shot so the screens line up across the set.
  const cap = captionLines(s.caption, W * 0.86, Math.round(104 * k));
  const lineH = Math.round(cap.size * 1.12);
  const bandTop = Math.round(150 * k);
  const bandH = lineH * 2;
  const firstBase = bandTop + (bandH - lineH * cap.lines.length) / 2 + cap.size * 0.8;
  let svg = cap.lines.map((l, i) => centered(BOLD, l, W / 2, firstBase + i * lineH, cap.size, T.ink)).join('');
  const below = bandTop + bandH + Math.round(24 * k);
  const ruleW = Math.round(120 * k);
  const ruleH = Math.round(12 * k);
  svg += `<rect x="${(W - ruleW) / 2}" y="${below + Math.round(10 * k)}" width="${ruleW}" height="${ruleH}" rx="${ruleH / 2}" fill="${T.rule}"/>`;
  const screenTop = below + Math.round(90 * k);
  const bottom = Math.round(110 * k);

  const src = path.join(SRC, `${s.file}.png`);
  const meta = await sharp(src).metadata();
  const crop = s.crop ?? { top: 0, height: 1 };
  const cutTop = Math.round(meta.height * crop.top);
  const cutH = Math.round(meta.height * crop.height);
  const availH = H - screenTop - bottom;
  const maxW = Math.round(W * (s.crop ? 0.9 : 0.84));
  const sw = Math.min(maxW, Math.floor((availH * meta.width) / cutH));
  const sh = Math.round((cutH * sw) / meta.width);
  if (sw > meta.width) throw new Error(`${s.file} would be upscaled`);
  const radius = Math.round(64 * k);
  const screen = await sharp(src)
    .extract({ left: 0, top: cutTop, width: meta.width, height: cutH })
    .resize(sw, sh, { kernel: 'lanczos3' })
    .composite([{ input: Buffer.from(`<svg width="${sw}" height="${sh}"><rect width="${sw}" height="${sh}" rx="${radius}" fill="#fff"/></svg>`), blend: 'dest-in' }])
    .png()
    .toBuffer();
  const sx = Math.round((W - sw) / 2);
  const sy = screenTop + Math.max(0, Math.round((availH - sh) / 2));
  const edge = `<rect x="${sx - 1}" y="${sy - 1}" width="${sw + 2}" height="${sh + 2}" rx="${radius + 1}" fill="none" stroke="${T.edge}" stroke-width="${Math.max(2, Math.round(3 * k))}"/>`;
  const base = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="${T.bg}"/>${svg}${edge}</svg>`;
  return sharp(Buffer.from(base))
    .composite([{ input: screen, left: sx, top: sy }])
    .flatten({ background: T.bg })
    .removeAlpha()
    .toColourspace('srgb')
    .withIccProfile('srgb')
    .png({ compressionLevel: 9 });
}

async function main() {
  for (const size of SIZES) {
    const dir = path.join(OUT, size.dir);
    fs.mkdirSync(dir, { recursive: true });
    for (const [i, s] of SHOTS.entries()) {
      const file = path.join(dir, `${i + 1}.png`);
      await (await shot(s, size)).toFile(file);
      console.log('wrote', path.relative(ROOT, file));
    }
  }
  // The paywall alone, no caption, already exactly 1179x2556 (393x852 points at 3x).
  const pay = sharp(path.join(SRC, 'paywall.png'));
  const m = await pay.metadata();
  if (m.width !== 1179 || m.height !== 2556) throw new Error(`paywall source is ${m.width}x${m.height}`);
  await pay.flatten({ background: '#FFFFFF' }).removeAlpha().toColourspace('srgb').withIccProfile('srgb').png({ compressionLevel: 9 }).toFile(path.join(OUT, 'paywall.png'));
  console.log('wrote store/screenshots/paywall.png');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
