import { describe, expect, it } from 'vitest';
import { generateMap, LODE_SIZES, toPublicMap } from './map';
import {
  besideFrom,
  carelessAnswer,
  GLOSSES,
  evaluate,
  isRail,
  isRiver,
  neighbours,
  themeOf,
  validate,
} from './riddle';
import {
  campsOf,
  haulFor,
  localsCounts,
  LOCALS,
  LODE_SHARE_CAP,
  rivalsOf,
  shareOf,
  sheriffWage,
  validPicks,
} from './scoring';
import { CLAIMS_PER_DAY, PLOTS, type Step, type Terrain } from './types';

const DAYS = Array.from({ length: 300 }, (_, i) => i - 5);

describe('generateMap', () => {
  it('builds a complete, valid map for every day', () => {
    for (const day of DAYS) {
      const map = generateMap(day);
      expect(map.plots).toHaveLength(PLOTS);
      expect(map.gold).toHaveLength(PLOTS);
      expect(map.terrain.riverX).toHaveLength(5);
      expect(map.riddle.length).toBeGreaterThanOrEqual(4);
      expect(LODE_SIZES).toContain(map.gold[map.lode]);
      expect(Math.max(...map.gold)).toBe(map.gold[map.lode]);
    }
  });

  it('gives no tell on the Mother Lode: its surface varies from day to day', () => {
    const looks = new Set<string>();
    for (const day of DAYS) {
      const map = generateMap(day);
      const p = map.plots[map.lode];
      if (p) looks.add(`${p.look}/${p.assayLo}`);
    }
    expect(looks.size).toBeGreaterThan(8);
  });

  it('writes riddles as plain sentences, turns included', () => {
    const verbThenTurn =
      /^(Walk|Go|March|Pace off|Keep|Press on|Ride|Push) (bear|swing|turn|hold|carry|double|face|keep your)/;
    for (const day of DAYS) {
      for (const line of generateMap(day).riddle)
        expect(line).not.toMatch(verbThenTurn);
    }
    const all = DAYS.flatMap((d) => generateMap(d).riddle).join('\n');
    expect(all).toMatch(/Bear (left|right) and|Double back and|Swing to your/);
  });

  it('is deterministic', () => {
    expect(generateMap(42)).toEqual(generateMap(42));
    expect(generateMap(42).gold).not.toEqual(generateMap(43).gold);
  });

  it('places exactly the agreed tricks', () => {
    for (const day of DAYS) {
      const { tricks } = generateMap(day);
      const count = (t: string) => tricks.filter((x) => x === t).length;
      expect(count('lode')).toBe(1);
      expect(count('fools')).toBe(2);
      expect(count('vein')).toBe(1);
      expect(count('forgedHigh')).toBe(1);
      expect(count('forgedLow')).toBe(1);
      expect(count('none')).toBe(19);
    }
  });

  it('gives every lie a tell and every honest plot none', () => {
    for (const day of DAYS) {
      const map = generateMap(day);
      map.tricks.forEach((trick, cell) => {
        const plot = map.plots[cell];
        expect(plot?.pyrite).toBe(trick === 'fools');
        expect(plot?.smudged).toBe(
          trick === 'forgedHigh' || trick === 'forgedLow'
        );
      });
    }
  });

  it('never leaks secrets in the public map', () => {
    const pub = toPublicMap(generateMap(7));
    expect(Object.keys(pub).sort()).toEqual([
      'assayClue',
      'camps',
      'day',
      'diggers',
      'plots',
      'riddle',
      'rivals',
      'sheriff',
      'terrain',
    ]);
    expect(JSON.stringify(pub)).not.toContain('gold');
  });

  it('never keeps a leg, a twin or a start that does not matter', () => {
    for (let day = 1; day <= 60; day++) {
      const map = generateMap(day);
      const end = evaluate(map.steps, map.terrain);
      expect(end.ok).toBe(true);
      if (!end.ok) continue;
      // Dropping any one leg must change where the riddle ends.
      for (let i = 1; i < map.steps.length; i++) {
        const without = evaluate(
          [...map.steps.slice(0, i), ...map.steps.slice(i + 1)],
          map.terrain
        );
        expect(without.ok && without.cell === end.cell).toBe(false);
      }
      // Three legs at most, so the verse stays short.
      expect(map.steps.length - 1).toBeLessThanOrEqual(3);
    }
  });

  it('pays the Sheriff the middle haul as a wage', () => {
    expect(sheriffWage([])).toBe(0);
    expect(sheriffWage([40])).toBe(40);
    expect(sheriffWage([10, 60, 30])).toBe(30);
    expect(sheriffWage([10, 20, 40, 90])).toBe(30);
  });

  it('shows only rivals who did not solve the riddle', () => {
    for (let day = 1; day <= 30; day++) {
      const pub = toPublicMap(generateMap(day));
      const names = (pub.rivals ?? []).map((r) => r.name);
      expect(names).not.toContain('Ol’ Whiskers');
      expect(names).toContain('Nugget Ned');
    }
  });
});

describe('riddle', () => {
  // A small fixed land: river down column C, railway along row 3.
  const land: Terrain = {
    riverX: [2, 2, 2, 2, 2],
    railY: 2,
    landmarks: [
      { kind: 'well', cell: 0 }, // A1: north of the rail, west of the river
      { kind: 'well', cell: 24 }, // E5: south of the rail, east of the river
      { kind: 'chapel', cell: 4 },
    ],
  };

  it('tells twin landmarks apart by their side of the railway or river', () => {
    // Walk to the railway from whichever side the start is on; the path begins at the start.
    const go = (pick: Step): number | null => {
      const r = evaluate(
        [pick, { t: 'until', dir: 'S', feature: 'rail' }],
        land
      );
      const back = evaluate(
        [pick, { t: 'until', dir: 'N', feature: 'rail' }],
        land
      );
      const ok = r.ok ? r : back.ok ? back : null;
      return ok ? (ok.path[0] ?? null) : null;
    };
    expect(
      go({
        t: 'start',
        kind: 'well',
        pick: { rel: 'side', side: 'N', of: 'rail' },
      })
    ).toBe(0);
    expect(
      go({
        t: 'start',
        kind: 'well',
        pick: { rel: 'side', side: 'E', of: 'river' },
      })
    ).toBe(24);
    // No well stands on the river itself, and one side cannot hold both.
    expect(
      go({
        t: 'start',
        kind: 'chapel',
        pick: { rel: 'side', side: 'E', of: 'river' },
      })
    ).toBeNull();
  });

  it('walks to the edge of the map, and refuses a walk that starts there', () => {
    const toEdge = evaluate(
      [
        { t: 'start', kind: 'chapel' },
        { t: 'until', dir: 'S', feature: 'edge' },
      ],
      land
    );
    expect(toEdge.ok && toEdge.cell).toBe(24);
    const offEdge = evaluate(
      [
        { t: 'start', kind: 'chapel' },
        { t: 'until', dir: 'N', feature: 'edge' },
      ],
      land
    );
    expect(offEdge.ok).toBe(false);
  });

  it('refuses a leg that walks "until the river" from the river itself', () => {
    // C1 sits on the river in this land; walking south "until the river" would stop at C2.
    const onRiver = evaluate(
      [
        { t: 'start', kind: 'chapel' },
        { t: 'until', dir: 'W', feature: 'river' },
        { t: 'until', dir: 'S', feature: 'river' },
      ],
      land
    );
    expect(onRiver).toEqual({ ok: false, reason: 'starts on feature' });
  });

  it('never generates a leg that starts on the feature it walks to', () => {
    for (const day of DAYS) {
      const { steps, terrain } = generateMap(day);
      steps.forEach((step, k) => {
        if (step.t !== 'until' || step.feature === 'edge') return;
        // Where the walker stands when this leg begins.
        const before = evaluate(steps.slice(0, k), terrain);
        expect(before.ok).toBe(true);
        if (!before.ok) return;
        const on =
          step.feature === 'river'
            ? isRiver(terrain, before.cell)
            : step.feature === 'rail'
              ? isRail(terrain, before.cell)
              : terrain.landmarks.some(
                  (l) => l.cell === before.cell && l.kind === step.feature
                );
        expect(on).toBe(false);
      });
    }
  });

  it('never ends a daily riddle on the papers', () => {
    for (const day of DAYS) {
      const map = generateMap(day);
      expect(besideFrom(map.steps, map.path)).toBeNull();
      expect(map.assayClue).toBe(false);
    }
  });

  it('settles a "beside" clue by the papers, with one answer', () => {
    // Only a Sheriff writes these now: a generated map and a papers ending.
    for (const day of DAYS.slice(0, 60)) {
      const map = generateMap(day);
      const from = besideFrom(map.steps, map.path);
      if (from === null) continue;
      expect(map.assayClue).toBe(true);
      const mid = (c: number) =>
        ((map.plots[c]?.assayLo ?? 0) + (map.plots[c]?.assayHi ?? 0)) / 2;
      const clean = neighbours(from).filter((c) => !map.plots[c]?.smudged);
      const best = Math.max(...clean.map(mid));
      expect(clean.filter((c) => mid(c) === best)).toEqual([map.lode]);
    }
  });

  it('refuses a "beside" leg anywhere but last', () => {
    const r = evaluate(
      [
        { t: 'start', kind: 'chapel' },
        { t: 'beside', dir: 'W' },
        { t: 'walk', dir: 'S', count: 1 },
      ],
      land
    );
    expect(r).toEqual({ ok: false, reason: 'beside not last' });
  });

  it('uses the new riddle forms across generated days', () => {
    const steps = DAYS.flatMap((d) => generateMap(d).steps);
    expect(steps.some((s) => s.t === 'start' && s.pick?.rel === 'side')).toBe(
      true
    );
    expect(steps.some((s) => s.t === 'until' && s.feature === 'edge')).toBe(
      true
    );
  });

  it('glosses frontier phrases but never the landmarks', () => {
    const meaning = new Map(GLOSSES);
    expect(meaning.get('toward the cold star')).toBe('north');
    expect(meaning.get('the silver road')).toBe('the river');
    expect(meaning.get('turn to your gun hand')).toBe('turn right');
    expect(meaning.has('where the quiet folk sleep')).toBe(false);
    // Phrases that already say what they mean are left alone.
    expect(meaning.has('three strides')).toBe(false);
  });

  it('never repeats a line of verse within one riddle', () => {
    for (const day of DAYS) {
      const lines = generateMap(day).riddle;
      expect(new Set(lines).size).toBe(lines.length);
    }
  });

  it('calls the river and the railway by one name each within a riddle', () => {
    const riverNames = [
      'the silver road',
      'the road that raises no dust',
      'the water that will not wait',
    ];
    for (const day of DAYS) {
      const text = generateMap(day).riddle.join(' ');
      expect(
        riverNames.filter((n) => text.includes(n)).length
      ).toBeLessThanOrEqual(1);
    }
  });

  it('always leads to the Mother Lode and nowhere else', () => {
    for (const day of DAYS) {
      const map = generateMap(day);
      const result = validate(map.steps, map.terrain);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.cell).toBe(map.lode);
        expect(result.path).toEqual(map.path);
      }
    }
  });

  it('never hides the lode on a landmark, the river, or the railway', () => {
    for (const day of DAYS) {
      const { lode, terrain } = generateMap(day);
      expect(terrain.landmarks.some((l) => l.cell === lode)).toBe(false);
      expect(terrain.riverX[Math.floor(lode / 5)]).not.toBe(lode % 5);
      expect(Math.floor(lode / 5)).not.toBe(terrain.railY);
    }
  });

  it('baits the careless answer when there is one', () => {
    let baited = 0;
    for (const day of DAYS) {
      const map = generateMap(day);
      const careless = carelessAnswer(map.steps, map.terrain);
      // A riddle that ends on the papers baits a plot beside the lode instead.
      if (map.assayClue) continue;
      if (careless !== null && careless !== map.lode) {
        expect(map.tricks[careless]).toBe('fools');
        baited++;
      }
    }
    expect(baited).toBeGreaterThan(30);
  });

  const terrain: Terrain = {
    riverX: [2, 2, 2, 2, 2],
    railY: 3,
    landmarks: [
      { kind: 'well', cell: 0 },
      { kind: 'well', cell: 4 },
      { kind: 'chapel', cell: 5 },
    ],
  };

  it('rejects an ambiguous start', () => {
    const steps: Step[] = [
      { t: 'start', kind: 'well' },
      { t: 'walk', dir: 'S', count: 1 },
    ];
    expect(evaluate(steps, terrain).ok).toBe(false);
  });

  it('resolves twins by a qualifier', () => {
    const steps: Step[] = [
      { t: 'start', kind: 'well', pick: { rel: 'nearest', to: 'chapel' } },
      { t: 'until', dir: 'E', feature: 'river' },
      { t: 'until', dir: 'S', feature: 'rail' },
    ];
    const result = evaluate(steps, terrain);
    expect(result).toEqual({ ok: true, cell: 17, path: [0, 1, 2, 7, 12, 17] });
  });

  it('rejects a walk off the map', () => {
    const steps: Step[] = [
      { t: 'start', kind: 'chapel' },
      { t: 'walk', dir: 'W', count: 1 },
    ];
    expect(evaluate(steps, terrain).ok).toBe(false);
  });
});

describe('scoring', () => {
  it('gives every local exactly three claims', () => {
    for (const day of DAYS) {
      const counts = localsCounts(generateMap(day));
      expect(counts.reduce((a, b) => a + b, 0)).toBe(LOCALS * CLAIMS_PER_DAY);
    }
  });

  it('splits gold evenly between diggers', () => {
    const gold = Array.from({ length: PLOTS }, () => 0);
    const counts = Array.from({ length: PLOTS }, () => 0);
    gold[0] = 60;
    counts[0] = 30;
    gold[1] = 20;
    counts[1] = 1;
    counts[2] = 5;
    expect(haulFor(gold, counts, [0, 1, 2], 24)).toBe(22);
  });

  it('fields five named townsfolk with valid picks, one always on the lode', () => {
    for (const day of DAYS) {
      const map = generateMap(day);
      const rivals = rivalsOf(map);
      expect(rivals.map((r) => r.name)).toHaveLength(5);
      for (const r of rivals) expect(validPicks(r.picks)).toBe(true);
      expect(rivals[0]?.picks).toContain(map.lode);
    }
  });

  it('caps each finder’s share of the Mother Lode', () => {
    expect(shareOf(200, 2, true)).toBe(LODE_SHARE_CAP);
    expect(shareOf(200, 2, false)).toBe(100);
    expect(shareOf(200, 8, true)).toBe(25);
    expect(shareOf(30, 0, false)).toBe(0);
    const gold = Array.from({ length: PLOTS }, () => 0);
    const counts = Array.from({ length: PLOTS }, () => 0);
    gold[3] = 250;
    counts[3] = 1;
    expect(haulFor(gold, counts, [3], 3)).toBe(LODE_SHARE_CAP);
  });

  it('validates picks', () => {
    expect(validPicks([0, 1, 2])).toBe(true);
    expect(validPicks([0, 0, 2])).toBe(false);
    expect(validPicks([0, 1])).toBe(false);
    expect(validPicks([0, 1, 25])).toBe(false);
    expect(validPicks([0, 1, 1.5])).toBe(false);
  });

  it('makes the riddle worth solving and the crowd worth avoiding', () => {
    let lodeBeatsCrowd = 0;
    for (const day of DAYS) {
      const map = generateMap(day);
      const counts = localsCounts(map);
      const withMe = (cell: number) =>
        (map.gold[cell] ?? 0) / ((counts[cell] ?? 0) + 1);
      let busiest = 0;
      counts.forEach((c, cell) => {
        if (c > (counts[busiest] ?? 0)) busiest = cell;
      });
      if (withMe(map.lode) > withMe(busiest) * 2) lodeBeatsCrowd++;
    }
    expect(lodeBeatsCrowd).toBeGreaterThan(DAYS.length * 0.9);
  });
});

describe('camps', () => {
  it('shows the town as 0 to 3 tents a plot, never pointing at the lode', () => {
    let quietLode = 0;
    for (let day = 1; day <= 120; day++) {
      const map = generateMap(day);
      const camps = campsOf(map);
      expect(camps).toHaveLength(PLOTS);
      for (const t of camps) expect([0, 1, 2, 3]).toContain(t);
      // Riddle solvers pitch no tent, so the lode looks like any quiet plot.
      const solvers = rivalsOf(map).filter(
        (r) => r.solves && r.picks.includes(map.lode)
      ).length;
      const others = (localsCounts(map)[map.lode] ?? 0) - solvers;
      expect(camps[map.lode]).toBe([2, 4, 7].filter((b) => others >= b).length);
      if (camps[map.lode] === 0) quietLode++;
      // The rough picture still tells a rush from a quiet plot.
      expect(Math.max(...camps)).toBeGreaterThanOrEqual(2);
    }
    expect(quietLode).toBeGreaterThan(100);
  });
});

describe('riddle variety', () => {
  it('walks a different way from one day to the next', () => {
    const shape = (day: number): string => {
      const { steps } = generateMap(day);
      const stops = steps
        .map((s) => themeOf(s))
        .filter((t) => t !== null)
        .sort();
      return [...new Set(stops), steps.at(-1)?.t === 'beside' ? 'B' : ''].join(
        '+'
      );
    };
    let repeats = 0;
    let landmarks = 0;
    let papers = 0;
    for (let day = 2; day <= 121; day++) {
      if (shape(day) === shape(day - 1)) repeats++;
      if (shape(day).includes('landmark')) landmarks++;
      if (shape(day).endsWith('B')) papers++;
    }
    expect(repeats).toBeLessThan(12);
    expect(landmarks).toBeGreaterThan(20);
    expect(papers).toBe(0);
  });

  it('walks to a landmark and stops on the first one in line', () => {
    const land: Terrain = {
      riverX: [4, 4, 4, 4, 4],
      railY: 4,
      landmarks: [
        { kind: 'well', cell: 0 },
        { kind: 'mine', cell: 2 },
        { kind: 'saloon', cell: 3 },
      ],
    };
    const r = evaluate(
      [
        { t: 'start', kind: 'well' },
        { t: 'until', dir: 'E', feature: 'mine' },
        { t: 'walk', dir: 'S', count: 1 },
      ],
      land
    );
    expect(r.ok && r.cell).toBe(7);
    // Already standing on one: the leg means nothing.
    const onIt = evaluate(
      [
        { t: 'start', kind: 'mine' },
        { t: 'until', dir: 'E', feature: 'mine' },
      ],
      land
    );
    expect(onIt.ok).toBe(false);
  });
});

describe('camps with players', () => {
  it('counts filed players on every plot but the lode', () => {
    const map = generateMap(11);
    const off = (map.lode + 1) % PLOTS;
    const many = Array.from({ length: 30 }, () => [map.lode, off]);
    const camps = campsOf(map, many);
    // Thirty players on one plot make it a rush; on the lode they leave no trace.
    expect(camps[off]).toBe(3);
    expect(camps[map.lode]).toBe(campsOf(map)[map.lode]);
  });
});
