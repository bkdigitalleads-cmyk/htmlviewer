/**
 * The app's own copies of the files people open. Each kept file gets its
 * own folder under Documents/library/<dir>/, with the main file and any
 * files that came with it (style sheets, pictures) placed where the page
 * looks for them. The web view may read only that folder.
 *
 * Files that arrive from another app (Mail, Files, Messages) are handed
 * over by iOS as a copy in Documents/Inbox (Info.plist
 * LSSupportsOpeningDocumentsInPlace is false). The app copies it into its
 * folder and deletes the Inbox copy. The original in the other app is
 * never touched.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { classify, kindOf, Kind } from './filetypes';
import { decodeBytes } from './text';
import { copyName, isWorkingFile, lastPart, safeFileName, safeRelPath, uniqueName } from './names';
import { cssRefs, FolderFile, planFolder, references } from './page';
import type { FileRow } from './db/repo';
import type { Origin } from './rules';
import { isHandOver, keepAlert, KeepStep, repeatCandidates, sameBytes } from './incoming';
import { SAMPLE_FILES, SAMPLE_NAME } from './sample';

/** Files over this size do not open (a page this big is almost never one file a person reads). */
export const MAX_BYTES = 25_000_000;

/** A file that did not open: a plain sentence for the person, and the step it failed at (named in test builds). */
export class Refused extends Error {
  step: KeepStep;
  reason: string | null;
  constructor(reason: string | null, step: KeepStep) {
    super(keepAlert(step, reason, false));
    this.step = step;
    this.reason = reason;
  }
}

function libDir(): Directory {
  const d = new Directory(Paths.document, 'library');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

export function itemDir(dir: string): Directory {
  return new Directory(libDir(), dir);
}

/** The file:// URL of a file's folder, ending in "/". */
export function folderUrl(row: FileRow): string {
  const u = itemDir(row.dir).uri;
  return u.endsWith('/') ? u : `${u}/`;
}

function fileAt(dir: string, path: string): File {
  return new File(itemDir(dir), ...path.split('/'));
}

export function mainFile(row: FileRow, path = row.main): File {
  return fileAt(row.dir, path);
}

const newDirId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
export const newId = () => `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function ensureParent(dir: Directory, path: string) {
  const parts = path.split('/').slice(0, -1);
  if (parts.length === 0) return;
  const d = new Directory(dir, ...parts);
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
}

/** Reads a whole file with read access only (Data(contentsOf:) on iOS): never File.open(), which opens read and write. */
function readOnly(f: File, step: KeepStep): Uint8Array {
  try {
    return f.bytesSync();
  } catch {
    throw new Refused(null, step);
  }
}

/** Writes bytes as a new file in the app's own folder (content only, so it never takes on the hand-over copy's read-only mode). */
function writeNew(dir: Directory, path: string, bytes: Uint8Array) {
  ensureParent(dir, path);
  const f = new File(dir, ...path.split('/'));
  f.create({ overwrite: true });
  f.write(bytes);
}

function removeDir(dir: Directory) {
  try {
    if (dir.exists) dir.delete();
  } catch {
    // nothing to clean
  }
}

export interface Source {
  uri: string;
  name: string;
}

/**
 * Keeps one file, or a page with the files picked with it: a new folder,
 * the main file in it, and the rest placed where the page looks for them.
 *
 * The sources (a hand-over copy in Inbox, or the picker's copies) are
 * only ever read, once each: the main file is copied into the new folder
 * first, then its size and type are checked from the app's own copy, and
 * the folder is removed again when it is refused. Every failure is a
 * Refused with the step it failed at and a plain sentence (never a native
 * error's own text).
 */
export function keepFiles(sources: Source[], origin: Origin, now = Date.now()): FileRow {
  if (sources.length === 0) throw new Refused('Nothing was picked.', 'picker');
  const named = sources.map((s) => ({ ...s, name: safeFileName(s.name || lastPart(s.uri), 'file.html') }));
  // The main file: the first page, else the first file of the ten types, else the first text file.
  const pick =
    named.find((s) => kindOf(s.name) === 'html') ??
    named.find((s) => kindOf(s.name) != null) ??
    named[0];
  const rest = named.filter((s) => s !== pick);
  const src = new File(pick.uri);
  // A stat (read access) first, so a very large file is never read into memory.
  let statSize = 0;
  try {
    statSize = src.size ?? 0;
  } catch {
    statSize = 0;
  }
  if (statSize > MAX_BYTES) throw new Refused(null, 'size');

  // 1. Copy the main file into a new folder of the app's own, reading the source once.
  const bytes = readOnly(src, 'read');
  // A name with no extension that reads as text gets ".txt", so it opens the same way next time.
  const mainName = safeRelPath(kindOf(pick.name) ? pick.name : `${pick.name}.txt`) ?? 'file.txt';
  const dirId = newDirId();
  const dir = itemDir(dirId);
  try {
    dir.create({ intermediates: true, idempotent: true });
    writeNew(dir, mainName, bytes);
  } catch {
    removeDir(dir);
    throw new Refused(null, 'copy');
  }

  // 2. Check the app's copy: its size and its type. Refused: the folder goes again.
  const copy = new File(dir, mainName);
  let kind: Kind;
  let copyBytes: Uint8Array;
  try {
    copyBytes = copy.bytesSync();
  } catch {
    removeDir(dir);
    throw new Refused(null, 'copy');
  }
  if (copyBytes.length > MAX_BYTES) {
    removeDir(dir);
    throw new Refused(null, 'size');
  }
  const verdict = classify(pick.name, copyBytes.subarray(0, 8000));
  if ('refuse' in verdict) {
    removeDir(dir);
    throw new Refused(verdict.refuse, 'check');
  }
  kind = verdict.kind;

  // 3. Files picked with a page go where the page looks for them. One that cannot be read is left out.
  if (rest.length > 0) {
    const read = rest.map((s) => {
      try {
        return { s, bytes: new File(s.uri).bytesSync() as Uint8Array | null };
      } catch {
        return { s, bytes: null };
      }
    });
    const refs = kind === 'html' ? references(decodeBytes(copyBytes).text) : [];
    const companions = read.map(({ s, bytes: b }) => (b && kindOf(s.name) === 'css' ? { name: s.name, refs: cssRefs(decodeBytes(b).text) } : { name: s.name }));
    const plan = planFolder({ name: mainName, refs }, companions);
    for (const p of plan.placements) {
      const from = read.find((r) => r.s.name === p.from);
      if (!from?.bytes) continue;
      try {
        writeNew(dir, p.to, from.bytes);
      } catch {
        // a companion that cannot be copied is left out; the page still opens
      }
    }
  }

  return {
    id: newId(),
    name: mainName,
    dir: dirId,
    main: mainName,
    kind,
    origin,
    folder: '',
    scripts: null,
    remote: null,
    size: copyBytes.length,
    createdAt: now,
    openedAt: now,
    updatedAt: now,
  };
}

/** A file handed over by another app (Open in, the share sheet). The hand-over copy is only read here. */
export function keepIncoming(url: string, now = Date.now()): FileRow {
  return keepFiles([{ uri: url, name: lastPart(url) }], 'outside', now);
}

/**
 * The file already kept that a newly kept one repeats byte for byte, if any
 * (the same attachment shared a second time). Only read access is used, and
 * a kept file that cannot be read is simply not a match.
 */
export function findRepeat(row: FileRow, files: readonly FileRow[]): FileRow | null {
  const candidates = repeatCandidates(files, row);
  if (candidates.length === 0) return null;
  let mine: Uint8Array;
  try {
    mine = mainFile(row).bytesSync();
  } catch {
    return null;
  }
  for (const f of candidates) {
    try {
      if (sameBytes(mainFile(f).bytesSync(), mine)) return f;
    } catch {
      // not a match
    }
  }
  return null;
}

/** After a kept file is recorded: deletes the hand-over copy (Inbox or *-Inbox). A failed delete is ignored; iOS clears it in time. */
export function releaseHandOver(url: string): void {
  if (!isHandOver(url)) return;
  try {
    const f = new File(url);
    if (f.exists) f.delete();
  } catch {
    // ignored
  }
}

/** Writes text as a new kept file made in the app (pasted code, the sample). */
export function keepText(name: string, kind: Kind, text: string, now = Date.now(), extra: { path: string; text: string }[] = []): FileRow {
  const dirId = newDirId();
  const dir = itemDir(dirId);
  dir.create({ intermediates: true, idempotent: true });
  const main = safeFileName(name, 'Pasted code.txt');
  const f = new File(dir, main);
  f.create();
  f.write(text);
  for (const e of extra) {
    const p = safeRelPath(e.path);
    if (!p) continue;
    ensureParent(dir, p);
    const ef = new File(dir, ...p.split('/'));
    ef.create();
    ef.write(e.text);
  }
  return { id: newId(), name: main, dir: dirId, main, kind, origin: 'made', folder: '', scripts: null, remote: null, size: f.size ?? text.length, createdAt: now, openedAt: now, updatedAt: now };
}

/** The sample page with its style sheet and chart beside it. */
export function keepSample(now = Date.now()): FileRow {
  const [main, ...rest] = SAMPLE_FILES;
  return keepText(SAMPLE_NAME, 'html', main.text, now, rest);
}

/** The text of a file in a kept folder (the main file unless a path is given). */
export function readText(row: FileRow, path = row.main): { text: string; encoding: string } {
  const f = mainFile(row, path);
  if (!f.exists) throw new Refused('This file is no longer on the phone.', 'read');
  return decodeBytes(f.bytesSync());
}

let viewSeq = 0;

/**
 * Writes the page copy beside the file it shows (so its relative links
 * work), as UTF-8 with a byte order mark, and removes earlier copies.
 * Returns its file:// URL.
 */
export function writeView(row: FileRow, path: string, html: string): string {
  const parts = path.split('/');
  const parent = parts.length > 1 ? new Directory(itemDir(row.dir), ...parts.slice(0, -1)) : itemDir(row.dir);
  try {
    for (const f of parent.list()) if (f instanceof File && f.name.startsWith('.hv-view-')) f.delete();
  } catch {
    // an old copy that will not go is harmless
  }
  const f = new File(parent, `.hv-view-${++viewSeq}.html`);
  f.create({ overwrite: true });
  f.write(`﻿${html}`);
  return f.uri;
}

/** Every file in a kept folder except the app's working files, for the PDF (at most 30 MB in all). */
export function folderFiles(row: FileRow): Map<string, FolderFile> {
  const out = new Map<string, FolderFile>();
  let total = 0;
  const walk = (d: Directory, prefix: string, depth: number) => {
    if (depth > 6) return;
    for (const e of d.list()) {
      if (isWorkingFile(e.name)) continue;
      const path = prefix ? `${prefix}/${e.name}` : e.name;
      if (e instanceof Directory) walk(e, path, depth + 1);
      else if (e instanceof File) {
        const size = e.size ?? 0;
        if (size > 10_000_000 || total + size > 30_000_000) continue;
        total += size;
        const isCss = kindOf(e.name) === 'css';
        out.set(path.toLowerCase(), { path, base64: isCss ? '' : e.base64Sync(), text: isCss ? decodeBytes(e.bytesSync()).text : undefined });
      }
    }
  };
  walk(itemDir(row.dir), '', 0);
  return out;
}

/** Saves the editor's text over the app's copy. The original in the other app is never touched. */
export function saveOver(row: FileRow, text: string, now = Date.now()): FileRow {
  const f = mainFile(row);
  if (!f.exists) f.create();
  f.write(text);
  return { ...row, size: f.size ?? text.length, updatedAt: now, openedAt: now };
}

function copyTree(from: Directory, to: Directory, depth = 0) {
  if (depth > 6) return;
  if (!to.exists) to.create({ intermediates: true, idempotent: true });
  for (const e of from.list()) {
    if (isWorkingFile(e.name)) continue;
    if (e instanceof Directory) copyTree(e, new Directory(to, e.name), depth + 1);
    else if (e instanceof File) e.copySync(new File(to, e.name));
  }
}

/** Saves the editor's text as a new kept file, in a new folder with copies of the files beside it. */
export function saveAsNew(row: FileRow, text: string, existingNames: string[], now = Date.now()): FileRow {
  const dirId = newDirId();
  const dir = itemDir(dirId);
  copyTree(itemDir(row.dir), dir);
  const name = copyName(row.name, existingNames);
  const old = new File(dir, ...row.main.split('/'));
  try {
    if (old.exists) old.delete();
  } catch {
    // left beside it
  }
  const mainPath = row.main.includes('/') ? `${row.main.slice(0, row.main.lastIndexOf('/') + 1)}${name}` : name;
  const taken = (() => {
    try {
      return itemDir(dirId).list().map((e) => e.name);
    } catch {
      return [];
    }
  })();
  const finalPath = mainPath.includes('/') ? mainPath : uniqueName(mainPath, taken);
  ensureParent(dir, finalPath);
  const f = new File(dir, ...finalPath.split('/'));
  f.create({ overwrite: true });
  f.write(text);
  return { ...row, id: newId(), name: finalPath.split('/').pop() ?? name, dir: dirId, main: finalPath, folder: row.folder, size: f.size ?? text.length, createdAt: now, openedAt: now, updatedAt: now };
}

/** Removes a kept file's folder and everything in it. */
export function removeFolder(row: FileRow): void {
  try {
    const d = itemDir(row.dir);
    if (d.exists) d.delete();
  } catch {
    // already gone
  }
}

/** True when the main file is still there. */
export function exists(row: FileRow, path = row.main): boolean {
  try {
    return mainFile(row, path).exists;
  } catch {
    return false;
  }
}
