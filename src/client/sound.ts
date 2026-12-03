/**
 * A few short sounds for the dig, made in the browser: no files to load.
 * They are quiet, they play only after the player's own tap, and one switch
 * turns them off for good.
 */

const SOUND_KEY = 'claim-jumper:sound';

let context: AudioContext | null = null;

export const soundOn = (): boolean => {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
};

export const setSound = (on: boolean): void => {
  try {
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  } catch {
    // Storage blocked: the choice lasts for this visit only.
  }
};

/**
 * Call inside a tap handler. A browser lets a page make sound only once the
 * player has touched it, so the dig that follows the tap can be heard.
 */
export const wakeSound = (): void => {
  if (!soundOn()) return;
  try {
    context ??= new AudioContext();
    void context.resume();
  } catch {
    context = null;
  }
};

/** One sine note that fades out. */
const note = (
  ctx: AudioContext,
  at: number,
  hz: number,
  ms: number,
  gain: number
): void => {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(hz, at);
  amp.gain.setValueAtTime(gain, at);
  amp.gain.exponentialRampToValueAtTime(0.0001, at + ms / 1000);
  osc.connect(amp).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + ms / 1000 + 0.02);
};

/** A dull knock: a low note that drops, like a shovel in dirt. */
const thud = (ctx: AudioContext, at: number, gain: number): void => {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(150, at);
  osc.frequency.exponentialRampToValueAtTime(48, at + 0.11);
  amp.gain.setValueAtTime(gain, at);
  amp.gain.exponentialRampToValueAtTime(0.0001, at + 0.14);
  osc.connect(amp).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + 0.16);
};

export type DigSound = {
  /** Milliseconds from now. */
  at: number;
  kind: 'dig' | 'gold' | 'lode' | 'stamp';
};

/** Play a run of dig sounds, each at its moment. Silent if sound is off. */
export const playDig = (sounds: readonly DigSound[]): void => {
  const ctx = context;
  if (!ctx || !soundOn() || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  for (const sound of sounds) {
    const at = now + sound.at / 1000;
    if (sound.kind === 'dig') {
      thud(ctx, at, 0.16);
    } else if (sound.kind === 'gold') {
      // Two bright notes: a coin on a pan.
      note(ctx, at, 1319, 90, 0.05);
      note(ctx, at + 0.07, 1976, 140, 0.05);
    } else if (sound.kind === 'lode') {
      // A rising run for the Mother Lode.
      [1047, 1319, 1568, 2093].forEach((hz, i) =>
        note(ctx, at + i * 0.08, hz, 220, 0.055)
      );
    } else {
      // The stamp: a heavy knock with a short ring.
      thud(ctx, at, 0.22);
      note(ctx, at, 196, 120, 0.05);
    }
  }
};
