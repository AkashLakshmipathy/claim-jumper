import { useEffect, useState } from 'react';

/** When the first plot is dug after filing, and the beat between plots, in ms. */
export const DIG_START = 300;
export const DIG_MS = 700;
/** The FILED stamp lands this long after the last plot is dug. */
export const STAMP_AFTER = 650;

/** True when the player has asked their device for less motion. */
export const stillMotion = (): boolean =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Count a number up from zero after a wait. With `ms` of zero, or when the
 * player has asked for less motion, the number is simply there.
 */
export const useCountUp = (target: number, delay = 450, ms = 700): number => {
  const still = ms <= 0 || stillMotion();
  const [value, setValue] = useState(still ? target : 0);
  useEffect(() => {
    if (still) return;
    let frame = 0;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / ms));
      setValue(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, delay, ms, still]);
  return still ? target : value;
};
