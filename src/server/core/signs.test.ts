import { describe, expect, it } from 'vitest';
import { generateMap, SURVEY_DEPTH } from '../../shared/map';
import { PHRASES, signIsTrue } from '../../shared/signs';
import {
  fileClaim,
  GameError,
  getReveal,
  getState,
  LAUNCH_MS,
  plantSign,
  surveyPlot,
} from './game';
import { memoryStore } from './store';

const DAY = 86_400_000;
const at = (day: number): number =>
  LAUNCH_MS + (day - 1) * DAY + 12 * 3_600_000;
const ann = { id: 't2_ann', name: 'ann' };
const bob = { id: 't2_bob', name: 'bob' };
const phrase = (text: string): number =>
  PHRASES.findIndex((p) => p.text === text);
const RICH = phrase('Struck gold here');
const DRY = phrase('Dry hole');

describe('survey', () => {
  it('reveals one plot and costs one claim', async () => {
    const store = memoryStore();
    const map = generateMap(3);
    const res = await surveyPlot(store, ann, 3, 7, at(3));
    const gold = map.gold[7] ?? 0;
    const reading =
      gold >= SURVEY_DEPTH
        ? { cell: 7, gold: SURVEY_DEPTH, atLeast: true }
        : { cell: 7, gold, atLeast: false };
    expect(res).toEqual({ type: 'survey', ...reading });

    const state = await getState(store, ann, 3, at(3));
    expect(state.mySurvey).toEqual(reading);
    expect(state.claimsNeeded).toBe(2);
    await expect(fileClaim(store, ann, 3, [1, 2, 3], at(3))).rejects.toThrow(
      GameError
    );
    expect((await fileClaim(store, ann, 3, [1, 2], at(3))).picks).toEqual([
      1, 2,
    ]);
  });

  it('allows one survey a day, before filing, on a real plot', async () => {
    const store = memoryStore();
    await expect(surveyPlot(store, ann, 3, 25, at(3))).rejects.toThrow(
      GameError
    );
    await expect(surveyPlot(store, null, 3, 1, at(3))).rejects.toThrow(
      GameError
    );
    await surveyPlot(store, ann, 3, 1, at(3));
    await expect(surveyPlot(store, ann, 3, 2, at(3))).rejects.toThrow(
      GameError
    );
    await fileClaim(store, bob, 3, [1, 2, 3], at(3));
    await expect(surveyPlot(store, bob, 3, 4, at(3))).rejects.toThrow(
      GameError
    );
  });

  it('tells nobody else, and scores a two-claim player', async () => {
    const store = memoryStore();
    await surveyPlot(store, ann, 3, 7, at(3));
    await fileClaim(store, ann, 3, [1, 2], at(3));
    const other = await getState(store, bob, 3, at(3));
    expect(other.mySurvey).toBeNull();
    expect(other.claimsNeeded).toBe(3);
    expect(JSON.stringify(other)).not.toContain('"gold"');
    const reveal = await getReveal(store, ann, 3, at(4));
    expect(reveal.myPicks).toEqual([1, 2]);
    expect(reveal.myRank).toBeGreaterThanOrEqual(1);
    expect(reveal.field).toBe(6);
  });
});

describe('signs', () => {
  it('needs filed claims, a real plot, and a listed phrase', async () => {
    const store = memoryStore();
    await expect(plantSign(store, ann, 3, 4, RICH, at(3))).rejects.toThrow(
      GameError
    );
    await fileClaim(store, ann, 3, [1, 2, 3], at(3));
    await expect(plantSign(store, ann, 3, 99, RICH, at(3))).rejects.toThrow(
      GameError
    );
    await expect(plantSign(store, ann, 3, 4, 42, at(3))).rejects.toThrow(
      GameError
    );
    await expect(
      plantSign(store, ann, 3, 4, Number.NaN, at(3))
    ).rejects.toThrow(GameError);
    await plantSign(store, ann, 3, 4, RICH, at(3));
    await expect(plantSign(store, ann, 3, 5, DRY, at(3))).rejects.toThrow(
      GameError
    );
  });

  it('shows signs to everyone on the open map', async () => {
    const store = memoryStore();
    await fileClaim(store, ann, 3, [1, 2, 3], at(3));
    await plantSign(store, ann, 3, 4, RICH, at(3));
    const seen = await getState(store, bob, 3, at(3));
    expect(seen.signs).toEqual([
      { cell: 4, phrase: RICH, name: 'ann', honest: 0, total: 0, mine: false },
    ]);
    expect((await getState(store, ann, 3, at(3))).signs[0]?.mine).toBe(true);
  });

  it('judges each sign at the reveal and keeps a record', async () => {
    const store = memoryStore();
    const map = generateMap(3);
    const dud = map.gold.findIndex((g) => g === 0);
    const rich = map.gold.findIndex((g, c) => g >= 25 && c !== map.lode);
    const rest = [0, 1, 2, 3, 4, 5].filter((c) => c !== dud && c !== rich);

    await fileClaim(store, ann, 3, rest.slice(0, 3), at(3));
    await plantSign(store, ann, 3, dud, RICH, at(3)); // a lie
    await fileClaim(store, bob, 3, [dud, ...rest.slice(0, 2)], at(3)); // bob falls for it
    await plantSign(store, bob, 3, rich, RICH, at(3)); // the truth

    const reveal = await getReveal(store, bob, 3, at(4));
    const byName = Object.fromEntries(reveal.signs.map((s) => [s.name, s]));
    expect(byName['ann']).toMatchObject({ cell: dud, truthful: false, dug: 1 });
    expect(byName['bob']).toMatchObject({ cell: rich, truthful: true, dug: 0 });

    // Records update once, however many times the reveal is read.
    await getReveal(store, ann, 3, at(4));
    await fileClaim(store, ann, 4, [1, 2, 3], at(4));
    await fileClaim(store, bob, 4, [1, 2, 3], at(4));
    await plantSign(store, ann, 4, 9, DRY, at(4));
    await plantSign(store, bob, 4, 8, DRY, at(4));
    const signs = (await getState(store, ann, 4, at(4))).signs;
    expect(signs.find((s) => s.name === 'ann')).toMatchObject({
      honest: 0,
      total: 1,
    });
    expect(signs.find((s) => s.name === 'bob')).toMatchObject({
      honest: 1,
      total: 1,
    });
  });

  it('checks every phrase against the truth', () => {
    const map = generateMap(3);
    const fools = map.tricks.indexOf('fools');
    const forged = map.tricks.indexOf('forgedHigh');
    const honest = map.tricks.indexOf('none');
    expect(signIsTrue(phrase('The Mother Lode is here'), map, map.lode)).toBe(
      true
    );
    expect(signIsTrue(phrase('The Mother Lode is here'), map, fools)).toBe(
      false
    );
    expect(signIsTrue(phrase('Sheriff’s trap'), map, fools)).toBe(true);
    expect(signIsTrue(phrase('Sheriff’s trap'), map, honest)).toBe(false);
    expect(signIsTrue(DRY, map, fools)).toBe(true);
    expect(signIsTrue(RICH, map, fools)).toBe(false);
    expect(signIsTrue(phrase('The assay lies'), map, forged)).toBe(true);
    expect(signIsTrue(phrase('Trust the assay'), map, forged)).toBe(false);
    expect(signIsTrue(phrase('Trust the assay'), map, honest)).toBe(true);
    expect(signIsTrue(99, map, honest)).toBe(false);
  });
});
