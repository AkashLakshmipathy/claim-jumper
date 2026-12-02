import { pick, randInt, type Rng } from './rng';
import {
  cellOf,
  inBounds,
  xOf,
  yOf,
  type Dir,
  type LandmarkKind,
  type Step,
  type Terrain,
} from './types';

export type RiddleResult =
  | { ok: true; cell: number; path: number[] }
  | { ok: false; reason: string };

const DELTA: Record<Dir, { dx: number; dy: number }> = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 },
};

const DIRS: readonly Dir[] = ['N', 'E', 'S', 'W'];

const distance = (a: number, b: number): number =>
  Math.abs(xOf(a) - xOf(b)) + Math.abs(yOf(a) - yOf(b));

const cellsOf = (terrain: Terrain, kind: LandmarkKind): number[] =>
  terrain.landmarks.filter((l) => l.kind === kind).map((l) => l.cell);

export const isRiver = (terrain: Terrain, cell: number): boolean =>
  terrain.riverX[yOf(cell)] === xOf(cell);

export const isRail = (terrain: Terrain, cell: number): boolean =>
  terrain.railY === yOf(cell);

/** Find the one cell a start step names, or null if it is ambiguous. */
const resolveStart = (
  step: Extract<Step, { t: 'start' }>,
  terrain: Terrain
): number | null => {
  const candidates = cellsOf(terrain, step.kind);
  if (candidates.length === 0) return null;
  if (!step.pick) return candidates.length === 1 ? (candidates[0] ?? null) : null;

  const anchors = cellsOf(terrain, step.pick.to);
  if (anchors.length === 0 || step.pick.to === step.kind) return null;
  const scored = candidates.map((cell) => ({
    cell,
    d: Math.min(...anchors.map((a) => distance(cell, a))),
  }));
  scored.sort((a, b) => (step.pick?.rel === 'nearest' ? a.d - b.d : b.d - a.d));
  const best = scored[0];
  const next = scored[1];
  if (!best) return null;
  // A tie means the riddle has two answers. Reject it.
  if (next && next.d === best.d) return null;
  return best.cell;
};

/**
 * Walk a riddle across the land. A riddle is valid only when every step can be
 * taken, so a valid riddle always names exactly one plot.
 */
export const evaluate = (steps: readonly Step[], terrain: Terrain): RiddleResult => {
  const first = steps[0];
  if (!first || first.t !== 'start') return { ok: false, reason: 'no start' };
  const start = resolveStart(first, terrain);
  if (start === null) return { ok: false, reason: 'ambiguous start' };

  let x = xOf(start);
  let y = yOf(start);
  const path = [start];

  for (const step of steps.slice(1)) {
    if (step.t === 'start') return { ok: false, reason: 'second start' };
    const { dx, dy } = DELTA[step.dir];
    if (step.t === 'walk') {
      for (let i = 0; i < step.count; i++) {
        x += dx;
        y += dy;
        if (!inBounds(x, y)) return { ok: false, reason: 'walked off the map' };
        path.push(cellOf(x, y));
      }
    } else {
      let found = false;
      while (!found) {
        x += dx;
        y += dy;
        if (!inBounds(x, y)) return { ok: false, reason: 'never reached' };
        const cell = cellOf(x, y);
        path.push(cell);
        found = step.feature === 'river' ? isRiver(terrain, cell) : isRail(terrain, cell);
      }
    }
  }
  return { ok: true, cell: cellOf(x, y), path };
};

/** Extra rules that make a valid riddle a fair and interesting one. */
export const validate = (steps: readonly Step[], terrain: Terrain): RiddleResult => {
  const result = evaluate(steps, terrain);
  if (!result.ok) return result;
  const moves = steps.length - 1;
  if (moves < 2 || moves > 4) return { ok: false, reason: 'wrong length' };
  if (result.cell === result.path[0]) return { ok: false, reason: 'ends at start' };
  if (new Set(result.path).size !== result.path.length)
    return { ok: false, reason: 'path crosses itself' };
  return result;
};

/**
 * The plot a careless reader lands on: they ignore the qualifier on the start,
 * or they turn the wrong way on the last leg. The map can bait this plot.
 */
export const carelessAnswer = (
  steps: readonly Step[],
  terrain: Terrain
): number | null => {
  const truth = evaluate(steps, terrain);
  if (!truth.ok) return null;
  const first = steps[0];
  const variants: Step[][] = [];

  if (first && first.t === 'start' && first.pick) {
    const flipped: Step = {
      t: 'start',
      kind: first.kind,
      pick: {
        rel: first.pick.rel === 'nearest' ? 'farthest' : 'nearest',
        to: first.pick.to,
      },
    };
    variants.push([flipped, ...steps.slice(1)]);
  }
  const last = steps[steps.length - 1];
  if (last && last.t === 'walk') {
    const opposite: Record<Dir, Dir> = { N: 'S', S: 'N', E: 'W', W: 'E' };
    variants.push([
      ...steps.slice(0, -1),
      { t: 'walk', dir: opposite[last.dir], count: last.count },
    ]);
  }
  for (const variant of variants) {
    const r = evaluate(variant, terrain);
    if (r.ok && r.cell !== truth.cell) return r.cell;
  }
  return null;
};

// ---------------------------------------------------------------------------
// Wording. Landmarks are never named plainly.
// ---------------------------------------------------------------------------

const LANDMARK_NAMES: Record<LandmarkKind, readonly string[]> = {
  graveyard: ['where the quiet folk sleep', 'the garden of stones', 'the last address in town'],
  chapel: ['the house with the Sunday voice', 'where the bell keeps the hours', 'the roof that points at heaven'],
  well: ['the eye that never blinks', 'the mouth that drinks the rain', 'where a bucket goes to drown'],
  gallows: ['the tree that bears one fruit', "the judge's last word", 'where the rope remembers'],
  mine: ["the mountain's open mouth", 'the door to the dark', 'where daylight waits at the gate'],
  windmill: ['the giant that waves at no one', 'four arms and never a hand', 'the wheel the wind turns'],
  saloon: ['where thirst is sold by the glass', 'the doors that swing both ways', 'the loudest roof at night'],
  tower: ['the barrel on long legs', 'where the engines drink', 'the tank that stands above the steeple'],
};

const FEATURE_NAMES: Record<'river' | 'rail', readonly string[]> = {
  river: ['the silver road', 'the road that raises no dust', 'the water that will not wait'],
  rail: ['the iron road', 'the twin ribbons', 'the ladder laid flat'],
};

const DIR_NAMES: Record<Dir, readonly string[]> = {
  N: ['toward the cold star', 'into the north wind'],
  E: ['toward sunrise', 'to meet the morning'],
  S: ['toward the noon sun', 'the way the geese go in autumn'],
  W: ['toward the dying sun', 'after the sunset'],
};

const COUNT_NAMES: Record<number, readonly string[]> = {
  1: ['a single stride', 'one pace and no more'],
  2: ['as many paces as a crow has wings', 'a pair of strides'],
  3: ['as many paces as a stool has legs', 'three strides'],
  4: ['as many paces as a horse has shoes', 'four strides'],
};

const cap = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Turn riddle steps into verse. The rng only chooses between wordings. */
export const renderRiddle = (steps: readonly Step[], rng: Rng): string[] => {
  const lines: string[] = [];
  for (const step of steps) {
    if (step.t === 'start') {
      const place = pick(rng, LANDMARK_NAMES[step.kind]);
      if (step.pick) {
        const anchor = pick(rng, LANDMARK_NAMES[step.pick.to]);
        const rel = step.pick.rel === 'nearest' ? 'the one nearest' : 'the one farthest from';
        lines.push(`Begin at ${place},`);
        lines.push(`${rel} ${anchor}.`);
      } else {
        lines.push(`Begin at ${place}.`);
      }
    } else if (step.t === 'walk') {
      const count = pick(rng, COUNT_NAMES[step.count] ?? [`${step.count} strides`]);
      lines.push(`${cap(pick(rng, ['walk', 'go', 'march']))} ${pick(rng, DIR_NAMES[step.dir])}, ${count}.`);
    } else {
      const feature = pick(rng, FEATURE_NAMES[step.feature]);
      lines.push(`${cap(pick(rng, ['keep', 'press on', 'ride']))} ${pick(rng, DIR_NAMES[step.dir])} until you stand on ${feature}.`);
    }
  }
  lines.push(pick(rng, ['There the Mother Lode sleeps.', 'Dig where you stand.', 'Under your boots lies the Mother Lode.']));
  return lines;
};

// ---------------------------------------------------------------------------
// Generation, used when no Sheriff has written the day's riddle.
// ---------------------------------------------------------------------------

const randomMove = (rng: Rng): Step => {
  const dir = pick(rng, DIRS);
  if (rng() < 0.45) {
    // Only directions that can ever reach the feature make sense.
    const feature = dir === 'N' || dir === 'S' ? pick(rng, ['rail', 'river'] as const) : 'river';
    return { t: 'until', dir, feature };
  }
  return { t: 'walk', dir, count: randInt(rng, 1, 4) };
};

const randomStart = (rng: Rng, terrain: Terrain): Step => {
  const kinds = [...new Set(terrain.landmarks.map((l) => l.kind))];
  const kind = pick(rng, kinds);
  const twins = cellsOf(terrain, kind).length > 1;
  if (!twins) return { t: 'start', kind };
  const others = kinds.filter((k) => k !== kind);
  return {
    t: 'start',
    kind,
    pick: { rel: pick(rng, ['nearest', 'farthest'] as const), to: pick(rng, others) },
  };
};

export type GeneratedRiddle = { steps: Step[]; cell: number; path: number[] };

/**
 * Build a random riddle and keep it only if it passes `validate` and ends on
 * an allowed plot. Prefers tougher riddles: a twin landmark to tell apart and
 * at least one "until" leg.
 */
export const generateRiddle = (
  rng: Rng,
  terrain: Terrain,
  allowed: (cell: number) => boolean
): GeneratedRiddle => {
  const hasTwins = terrain.landmarks.some(
    (l) => cellsOf(terrain, l.kind).length > 1
  );
  for (let attempt = 0; attempt < 4000; attempt++) {
    const strict = attempt < 2500;
    const steps: Step[] = [randomStart(rng, terrain)];
    const moves = randInt(rng, 2, 4);
    for (let i = 0; i < moves; i++) steps.push(randomMove(rng));

    const result = validate(steps, terrain);
    if (!result.ok || !allowed(result.cell)) continue;
    if (strict) {
      const first = steps[0];
      const usesTwin = first !== undefined && first.t === 'start' && first.pick !== undefined;
      const usesUntil = steps.some((s) => s.t === 'until');
      if (!usesUntil || (hasTwins && !usesTwin)) continue;
    }
    return { steps, cell: result.cell, path: result.path };
  }
  throw new Error('could not generate a riddle for this terrain');
};
