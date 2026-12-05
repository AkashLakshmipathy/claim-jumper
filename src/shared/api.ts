import type { Design } from './map';
import type { PublicMap, SecretMap } from './types';
import type { TrapCatch } from './scoring';

export type Me = {
  username: string | null;
  streak: number;
  /** True until the player has finished the practice dig or filed a claim. */
  isNew: boolean;
  /** Lifetime gold from closed days. Sets the player's title and flair. */
  lifetime: number;
  /** Days this player has filed claims. New features unlock as it grows. */
  days: number;
};

export type StateResponse = {
  type: 'state';
  me: Me;
  today: number;
  /** The day this post belongs to. */
  postDay: number;
  /** True while claims can still be filed on `postDay`. */
  open: boolean;
  /** Milliseconds until the current day closes (00:00 UTC). */
  msLeft: number;
  map: PublicMap;
  myPicks: number[] | null;
  /**
   * Diggers so far (locals and players, this player included) on each of
   * `myPicks`, in the same order. Only sent once claims are filed, so it can
   * never guide a pick.
   */
  crowd: number[] | null;
  /** True gold under each of `myPicks`, shown the moment claims are filed. */
  myGold: number[] | null;
  /** True when one of `myPicks` is the Mother Lode. */
  myLode: boolean;
  /** True once this player has shared today's filed claims as a comment. */
  sharedToday: boolean;
  /**
   * Where this player would place if the dig closed now, and the top three so
   * far. Only sent once claims are filed. Shares can still fall as diggers come.
   */
  standing: {
    rank: number;
    of: number;
    /** Kept for old clients: equal hauls now go to the earlier filer. */
    tied: boolean;
    /** This player's place in today's order of filing, 1 for the first. */
    filed: number;
    top: LeaderRow[];
  } | null;
  /** How many dug yesterday's Mother Lode, locals included. A hook for the feed. */
  yesterdayFinders: number | null;
  /** This player filed claims yesterday: a result is waiting for them. */
  dugYesterday: boolean;
  /** Yesterday's map, offered to new players as an instant practice dig. */
  practiceMap: PublicMap | null;
  /** Real players who have filed claims on `postDay` so far. */
  players: number;
  /** Set when this player won yesterday and so designs the map for `day`. */
  duty: { day: number; submitted: boolean } | null;
  /** True when this player designed the map for `postDay` and cannot dig it. */
  iAmSheriff: boolean;
  /** For today's Sheriff: what their traps have caught so far. */
  myTraps: { caught: number; solvers: number } | null;
  /** Signs other players have planted on this map so far. */
  signs: SignView[];
  /** The plot this player surveyed today, with its true gold. */
  mySurvey: { cell: number; gold: number; atLeast: boolean } | null;
  /** Claims this player stakes today: three, or two after a survey. */
  claimsNeeded: number;
};

/** One line of a leaderboard. `town` marks a named townsfolk rival, not a player. */
export type LeaderRow = { name: string; haul: number; town?: boolean };

export type Reveal = {
  type: 'reveal';
  day: number;
  practice: boolean;
  map: SecretMap;
  /** Diggers per plot: locals plus real players. */
  counts: number[];
  /** Real players that day. */
  players: number;
  /** Everyone ranked that day: players and the named townsfolk. */
  field: number;
  /** Someone else finished with exactly this player's haul. */
  tied: boolean;
  myPicks: number[] | null;
  myHaul: number | null;
  myRank: number | null;
  top: LeaderRow[];
  /** Everyone who dug the Mother Lode, locals included. */
  solved: number;
  /** Real players who dug the Mother Lode. */
  finders: number;
  headline: string;
  /** Gold the Sheriff earned, wage and bounty. Null when the game made the map. */
  sheriffTake: number | null;
  /** The day's top earner, who designs the map two days later. */
  nextSheriff: { name: string; day: number } | null;
  signs: SignVerdict[];
  /** True once this player has posted this day's result as a comment. */
  shared: boolean;
  /** Set when the viewer was this day's Sheriff: what their map earned. */
  mySheriff: {
    /** The day's middle haul, paid for sitting the map out. */
    wage: number;
    bounty: number;
    caught: number;
    solvers: number;
    /** Each trap, with the players it caught. */
    traps: (TrapCatch & { names: string[] })[];
  } | null;
  /** This player's place in the race at the moment they filed, if known. */
  filedRank: number | null;
  /** How many were in the race at that moment. */
  filedOf: number | null;
  /**
   * Claim jumpers: for each of this player's plots, the players who filed on
   * it after they did, earliest first. Plots nobody jumped are left out.
   */
  jumps: { cell: number; names: string[] }[];
  /**
   * For each of this player's plots, the other players who dug it, richest
   * first. Plots dug alone are left out.
   */
  sharers: { cell: number; names: string[] }[];
  /** What this player's surveyor reported that day, if they sent one. */
  mySurvey: { cell: number; gold: number; atLeast: boolean } | null;
};

export type ShareResponse = { type: 'share'; day: number };
export type ShareKind = 'result' | 'filed';

export type ClaimRequest = { picks: number[] };
export type ClaimResponse = { type: 'claim'; picks: number[]; streak: number };
export type ErrorResponse = { type: 'error'; message: string };

export type DeskResponse = {
  type: 'desk';
  day: number;
  design: Design;
  submitted: boolean;
};
export type PostedResponse = { type: 'posted'; day: number };

/** A sign as shown on an open map. `honest` of `total` is the author's record. */
export type SignView = {
  cell: number;
  phrase: number;
  name: string;
  honest: number;
  total: number;
  mine: boolean;
};

/** A sign after the reveal: was it true, and how many real players dug there. */
export type SignVerdict = {
  cell: number;
  phrase: number;
  name: string;
  truthful: boolean;
  /** Other real players who dug the sign's plot. */
  dug: number;
};

/** `atLeast`: the plot holds this much or more; the rope reached no further. */
export type SurveyResponse = {
  type: 'survey';
  cell: number;
  gold: number;
  atLeast: boolean;
};
export type SignResponse = { type: 'sign'; sign: SignView };
