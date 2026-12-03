import { hashSeed, mulberry32 } from './rng';
import {
  CLAIMS_PER_DAY,
  PLOTS,
  plotLabel,
  type PublicPlot,
  type SecretMap,
} from './types';

/** Number of computer-played prospectors ("locals") on every map. */
export const LOCALS = 20;

const LOOK_VALUE: readonly number[] = [3, 15, 35, 55];

/** How rich a plot appears from its evidence alone. */
export const apparentGold = (plot: PublicPlot): number =>
  ((LOOK_VALUE[plot.look] ?? 0) + (plot.assayLo + plot.assayHi) / 2) / 2;

/**
 * A named townsfolk rival: digs every day and sits on the leaderboard.
 * `solves` marks a rival who worked out the riddle that day.
 */
export type Rival = { name: string; picks: number[]; solves?: boolean };

/**
 * Five of the locals have names and a style of their own, so even a quiet
 * subreddit has a race to win. Whiskers always solves the riddle; Sal solves
 * it on some days and reads the crowd; Jo trusts any clean paper; Ned chases glitter; Tom
 * digs where his mules stop.
 */
export const rivalsOf = (map: SecretMap): Rival[] => {
  const rng = mulberry32(hashSeed(`rivals-${map.day}`));
  const cells = Array.from({ length: PLOTS }, (_, i) => i);
  const plot = (c: number) => map.plots[c];
  const glitter = (c: number) => {
    const p = plot(c);
    return p ? apparentGold(p) : 0;
  };
  // A careful reader trusts clean seals, skips pale glitter, and expects a
  // crowd wherever the ground glitters.
  const careful = (c: number) => {
    const p = plot(c);
    if (!p || p.pyrite) return 0;
    const paper = p.smudged ? 5 : (p.assayLo + p.assayHi) / 2;
    return paper / (1 + apparentGold(p) / 15);
  };
  // Jo trusts any clean paper and never thinks about the crowd.
  const papers = (c: number) => {
    const p = plot(c);
    return p && !p.smudged ? (p.assayLo + p.assayHi) / 2 : 0;
  };
  const best = (score: (c: number) => number, k: number, skip: number[] = []) =>
    cells
      .filter((c) => !skip.includes(c))
      .map((c) => ({ c, s: score(c) + rng() * 0.5 }))
      .sort((a, b) => b.s - a.s)
      .slice(0, k)
      .map(({ c }) => c);
  const salSolves = rng() < 0.5;
  return [
    {
      name: 'Ol’ Whiskers',
      picks: [map.lode, ...best(glitter, 2, [map.lode])],
      solves: true,
    },
    { name: 'Calamity Jo', picks: best(papers, 3) },
    { name: 'Nugget Ned', picks: best(glitter, 3) },
    {
      name: 'Silent Sal',
      picks: salSolves
        ? [map.lode, ...best(careful, 2, [map.lode])]
        : best(careful, 3),
      solves: salSolves,
    },
    { name: 'Two-Mule Tom', picks: best(() => rng() * 10, 3) },
  ];
};

/**
 * Where the locals dig. They follow the evidence, so they crowd the plots
 * that look rich and fall for the same tricks a hasty player would. The
 * named rivals are among them.
 */
export const localsCounts = (map: SecretMap): number[] => {
  const rng = mulberry32(hashSeed(`locals-${map.day}`));
  const counts: number[] = Array.from({ length: PLOTS }, () => 0);
  // Locals cannot read riddles. They pass over the lode's plain-looking ground
  // like any dull plot, so solving the riddle is what pays.
  const weights = map.plots.map((p, cell) =>
    cell === map.lode ? 4 : Math.pow(apparentGold(p), 1.6) + 4
  );

  const rivals = rivalsOf(map);
  for (const r of rivals)
    for (const c of r.picks) counts[c] = (counts[c] ?? 0) + 1;
  for (let i = 0; i < LOCALS - rivals.length; i++) {
    const chosen = new Set<number>();
    while (chosen.size < CLAIMS_PER_DAY) {
      const total = weights.reduce(
        (sum, w, cell) => (chosen.has(cell) ? sum : sum + w),
        0
      );
      let roll = rng() * total;
      for (let cell = 0; cell < PLOTS; cell++) {
        if (chosen.has(cell)) continue;
        roll -= weights[cell] ?? 0;
        if (roll <= 0) {
          chosen.add(cell);
          break;
        }
      }
    }
    for (const cell of chosen) counts[cell] = (counts[cell] ?? 0) + 1;
  }
  return counts;
};

/** Words for 0 to 3 tents, for the ledger and screen readers. */
export const CAMP_WORDS: readonly string[] = [
  'no tents',
  'one tent',
  'two tents',
  'three tents',
];

/** Townsfolk on a plot needed for one, two or three tents on the crowd layer. */
export const CAMP_BANDS: readonly number[] = [2, 4, 7];

/**
 * How crowded each plot is so far, as 0 to 3 tents: the townsfolk and every
 * player who has filed. Shown before a player stakes, so the crowd can be
 * read and avoided. Bands, not counts, so the picture stays rough, and the
 * bands widen as more people dig, so tents always tell busy from quiet.
 * Whoever digs the Mother Lode digs by night and pitches no tent: the camps
 * never point at it.
 */
export const campsOf = (
  map: SecretMap,
  players: readonly (readonly number[])[] = []
): number[] => {
  const scale = Math.max(1, (LOCALS + players.length) / LOCALS);
  return diggersOf(map, players).map(
    (n) => CAMP_BANDS.filter((b) => n >= b * scale).length
  );
};

/**
 * Diggers seen on each plot so far: the townsfolk and every player who has
 * filed. Nobody is seen on the Mother Lode but the townsfolk who stumble on
 * it, so the count there looks like any dull plot's.
 */
export const diggersOf = (
  map: SecretMap,
  players: readonly (readonly number[])[] = []
): number[] => {
  const counts = localsCounts(map);
  for (const r of rivalsOf(map))
    if (r.solves && r.picks.includes(map.lode))
      counts[map.lode] = Math.max(0, (counts[map.lode] ?? 0) - 1);
  for (const picks of players)
    for (const c of picks) if (c !== map.lode) counts[c] = (counts[c] ?? 0) + 1;
  return counts;
};

/**
 * The crowd as a player may see it before staking: tents, counts, and where
 * the named townsfolk who did not solve the riddle are digging. A rival who
 * solved it is left out, since their picks would point at the lode.
 */
export const crowdView = (
  map: SecretMap,
  players: readonly (readonly number[])[] = []
): {
  camps: number[];
  diggers: number[];
  rivals: { name: string; picks: number[] }[];
} => ({
  camps: campsOf(map, players),
  diggers: diggersOf(map, players),
  rivals: rivalsOf(map)
    .filter((r) => !r.solves)
    .map((r) => ({ name: r.name, picks: r.picks })),
});

export const round1 = (value: number): number => Math.round(value * 10) / 10;

/**
 * A valid set of picks: exactly `need` different plots on the map. A player
 * who surveyed a plot stakes one claim fewer.
 */
export const validPicks = (
  picks: readonly number[],
  need: number = CLAIMS_PER_DAY
): boolean =>
  picks.length === need &&
  new Set(picks).size === need &&
  picks.every((p) => Number.isInteger(p) && p >= 0 && p < PLOTS);

/**
 * The most any one finder takes from the Mother Lode. Solving the riddle is
 * worth about one good claim, so the other two picks still decide the day.
 */
export const LODE_SHARE_CAP = 30;

/**
 * One digger's whole-number share of a plot: its gold split evenly between
 * everyone who dug it, and never more than the cap on the Mother Lode.
 */
export const shareOf = (
  gold: number,
  diggers: number,
  lode: boolean
): number => {
  if (diggers <= 0) return 0;
  const even = Math.round(gold / diggers);
  return lode ? Math.min(even, LODE_SHARE_CAP) : even;
};

/**
 * Gold a player takes home: the sum of their shares, so the split shown plot
 * by plot always adds up. `counts` must already include this player on each
 * plot they picked.
 */
export const haulFor = (
  gold: readonly number[],
  counts: readonly number[],
  picks: readonly number[],
  lode: number
): number =>
  picks.reduce(
    (sum, cell) =>
      sum + shareOf(gold[cell] ?? 0, counts[cell] ?? 0, cell === lode),
    0
  );

/** One-line newspaper headline for a finished day. */
export const headline = (map: SecretMap, counts: readonly number[]): string => {
  let rush = 0;
  for (let cell = 1; cell < PLOTS; cell++) {
    if ((counts[cell] ?? 0) > (counts[rush] ?? 0)) rush = cell;
  }
  const crowd = counts[rush] ?? 0;
  const gold = map.gold[rush] ?? 0;
  const onLode = counts[map.lode] ?? 0;
  if (gold === 0) {
    return `${crowd} prospectors rushed plot ${plotLabel(rush)} and split nothing at all.`;
  }
  if (onLode <= 3) {
    return `The Mother Lode sat under ${plotLabel(map.lode)}. Only ${onLode} found it.`;
  }
  return `The rush at ${plotLabel(rush)}: ${crowd} prospectors split ${gold} gold.`;
};

export const FOOLED_BOUNTY = 5;
export const UNSOLVED_BOUNTY = 40;

/**
 * What a Sheriff earns for a map: a bounty for every real claim that lands on
 * fool's gold or under a forged-high assay, plus a bonus if no real player
 * found the Mother Lode. A day with no real players pays nothing.
 */
/** One of a Sheriff's traps and how many real claims it caught. */
export type TrapCatch = {
  cell: number;
  kind: 'fools' | 'forgedHigh';
  caught: number;
};

export const sheriffCatch = (
  map: SecretMap,
  realPicks: readonly (readonly number[])[]
): { caught: number; solvers: number; traps: TrapCatch[] } => {
  const traps: TrapCatch[] = [];
  map.tricks.forEach((trick, cell) => {
    if (trick === 'fools' || trick === 'forgedHigh')
      traps.push({ cell, kind: trick, caught: 0 });
  });
  let caught = 0;
  let solvers = 0;
  for (const picks of realPicks) {
    for (const cell of picks) {
      const trap = traps.find((t) => t.cell === cell);
      if (trap) {
        trap.caught++;
        caught++;
      }
      if (cell === map.lode) solvers++;
    }
  }
  return { caught, solvers, traps };
};

/**
 * The Sheriff sits their own map out, so the badge pays a wage: the middle
 * haul of the day's real players. Wearing the badge never costs gold, and
 * the bounty comes on top.
 */
export const sheriffWage = (hauls: readonly number[]): number => {
  if (hauls.length === 0) return 0;
  const sorted = [...hauls].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const middle =
    sorted.length % 2 === 1
      ? (sorted[mid] ?? 0)
      : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  return Math.round(middle);
};

export const sheriffTake = (
  map: SecretMap,
  realPicks: readonly (readonly number[])[]
): number => {
  if (realPicks.length === 0) return 0;
  const { caught, solvers } = sheriffCatch(map, realPicks);
  return caught * FOOLED_BOUNTY + (solvers > 0 ? 0 : UNSOLVED_BOUNTY);
};
