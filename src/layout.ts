/**
 * Small layout rules as pure functions checked by `npm test`: how far the
 * keyboard covers the bottom of the screen, and the find bar's spacing,
 * so the bar sits right on the keyboard when it is up and above the home
 * indicator when it is down.
 */

export interface KeyboardFrame {
  /** The window's height, points. */
  windowHeight: number;
  /** The keyboard's top edge on screen (endCoordinates.screenY). */
  screenY: number;
  /** The keyboard's height (endCoordinates.height). */
  height: number;
}

/**
 * How many points of the window the keyboard covers, measured from its top
 * edge. Falls back to the keyboard's height when the top edge is missing
 * (some keyboard events report 0). Never negative, never more than the window.
 */
export function keyboardOverlap(k: KeyboardFrame | null): number {
  if (!k || !(k.windowHeight > 0)) return 0;
  const fromTop = k.screenY > 0 ? k.windowHeight - k.screenY : k.height;
  return Math.max(0, Math.min(k.windowHeight, Math.round(fromTop || 0)));
}

/** The find bar's bottom padding: a small gap on the keyboard, or clear of the home indicator when the keyboard is down. */
export function findBarBottom(overlap: number, insetBottom: number, gap = 8): number {
  return overlap > 0 ? gap : Math.max(insetBottom, gap);
}
