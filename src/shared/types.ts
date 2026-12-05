export const W = 5;
export const H = 5;
export const PLOTS = W * H;
export const CLAIMS_PER_DAY = 3;

export type Dir = 'N' | 'E' | 'S' | 'W';

export type LandmarkKind =
  | 'graveyard'
  | 'chapel'
  | 'well'
  | 'gallows'
  | 'mine'
  | 'windmill'
  | 'saloon'
  | 'tower';

export type Landmark = { kind: LandmarkKind; cell: number };

/** River: one cell per row. Railway: one full row. Row 0 is north. */
export type Terrain = {
  riverX: number[];
  railY: number;
  landmarks: Landmark[];
};

/** Disambiguates twin landmarks by distance to another, or by side of rail or river. */
export type StartPick =
  | { rel: 'nearest' | 'farthest'; to: LandmarkKind }
  | { rel: 'side'; side: Dir; of: 'river' | 'rail' };

export type Feature = 'river' | 'rail' | 'edge';

/** Where an "until" leg stops: the river, the railway, the map's edge, or a landmark. */
export type Target = Feature | LandmarkKind;

export type Step =
  | {
      t: 'start';
      kind: LandmarkKind;
      pick?: StartPick;
    }
  | { t: 'walk'; dir: Dir; count: number }
  /** Walk until on the target (river, rail or landmark kind) or the map edge. */
  | { t: 'until'; dir: Dir; feature: Target }
  /**
 * Last leg only: step to the neighbour whose clean-sealed assay promises the
 * most. `dir` is the answer and is never shown; the map guarantees it's unique.
 */
  | { t: 'beside'; dir: Dir };

export type Trick =
  'none' | 'fools' | 'vein' | 'forgedHigh' | 'forgedLow' | 'lode';

/** What a player may see of a plot before the day closes. */
export type PublicPlot = {
  /** Ground richness, 0 (bare rock) to 3 (glittering). */
  look: number;
  assayLo: number;
  assayHi: number;
  /** Tell for fool's gold: the glitter is a shade too green. */
  pyrite: boolean;
  /** Tell for a forged assay: the seal is smudged. */
  smudged: boolean;
};

export type PublicMap = {
  day: number;
  sheriff: string;
  terrain: Terrain;
  plots: PublicPlot[];
  riddle: string[];
  /** True when the riddle's last leg must be settled by reading the assays. */
  assayClue: boolean;
  /** Tents per plot (0-3), shown before staking. Absent on maps still being drawn. */
  camps?: number[];
  /** Diggers seen on each plot so far, beside the tents. */
  diggers?: number[];
  /** Named townsfolk who did not solve the riddle, and where they dig. */
  rivals?: { name: string; picks: number[] }[];
  /**
 * Practice map only (its day is closed): possible riddle starts and the corner
 * after each step, so a first walk can be checked tap by tap.
 */
  guide?: { starts: number[]; corners: number[] };
};

/** The full truth. Never sent to a client while the day is open. */
export type SecretMap = PublicMap & {
  gold: number[];
  tricks: Trick[];
  lode: number;
  steps: Step[];
  path: number[];
};

export const cellOf = (x: number, y: number): number => y * W + x;
export const xOf = (cell: number): number => cell % W;
export const yOf = (cell: number): number => Math.floor(cell / W);
export const inBounds = (x: number, y: number): boolean =>
  x >= 0 && x < W && y >= 0 && y < H;

/** Plot label such as "C3": column letter, then row number from the north. */
export const plotLabel = (cell: number): string =>
  `${'ABCDE'.charAt(xOf(cell))}${yOf(cell) + 1}`;
