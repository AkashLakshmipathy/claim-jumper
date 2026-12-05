import type {
  ClaimResponse,
  DeskResponse,
  LeaderRow,
  PostedResponse,
  Reveal,
  SignResponse,
  SignVerdict,
  SignView,
  StateResponse,
  SurveyResponse,
} from '../../shared/api';
import {
  buildFromDesign,
  DEFAULT_SHERIFF,
  generateMap,
  parseDesign,
  randomDesign,
  toPublicMap,
  type Design,
} from '../../shared/map';
import {
  haulFor,
  headline,
  crowdView,
  localsCounts,
  rivalsOf,
  sheriffCatch,
  sheriffTake,
  sheriffWage,
  validPicks,
} from '../../shared/scoring';
import { cornersOf } from '../../shared/riddle';
import { filedShareText, shareText } from '../../shared/share';
import { signIsTrue, validPhrase } from '../../shared/signs';
import { flairText } from '../../shared/titles';
import {
  CLAIMS_PER_DAY,
  PLOTS,
  plotLabel,
  type SecretMap,
} from '../../shared/types';
import type { Store } from './store';

export type User = { id: string; name: string };

export class GameError extends Error {}

const DAY_MS = 86_400_000;
/** Day 1 starts at this instant. Days roll over at 00:00 UTC. */
export const LAUNCH_MS = Date.UTC(2026, 11, 1);
/**
 * A day's winner designs the map this many days later. It cannot be one: the
 * winner is only known when their day closes, which is the same instant the
 * next day's map must already exist.
 */
export const SHERIFF_DELAY = 2;

export const dayOf = (now: number): number =>
  Math.floor((now - LAUNCH_MS) / DAY_MS) + 1;
export const msLeftIn = (now: number): number =>
  DAY_MS - ((((now - LAUNCH_MS) % DAY_MS) + DAY_MS) % DAY_MS);

const picksKey = (day: number): string => `day:${day}:picks`;
const resultKey = (day: number): string => `day:${day}:result`;
const mapKey = (day: number): string => `day:${day}:map`;
const designKey = (day: number): string => `day:${day}:design`;
const sheriffIdKey = (day: number): string => `day:${day}:sheriffId`;
const signsKey = (day: number): string => `day:${day}:signs`;
const surveyKey = (day: number): string => `day:${day}:survey`;
const closedKey = (day: number): string => `day:${day}:closed`;
const userKey = (id: string): string => `user:${id}`;
const sharedKey = (day: number): string => `day:${day}:shared`;
const sharedFiledKey = (day: number): string => `day:${day}:sharedFiled`;
/** Each player's place in the race at the moment they filed. */
const filedRankKey = (day: number): string => `day:${day}:filedRank`;

/** Most signs sent to a client for one map. */
const MAX_SIGNS = 60;

type Entry = {
  id: string;
  name: string;
  picks: number[];
  haul: number;
  /** When the claims were filed: equal hauls go to the earlier filer. */
  t?: number;
};

/**
 * Richest first. Equal hauls go to whoever filed first, and the townsfolk,
 * who dig from dawn, come before any player. So filing early is worth
 * something, and no two diggers share a place.
 */
const byRank = (
  a: { name: string; haul: number; t?: number; town?: boolean },
  b: { name: string; haul: number; t?: number; town?: boolean }
): number =>
  b.haul - a.haul ||
  (a.town ? -1 : (a.t ?? 0)) - (b.town ? -1 : (b.t ?? 0)) ||
  a.name.localeCompare(b.name);
type DayResult = {
  counts: number[];
  entries: Entry[];
  signs?: (SignVerdict & { id: string })[];
};
/** `t` is when the claims were filed, so a result can say who came later. */
type StoredPick = { n: string; p: number[]; t?: number };
type StoredSign = { n: string; c: number; p: number };

const parseSign = (raw: string): StoredSign | null => {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    if (!('n' in value) || !('c' in value) || !('p' in value)) return null;
    const { n, c, p } = value;
    if (typeof n !== 'string' || typeof c !== 'number' || typeof p !== 'number')
      return null;
    if (!Number.isInteger(c) || c < 0 || c >= PLOTS || !validPhrase(p))
      return null;
    return { n, c, p };
  } catch {
    return null;
  }
};

const parsePick = (raw: string): StoredPick | null => {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    if (!('n' in value) || !('p' in value)) return null;
    const { n, p } = value;
    if (typeof n !== 'string' || !Array.isArray(p)) return null;
    const picks = p.filter((x): x is number => typeof x === 'number');
    // Three claims, or two for a player who spent one on a survey.
    const sized =
      picks.length === CLAIMS_PER_DAY || picks.length === CLAIMS_PER_DAY - 1;
    if (!sized || !validPicks(picks, picks.length)) return null;
    const t = 't' in value ? value.t : undefined;
    return typeof t === 'number' ? { n, p: picks, t } : { n, p: picks };
  } catch {
    return null;
  }
};

/**
 * The day's map: the Sheriff's if one was posted, otherwise the game's own.
 * A stored map was built and checked by `submitDesign`, so it is trusted.
 */
export const getMap = async (store: Store, day: number): Promise<SecretMap> => {
  const stored = await store.get(mapKey(day));
  if (stored) {
    const map: SecretMap = JSON.parse(stored);
    return map;
  }
  return generateMap(day);
};

/** Tally a day: who dug where, and what each player took home. */
const tally = async (
  store: Store,
  day: number,
  map: SecretMap
): Promise<DayResult> => {
  const raw = await store.hGetAll(picksKey(day));
  const counts = localsCounts(map);
  const players: { id: string; pick: StoredPick }[] = [];
  for (const [id, value] of Object.entries(raw)) {
    const pick = parsePick(value);
    if (!pick) continue;
    players.push({ id, pick });
    for (const cell of pick.p) counts[cell] = (counts[cell] ?? 0) + 1;
  }
  const entries = players
    .map(({ id, pick }): Entry => ({
      id,
      name: pick.n,
      picks: pick.p,
      haul: haulFor(map.gold, counts, pick.p, map.lode),
      ...(pick.t === undefined ? {} : { t: pick.t }),
    }))
    .sort(byRank);

  const signs: (SignVerdict & { id: string })[] = [];
  for (const [id, value] of Object.entries(
    await store.hGetAll(signsKey(day))
  )) {
    const sign = parseSign(value);
    if (!sign) continue;
    signs.push({
      id,
      cell: sign.c,
      phrase: sign.p,
      name: sign.n,
      truthful: signIsTrue(sign.p, map, sign.c),
      dug: players.filter((pl) => pl.id !== id && pl.pick.p.includes(sign.c))
        .length,
    });
  }
  return { counts, entries, signs };
};

/** Result of a closed day. Computed once, then cached. */
const closedResult = async (
  store: Store,
  day: number,
  map: SecretMap
): Promise<DayResult> => {
  const cached = await store.get(resultKey(day));
  if (cached) {
    const parsed: DayResult = JSON.parse(cached);
    return parsed;
  }
  const result = await tally(store, day, map);
  await store.set(resultKey(day), JSON.stringify(result));
  // Only the first request to close a day updates sign-writers' records.
  if ((await store.hSetNX(closedKey(day), 'lock', '1')) === 1) {
    for (const sign of result.signs ?? []) {
      await store.hIncrBy(userKey(sign.id), 'signs', 1);
      if (sign.truthful) await store.hIncrBy(userKey(sign.id), 'honest', 1);
    }
    for (const entry of result.entries) {
      await store.hIncrBy(userKey(entry.id), 'gold', Math.round(entry.haul));
    }
    // The Sheriff could not dig this map, so the badge counts as a day played:
    // their bounty joins their lifetime gold and their streak carries on.
    const sheriffId = await store.get(sheriffIdKey(day));
    if (sheriffId) {
      // Wage and bounty: the badge must never cost its wearer gold.
      const take =
        sheriffTake(
          map,
          result.entries.map((e) => e.picks)
        ) + sheriffWage(result.entries.map((e) => e.haul));
      if (take > 0) await store.hIncrBy(userKey(sheriffId), 'gold', take);
      const record = await store.hGetAll(userKey(sheriffId));
      const last = record['last'] === undefined ? null : Number(record['last']);
      if (last === null || last < day) {
        const streak = last === day - 1 ? Number(record['streak'] ?? 0) + 1 : 1;
        await store.hSet(userKey(sheriffId), {
          streak: String(streak),
          last: String(day),
        });
      }
    }
  }
  return result;
};

const statsOf = async (
  store: Store,
  user: User | null
): Promise<{
  streak: number;
  last: number | null;
  practiced: boolean;
  gold: number;
  days: number;
}> => {
  if (!user)
    return { streak: 0, last: null, practiced: false, gold: 0, days: 0 };
  const record = await store.hGetAll(userKey(user.id));
  const last = record['last'] === undefined ? null : Number(record['last']);
  return {
    streak: Number(record['streak'] ?? 0),
    last,
    practiced: record['practiced'] === '1',
    gold: Number(record['gold'] ?? 0),
    days: Number(record['days'] ?? 0),
  };
};

/**
 * The map this user must design, if any. Yesterday's top earner designs the
 * map for a later day (SHERIFF_DELAY days after the win).
 */
const dutyOf = async (
  store: Store,
  user: User | null,
  today: number
): Promise<{ day: number; submitted: boolean } | null> => {
  if (!user) return null;
  const won = today - 1;
  const result = await closedResult(store, won, await getMap(store, won));
  if (result.entries[0]?.id !== user.id) return null;
  const day = won + SHERIFF_DELAY;
  return { day, submitted: (await store.get(mapKey(day))) !== undefined };
};

/**
 * A closed day's riddle, laid open for a first walk: every landmark of the
 * kind it starts at, and where the walker stands after each step.
 */
const guideOf = (map: SecretMap): { starts: number[]; corners: number[] } => {
  const first = map.steps[0];
  return {
    starts:
      first && first.t === 'start'
        ? map.terrain.landmarks
            .filter((l) => l.kind === first.kind)
            .map((l) => l.cell)
        : [],
    corners: cornersOf(map.steps, map.terrain),
  };
};

/** Signs on an open map, each with its author's record of honesty. */
const signsOn = async (
  store: Store,
  user: User | null,
  day: number
): Promise<SignView[]> => {
  const out: SignView[] = [];
  for (const [id, value] of Object.entries(
    await store.hGetAll(signsKey(day))
  )) {
    const sign = parseSign(value);
    if (!sign) continue;
    if (out.length >= MAX_SIGNS && id !== user?.id) continue;
    const record = await store.hGetAll(userKey(id));
    out.push({
      cell: sign.c,
      phrase: sign.p,
      name: sign.n,
      honest: Number(record['honest'] ?? 0),
      total: Number(record['signs'] ?? 0),
      mine: id === user?.id,
    });
  }
  return out;
};

/**
 * What a surveyor reports: the exact gold in one plot. It can confirm a
 * riddle's answer, but it costs a claim, and the Mother Lode pays each finder
 * no more than a good claim, so checking is a real trade.
 */
const surveyReading = (
  cell: number,
  gold: number
): { cell: number; gold: number; atLeast: boolean } => ({
  cell,
  gold,
  atLeast: false,
});

const surveyOf = async (
  store: Store,
  user: User | null,
  day: number,
  map: SecretMap
): Promise<{ cell: number; gold: number; atLeast: boolean } | null> => {
  if (!user) return null;
  const raw = await store.hGet(surveyKey(day), user.id);
  if (raw === undefined) return null;
  const cell = Number(raw);
  return surveyReading(cell, map.gold[cell] ?? 0);
};

export const getState = async (
  store: Store,
  user: User | null,
  postDay: number | null,
  now: number
): Promise<StateResponse> => {
  const today = dayOf(now);
  const day = postDay ?? today;
  const map = await getMap(store, day);
  const yesterday = await closedResult(
    store,
    today - 1,
    await getMap(store, today - 1)
  );
  const yesterdayMap = await getMap(store, today - 1);
  const stats = await statsOf(store, user);
  const mine = user ? await store.hGet(picksKey(day), user.id) : undefined;
  const myPicks = mine ? (parsePick(mine)?.p ?? null) : null;
  const isNew = stats.last === null && !stats.practiced;
  const all = await store.hGetAll(picksKey(day));
  const iAmSheriff =
    user !== null && (await store.get(sheriffIdKey(day))) === user.id;
  const mySurvey = day === today ? await surveyOf(store, user, day, map) : null;

  let crowd: number[] | null = null;
  let myGold: number[] | null = null;
  let standing: StateResponse['standing'] = null;
  if (myPicks && day === today) {
    // The payoff for filing: what lies under your own plots, at once. Only
    // the split stays unknown until midnight.
    myGold = myPicks.map((cell) => map.gold[cell] ?? 0);
    const counts = localsCounts(map);
    for (const value of Object.values(all)) {
      for (const cell of parsePick(value)?.p ?? [])
        counts[cell] = (counts[cell] ?? 0) + 1;
    }
    crowd = myPicks.map((cell) => counts[cell] ?? 0);
    // The race so far: every filed player's haul if the dig closed now.
    const race = Object.entries(all)
      .map(([id, value]) => {
        const pick = parsePick(value);
        return pick
          ? {
              id,
              name: pick.n,
              haul: haulFor(map.gold, counts, pick.p, map.lode),
              t: pick.t ?? 0,
            }
          : null;
      })
      .filter(
        (r): r is { id: string; name: string; haul: number; t: number } =>
          r !== null
      );
    const board: {
      id: string;
      name: string;
      haul: number;
      t?: number;
      town?: boolean;
    }[] = [
      ...race,
      ...rivalsOf(map).map((r) => ({
        id: `town:${r.name}`,
        name: r.name,
        haul: haulFor(map.gold, counts, r.picks, map.lode),
        town: true,
      })),
    ].sort(byRank);
    const at = user ? board.findIndex((r) => r.id === user.id) : -1;
    const mineAt = race.find((r) => r.id === user?.id)?.t ?? 0;
    standing = {
      rank: at + 1,
      of: board.length,
      // Equal hauls go to the earlier filer, so no place is shared.
      tied: false,
      filed: 1 + race.filter((r) => r.id !== user?.id && r.t < mineAt).length,
      top: board
        .slice(0, 3)
        .map((r) =>
          r.town
            ? { name: r.name, haul: r.haul, town: true }
            : { name: r.name, haul: r.haul }
        ),
    };
  }

  // A streak is only alive if the player dug today or yesterday.
  const alive = stats.last !== null && stats.last >= today - 1;
  return {
    type: 'state',
    me: {
      username: user?.name ?? null,
      streak: alive ? stats.streak : 0,
      isNew,
      lifetime: stats.gold,
      days: stats.days,
    },
    today,
    postDay: day,
    open: day === today,
    msLeft: msLeftIn(now),
    // Tents count everyone filed so far, so the crowd can be read live.
    map: {
      ...toPublicMap(map),
      ...crowdView(
        map,
        Object.values(all).map((v) => parsePick(v)?.p ?? [])
      ),
    },
    myPicks,
    crowd,
    myGold,
    myLode: myPicks !== null && day === today && myPicks.includes(map.lode),
    standing,
    sharedToday: user
      ? (await store.hGet(sharedFiledKey(today), user.id)) !== undefined
      : false,
    yesterdayFinders: yesterday.counts[yesterdayMap.lode] ?? null,
    dugYesterday:
      user !== null && yesterday.entries.some((e) => e.id === user.id),
    practiceMap:
      isNew && day === today && !iAmSheriff
        ? {
            ...toPublicMap(yesterdayMap),
            ...crowdView(
              yesterdayMap,
              yesterday.entries.map((e) => e.picks)
            ),
            guide: guideOf(yesterdayMap),
          }
        : null,
    players: Object.keys(all).length,
    duty: await dutyOf(store, user, today),
    iAmSheriff,
    // The Sheriff drew this map, so their own traps are no secret to them.
    myTraps:
      iAmSheriff && day === today
        ? (({ caught, solvers }) => ({ caught, solvers }))(
            sheriffCatch(
              map,
              Object.values(all).map((v) => parsePick(v)?.p ?? [])
            )
          )
        : null,
    signs: day === today ? await signsOn(store, user, day) : [],
    mySurvey,
    claimsNeeded: mySurvey ? CLAIMS_PER_DAY - 1 : CLAIMS_PER_DAY,
  };
};

export const fileClaim = async (
  store: Store,
  user: User | null,
  postDay: number | null,
  picks: number[],
  now: number
): Promise<ClaimResponse> => {
  if (!user) throw new GameError('Log in to Reddit to stake a claim.');
  const today = dayOf(now);
  if ((postDay ?? today) !== today)
    throw new GameError('This map is closed. Find today’s post.');
  if ((await store.get(sheriffIdKey(today))) === user.id) {
    throw new GameError(
      'You are the Sheriff today. You hid this gold, so you cannot dig it.'
    );
  }
  const surveyed = (await store.hGet(surveyKey(today), user.id)) !== undefined;
  const need = surveyed ? CLAIMS_PER_DAY - 1 : CLAIMS_PER_DAY;
  if (!validPicks(picks, need)) {
    throw new GameError(
      surveyed
        ? 'Your survey cost one claim. Stake exactly two different plots.'
        : 'Stake exactly three different plots.'
    );
  }

  const stored: StoredPick = { n: user.name, p: [...picks], t: now };
  const added = await store.hSetNX(
    picksKey(today),
    user.id,
    JSON.stringify(stored)
  );
  if (added === 0)
    throw new GameError('Your claims for today are already filed.');

  const stats = await statsOf(store, user);
  const streak = stats.last === today - 1 ? stats.streak + 1 : 1;
  await store.hSet(userKey(user.id), {
    streak: String(streak),
    last: String(today),
  });
  await store.hIncrBy(userKey(user.id), 'days', 1);
  // Remember the place at filing, so the result can say whether it held.
  const standing = (await getState(store, user, today, now)).standing;
  if (standing && standing.rank > 0)
    await store.hSet(filedRankKey(today), {
      [user.id]: `${standing.rank}/${standing.of}`,
    });
  return { type: 'claim', picks: stored.p, streak };
};

const toReveal = (
  map: SecretMap,
  result: DayResult,
  mine: { picks: number[]; haul: number; id?: string } | null,
  practice: boolean,
  counts: number[]
): Reveal => {
  // The leaderboard: players and the named townsfolk, ranked together.
  const board: {
    id: string;
    name: string;
    haul: number;
    t?: number;
    town?: boolean;
  }[] = [
    ...result.entries.map((e) => ({
      id: e.id,
      name: e.name,
      haul: e.haul,
      ...(e.t === undefined ? {} : { t: e.t }),
    })),
    ...rivalsOf(map).map((r) => ({
      id: `town:${r.name}`,
      name: r.name,
      haul: haulFor(map.gold, counts, r.picks, map.lode),
      town: true,
    })),
  ].sort(byRank);
  const top: LeaderRow[] = board
    .slice(0, 5)
    .map((r) =>
      r.town
        ? { name: r.name, haul: r.haul, town: true }
        : { name: r.name, haul: r.haul }
    );
  // On a real day the player is on the board, in strict order: equal hauls
  // go to the earlier filer. A practice dig is not on the board, so it
  // takes the place its haul would share.
  const onBoard = mine?.id ? board.findIndex((r) => r.id === mine.id) : -1;
  const myRank =
    mine === null
      ? null
      : onBoard >= 0
        ? onBoard + 1
        : 1 + board.filter((r) => r.haul > mine.haul).length;
  const tied =
    mine !== null && onBoard < 0 && board.some((r) => r.haul === mine.haul);
  const winner = result.entries[0];
  // Counts about the day itself come from the day's real result, so every
  // screen (feed card, result card, news) tells the same story. A practice
  // dig changes only the player's own split, shown in `counts`.
  const finders = result.entries.filter((e) =>
    e.picks.includes(map.lode)
  ).length;
  return {
    type: 'reveal',
    finders,
    day: map.day,
    practice,
    map,
    counts,
    players: result.entries.length,
    field: board.length + (practice && mine ? 1 : 0),
    myPicks: mine?.picks ?? null,
    myHaul: mine?.haul ?? null,
    myRank,
    tied,
    top,
    solved: result.counts[map.lode] ?? 0,
    // The same counts the map and ledger show, so a practice dig's news
    // counts the player too.
    headline: headline(map, counts),
    sheriffTake:
      map.sheriff === DEFAULT_SHERIFF
        ? null
        : sheriffTake(
            map,
            result.entries.map((e) => e.picks)
          ) + sheriffWage(result.entries.map((e) => e.haul)),
    nextSheriff:
      winner && !practice
        ? { name: winner.name, day: map.day + SHERIFF_DELAY }
        : null,
    signs: (result.signs ?? []).map(
      ({ cell, phrase, name, truthful, dug }) => ({
        cell,
        phrase,
        name,
        truthful,
        dug,
      })
    ),
    shared: false,
    mySheriff: null,
    mySurvey: null,
    filedRank: null,
    filedOf: null,
    jumps: [],
    sharers: [],
  };
};

/**
 * A practice dig, told as if the player had filed at dawn: their place
 * against the townsfolk alone, and every real player on their plots as a
 * claim jumper. So the day-after story lands in the first minute.
 */
const practiceStory = (
  map: SecretMap,
  result: DayResult,
  picks: readonly number[],
  userId: string
): Pick<Reveal, 'sharers' | 'jumps' | 'filedRank' | 'filedOf'> => {
  const dawn = localsCounts(map);
  for (const cell of picks) dawn[cell] = (dawn[cell] ?? 0) + 1;
  const mine = haulFor(map.gold, dawn, picks, map.lode);
  const rivals = rivalsOf(map).map((r) =>
    haulFor(map.gold, dawn, r.picks, map.lode)
  );
  const sharers = sharersOf(result, picks, userId);
  return {
    sharers,
    jumps: sharers,
    // Townsfolk dig from dawn, so they keep any tie.
    filedRank: 1 + rivals.filter((h) => h >= mine).length,
    filedOf: rivals.length + 1,
  };
};

/** The other players on each of a player's plots, for a closed day. */
const sharersOf = (
  result: DayResult,
  picks: readonly number[],
  userId: string
): Reveal['sharers'] =>
  picks.flatMap((cell) => {
    const names = result.entries
      .filter((e) => e.id !== userId && e.picks.includes(cell))
      .map((e) => e.name);
    return names.length > 0 ? [{ cell, names }] : [];
  });

/** Full truth about a finished day. Refused while the day is still open. */
export const getReveal = async (
  store: Store,
  user: User | null,
  day: number,
  now: number
): Promise<Reveal> => {
  if (day >= dayOf(now))
    throw new GameError(
      'That day is still open. Results come at midnight UTC.'
    );
  const map = await getMap(store, day);
  const result = await closedResult(store, day, map);
  const index = user ? result.entries.findIndex((e) => e.id === user.id) : -1;
  const entry = index >= 0 ? result.entries[index] : undefined;
  const mine = entry
    ? { picks: entry.picks, haul: entry.haul, id: entry.id }
    : null;
  if (!mine && user) {
    // A new player's practice dig was scored on this map: show it again.
    const practice = await store.hGet(userKey(user.id), `practice:${day}`);
    const picks = practice ? (parsePick(practice)?.p ?? null) : null;
    if (picks) {
      const counts = [...result.counts];
      for (const cell of picks) counts[cell] = (counts[cell] ?? 0) + 1;
      const haul = haulFor(map.gold, counts, picks, map.lode);
      return {
        ...toReveal(map, result, { picks, haul }, true, counts),
        ...practiceStory(map, result, picks, user.id),
      };
    }
  }
  const shared = user
    ? (await store.hGet(sharedKey(day), user.id)) !== undefined
    : false;
  // The Sheriff of the day gets their own result: what their traps caught.
  let mySheriff: Reveal['mySheriff'] = null;
  if (user && (await store.get(sheriffIdKey(day))) === user.id) {
    const picks = result.entries.map((e) => e.picks);
    const caught = sheriffCatch(map, picks);
    mySheriff = {
      wage: sheriffWage(result.entries.map((e) => e.haul)),
      bounty: sheriffTake(map, picks),
      ...caught,
      traps: caught.traps.map((t) => ({
        ...t,
        names: result.entries
          .filter((e) => e.picks.includes(t.cell))
          .map((e) => e.name),
      })),
    };
  }
  const mySurvey = await surveyOf(store, user, day, map);
  // "rank/of" at filing; older records hold the rank alone.
  const [filedAt, filedOfAll] = (
    (user ? await store.hGet(filedRankKey(day), user.id) : undefined) ?? ''
  ).split('/');
  const filed = Number(filedAt);
  const filedOf = Number(filedOfAll);
  // Who filed on this player's plots after they did: the claim jumpers.
  const jumps: Reveal['jumps'] = [];
  if (mine && user) {
    const all = Object.entries(await store.hGetAll(picksKey(day))).flatMap(
      ([id, value]) => {
        const pick = parsePick(value);
        return pick ? [{ id, pick }] : [];
      }
    );
    const mineAt = all.find((a) => a.id === user.id)?.pick.t;
    if (mineAt !== undefined) {
      for (const cell of mine.picks) {
        const late = all
          .filter(
            (a) =>
              a.id !== user.id &&
              a.pick.p.includes(cell) &&
              a.pick.t !== undefined &&
              a.pick.t > mineAt
          )
          .sort((a, b) => (a.pick.t ?? 0) - (b.pick.t ?? 0));
        if (late.length > 0)
          jumps.push({ cell, names: late.map((a) => a.pick.n) });
      }
    }
  }
  return {
    ...toReveal(map, result, mine, false, result.counts),
    mySurvey,
    shared,
    mySheriff,
    filedRank: Number.isInteger(filed) && filed > 0 ? filed : null,
    filedOf: Number.isInteger(filedOf) && filedOf > 0 ? filedOf : null,
    jumps,
    sharers: mine && user ? sharersOf(result, mine.picks, user.id) : [],
  };
};

/**
 * Post this player's result for a closed day as a comment, once. `comment`
 * does the posting, so the core stays free of Reddit.
 */
export const shareResult = async (
  store: Store,
  user: User | null,
  day: number,
  now: number,
  comment: (text: string, day: number) => Promise<void>
): Promise<void> => {
  if (!user) throw new GameError('Log in to Reddit to share.');
  const reveal = await getReveal(store, user, day, now);
  const text = shareText(reveal);
  if (!text)
    throw new GameError(
      'You did not dig that day, so there is nothing to share.'
    );
  if ((await store.hSetNX(sharedKey(day), user.id, '1')) === 0)
    throw new GameError('You already shared this day.');
  try {
    await comment(text, day);
  } catch (error) {
    // Free the slot so the player can try again.
    await store.hDel(sharedKey(day), [user.id]);
    throw error;
  }
};

/**
 * Post a spoiler-free line about today's filed claims, once. It names no
 * plots, only what the player struck, so it can sit in today's thread.
 */
export const shareFiled = async (
  store: Store,
  user: User | null,
  now: number,
  comment: (text: string, day: number) => Promise<void>
): Promise<void> => {
  if (!user) throw new GameError('Log in to Reddit to share.');
  const today = dayOf(now);
  const raw = await store.hGet(picksKey(today), user.id);
  const picks = raw ? (parsePick(raw)?.p ?? null) : null;
  if (!picks) throw new GameError('File your claims first.');
  if ((await store.hSetNX(sharedFiledKey(today), user.id, '1')) === 0)
    throw new GameError('You already shared today.');
  const state = await getState(store, user, today, now);
  const text = filedShareText({
    day: today,
    sheriff: state.map.sheriff,
    gold: state.myGold ?? [],
    crowd: state.crowd ?? [],
    lode: state.myLode,
    standing: state.standing,
  });
  try {
    await comment(text, today);
  } catch (error) {
    await store.hDel(sharedFiledKey(today), [user.id]);
    throw error;
  }
};

/**
 * Everything the 00:00 UTC job posts about a closed day: flair for each
 * player, and a results comment. `first` is true only for the first caller,
 * so the job can run twice without posting twice.
 */
export const closeDay = async (
  store: Store,
  day: number
): Promise<{
  first: boolean;
  flairs: { username: string; text: string }[];
  summary: string;
}> => {
  const map = await getMap(store, day);
  const result = await closedResult(store, day, map);
  const first = (await store.hSetNX(closedKey(day), 'announced', '1')) === 1;
  const flairs: { username: string; text: string }[] = [];
  for (const [i, e] of result.entries.entries()) {
    const gold = Number((await store.hGet(userKey(e.id), 'gold')) ?? 0);
    flairs.push({ username: e.name, text: flairText(gold, i === 0) });
  }
  const winner = result.entries[0];
  const solved = result.counts[map.lode] ?? 0;
  const top = result.entries
    .slice(0, 3)
    .map((e) => `${e.name} (${e.haul})`)
    .join(' · ');
  const lines = [
    `**Day ${day} is closed.** ${headline(map, result.counts)}`,
    '',
    `The Mother Lode lay under **${plotLabel(map.lode)}**. ${solved} digger${solved === 1 ? '' : 's'} found it, locals included.`,
    result.entries.length > 0
      ? `${result.entries.length} prospector${result.entries.length === 1 ? '' : 's'} dug. Richest: ${top}.`
      : 'No prospectors dug this map.',
  ];
  // The Sheriff's work, credited by name: what their traps caught.
  if (map.sheriff !== DEFAULT_SHERIFF) {
    const catches = sheriffCatch(
      map,
      result.entries.map((e) => e.picks)
    );
    const best = [...catches.traps].sort((a, b) => b.caught - a.caught)[0];
    lines.push(
      '',
      `Sheriff u/${map.sheriff} drew this map. Their traps caught ${catches.caught} claim${catches.caught === 1 ? '' : 's'}${
        best && best.caught > 0
          ? ` (the ${best.kind === 'fools' ? 'fool’s gold' : 'forged paper'} on ${plotLabel(best.cell)} caught ${best.caught})`
          : ''
      }. Sheriff's pay: ${sheriffWage(
        result.entries.map((e) => e.haul)
      )} gold in wages and ${sheriffTake(
        map,
        result.entries.map((e) => e.picks)
      )} in bounties.`
    );
  }
  // Signs that lied, by name: the town remembers.
  const liars = (result.signs ?? []).filter((s) => !s.truthful).slice(0, 3);
  if (liars.length > 0)
    lines.push(
      '',
      `Liars' corner: ${liars
        .map((s) => `${s.name} on ${plotLabel(s.cell)}`)
        .join(', ')}.`
    );
  if (winner)
    lines.push(
      '',
      `u/${winner.name} struck richest and wins the badge: they may draw the map for Day ${day + SHERIFF_DELAY}.`
    );
  lines.push(
    '',
    'Open the post to see every plot, then share your own result below.'
  );
  return { first, flairs, summary: lines.join('\n') };
};

/**
 * Practice dig for a new player: their picks are scored against yesterday's
 * real crowd as if they had been there. Nothing is recorded on the day.
 */
export const practiceDig = async (
  store: Store,
  user: User | null,
  picks: number[],
  now: number
): Promise<Reveal> => {
  if (!validPicks(picks))
    throw new GameError('Stake exactly three different plots.');
  const day = dayOf(now) - 1;
  const map = await getMap(store, day);
  const result = await closedResult(store, day, map);
  const counts = [...result.counts];
  for (const cell of picks) counts[cell] = (counts[cell] ?? 0) + 1;
  const haul = haulFor(map.gold, counts, picks, map.lode);
  if (user) {
    const stored: StoredPick = { n: user.name, p: [...picks] };
    await store.hSet(userKey(user.id), {
      practiced: '1',
      [`practice:${day}`]: JSON.stringify(stored),
    });
  }
  return {
    ...toReveal(map, result, { picks: [...picks], haul }, true, counts),
    // Who the player would have split each plot with: other people, at once.
    ...practiceStory(map, result, picks, user?.id ?? ''),
  };
};

// ---------------------------------------------------------------------------
// Surveys and signs
// ---------------------------------------------------------------------------

/**
 * Learn one plot's true gold, privately, at the cost of one of today's three
 * claims. One survey a day, and only before claims are filed.
 */
export const surveyPlot = async (
  store: Store,
  user: User | null,
  postDay: number | null,
  cell: number,
  now: number
): Promise<SurveyResponse> => {
  if (!user) throw new GameError('Log in to Reddit to send a surveyor.');
  const today = dayOf(now);
  if ((postDay ?? today) !== today)
    throw new GameError('This map is closed. Find today\u2019s post.');
  if (!Number.isInteger(cell) || cell < 0 || cell >= PLOTS)
    throw new GameError('That plot is not on the map.');
  if ((await store.get(sheriffIdKey(today))) === user.id) {
    throw new GameError(
      'The Sheriff already knows what lies under every plot.'
    );
  }
  if ((await store.hGet(picksKey(today), user.id)) !== undefined) {
    throw new GameError('Your claims are filed. It is too late to survey.');
  }
  const added = await store.hSetNX(surveyKey(today), user.id, String(cell));
  if (added === 0)
    throw new GameError('You have already sent your surveyor today.');
  const map = await getMap(store, today);
  return { type: 'survey', ...surveyReading(cell, map.gold[cell] ?? 0) };
};

/**
 * Plant one sign on any plot of today's map. Only players who have filed
 * their claims may plant, so a sign always comes from someone with gold at
 * stake. Signs cannot be moved or removed.
 */
export const plantSign = async (
  store: Store,
  user: User | null,
  postDay: number | null,
  cell: number,
  phrase: number,
  now: number
): Promise<SignResponse> => {
  if (!user) throw new GameError('Log in to Reddit to plant a sign.');
  const today = dayOf(now);
  if ((postDay ?? today) !== today)
    throw new GameError('This map is closed. Find today\u2019s post.');
  if (!Number.isInteger(cell) || cell < 0 || cell >= PLOTS)
    throw new GameError('That plot is not on the map.');
  if (!validPhrase(phrase))
    throw new GameError('Signs can only say what is on the list.');
  if ((await store.hGet(picksKey(today), user.id)) === undefined) {
    throw new GameError('File your claims first. Then you may plant a sign.');
  }
  const stored: StoredSign = { n: user.name, c: cell, p: phrase };
  const added = await store.hSetNX(
    signsKey(today),
    user.id,
    JSON.stringify(stored)
  );
  if (added === 0)
    throw new GameError('You have already planted your sign today.');
  const record = await store.hGetAll(userKey(user.id));
  return {
    type: 'sign',
    sign: {
      cell,
      phrase,
      name: user.name,
      honest: Number(record['honest'] ?? 0),
      total: Number(record['signs'] ?? 0),
      mine: true,
    },
  };
};

// ---------------------------------------------------------------------------
// The Sheriff's desk
// ---------------------------------------------------------------------------

const requireDuty = async (
  store: Store,
  user: User | null,
  now: number
): Promise<{ user: User; day: number }> => {
  if (!user) throw new GameError('Log in to Reddit first.');
  const duty = await dutyOf(store, user, dayOf(now));
  if (!duty)
    throw new GameError('Only yesterday’s top prospector wears the badge.');
  return { user, day: duty.day };
};

/** The design the Sheriff is working on: their saved one, or a fresh roll. */
export const getDesk = async (
  store: Store,
  user: User | null,
  now: number
): Promise<DeskResponse> => {
  const { day } = await requireDuty(store, user, now);
  const saved = await store.get(designKey(day));
  const design: Design | null = saved ? parseDesign(JSON.parse(saved)) : null;
  return {
    type: 'desk',
    day,
    design: design ?? randomDesign(day),
    submitted: design !== null,
  };
};

/**
 * Post the Sheriff's map. The design is rebuilt and checked here, so nothing
 * the client claims about it is trusted. Can be re-posted until the day opens.
 */
export const submitDesign = async (
  store: Store,
  user: User | null,
  raw: unknown,
  now: number
): Promise<PostedResponse> => {
  const duty = await requireDuty(store, user, now);
  const design = parseDesign(raw);
  if (!design) throw new GameError('That map could not be read. Try again.');
  const built = buildFromDesign(duty.day, design, duty.user.name);
  if (!built.ok) throw new GameError(built.reason);

  await store.set(mapKey(duty.day), JSON.stringify(built.map));
  await store.set(designKey(duty.day), JSON.stringify(design));
  await store.set(sheriffIdKey(duty.day), duty.user.id);
  return { type: 'posted', day: duty.day };
};
