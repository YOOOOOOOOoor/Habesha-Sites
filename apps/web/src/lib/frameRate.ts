/** Decides from the time between drawn frames (in milliseconds) whether a device is struggling. */

/** A screen that can go at least this fast between two frames is not simply limited to 30 frames a second. */
const QUICK_FRAME = 24;
const SLOW_FPS = 40;
const VERY_SLOW_FPS = 24;

/**
 * True when the page is drawn slowly. Phones in battery saver draw a steady 30 frames a second, which looks fine and
 * which turning effects off cannot change, so an even 30 does not count; an uneven 30 does.
 */
export function isSlow(frames: readonly number[]): boolean {
  if (!frames.length) return false;
  const total = frames.reduce((sum, frame) => sum + frame, 0);
  const fps = (frames.length * 1000) / total;
  if (fps < VERY_SLOW_FPS) return true;
  const quick = [...frames].sort((a, b) => a - b)[Math.floor(frames.length * .2)]!;
  return fps < SLOW_FPS && quick <= QUICK_FRAME;
}

/** Four slow seconds out of the last six: one stutter while something loads is not enough. */
export function staysSlow(seconds: readonly boolean[]): boolean {
  return seconds.slice(-6).filter(Boolean).length >= 4;
}
