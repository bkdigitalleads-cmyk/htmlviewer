/**
 * Files handed over by another app (the share sheet, Open in), as pure
 * rules checked by `npm test`.
 *
 * iOS puts the hand-over copy in Documents/Inbox, or (newer iOS) in a
 * temporary folder whose name ends in "-Inbox". The app may read it and
 * delete it, never write to it: expo-file-system's File.open() with no
 * mode opens read and write (FileHandle forUpdating), which iOS refuses
 * there ("You don't have permission to save the file ... in the folder
 * Inbox"). So the app only reads it (one whole read), keeps its own copy,
 * and then deletes the hand-over copy.
 */

/** True for a file URL in either hand-over location. */
export function isHandOver(url: string): boolean {
  if (!/^file:/i.test(url)) return false;
  let path = url.replace(/^file:\/\//i, '');
  try {
    path = decodeURIComponent(path);
  } catch {
    // keep as is
  }
  const parts = path.split('/').filter(Boolean);
  const dirs = parts.slice(0, -1);
  return dirs.some((d, i) => (d === 'Inbox' && dirs[i - 1] === 'Documents') || /-Inbox$/.test(d));
}

/** The step of keeping a file that failed. */
export type KeepStep = 'read' | 'size' | 'copy' | 'check' | 'record' | 'picker';

const PLAIN: Record<KeepStep, string> = {
  read: 'The file could not be read. Share it again from the other app.',
  size: 'This file is too large to open here (over 25 MB).',
  copy: 'The file could not be copied into the app. Check that the iPhone has space, then try again.',
  check: 'This kind of file does not open here.',
  record: 'The file was copied but could not be added to Recent. Try once more.',
  picker: 'The Files picker did not open. Try once more.',
};

/** A plain sentence for a step, never a native error's own text. */
export function plainFor(step: KeepStep): string {
  return PLAIN[step];
}

/**
 * The alert text for a failed keep: the plain reason (a refusal's own
 * sentence, or the step's sentence), and in test builds only the step
 * that failed, so a TestFlight report says where it broke.
 */
export function keepAlert(step: KeepStep, reason: string | null, testBuild: boolean): string {
  const text = reason && reason.trim() ? reason.trim() : plainFor(step);
  return withStep(text, step, testBuild);
}

/** A plain sentence, with the step that failed added in test builds only. */
export function withStep(text: string, step: string, testBuild: boolean): string {
  return testBuild ? `${text} (Step: ${step}.)` : text;
}

/** Duplicate deliveries of one hand-over (launch URL and open event) inside this window count once. */
export const SAME_DELIVERY_MS = 4000;

/**
 * Whether a delivered file URL is taken. The same URL again within a few
 * seconds is the same delivery; later it is a new share (iOS reuses the
 * name, for example a second share of test-page.html after the first copy
 * was deleted), so it is taken again.
 */
export function takeDelivery(seen: Map<string, number>, url: string, now: number): boolean {
  for (const [u, at] of seen) if (now - at > SAME_DELIVERY_MS) seen.delete(u);
  const at = seen.get(url);
  if (at != null && now - at <= SAME_DELIVERY_MS) return false;
  seen.set(url, now);
  return true;
}

/**
 * The same file handed over again (shared twice from Mail, say): the kept
 * files it could be a repeat of, newest first. A candidate came from
 * outside the app, has the same name and is the same size; the caller then
 * compares the bytes. A file made in the app, or a kept copy that was
 * edited and saved over (so its size or bytes changed), is never a repeat.
 */
export function repeatCandidates<T extends { id: string; name: string; size: number; origin: string; openedAt: number }>(files: readonly T[], incoming: { id: string; name: string; size: number }): T[] {
  return files.filter((f) => f.id !== incoming.id && f.origin === 'outside' && f.name === incoming.name && f.size === incoming.size).sort((a, b) => b.openedAt - a.openedAt);
}

/** True when two files hold exactly the same bytes. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
