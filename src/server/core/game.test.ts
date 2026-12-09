import { describe, expect, it } from 'vitest';
import { buildFromDesign, generateMap, randomDesign } from '../../shared/map';
import {
  haulFor,
  LODE_SHARE_CAP,
  localsCounts,
  rivalsOf,
} from '../../shared/scoring';
import {
  closeDay,
  dayOf,
  fileClaim,
  GameError,
  getDesk,
  getReveal,
  getState,
  LAUNCH_MS,
  msLeftIn,
  practiceDig,
  shareFiled,
  shareResult,
  submitDesign,
} from './game';
import { memoryStore } from './store';

const DAY = 86_400_000;
const at = (day: number, hour = 12): number =>
  LAUNCH_MS + (day - 1) * DAY + hour * 3_600_000;
const ann = { id: 't2_ann', name: 'ann' };
const bob = { id: 't2_bob', name: 'bob' };

describe('clock', () => {
  it('counts days from launch in UTC', () => {
    expect(dayOf(LAUNCH_MS)).toBe(1);
    expect(dayOf(LAUNCH_MS - 1)).toBe(0);
    expect(dayOf(at(5))).toBe(5);
    expect(msLeftIn(at(3, 23))).toBe(3_600_000);
  });
});

describe('claims', () => {
  it('files a claim once and only once, keeping the order the stakes went in', async () => {
    const store = memoryStore();
    const res = await fileClaim(store, ann, 3, [4, 2, 9], at(3));
    expect(res.picks).toEqual([4, 2, 9]);
    expect(res.streak).toBe(1);
    await expect(fileClaim(store, ann, 3, [1, 2, 3], at(3))).rejects.toThrow(
      GameError
    );
    const state = await getState(store, ann, 3, at(3));
    expect(state.myPicks).toEqual([4, 2, 9]);
    expect(state.players).toBe(1);
    expect(state.me.isNew).toBe(false);
  });

  it('shows the crowd on your plots only after you file', async () => {
    const store = memoryStore();
    expect((await getState(store, ann, 3, at(3))).crowd).toBeNull();
    await fileClaim(store, bob, 3, [2, 5, 7], at(3));
    await fileClaim(store, ann, 3, [2, 4, 9], at(3));
    const locals = localsCounts(generateMap(3));
    const state = await getState(store, ann, 3, at(3));
    expect(state.crowd).toEqual([
      (locals[2] ?? 0) + 2,
      (locals[4] ?? 0) + 1,
      (locals[9] ?? 0) + 1,
    ]);
  });

  it('adds hauls to lifetime gold and builds flair once a day closes', async () => {
    const store = memoryStore();
    await fileClaim(store, ann, 3, [2, 4, 9], at(3));
    await fileClaim(store, bob, 3, [2, 5, 7], at(3));
    const reveal = await getReveal(store, ann, 3, at(4));
    const closed = await closeDay(store, 3);
    expect(closed.first).toBe(true);
    expect((await closeDay(store, 3)).first).toBe(false);
    const state = await getState(store, ann, 4, at(4));
    expect(state.me.lifetime).toBe(Math.round(reveal.myHaul ?? 0));
    const winner = closed.flairs[0];
    expect(winner?.text.startsWith('★ Sheriff')).toBe(true);
    expect(closed.flairs.every((f) => !f.text.includes(','))).toBe(true);
    expect(closed.summary).toContain('Day 3 is closed');
  });

  it('shares a result once, and frees the slot if posting fails', async () => {
    const store = memoryStore();
    await fileClaim(store, ann, 3, [2, 4, 9], at(3));
    const posted: string[] = [];
    await expect(
      shareResult(store, ann, 3, at(4), async () => {
        throw new Error('reddit down');
      })
    ).rejects.toThrow('reddit down');
    await shareResult(store, ann, 3, at(4), async (t) => {
      posted.push(t);
    });
    expect(posted[0]).toContain('Claim Jumper · Day 3');
    expect((await getReveal(store, ann, 3, at(4))).shared).toBe(true);
    await expect(
      shareResult(store, ann, 3, at(4), async () => undefined)
    ).rejects.toThrow(GameError);
    await expect(
      shareResult(store, bob, 3, at(4), async () => undefined)
    ).rejects.toThrow(GameError);
  });

  it('shares a practice dig once, as practice, in today’s thread', async () => {
    const store = memoryStore();
    await fileClaim(store, bob, 3, [2, 5, 7], at(3));
    const dug = await practiceDig(store, ann, [0, 1, 2], at(4));
    expect(dug.shared).toBe(false);
    const posted: { text: string; day: number }[] = [];
    await shareResult(store, ann, 3, at(4), async (text, day) => {
      posted.push({ text, day });
    });
    // Practised on day 3's map, posted under day 4's post.
    expect(posted[0]?.day).toBe(4);
    expect(posted[0]?.text).toContain('practice dig');
    expect(posted[0]?.text).toContain('Day 3’s map');
    expect(posted[0]?.text).toContain(`${dug.myHaul} gold`);
    // No plot is named, and no results grid is drawn.
    expect(posted[0]?.text).not.toMatch(/\b[A-E][1-5]\b|⬜/);
    expect((await getReveal(store, ann, 3, at(4))).shared).toBe(true);
    await expect(
      shareResult(store, ann, 3, at(4), async () => undefined)
    ).rejects.toThrow(GameError);
    // A real result still goes to its own day's thread.
    await shareResult(store, bob, 3, at(4), async (text, day) => {
      posted.push({ text, day });
    });
    expect(posted[1]?.day).toBe(3);
  });

  it('refuses bad picks, logged-out users, and closed days', async () => {
    const store = memoryStore();
    await expect(fileClaim(store, ann, 3, [1, 1, 2], at(3))).rejects.toThrow(
      GameError
    );
    await expect(fileClaim(store, null, 3, [1, 2, 3], at(3))).rejects.toThrow(
      GameError
    );
    await expect(fileClaim(store, ann, 2, [1, 2, 3], at(3))).rejects.toThrow(
      GameError
    );
  });

  it('builds and breaks streaks', async () => {
    const store = memoryStore();
    await fileClaim(store, ann, 1, [1, 2, 3], at(1));
    expect((await fileClaim(store, ann, 2, [1, 2, 3], at(2))).streak).toBe(2);
    expect((await getState(store, ann, 3, at(3))).me.streak).toBe(2);
    expect((await getState(store, ann, 4, at(4))).me.streak).toBe(0);
    expect((await fileClaim(store, ann, 4, [1, 2, 3], at(4))).streak).toBe(1);
  });
});

describe('state', () => {
  it('never sends secrets while a day is open', async () => {
    const state = await getState(memoryStore(), ann, 3, at(3));
    expect(state.open).toBe(true);
    const text = JSON.stringify(state);
    for (const secret of ['gold', 'tricks', 'lode', 'steps', 'path']) {
      expect(text).not.toContain(`"${secret}"`);
    }
  });

  it('offers a practice map to new players only', async () => {
    const store = memoryStore();
    const fresh = await getState(store, ann, 3, at(3));
    expect(fresh.me.isNew).toBe(true);
    expect(fresh.practiceMap?.day).toBe(2);
    await practiceDig(store, ann, [0, 1, 2], at(3));
    const after = await getState(store, ann, 3, at(3));
    expect(after.me.isNew).toBe(false);
    expect(after.practiceMap).toBeNull();
  });

  it('marks an old post as closed', async () => {
    const state = await getState(memoryStore(), ann, 2, at(3));
    expect(state.open).toBe(false);
    expect(state.postDay).toBe(2);
  });
});

describe('reveal', () => {
  it('refuses to reveal an open day', async () => {
    await expect(getReveal(memoryStore(), ann, 3, at(3))).rejects.toThrow(
      GameError
    );
    await expect(getReveal(memoryStore(), ann, 4, at(3))).rejects.toThrow(
      GameError
    );
  });

  it('splits gold between locals and real players and ranks them', async () => {
    const store = memoryStore();
    const map = generateMap(3);
    const locals = localsCounts(map);
    const dud = map.gold.findIndex((g, cell) => g === 0 && cell !== map.lode);
    const others = [0, 1, 2, 3, 4, 5]
      .filter((c) => c !== map.lode && c !== dud)
      .slice(0, 2);
    await fileClaim(store, ann, 3, [map.lode, ...others], at(3));
    await fileClaim(store, bob, 3, [dud, ...others], at(3));

    const reveal = await getReveal(store, ann, 3, at(4));
    expect(reveal.players).toBe(2);
    expect(reveal.counts[map.lode]).toBe((locals[map.lode] ?? 0) + 1);
    expect(reveal.counts[others[0] ?? 0]).toBe(
      (locals[others[0] ?? 0] ?? 0) + 2
    );
    // Players and the five named townsfolk are ranked together.
    expect(reveal.field).toBe(7);
    const board = [
      ...reveal.top.filter((r) => r.town),
      ...rivalsOf(map)
        .filter((r) => !reveal.top.some((t) => t.name === r.name))
        .map((r) => ({
          name: r.name,
          haul: haulFor(map.gold, reveal.counts, r.picks, map.lode),
        })),
    ];
    const above = board.filter((r) => r.haul > (reveal.myHaul ?? 0)).length;
    expect(reveal.myRank).toBe(1 + above);
    expect(reveal.top.some((r) => r.town)).toBe(true);

    // Each plot pays a whole share; the haul is their sum.
    const shared = others.reduce(
      (sum, c) => sum + Math.round((map.gold[c] ?? 0) / ((locals[c] ?? 0) + 2)),
      0
    );
    // The lode pays a capped share to each finder.
    const expected =
      Math.min(
        LODE_SHARE_CAP,
        Math.round((map.gold[map.lode] ?? 0) / ((locals[map.lode] ?? 0) + 1))
      ) + shared;
    expect(reveal.myHaul).toBe(expected);
    expect(reveal.map.lode).toBe(map.lode);

    // The cached result is stable.
    expect(await getReveal(store, ann, 3, at(5))).toEqual(reveal);
  });

  it('scores a practice dig without counting it as a player, and shows it again later', async () => {
    const store = memoryStore();
    const reveal = await practiceDig(store, ann, [0, 1, 2], at(3));
    expect(reveal.practice).toBe(true);
    expect(reveal.day).toBe(2);
    expect(reveal.players).toBe(0);
    expect(reveal.myPicks).toEqual([0, 1, 2]);
    const later = await getReveal(store, ann, 2, at(3));
    expect(later.players).toBe(0);
    expect(later.practice).toBe(true);
    expect(later.myPicks).toEqual([0, 1, 2]);
    expect(later.myHaul).toBe(reveal.myHaul);
    expect((await getReveal(store, bob, 2, at(3))).myPicks).toBeNull();
  });

  it('shows the gold under your own plots as soon as you file', async () => {
    const store = memoryStore();
    expect((await getState(store, ann, 3, at(3))).myGold).toBeNull();
    await fileClaim(store, ann, 3, [2, 4, 9], at(3));
    const map = generateMap(3);
    const state = await getState(store, ann, 3, at(3));
    expect(state.myGold).toEqual([map.gold[2], map.gold[4], map.gold[9]]);
    expect(state.me.days).toBe(1);
  });
});

describe('sheriff', () => {
  // Ann wins day 3 alone, so on day 4 she designs the map for day 5.
  const crown = async () => {
    const store = memoryStore();
    const lode = generateMap(3).lode;
    const others = [0, 1, 2, 3].filter((c) => c !== lode).slice(0, 2);
    await fileClaim(store, ann, 3, [lode, ...others], at(3));
    await fileClaim(
      store,
      bob,
      3,
      [...[5, 6, 7, 8, 9].filter((c) => c !== lode).slice(0, 3)],
      at(3)
    );
    return store;
  };

  it('gives the badge to yesterday’s winner only', async () => {
    const store = await crown();
    expect((await getState(store, ann, 4, at(4))).duty).toEqual({
      day: 5,
      submitted: false,
    });
    expect((await getState(store, bob, 4, at(4))).duty).toBeNull();
    await expect(getDesk(store, bob, at(4))).rejects.toThrow(GameError);
    await expect(
      submitDesign(store, bob, randomDesign(5), at(4))
    ).rejects.toThrow(GameError);
    expect((await getReveal(store, bob, 3, at(4))).nextSheriff).toEqual({
      name: 'ann',
      day: 5,
    });
  });

  it('posts a valid design as the day’s map', async () => {
    const store = await crown();
    const desk = await getDesk(store, ann, at(4));
    expect(desk.day).toBe(5);
    expect(desk.submitted).toBe(false);
    // A Sheriff may reshuffle the honest gold; use a shuffle that builds.
    let seed = 77;
    while (!buildFromDesign(5, { ...desk.design, goldSeed: seed }, 'ann').ok)
      seed++;
    const design = { ...desk.design, goldSeed: seed };
    expect(await submitDesign(store, ann, design, at(4))).toEqual({
      type: 'posted',
      day: 5,
    });

    expect((await getState(store, ann, 4, at(4))).duty).toEqual({
      day: 5,
      submitted: true,
    });
    expect((await getDesk(store, ann, at(4))).design).toEqual(design);
    const state = await getState(store, bob, 5, at(5));
    expect(state.map.sheriff).toBe('ann');
    expect(state.iAmSheriff).toBe(false);
    expect((await getState(store, ann, 5, at(5))).iAmSheriff).toBe(true);
  });

  it('stops the Sheriff digging their own map and pays them for fools', async () => {
    const store = await crown();
    const design = (await getDesk(store, ann, at(4))).design;
    await submitDesign(store, ann, design, at(4));
    await expect(fileClaim(store, ann, 5, [1, 2, 3], at(5))).rejects.toThrow(
      GameError
    );

    const built = buildFromDesign(5, design, 'ann');
    const lode = built.ok ? built.map.lode : -1;
    const spare = Array.from({ length: 25 }, (_, i) => i).find(
      (c) => !design.fools.includes(c) && c !== design.forgedHigh && c !== lode
    );
    await fileClaim(store, bob, 5, [...design.fools, spare ?? 0], at(5));
    const reveal = await getReveal(store, bob, 5, at(6));
    expect(reveal.map.sheriff).toBe('ann');
    // Two fooled claims at 5 each, plus 40 because nobody real found the lode,
    // plus the wage: the middle haul of the day's players, here Bob's own.
    expect(reveal.sheriffTake).toBe(50 + (reveal.myHaul ?? 0));
    expect((await getReveal(store, bob, 3, at(6))).sheriffTake).toBeNull();
  });

  it('adds the bounty to lifetime gold and keeps the Sheriff’s streak', async () => {
    const store = await crown();
    const design = (await getDesk(store, ann, at(4))).design;
    await submitDesign(store, ann, design, at(4));
    await fileClaim(store, ann, 4, [10, 11, 12], at(4));
    await fileClaim(
      store,
      bob,
      5,
      // Every pick a trap, and none the lode: the bounty and the unsolved bonus.
      [...design.fools, design.forgedHigh],
      at(5)
    );
    const before = (await getState(store, ann, 5, at(5))).me;
    const after = (await getState(store, ann, 6, at(6))).me;
    // Day 4's haul lands at the start of day 5; day 5's bounty lands at the start of day 6.
    expect(after.lifetime).toBeGreaterThanOrEqual(before.lifetime + 50);
    expect(after.streak).toBe(3);
  });

  it('rejects broken or tampered designs', async () => {
    const store = await crown();
    const good = (await getDesk(store, ann, at(4))).design;
    const bad: unknown[] = [
      null,
      'nope',
      { ...good, fools: [good.fools[0]] },
      { ...good, vein: good.forgedHigh },
      { ...good, landmarks: [] },
      { ...good, steps: [good.steps[0]] },
      { ...good, steps: [{ t: 'walk', dir: 'N', count: 1 }] },
      { ...good, variant: -1 },
      {
        ...good,
        gold: Array.from({ length: 25 }, () => 999) && good.goldSeed,
        goldSeed: 1.5,
      },
      { ...good, landmarks: [...good.landmarks, { kind: 'castle', cell: 0 }] },
    ];
    for (const design of bad) {
      await expect(submitDesign(store, ann, design, at(4))).rejects.toThrow(
        GameError
      );
    }
    expect((await getState(store, ann, 4, at(4))).duty?.submitted).toBe(false);
  });

  it('keeps the gold outside the lode fixed whatever the Sheriff does', async () => {
    const total = (day: number, seed: number) => {
      const built = buildFromDesign(
        day,
        { ...randomDesign(day), goldSeed: seed },
        'x'
      );
      return built.ok
        ? built.map.gold.reduce((a, b) => a + b, 0) -
            (built.map.gold[built.map.lode] ?? 0)
        : -1;
    };
    // Shuffles a "beside" clue rejects (-1) are skipped; every map that builds
    // carries the same gold outside the lode.
    const totals = Array.from({ length: 40 }, (_, seed) =>
      total(seed + 1, seed)
    ).filter((t) => t >= 0);
    expect(totals.length).toBeGreaterThan(20);
    expect(new Set(totals).size).toBe(1);
  });
});

describe('sharing and the Sheriff’s result', () => {
  it('names the players who jumped a claim after it was filed', async () => {
    const store = memoryStore();
    // A rich plot that is not the lode, so the jump costs Bob gold.
    const map = generateMap(3);
    // The plot where one more digger costs the most: rich, and few townsfolk.
    const locals = localsCounts(map);
    const cost = (c: number) =>
      c === map.lode
        ? -1
        : Math.round((map.gold[c] ?? 0) / ((locals[c] ?? 0) + 1)) -
          Math.round((map.gold[c] ?? 0) / ((locals[c] ?? 0) + 2));
    const rich =
      map.gold.map((_, c) => c).sort((a, b) => cost(b) - cost(a))[0] ?? 0;
    const others = [0, 1, 2, 3, 4, 5, 6, 7].filter(
      (c) => c !== rich && c !== map.lode
    );
    // Bob files first, Ann after him: only Ann jumped a claim.
    await fileClaim(
      store,
      bob,
      3,
      [rich, others[0] ?? 0, others[1] ?? 1],
      at(3, 8)
    );
    await fileClaim(
      store,
      ann,
      3,
      [rich, others[2] ?? 2, others[3] ?? 3],
      at(3, 20)
    );
    const early = await getReveal(store, bob, 3, at(4));
    expect(early.jumps).toEqual([{ cell: rich, names: ['ann'] }]);
    expect(early.filedRank).not.toBeNull();
    expect((await getReveal(store, ann, 3, at(4))).jumps).toEqual([]);
    // The share comment tells the same story, by name.
    let posted = '';
    await shareResult(store, bob, 3, at(4), async (text) => {
      posted = text;
    });
    expect(posted).toContain('ann jumped');
    // Names the jumper without a u/ mention, so no ping.
    expect(posted).not.toContain('u/ann');
  });

  it('shares filed claims once, without naming a plot', async () => {
    const store = memoryStore();
    const posted: { text: string; day: number }[] = [];
    const post = async (text: string, day: number) => {
      posted.push({ text, day });
    };
    await expect(shareFiled(store, ann, at(3), post)).rejects.toThrow(
      GameError
    );
    await fileClaim(store, ann, 3, [2, 4, 9], at(3));
    await shareFiled(store, ann, at(3), post);
    expect(posted[0]?.day).toBe(3);
    expect(posted[0]?.text).toContain('Day 3');
    expect(posted[0]?.text).not.toMatch(/\b[A-E][1-5]\b/);
    expect((await getState(store, ann, 3, at(3))).sharedToday).toBe(true);
    await expect(shareFiled(store, ann, at(3), post)).rejects.toThrow(
      GameError
    );
  });

  it('gives the Sheriff their own result card for their map', async () => {
    const store = memoryStore();
    const lode = generateMap(3).lode;
    await fileClaim(
      store,
      ann,
      3,
      [lode, ...[0, 1, 2].filter((c) => c !== lode).slice(0, 2)],
      at(3)
    );
    const design = (await getDesk(store, ann, at(4))).design;
    await submitDesign(store, ann, design, at(4));
    await fileClaim(
      store,
      bob,
      5,
      [...design.fools, 24 === design.forgedHigh ? 23 : 24],
      at(5)
    );
    const mine = await getReveal(store, ann, 5, at(6));
    expect(mine.mySheriff?.caught).toBe(2);
    expect((mine.mySheriff?.bounty ?? 0) + (mine.mySheriff?.wage ?? 0)).toBe(
      mine.sheriffTake
    );
    expect((await getReveal(store, bob, 5, at(6))).mySheriff).toBeNull();
  });

  it('reports how many found yesterday’s lode, for the feed card', async () => {
    const store = memoryStore();
    const state = await getState(store, ann, 4, at(4));
    const map = generateMap(3);
    expect(state.yesterdayFinders).toBe(localsCounts(map)[map.lode]);
  });
});

describe('the race so far', () => {
  it('ranks filed players by their haul if the dig closed now', async () => {
    const store = memoryStore();
    const map = generateMap(3);
    expect((await getState(store, ann, 3, at(3))).standing).toBeNull();
    // Ann takes the lode; Bob takes three plots nobody rich would pick.
    const poor = map.gold
      .map((g, c) => ({ g, c }))
      .filter(({ c }) => c !== map.lode)
      .sort((a, b) => a.g - b.g)
      .slice(0, 3)
      .map(({ c }) => c);
    const rest = [0, 1, 2, 3, 4, 5].filter(
      (c) => c !== map.lode && !poor.includes(c)
    );
    await fileClaim(store, ann, 3, [map.lode, ...rest.slice(0, 2)], at(3));
    await fileClaim(store, bob, 3, poor, at(3));
    const state = await getState(store, bob, 3, at(3));
    const leader = await getState(store, ann, 3, at(3));
    // Two players and five named townsfolk in the race.
    expect(state.standing?.of).toBe(7);
    expect(leader.standing?.rank).toBeLessThan(state.standing?.rank ?? 0);
  });
});

describe('ties', () => {
  it('gives equal hauls to whoever filed first', async () => {
    const store = memoryStore();
    // Same plots, so the same haul: Bob filed earlier and ranks higher.
    await fileClaim(store, bob, 3, [9, 4, 2], at(3, 8));
    await fileClaim(store, ann, 3, [2, 4, 9], at(3, 20));
    const a = await getState(store, ann, 3, at(3, 21));
    const b = await getState(store, bob, 3, at(3, 21));
    expect(b.standing?.rank).toBe((a.standing?.rank ?? 0) - 1);
    expect(b.standing?.filed).toBe(1);
    expect(a.standing?.filed).toBe(2);
    const ra = await getReveal(store, ann, 3, at(4));
    const rb = await getReveal(store, bob, 3, at(4));
    expect(rb.myRank).toBe((ra.myRank ?? 0) - 1);
    expect(ra.tied).toBe(false);
  });
});
