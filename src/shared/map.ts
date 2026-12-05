import {
  besideFrom,
  carelessAnswer,
  neighbours,
  generateRiddle,
  isRail,
  isRiver,
  renderRiddle,
  validate,
} from './riddle';
import { hashSeed, mulberry32, pick, randInt, shuffle, type Rng } from './rng';
import { crowdView } from './scoring';
import {
  H,
  PLOTS,
  W,
  cellOf,
  type Dir,
  type Landmark,
  type LandmarkKind,
  type PublicMap,
  type PublicPlot,
  type SecretMap,
  type Step,
  type Terrain,
  type Trick,
} from './types';

/** The Mother Lode's size changes from day to day, always far above any other plot. */
export const LODE_SIZES: readonly number[] = [150, 175, 200, 225, 250];
export const LODE_MIN = 150;
export const DEFAULT_SHERIFF = 'The Company';
export const MIN_LANDMARKS = 3;
export const MAX_LANDMARKS = 6;
export const MAX_LEGS = 4;
export const MAX_VARIANT = 999;

export const KINDS: readonly LandmarkKind[] = [
  'graveyard',
  'chapel',
  'well',
  'gallows',
  'mine',
  'windmill',
  'saloon',
  'tower',
];
const DIRS: readonly Dir[] = ['N', 'E', 'S', 'W'];

/**
 * Gold on the 19 honest plots. The total is the same on every map. A few
 * plots are rich enough to rival a capped share of the lode, which is what
 * makes reading the ground and the crowd worth the effort.
 */
const HONEST_GOLD: readonly number[] = [
  70, 60, 50, 45, 40, 35, 30, 30, 25, 25, 20, 20, 15, 15, 10, 10, 5, 0, 0,
];

/**
 * Everything a Sheriff decides about a day. A map is always built from a
 * design, whether a player wrote it or the game rolled it.
 */
export type Design = {
  /** Which river and railway layout to use for the day. */
  variant: number;
  landmarks: Landmark[];
  steps: Step[];
  /** Chooses between wordings of the riddle. */
  wordSeed: number;
  /** Shuffles the honest gold over the remaining plots. */
  goldSeed: number;
  fools: number[];
  vein: number;
  forgedHigh: number;
  forgedLow: number;
};

export type Built =
  { ok: true; map: SecretMap } | { ok: false; reason: string };

/** Ground richness tier that honestly matches an amount of gold. */
export const lookFor = (gold: number): number =>
  gold >= 45 ? 3 : gold >= 25 ? 2 : gold >= 8 ? 1 : 0;

const assayAround = (rng: Rng, gold: number): { lo: number; hi: number } => {
  const lo = Math.max(0, Math.floor((gold - randInt(rng, 0, 3) * 5) / 5) * 5);
  return { lo, hi: lo + 20 };
};

/** River and railway for a day. Each variant is a different layout. */
export const landFor = (
  day: number,
  variant: number
): { riverX: number[]; railY: number } => {
  const rng = mulberry32(hashSeed(`land-${day}-${variant}`));
  const riverX: number[] = [];
  let x = randInt(rng, 1, W - 2);
  for (let y = 0; y < H; y++) {
    riverX.push(x);
    x = Math.min(W - 1, Math.max(0, x + randInt(rng, -1, 1)));
  }
  return { riverX, railY: randInt(rng, 1, H - 2) };
};

const isCell = (value: number): boolean =>
  Number.isInteger(value) && value >= 0 && value < PLOTS;

const RIDDLE_ADVICE: Record<string, string> = {
  'no start': 'The riddle needs a landmark to begin at.',
  'ambiguous start':
    'Two landmarks match the first line. Say which one: nearest to, or farthest from, another landmark.',
  'walked off the map': 'The riddle walks off the edge of the map.',
  'never reached': 'One leg never reaches the river or railway it names.',
  'beside not last': 'A "dig beside" leg can only be the last one.',
  'starts on feature':
    'A leg says to walk until the river or railway, but it already starts there. Walk off it first.',
  'wrong length': 'The riddle needs two to four legs after the start.',
  'ends at start': 'The riddle ends where it began.',
  'idle leg':
    'One leg changes nothing: the riddle ends on the same plot without it. Change or remove it.',
  'idle twin':
    'Both twin landmarks lead to the same plot, so telling them apart is wasted. Change a leg.',
  'idle start':
    'These legs end on the same plot from every landmark, so the start does not matter. Change a leg.',
  'path crosses itself':
    'The path crosses itself. Each plot may be walked only once.',
};

/**
 * Turn a design into the day's map, or say why it is not allowed. The server
 * runs this on every submitted design, so a map that exists is always fair:
 * the riddle has one answer and the gold total is fixed.
 */
export const buildFromDesign = (
  day: number,
  design: Design,
  sheriff: string
): Built => {
  if (
    !Number.isInteger(design.variant) ||
    design.variant < 0 ||
    design.variant > MAX_VARIANT
  ) {
    return { ok: false, reason: 'Unknown land layout.' };
  }
  const terrain: Terrain = {
    ...landFor(day, design.variant),
    landmarks: design.landmarks,
  };

  if (
    design.landmarks.length < MIN_LANDMARKS ||
    design.landmarks.length > MAX_LANDMARKS
  ) {
    return {
      ok: false,
      reason: `Place ${MIN_LANDMARKS} to ${MAX_LANDMARKS} landmarks.`,
    };
  }
  const landmarkCells = new Set(design.landmarks.map((l) => l.cell));
  if (landmarkCells.size !== design.landmarks.length) {
    return { ok: false, reason: 'Two landmarks share a plot.' };
  }
  for (const l of design.landmarks) {
    if (!isCell(l.cell) || !KINDS.includes(l.kind))
      return { ok: false, reason: 'A landmark is off the map.' };
    if (isRiver(terrain, l.cell) || isRail(terrain, l.cell)) {
      return {
        ok: false,
        reason: 'Landmarks cannot stand in the river or on the railway.',
      };
    }
  }

  if (design.steps.length - 1 > MAX_LEGS)
    return { ok: false, reason: RIDDLE_ADVICE['wrong length'] ?? '' };
  const walk = validate(design.steps, terrain);
  if (!walk.ok)
    return {
      ok: false,
      reason: RIDDLE_ADVICE[walk.reason] ?? 'The riddle does not work.',
    };
  const lode = walk.cell;
  if (
    landmarkCells.has(lode) ||
    isRiver(terrain, lode) ||
    isRail(terrain, lode)
  ) {
    return {
      ok: false,
      reason:
        'The riddle must end on open ground: no landmark, river, or railway.',
    };
  }

  const trickCells = [
    ...design.fools,
    design.vein,
    design.forgedHigh,
    design.forgedLow,
  ];
  if (design.fools.length !== 2 || !trickCells.every(isCell)) {
    return {
      ok: false,
      reason:
        'Place all five tricks: two fool’s gold, a buried vein, and two forged assays.',
    };
  }
  if (new Set(trickCells).size !== trickCells.length)
    return { ok: false, reason: 'Two tricks share a plot.' };
  if (trickCells.includes(lode))
    return { ok: false, reason: 'A trick sits on the Mother Lode. Move it.' };

  const tricks: Trick[] = Array.from({ length: PLOTS }, () => 'none');
  tricks[lode] = 'lode';
  for (const cell of design.fools) tricks[cell] = 'fools';
  tricks[design.vein] = 'vein';
  tricks[design.forgedHigh] = 'forgedHigh';
  tricks[design.forgedLow] = 'forgedLow';

  const besideClue = design.steps[design.steps.length - 1]?.t === 'beside';
  const rng = mulberry32(hashSeed(`gold-${day}-${design.goldSeed}`));
  const honest = shuffle(rng, HONEST_GOLD);
  const gold: number[] = [];
  const plots: PublicPlot[] = [];
  for (let cell = 0; cell < PLOTS; cell++) {
    const trick = tricks[cell] ?? 'none';
    let g: number;
    let look: number;
    let assay: { lo: number; hi: number };
    if (trick === 'lode') {
      // The lode lies too deep for the eye or the assayer. Its surface reads
      // like any poor or middling plot, chosen afresh each day, so only the
      // riddle can find it. When the riddle ends "beside" a spot, the lode's
      // clean paper must outshine its neighbours', so it reads a little richer.
      g = pick(rng, LODE_SIZES);
      look = pick(rng, [0, 1, 1, 2]);
      const lo = besideClue
        ? pick(rng, [25, 30, 35])
        : pick(rng, [0, 5, 10, 15, 20]);
      assay = { lo, hi: lo + 20 };
    } else if (trick === 'fools') {
      g = 0;
      look = 3;
      assay = assayAround(rng, g);
    } else if (trick === 'vein') {
      g = 55;
      look = 0;
      assay = assayAround(rng, g);
    } else if (trick === 'forgedHigh') {
      g = 5;
      look = lookFor(g);
      assay = assayAround(rng, pick(rng, [50, 55, 60]));
    } else if (trick === 'forgedLow') {
      g = 50;
      look = lookFor(g);
      assay = { lo: 0, hi: 20 };
    } else {
      g = honest.pop() ?? 0;
      look = lookFor(g);
      assay = assayAround(rng, g);
    }
    gold.push(g);
    plots.push({
      look,
      assayLo: assay.lo,
      assayHi: assay.hi,
      pyrite: trick === 'fools',
      smudged: trick === 'forgedHigh' || trick === 'forgedLow',
    });
  }

  // A "beside" clue must have one answer: the lode's clean paper promises
  // more than any other clean paper beside the spot the walk reached.
  const from = besideFrom(design.steps, walk.path);
  if (from !== null) {
    const mid = (c: number) => {
      const p = plots[c];
      return p ? (p.assayLo + p.assayHi) / 2 : 0;
    };
    const rival = neighbours(from).find(
      (c) => c !== lode && !plots[c]?.smudged && mid(c) >= mid(lode)
    );
    if (rival !== undefined) {
      return {
        ok: false,
        reason:
          'Beside the end of the walk, another clean paper promises as much as the Mother Lode. Reshuffle the honest gold, or move a trick there.',
      };
    }
  }

  return {
    ok: true,
    map: {
      day,
      sheriff,
      terrain,
      plots,
      assayClue: besideClue,
      riddle: renderRiddle(
        design.steps,
        mulberry32(hashSeed(`words-${day}-${design.wordSeed}`))
      ),
      gold,
      tricks,
      lode,
      steps: design.steps,
      path: walk.path,
    },
  };
};

/**
 * A complete, valid design rolled by the game. Used as the day's map when no
 * Sheriff posts one, and as the starting point in the Sheriff's editor.
 */
export const randomDesign = (day: number): Design => {
  const rng = mulberry32(hashSeed(`claim-jumper-day-${day}`));
  const variant = 0;
  const land = landFor(day, variant);

  const free: number[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (y !== land.railY && land.riverX[y] !== x) free.push(cellOf(x, y));
    }
  }
  const cells = shuffle(rng, free);
  const kinds = shuffle(rng, KINDS).slice(0, 4);
  // One kind appears twice, so the riddle can force players to tell them apart.
  const twin = kinds[0];
  const all = twin ? [...kinds, twin] : kinds;
  const landmarks: Landmark[] = [];
  all.forEach((kind, i) => {
    const cell = cells[i];
    if (cell !== undefined) landmarks.push({ kind, cell });
  });
  const terrain: Terrain = { ...land, landmarks };
  const taken = new Set(landmarks.map((l) => l.cell));

  // Each day asks something different of its riddle, so no two days in a
  // row walk the same way: the leg's stop rotates, the papers end one day
  // in three, and most riddles take three legs or more.
  const themes = ['river', 'landmark', 'rail', 'edge'] as const;
  const riddle = generateRiddle(
    rng,
    terrain,
    (cell) =>
      !taken.has(cell) && !isRiver(terrain, cell) && !isRail(terrain, cell),
    {
      theme: themes[day % themes.length] ?? 'river',
      // A daily riddle always ends on the gold itself, never on the papers:
      // one less thing to learn. A Sheriff may still write a papers ending.
      beside: false,
      minMoves: day % 5 === 0 ? 2 : 3,
    }
  );

  const used = new Set<number>([riddle.cell]);
  const place = (preferred?: number | null): number => {
    const open = shuffle(
      rng,
      Array.from({ length: PLOTS }, (_, i) => i).filter((c) => !used.has(c))
    );
    const cell =
      preferred !== null && preferred !== undefined && !used.has(preferred)
        ? preferred
        : (open[0] ?? 0);
    used.add(cell);
    return cell;
  };
  // A "beside" clue: the vein's honest paper is rich, so it stays clear of the
  // plots around the clue, and a fool's gold plot glitters beside the lode
  // to catch readers who trust the ground instead of the papers.
  const from = besideFrom(riddle.steps, riddle.path);
  const around =
    from === null ? [] : neighbours(from).filter((c) => c !== riddle.cell);
  for (const c of around) used.add(c);
  const careless = carelessAnswer(riddle.steps, terrain);
  for (const c of around) used.delete(c);
  const bait = from === null ? careless : (around[0] ?? careless);
  const fools = [place(bait), place()];
  for (const c of around) used.add(c);
  const vein = place();
  for (const c of around) if (c !== fools[0] && c !== fools[1]) used.delete(c);
  const design: Design = {
    variant,
    landmarks,
    steps: riddle.steps,
    wordSeed: randInt(rng, 0, 9999),
    goldSeed: randInt(rng, 0, 9999),
    fools,
    vein,
    forgedHigh: place(),
    forgedLow: place(),
  };
  // Honest gold is shuffled by goldSeed; try seeds until the clue has one answer.
  for (let i = 0; i < 500; i++) {
    const seed = (design.goldSeed + i * 7919) % 10000;
    if (buildFromDesign(day, { ...design, goldSeed: seed }, DEFAULT_SHERIFF).ok)
      return { ...design, goldSeed: seed };
  }
  return design;
};

/** The game's own map for a day. Same day in, same map out. */
export const generateMap = (day: number): SecretMap => {
  const built = buildFromDesign(day, randomDesign(day), DEFAULT_SHERIFF);
  if (!built.ok)
    throw new Error(`generated map for day ${day} is invalid: ${built.reason}`);
  return built.map;
};

/** Strip everything a player must not see while the day is open. */
export const toPublicMap = (map: SecretMap): PublicMap => ({
  day: map.day,
  sheriff: map.sheriff,
  terrain: map.terrain,
  plots: map.plots,
  riddle: map.riddle,
  assayClue: map.steps[map.steps.length - 1]?.t === 'beside',
  ...crowdView(map),
});

// ---------------------------------------------------------------------------
// Reading a design sent by a client. Nothing from the network is trusted.
// ---------------------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const asKind = (value: unknown): LandmarkKind | null =>
  KINDS.find((k) => k === value) ?? null;
const asDir = (value: unknown): Dir | null =>
  DIRS.find((d) => d === value) ?? null;
const asInt = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) ? value : null;

const parseStep = (raw: unknown): Step | null => {
  if (!isRecord(raw)) return null;
  if (raw['t'] === 'start') {
    const kind = asKind(raw['kind']);
    if (!kind) return null;
    const p = raw['pick'];
    if (p === undefined || p === null) return { t: 'start', kind };
    if (!isRecord(p)) return null;
    if (p['rel'] === 'side') {
      const side = asDir(p['side']);
      const of =
        p['of'] === 'river' ? 'river' : p['of'] === 'rail' ? 'rail' : null;
      return side && of
        ? { t: 'start', kind, pick: { rel: 'side', side, of } }
        : null;
    }
    const to = asKind(p['to']);
    const rel =
      p['rel'] === 'nearest'
        ? 'nearest'
        : p['rel'] === 'farthest'
          ? 'farthest'
          : null;
    return to && rel ? { t: 'start', kind, pick: { rel, to } } : null;
  }
  const dir = asDir(raw['dir']);
  if (!dir) return null;
  if (raw['t'] === 'beside') return { t: 'beside', dir };
  if (raw['t'] === 'walk') {
    const count = asInt(raw['count']);
    return count !== null && count >= 1 && count <= 4
      ? { t: 'walk', dir, count }
      : null;
  }
  if (raw['t'] === 'until') {
    const f = raw['feature'];
    const feature =
      f === 'river'
        ? 'river'
        : f === 'rail'
          ? 'rail'
          : f === 'edge'
            ? 'edge'
            : asKind(f);
    return feature ? { t: 'until', dir, feature } : null;
  }
  return null;
};

export const parseDesign = (raw: unknown): Design | null => {
  if (!isRecord(raw)) return null;
  const variant = asInt(raw['variant']);
  const wordSeed = asInt(raw['wordSeed']);
  const goldSeed = asInt(raw['goldSeed']);
  const vein = asInt(raw['vein']);
  const forgedHigh = asInt(raw['forgedHigh']);
  const forgedLow = asInt(raw['forgedLow']);
  const { landmarks, steps, fools } = raw;
  if (variant === null || wordSeed === null || goldSeed === null) return null;
  if (vein === null || forgedHigh === null || forgedLow === null) return null;
  if (
    !Array.isArray(landmarks) ||
    !Array.isArray(steps) ||
    !Array.isArray(fools)
  )
    return null;
  if (
    landmarks.length > MAX_LANDMARKS ||
    steps.length > MAX_LEGS + 1 ||
    fools.length !== 2
  )
    return null;

  const marks: Landmark[] = [];
  for (const l of landmarks) {
    if (!isRecord(l)) return null;
    const kind = asKind(l['kind']);
    const cell = asInt(l['cell']);
    if (!kind || cell === null) return null;
    marks.push({ kind, cell });
  }
  const parsedSteps: Step[] = [];
  for (const s of steps) {
    const step = parseStep(s);
    if (!step) return null;
    parsedSteps.push(step);
  }
  const foolCells: number[] = [];
  for (const f of fools) {
    const cell = asInt(f);
    if (cell === null) return null;
    foolCells.push(cell);
  }
  return {
    variant,
    landmarks: marks,
    steps: parsedSteps,
    wordSeed,
    goldSeed,
    fools: foolCells,
    vein,
    forgedHigh,
    forgedLow,
  };
};
