import { hashSeed, mulberry32 } from './rng';
import {
  CLAIMS_PER_DAY,
  PLOTS,
  plotLabel,
  type PublicPlot,
  type SecretMap,
} from './types';

/** Number of computer-played prospectors ("locals") on every map. */
export const LOCALS = 30;
/** Locals who have worked out the riddle. */
const OLD_TIMERS = 1;

const LOOK_VALUE: readonly number[] = [3, 15, 35, 55];

/** How rich a plot appears from its evidence alone. */
export const apparentGold = (plot: PublicPlot): number =>
  ((LOOK_VALUE[plot.look] ?? 0) + (plot.assayLo + plot.assayHi) / 2) / 2;

/**
 * Where the locals dig. They follow the evidence, so they crowd the plots
 * that look rich and fall for the same tricks a hasty player would.
 */
export const localsCounts = (map: SecretMap): number[] => {
  const rng = mulberry32(hashSeed(`locals-${map.day}`));
  const counts: number[] = Array.from({ length: PLOTS }, () => 0);
  // Locals cannot read riddles. They pass over the lode's plain-looking ground
  // like any dull plot, so solving the riddle is what pays.
  const weights = map.plots.map((p, cell) =>
    cell === map.lode ? 4 : Math.pow(apparentGold(p), 1.6) + 4
  );

  for (let i = 0; i < LOCALS; i++) {
    const chosen = new Set<number>();
    if (i < OLD_TIMERS) chosen.add(map.lode);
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
export const LODE_SHARE_CAP = 40;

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
export const sheriffCatch = (
  map: SecretMap,
  realPicks: readonly (readonly number[])[]
): { caught: number; solvers: number } => {
  let caught = 0;
  let solvers = 0;
  for (const picks of realPicks) {
    for (const cell of picks) {
      const trick = map.tricks[cell];
      if (trick === 'fools' || trick === 'forgedHigh') caught++;
      if (cell === map.lode) solvers++;
    }
  }
  return { caught, solvers };
};

export const sheriffTake = (
  map: SecretMap,
  realPicks: readonly (readonly number[])[]
): number => {
  if (realPicks.length === 0) return 0;
  const { caught, solvers } = sheriffCatch(map, realPicks);
  return caught * FOOLED_BOUNTY + (solvers > 0 ? 0 : UNSOLVED_BOUNTY);
};
