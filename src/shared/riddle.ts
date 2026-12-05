import { pick, randInt, shuffle, type Rng } from './rng';
import {
  cellOf,
  inBounds,
  xOf,
  yOf,
  type Dir,
  type Feature,
  type LandmarkKind,
  type StartPick,
  type Step,
  type Target,
  type Terrain,
} from './types';

export type RiddleResult =
  { ok: true; cell: number; path: number[] } | { ok: false; reason: string };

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

/** Whether an "until" leg standing on `cell` has arrived. The edge is handled apart. */
const arrived = (terrain: Terrain, cell: number, target: Target): boolean =>
  target === 'river'
    ? isRiver(terrain, cell)
    : target === 'rail'
      ? isRail(terrain, cell)
      : terrain.landmarks.some((l) => l.cell === cell && l.kind === target);

/** Which side of the railway or river a cell lies on, or null if on it. */
export const sideOf = (
  terrain: Terrain,
  cell: number,
  of: 'river' | 'rail'
): Dir | null => {
  if (of === 'rail') {
    const y = yOf(cell);
    return y < terrain.railY ? 'N' : y > terrain.railY ? 'S' : null;
  }
  const rx = terrain.riverX[yOf(cell)] ?? -1;
  const x = xOf(cell);
  return x > rx ? 'E' : x < rx ? 'W' : null;
};

/** Find the one cell a start step names, or null if it is ambiguous. */
const resolveStart = (
  step: Extract<Step, { t: 'start' }>,
  terrain: Terrain
): number | null => {
  const candidates = cellsOf(terrain, step.kind);
  if (candidates.length === 0) return null;
  const p = step.pick;
  if (!p) return candidates.length === 1 ? (candidates[0] ?? null) : null;

  if (p.rel === 'side') {
    // Only meaningful between twins, and only if exactly one stands on that side.
    if (candidates.length < 2) return null;
    const matches = candidates.filter(
      (c) => sideOf(terrain, c, p.of) === p.side
    );
    return matches.length === 1 ? (matches[0] ?? null) : null;
  }

  const anchors = cellsOf(terrain, p.to);
  if (anchors.length === 0 || p.to === step.kind) return null;
  const scored = candidates.map((cell) => ({
    cell,
    d: Math.min(...anchors.map((a) => distance(cell, a))),
  }));
  scored.sort((a, b) => (p.rel === 'nearest' ? a.d - b.d : b.d - a.d));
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
export const evaluate = (
  steps: readonly Step[],
  terrain: Terrain
): RiddleResult => {
  const first = steps[0];
  if (!first || first.t !== 'start') return { ok: false, reason: 'no start' };
  const start = resolveStart(first, terrain);
  if (start === null) return { ok: false, reason: 'ambiguous start' };
  return walkFrom(start, steps.slice(1), terrain);
};

/** Walk a riddle's legs from a given plot. */
const walkFrom = (
  start: number,
  moves: readonly Step[],
  terrain: Terrain
): RiddleResult => {
  let x = xOf(start);
  let y = yOf(start);
  const path = [start];

  for (const step of moves) {
    if (step.t === 'start') return { ok: false, reason: 'second start' };
    const { dx, dy } = DELTA[step.dir];
    if (step.t === 'beside') {
      if (step !== moves[moves.length - 1])
        return { ok: false, reason: 'beside not last' };
      x += dx;
      y += dy;
      if (!inBounds(x, y)) return { ok: false, reason: 'walked off the map' };
      path.push(cellOf(x, y));
    } else if (step.t === 'walk') {
      for (let i = 0; i < step.count; i++) {
        x += dx;
        y += dy;
        if (!inBounds(x, y)) return { ok: false, reason: 'walked off the map' };
        path.push(cellOf(x, y));
      }
    } else if (step.feature === 'edge') {
      if (!inBounds(x + dx, y + dy))
        return { ok: false, reason: 'never reached' };
      while (inBounds(x + dx, y + dy)) {
        x += dx;
        y += dy;
        path.push(cellOf(x, y));
      }
    } else {
      // "Go until you stand on the river" means nothing to someone already on
      // it: they would walk one stride and stop, which no reader can guess.
      if (arrived(terrain, cellOf(x, y), step.feature))
        return { ok: false, reason: 'starts on feature' };
      let found = false;
      while (!found) {
        x += dx;
        y += dy;
        if (!inBounds(x, y)) return { ok: false, reason: 'never reached' };
        const cell = cellOf(x, y);
        path.push(cell);
        found = arrived(terrain, cell, step.feature);
      }
    }
  }
  return { ok: true, cell: cellOf(x, y), path };
};

/**
 * Where a walker stands after the start and after each leg: the corners of
 * the trail, one per step.
 */
export const cornersOf = (
  steps: readonly Step[],
  terrain: Terrain
): number[] => {
  const out: number[] = [];
  for (let i = 1; i <= steps.length; i++) {
    const r = evaluate(steps.slice(0, i), terrain);
    if (!r.ok) return out;
    out.push(r.cell);
  }
  return out;
};

/**
 * The shape of a rendered verse: an optional caption, one or two lines that
 * name the start, one line per leg, and a closing line.
 */
export const verseShape = (
  lines: readonly string[]
): { intro: number; start: number; legs: number } => {
  const intro = lines[0]?.endsWith(':') ? 1 : 0;
  const start = lines[intro]?.endsWith(',') ? 2 : 1;
  return { intro, start, legs: Math.max(0, lines.length - intro - start - 1) };
};

/** The plots touching `cell` on its four sides: the choices for a "beside" leg. */
export const neighbours = (cell: number): number[] =>
  DIRS.map((d) => ({ x: xOf(cell) + DELTA[d].dx, y: yOf(cell) + DELTA[d].dy }))
    .filter(({ x, y }) => inBounds(x, y))
    .map(({ x, y }) => cellOf(x, y));

/** Where a riddle stands just before its "beside" leg, or null if it has none. */
export const besideFrom = (
  steps: readonly Step[],
  path: readonly number[]
): number | null =>
  steps[steps.length - 1]?.t === 'beside'
    ? (path[path.length - 2] ?? null)
    : null;

/** Extra rules that make a valid riddle a fair and interesting one. */
export const validate = (
  steps: readonly Step[],
  terrain: Terrain
): RiddleResult => {
  const result = evaluate(steps, terrain);
  if (!result.ok) return result;
  const moves = steps.length - 1;
  if (moves < 2 || moves > 4) return { ok: false, reason: 'wrong length' };
  if (result.cell === result.path[0])
    return { ok: false, reason: 'ends at start' };
  if (new Set(result.path).size !== result.path.length)
    return { ok: false, reason: 'path crosses itself' };
  // Every leg must matter: a line the walker can skip is only noise.
  for (let i = 1; i < steps.length; i++) {
    const without = evaluate(
      [...steps.slice(0, i), ...steps.slice(i + 1)],
      terrain
    );
    if (without.ok && without.cell === result.cell)
      return { ok: false, reason: 'idle leg' };
  }
  // The start must matter too. A twin that leads to the same plot makes the
  // line that tells the twins apart idle, and legs that lead to one plot from
  // every landmark make the whole first line idle.
  const first = steps[0];
  const from = result.path[0];
  if (first && first.t === 'start' && from !== undefined) {
    const moves = steps.slice(1);
    const sameEnd = (cell: number): boolean => {
      const walk = walkFrom(cell, moves, terrain);
      return walk.ok && walk.cell === result.cell;
    };
    const twins = cellsOf(terrain, first.kind).filter((c) => c !== from);
    if (twins.some(sameEnd)) return { ok: false, reason: 'idle twin' };
    const others = terrain.landmarks
      .map((l) => l.cell)
      .filter((c) => c !== from);
    if (others.length > 0 && others.every(sameEnd))
      return { ok: false, reason: 'idle start' };
  }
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
    const p = first.pick;
    const opposite: Record<Dir, Dir> = { N: 'S', S: 'N', E: 'W', W: 'E' };
    const flippedPick: StartPick =
      p.rel === 'side'
        ? { rel: 'side', side: opposite[p.side], of: p.of }
        : { rel: p.rel === 'nearest' ? 'farthest' : 'nearest', to: p.to };
    variants.push([
      { t: 'start', kind: first.kind, pick: flippedPick },
      ...steps.slice(1),
    ]);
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
  graveyard: [
    'where the quiet folk sleep',
    'the garden of stones',
    'the last address in town',
    'where nobody argues',
    'the field that grows crosses',
    'where the undertaker banks',
  ],
  chapel: [
    'the house with the Sunday voice',
    'where the bell keeps the hours',
    'the roof that points at heaven',
    'where sinners take their hats off',
    'the house of the long sermon',
    'where the parson counts his flock',
  ],
  well: [
    'the eye that never blinks',
    'the mouth that drinks the rain',
    'where a bucket goes to drown',
    'the hole that holds the sky',
    'where the town comes to wish',
    'the throat of cold water',
  ],
  gallows: [
    'the tree older than the town',
    'the oak that stands alone',
    'where the old crow keeps watch',
    'the tree no axe has met',
    'where the founders signed their names',
    'the shade at the end of the trail',
  ],
  mine: [
    "the mountain's open mouth",
    'the door to the dark',
    'where daylight waits at the gate',
    'where the canaries sing their last',
    'the hole that ate a fortune',
    'where men go down for wages',
  ],
  windmill: [
    'the giant that waves at no one',
    'four arms and never a hand',
    'the wheel the wind turns',
    'the mill that counts the breeze',
    'the scarecrow made of sails',
    'where the wind does the grinding',
  ],
  saloon: [
    'where thirst is sold by the glass',
    'the doors that swing both ways',
    'the loudest roof at night',
    'where the piano never rests',
    'the house of the crooked deck',
    'where wages go on Saturday',
  ],
  tower: [
    'the barrel on long legs',
    'where the engines drink',
    'the tank that stands above the steeple',
    'the pot on stilts',
    'where the iron horse takes water',
    'the tallest drink in town',
  ],
};

/** An opening line, so the same walk never reads the same twice. */
const PROLOGUES: readonly string[] = [
  'Scrawled on a saloon napkin:',
  'Carved under a bunk in the jailhouse:',
  'The old prospector’s last words:',
  'Found sewn inside a dead man’s hat:',
  'Whispered by the stagecoach driver:',
  'Burned into a tobacco tin:',
  'Pinned to the Sheriff’s door:',
  'Written in a widow’s bible:',
  'Scratched on the back of a wanted poster:',
  'Sung by a drunk at closing time:',
  'Folded inside a pocket watch:',
  'Read off a gravestone with no name:',
  'Traded for a mule in Tombstone:',
  'Left in the collection plate:',
];

export const FEATURE_NAMES: Record<'river' | 'rail', readonly string[]> = {
  river: [
    'the silver road',
    'the road that raises no dust',
    'the water that will not wait',
    'the snake that never sleeps',
    'the cold road to the sea',
  ],
  rail: [
    'the iron road',
    'the twin ribbons',
    'the ladder laid flat',
    'the long road of sleepers',
    'where the iron horse runs',
  ],
};

export const EDGE_NAMES: readonly string[] = [
  'until the surveyor\u2019s ink runs out',
  'until the claim map ends',
  'to the last plot before the wilderness',
  'until there is no more map to walk',
];

/** The "beside" leg never names a direction: the assay papers must decide it. */
const BESIDE_LINES: readonly string[] = [
  'Of the plots beside you, dig where the clean-sealed paper promises most.',
  'Look to the plots at your elbows: trust the honest paper that runs richest.',
  'Then ask the assayer: of your neighbours, the clean seal with the biggest promise.',
];

const SIDE_WORDS: Record<Dir, readonly string[]> = {
  N: ['north of', 'on the cold-star side of'],
  S: ['south of', 'on the noon-sun side of'],
  E: ['east of', 'on the sunrise bank of'],
  W: ['west of', 'on the sunset bank of'],
};

export const DIR_NAMES: Record<Dir, readonly string[]> = {
  N: [
    'toward the cold star',
    'into the north wind',
    'toward the snow country',
    'with the noon sun at your back',
  ],
  E: [
    'toward sunrise',
    'to meet the morning',
    'the way the railroad came from',
    'with your back to the sunset',
  ],
  S: [
    'toward the noon sun',
    'the way the geese go in autumn',
    'toward the Mexican border',
    'with the cold star at your back',
  ],
  W: [
    'toward the dying sun',
    'after the sunset',
    'the way the wagons rolled',
    'toward the Pacific',
  ],
};

/** Turns told from the walker's point of view, after their last heading. */
const RIGHT: Record<Dir, Dir> = { N: 'E', E: 'S', S: 'W', W: 'N' };
const LEFT: Record<Dir, Dir> = { N: 'W', W: 'S', S: 'E', E: 'N' };
const BACK: Record<Dir, Dir> = { N: 'S', S: 'N', E: 'W', W: 'E' };
export const TURN_NAMES = {
  same: [
    'hold the same heading',
    'carry straight on',
    'keep your nose the same way',
  ],
  right: ['bear right', 'swing to your right', 'turn to your gun hand'],
  left: ['bear left', 'swing to your left', 'turn away from your gun hand'],
  back: ['double back', 'turn clean about', 'face the way you came'],
} as const;

/**
 * Name a heading by the sky or, now and then, as a turn from the last
 * heading. A turn makes the reader keep track of which way they face. The
 * gun hand is the right hand.
 */
const turnFrom = (rng: Rng, dir: Dir, prev: Dir | null): string | null => {
  if (!prev || rng() >= 0.4) return null;
  const turn =
    dir === prev
      ? 'same'
      : dir === RIGHT[prev]
        ? 'right'
        : dir === LEFT[prev]
          ? 'left'
          : dir === BACK[prev]
            ? 'back'
            : null;
  return turn ? pick(rng, TURN_NAMES[turn]) : null;
};

export const COUNT_NAMES: Record<number, readonly string[]> = {
  1: [
    'a single stride',
    'one pace and no more',
    'as many paces as a man has necks',
    'one claim’s width',
  ],
  2: [
    'as many paces as a crow has wings',
    'a pair of strides',
    'as many paces as a shotgun has barrels',
    'two claims over',
  ],
  3: [
    'as many paces as a stool has legs',
    'three strides',
    'as many paces as a shell game has shells',
    'three claims over',
  ],
  4: [
    'as many paces as a horse has shoes',
    'four strides',
    'as many paces as a wagon has wheels',
    'four claims over',
  ],
};

const cap = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** The first line of real verse: the opening "found in a hat:" line is skipped. */
export const riddleTease = (lines: readonly string[]): string =>
  (lines.find((l) => !l.endsWith(':')) ?? '').replace(/,$/, '…');

/** Turn riddle steps into verse. The rng only chooses between wordings. */
export const renderRiddle = (steps: readonly Step[], rng: Rng): string[] => {
  const lines: string[] = [];
  if (rng() < 0.6) lines.push(pick(rng, PROLOGUES));
  let prev: Dir | null = null;
  // Each feature keeps one name for the whole verse, so two names never seem like two places.
  const names: Record<'river' | 'rail', string> = {
    river: pick(rng, FEATURE_NAMES.river),
    rail: pick(rng, FEATURE_NAMES.rail),
  };
  // Two walks to the edge in one verse get two different phrasings.
  const edges = shuffle(rng, EDGE_NAMES);
  for (const step of steps) {
    if (step.t === 'start') {
      const place = pick(rng, LANDMARK_NAMES[step.kind]);
      const p = step.pick;
      if (p && p.rel === 'side') {
        lines.push(`Begin at ${place},`);
        lines.push(`the one ${pick(rng, SIDE_WORDS[p.side])} ${names[p.of]}.`);
      } else if (p) {
        const anchor = pick(rng, LANDMARK_NAMES[p.to]);
        const rel =
          p.rel === 'nearest' ? 'the one nearest' : 'the one farthest from';
        lines.push(`Begin at ${place},`);
        lines.push(`${rel} ${anchor}.`);
      } else {
        lines.push(`Begin at ${place}.`);
      }
    } else if (step.t === 'walk') {
      const count = pick(
        rng,
        COUNT_NAMES[step.count] ?? [`${step.count} strides`]
      );
      const turn = turnFrom(rng, step.dir, prev);
      const verb = pick(rng, ['walk', 'go', 'march', 'pace off']);
      lines.push(
        turn
          ? `${cap(turn)} and ${verb} ${count}.`
          : `${cap(verb)} ${pick(rng, DIR_NAMES[step.dir])}, ${count}.`
      );
      prev = step.dir;
    } else if (step.t === 'beside') {
      lines.push(pick(rng, BESIDE_LINES));
    } else if (step.feature === 'edge') {
      const turn = turnFrom(rng, step.dir, prev);
      const edge = edges.shift() ?? pick(rng, EDGE_NAMES);
      lines.push(
        turn
          ? `${cap(turn)} and keep on ${edge}.`
          : `${cap(pick(rng, ['keep', 'press on', 'ride', 'push']))} ${pick(rng, DIR_NAMES[step.dir])} ${edge}.`
      );
      prev = step.dir;
    } else {
      const target = step.feature;
      // A landmark is named in riddle-talk too: one more thing to work out.
      const place =
        target === 'river' || target === 'rail'
          ? names[target]
          : pick(rng, LANDMARK_NAMES[target]);
      const until =
        target === 'river' || target === 'rail'
          ? pick(rng, [
              'until you stand on',
              'till your boots find',
              'until you reach',
            ])
          : pick(rng, [
              'until you reach',
              'till you come to',
              'until you find',
            ]);
      const turn = turnFrom(rng, step.dir, prev);
      lines.push(
        turn
          ? `${cap(turn)} and ${pick(rng, ['keep on', 'press on', 'ride on'])} ${until} ${place}.`
          : `${cap(pick(rng, ['keep', 'press on', 'ride', 'push']))} ${pick(rng, DIR_NAMES[step.dir])} ${until} ${place}.`
      );
      prev = step.dir;
    }
  }
  // After a papers leg the walker is not yet where they dig, so no line
  // that says the lode is underfoot.
  const papers = steps[steps.length - 1]?.t === 'beside';
  lines.push(
    pick(
      rng,
      [
        'There the Mother Lode sleeps.',
        'Dig where you stand.',
        'Under your boots lies the Mother Lode.',
        'Sink your shovel there and get rich.',
        'Stake it before the claim jumpers do.',
        'Dig, and tell nobody.',
        'That is where the Mother Lode lies.',
        'Mark it, and keep your mouth shut.',
      ].filter(
        (line) =>
          !papers || !(line.startsWith('Dig where') || line.startsWith('Under'))
      )
    )
  );
  return lines;
};

// ---------------------------------------------------------------------------
// Generation, used when no Sheriff has written the day's riddle.
// ---------------------------------------------------------------------------

const randomMove = (rng: Rng, terrain: Terrain): Step => {
  const dir = pick(rng, DIRS);
  const roll = rng();
  if (roll < 0.12) return { t: 'until', dir, feature: 'edge' };
  if (roll < 0.25) {
    const kinds = [...new Set(terrain.landmarks.map((l) => l.kind))];
    return { t: 'until', dir, feature: pick(rng, kinds) };
  }
  if (roll < 0.55) {
    // Only directions that can ever reach the feature make sense.
    const feature: Feature =
      dir === 'N' || dir === 'S'
        ? pick(rng, ['rail', 'rail', 'river'] as const)
        : 'river';
    return { t: 'until', dir, feature };
  }
  return { t: 'walk', dir, count: randInt(rng, 1, 4) };
};

/** What a riddle's legs stop at, for telling one day's riddle from the next. */
export type Theme = 'river' | 'rail' | 'edge' | 'landmark';

export const themeOf = (step: Step): Theme | null =>
  step.t !== 'until'
    ? null
    : step.feature === 'river' ||
        step.feature === 'rail' ||
        step.feature === 'edge'
      ? step.feature
      : 'landmark';

/** What a day asks of its riddle, so days differ from each other. */
export type RiddleWish = {
  /** A leg that stops at this. */
  theme?: Theme;
  /** End on the assay papers, or never. */
  beside?: boolean;
  /** Fewest legs after the start, the papers leg included. */
  minMoves?: number;
};

const randomStart = (rng: Rng, terrain: Terrain): Step => {
  const kinds = [...new Set(terrain.landmarks.map((l) => l.kind))];
  const kind = pick(rng, kinds);
  const twins = cellsOf(terrain, kind).length > 1;
  if (!twins) return { t: 'start', kind };
  const others = kinds.filter((k) => k !== kind);
  if (rng() < 0.45) {
    const of = pick(rng, ['river', 'rail'] as const);
    const side: Dir =
      of === 'rail'
        ? pick(rng, ['N', 'S'] as const)
        : pick(rng, ['E', 'W'] as const);
    return { t: 'start', kind, pick: { rel: 'side', side, of } };
  }
  return {
    t: 'start',
    kind,
    pick: {
      rel: pick(rng, ['nearest', 'farthest'] as const),
      to: pick(rng, others),
    },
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
  allowed: (cell: number) => boolean,
  wish: RiddleWish = {}
): GeneratedRiddle => {
  const hasTwins = terrain.landmarks.some(
    (l) => cellsOf(terrain, l.kind).length > 1
  );
  for (let attempt = 0; attempt < 12000; attempt++) {
    const strict = attempt < 8000;
    // The day's wish holds for most attempts, then gives way so a hard
    // terrain still gets a riddle.
    const wished = attempt < 10000;
    const steps: Step[] = [randomStart(rng, terrain)];
    // "Never" holds even after the day's other wishes give way.
    const besideLeg =
      wish.beside === false
        ? false
        : wished && wish.beside !== undefined
          ? wish.beside
          : rng() < 0.35;
    const least = wished ? (wish.minMoves ?? 2) : 2;
    // Three legs at most: with the start and the closing line, a verse a
    // phone can show without scrolling.
    const moves = randInt(rng, Math.min(least, 3), 3) - (besideLeg ? 1 : 0);
    for (let i = 0; i < moves; i++) steps.push(randomMove(rng, terrain));
    if (besideLeg) steps.push({ t: 'beside', dir: pick(rng, DIRS) });

    const result = validate(steps, terrain);
    if (!result.ok || !allowed(result.cell)) continue;
    if (wished && wish.theme && !steps.some((s) => themeOf(s) === wish.theme))
      continue;
    if (strict) {
      const first = steps[0];
      const usesTwin =
        first !== undefined && first.t === 'start' && first.pick !== undefined;
      const usesUntil = steps.some((s) => s.t === 'until');
      if (!usesUntil || (hasTwins && !usesTwin)) continue;
    }
    return { steps, cell: result.cell, path: result.path };
  }
  throw new Error('could not generate a riddle for this terrain');
};

/**
 * Plain meanings for the riddle's frontier talk: directions, turns, features,
 * the map edge, counts and the "beside" leg. Landmark names are left out: they
 * are the puzzle. A phrase that already says its meaning ("bear left",
 * "three strides") is left out too. Longest phrases first, so matching never
 * stops at a shorter phrase inside a longer one.
 */
export const GLOSSES: readonly (readonly [string, string])[] = (() => {
  const out: [string, string][] = [];
  const compass = { N: 'north', E: 'east', S: 'south', W: 'west' } as const;
  for (const d of ['N', 'E', 'S', 'W'] as const)
    for (const p of DIR_NAMES[d]) out.push([p, compass[d]]);
  const turns = {
    same: 'straight on',
    right: 'turn right',
    left: 'turn left',
    back: 'turn around',
  } as const;
  for (const k of ['same', 'right', 'left', 'back'] as const)
    for (const p of TURN_NAMES[k]) out.push([p, turns[k]]);
  for (const p of FEATURE_NAMES.river) out.push([p, 'the river']);
  for (const p of FEATURE_NAMES.rail) out.push([p, 'the railway']);
  for (const p of EDGE_NAMES) out.push([p, 'to the map edge']);
  for (const n of [1, 2, 3, 4])
    for (const p of COUNT_NAMES[n] ?? [])
      out.push([p, `${n} stride${n === 1 ? '' : 's'}`]);
  for (const p of BESIDE_LINES)
    out.push([p.replace(/[.:]$/, ''), 'N, S, E or W neighbour']);
  const words = ['one', 'two', 'three', 'four', 'right', 'left', 'stride'];
  return out
    .filter(([p, m]) => !words.some((w) => p.includes(w) && m.includes(w)))
    .sort((a, b) => b[0].length - a[0].length);
})();
