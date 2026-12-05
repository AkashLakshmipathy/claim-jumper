import { useEffect, useMemo, useState } from 'react';
import {
  buildFromDesign,
  KINDS,
  landFor,
  MAX_LANDMARKS,
  MAX_LEGS,
  MAX_VARIANT,
  parseDesign,
  toPublicMap,
  type Design,
} from '../shared/map';
import { evaluate, isRail, isRiver } from '../shared/riddle';
import {
  PLOTS,
  plotLabel,
  type Dir,
  type LandmarkKind,
  type PublicMap,
  type StartPick,
  type Step,
  type Terrain,
} from '../shared/types';
import { postDesign } from './api';
import { KIND_NAMES, MapView, type Layer, type Plan } from './MapView';

type Tab = 'land' | 'riddle' | 'gold';
type TrickTool = 'fools' | 'vein' | 'forgedHigh' | 'forgedLow';
type Leg = Exclude<Step, { t: 'start' }>;

const DIR_NAMES: Record<Dir, string> = {
  N: 'north',
  E: 'east',
  S: 'south',
  W: 'west',
};
const DIR_LIST: readonly Dir[] = ['N', 'E', 'S', 'W'];

const TRICKS: Record<TrickTool, { name: string; mark: string; about: string }> =
  {
    fools: {
      name: 'Fool’s gold',
      mark: 'FOOL’S',
      about: 'Glitters like the richest ground. Holds nothing. You place two.',
    },
    vein: {
      name: 'Buried vein',
      mark: 'VEIN',
      about: 'Looks like bare rock. Holds 55 gold. The assay tells the truth.',
    },
    forgedHigh: {
      name: 'Forged high',
      mark: 'FORGED +',
      about: 'Poor ground with an assay that promises a fortune. Holds 5.',
    },
    forgedLow: {
      name: 'Forged low',
      mark: 'FORGED −',
      about: 'Rich ground with an assay that says it is worthless. Holds 50.',
    },
  };
const TRICK_LIST: readonly TrickTool[] = [
  'fools',
  'vein',
  'forgedHigh',
  'forgedLow',
];

const kindOf = (value: string): LandmarkKind =>
  KINDS.find((k) => k === value) ?? 'well';
const dirOf = (value: string): Dir => DIR_LIST.find((d) => d === value) ?? 'N';

type Props = {
  day: number;
  sheriff: string;
  initial: Design;
  alreadyPosted: boolean;
  onClose: () => void;
  onPosted: (day: number) => void;
  /**
   * A try-out for a player who has not won a day yet: the whole desk works,
   * and nothing is posted.
   */
  tryout?: boolean;
};

const DRAFT_KEY = 'claim-jumper:desk-draft:';

/** A map in progress, kept on this device until it is posted. */
const loadDraft = (key: string): Design | null => {
  try {
    const raw = localStorage.getItem(DRAFT_KEY + key);
    return raw === null ? null : parseDesign(JSON.parse(raw));
  } catch {
    return null;
  }
};

const saveDraft = (key: string, design: Design | null): void => {
  try {
    if (design === null) localStorage.removeItem(DRAFT_KEY + key);
    else localStorage.setItem(DRAFT_KEY + key, JSON.stringify(design));
  } catch {
    // Storage blocked: the draft lasts as long as the page.
  }
};

export const SheriffEditor = ({
  day,
  sheriff,
  initial,
  alreadyPosted,
  onClose,
  onPosted,
  tryout = false,
}: Props) => {
  // A draft survives a reload or Close; the try-out keeps its own.
  const draftKey = tryout ? 'tryout' : String(day);
  const [design, setDesign] = useState<Design>(
    () => loadDraft(draftKey) ?? initial
  );
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (touched) saveDraft(draftKey, design);
  }, [touched, draftKey, design]);
  const [tab, setTab] = useState<Tab>('land');
  const [kind, setKind] = useState<LandmarkKind>('well');
  const [tool, setTool] = useState<TrickTool>('fools');
  const [foolTurn, setFoolTurn] = useState(0);
  const [layer, setLayer] = useState<Layer>('ground');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const terrain: Terrain = useMemo(
    () => ({ ...landFor(day, design.variant), landmarks: design.landmarks }),
    [day, design.variant, design.landmarks]
  );
  const built = useMemo(
    () => buildFromDesign(day, design, sheriff),
    [day, design, sheriff]
  );
  const walk = useMemo(
    () => evaluate(design.steps, terrain),
    [design.steps, terrain]
  );

  const map: PublicMap = built.ok
    ? toPublicMap(built.map)
    : {
        day,
        sheriff,
        terrain,
        plots: Array.from({ length: PLOTS }, () => ({
          look: 0,
          assayLo: 0,
          assayHi: 20,
          pyrite: false,
          smudged: false,
        })),
        riddle: [],
        assayClue: false,
      };

  const plan: Plan = {
    path: walk.ok ? walk.path : [],
    lode: walk.ok ? walk.cell : null,
    marks:
      tab === 'gold'
        ? [
            ...design.fools.map((cell) => ({ cell, label: TRICKS.fools.mark })),
            { cell: design.vein, label: TRICKS.vein.mark },
            { cell: design.forgedHigh, label: TRICKS.forgedHigh.mark },
            { cell: design.forgedLow, label: TRICKS.forgedLow.mark },
          ]
        : [],
  };

  const update = (patch: Partial<Design>) => {
    setNote(null);
    setTouched(true);
    setDesign((d) => ({ ...d, ...patch }));
  };

  // ----- Land -----

  const redraw = () => {
    const variant = (design.variant + 1) % (MAX_VARIANT + 1);
    const next: Terrain = { ...landFor(day, variant), landmarks: [] };
    update({
      variant,
      landmarks: design.landmarks.filter(
        (l) => !isRiver(next, l.cell) && !isRail(next, l.cell)
      ),
    });
  };

  const tapLand = (cell: number) => {
    if (design.landmarks.some((l) => l.cell === cell)) {
      update({ landmarks: design.landmarks.filter((l) => l.cell !== cell) });
    } else if (isRiver(terrain, cell) || isRail(terrain, cell)) {
      setNote('Nothing can be built in the river or on the railway.');
    } else if (design.landmarks.length >= MAX_LANDMARKS) {
      setNote(`${MAX_LANDMARKS} landmarks is the limit. Tap one to remove it.`);
    } else {
      update({ landmarks: [...design.landmarks, { kind, cell }] });
    }
  };

  // ----- Riddle -----

  const start = design.steps[0];
  const startKind = start && start.t === 'start' ? start.kind : null;
  const startPick = start && start.t === 'start' ? start.pick : undefined;
  const legs = design.steps.slice(1).filter((s): s is Leg => s.t !== 'start');
  const placedKinds = KINDS.filter((k) =>
    design.landmarks.some((l) => l.kind === k)
  );
  const twins =
    startKind !== null &&
    design.landmarks.filter((l) => l.kind === startKind).length > 1;
  const anchors = placedKinds.filter((k) => k !== startKind);

  const setStart = (next: LandmarkKind, pick?: StartPick) => {
    const first: Step = pick
      ? { t: 'start', kind: next, pick }
      : { t: 'start', kind: next };
    update({ steps: [first, ...legs] });
  };
  const setLegs = (next: Leg[]) => {
    const first: Step =
      start && start.t === 'start'
        ? start
        : { t: 'start', kind: placedKinds[0] ?? 'well' };
    update({ steps: [first, ...next] });
  };
  const changeLeg = (index: number, leg: Leg) =>
    setLegs(legs.map((l, i) => (i === index ? leg : l)));

  // ----- Gold -----

  const tapGold = (cell: number) => {
    if (walk.ok && walk.cell === cell) {
      setNote('That plot is the Mother Lode. Tricks go elsewhere.');
      return;
    }
    const next = {
      fools: [...design.fools],
      vein: design.vein,
      forgedHigh: design.forgedHigh,
      forgedLow: design.forgedLow,
    };
    // The plot the chosen trick leaves is handed to whatever trick was on the tapped plot.
    const from = tool === 'fools' ? (next.fools[foolTurn] ?? -1) : next[tool];
    if (next.fools.includes(cell) && tool === 'fools') return;
    const foolAt = next.fools.indexOf(cell);
    if (foolAt >= 0) next.fools[foolAt] = from;
    else if (next.vein === cell) next.vein = from;
    else if (next.forgedHigh === cell) next.forgedHigh = from;
    else if (next.forgedLow === cell) next.forgedLow = from;

    if (tool === 'fools') {
      next.fools[foolTurn] = cell;
      setFoolTurn(foolTurn === 0 ? 1 : 0);
    } else {
      next[tool] = cell;
    }
    update(next);
  };

  const post = async () => {
    setBusy(true);
    try {
      const res = await postDesign(design);
      saveDraft(draftKey, null);
      onPosted(res.day);
    } catch (error) {
      setNote(
        error instanceof Error ? error.message : 'The map could not be posted.'
      );
    } finally {
      setBusy(false);
    }
  };

  const status =
    note ??
    (built.ok
      ? `Fair map. The Mother Lode lies under ${plotLabel(built.map.lode)}.${
          tryout ? ' Win a day and the whole town digs yours.' : ''
        }`
      : built.reason);

  return (
    <>
      <header className="bar">
        <div>
          <h1>Sheriff&rsquo;s desk</h1>
          <p className="sub">
            {tryout
              ? 'A try-out: nothing is posted'
              : `Hide the gold for Day ${day}${alreadyPosted ? ' · posted, still editable' : ''}`}
          </p>
        </div>
        <button className="link" onClick={onClose}>
          Close
        </button>
      </header>

      <div className="tabs" role="tablist" aria-label="Design steps">
        {(['land', 'riddle', 'gold'] as const).map((t, i) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
          >
            {i + 1}.{' '}
            {t === 'land' ? 'Land' : t === 'riddle' ? 'Riddle' : 'Gold'}
          </button>
        ))}
      </div>
      <p
        className={
          built.ok && !note ? 'note good desk-status' : 'note bad desk-status'
        }
        aria-live="polite"
      >
        {status}
      </p>

      <div className="map-wrap">
        <MapView
          map={map}
          layer={layer}
          picks={[]}
          plan={plan}
          bare={!built.ok || tab !== 'gold'}
          onTap={
            tab === 'land' ? tapLand : tab === 'gold' ? tapGold : undefined
          }
        />
      </div>

      <section className="panel">
        {tab === 'land' && (
          <>
            <p className="fine">
              Choose a landmark, then tap a plot to build it. Tap a landmark to
              remove it. Two of a kind make a harder riddle.
            </p>
            <div className="chips">
              {KINDS.map((k) => (
                <button
                  key={k}
                  aria-pressed={kind === k}
                  onClick={() => setKind(k)}
                >
                  {KIND_NAMES[k]}
                </button>
              ))}
            </div>
            <button className="link" onClick={redraw}>
              Redraw river and railway
            </button>
          </>
        )}

        {tab === 'riddle' && (
          <>
            {built.ok && (
              <p className="verse boxed preview">
                <span className="fine">Players will read:</span>
                {built.map.riddle.map((line, i) => (
                  <span key={i}>{line}</span>
                ))}
              </p>
            )}
            <div className="row">
              <label htmlFor="start">Begin at</label>
              <select
                id="start"
                value={startKind ?? ''}
                onChange={(e) => setStart(kindOf(e.target.value))}
              >
                {startKind === null && <option value="">choose</option>}
                {placedKinds.map((k) => (
                  <option key={k} value={k}>
                    {KIND_NAMES[k]}
                  </option>
                ))}
              </select>
            </div>
            {twins && startKind !== null && (
              <div className="row">
                <label htmlFor="rel">the one</label>
                <select
                  id="rel"
                  value={startPick?.rel ?? ''}
                  onChange={(e) => {
                    const rel = e.target.value;
                    if (rel === 'side')
                      setStart(startKind, {
                        rel: 'side',
                        side: 'N',
                        of: 'rail',
                      });
                    else
                      setStart(startKind, {
                        rel: rel === 'farthest' ? 'farthest' : 'nearest',
                        to:
                          startPick && startPick.rel !== 'side'
                            ? startPick.to
                            : (anchors[0] ?? 'well'),
                      });
                  }}
                >
                  {!startPick && <option value="">choose</option>}
                  <option value="nearest">nearest</option>
                  <option value="farthest">farthest from</option>
                  <option value="side">standing</option>
                </select>
                {startPick?.rel === 'side' ? (
                  <select
                    aria-label="Which side"
                    value={`${startPick.side}-${startPick.of}`}
                    onChange={(e) => {
                      const [side, of] = e.target.value.split('-');
                      setStart(startKind, {
                        rel: 'side',
                        side: dirOf(side ?? 'N'),
                        of: of === 'river' ? 'river' : 'rail',
                      });
                    }}
                  >
                    <option value="N-rail">north of the railway</option>
                    <option value="S-rail">south of the railway</option>
                    <option value="E-river">east of the river</option>
                    <option value="W-river">west of the river</option>
                  </select>
                ) : (
                  <select
                    aria-label="Landmark to measure from"
                    value={startPick?.to ?? ''}
                    onChange={(e) =>
                      setStart(startKind, {
                        rel:
                          startPick?.rel === 'farthest'
                            ? 'farthest'
                            : 'nearest',
                        to: kindOf(e.target.value),
                      })
                    }
                  >
                    {!startPick && <option value="">choose</option>}
                    {anchors.map((k) => (
                      <option key={k} value={k}>
                        {KIND_NAMES[k]}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
            {legs.map((leg, i) => (
              <div className="row" key={i}>
                <select
                  aria-label={`Leg ${i + 1} type`}
                  value={leg.t}
                  onChange={(e) =>
                    changeLeg(
                      i,
                      e.target.value === 'until'
                        ? { t: 'until', dir: leg.dir, feature: 'river' }
                        : e.target.value === 'beside'
                          ? { t: 'beside', dir: leg.dir }
                          : { t: 'walk', dir: leg.dir, count: 1 }
                    )
                  }
                >
                  <option value="walk">Walk a number of strides</option>
                  <option value="until">Walk until reaching</option>
                  {i === legs.length - 1 && (
                    <option value="beside">
                      Last step: the neighbour with the best clean paper
                    </option>
                  )}
                </select>
                <select
                  aria-label={`Leg ${i + 1} direction`}
                  value={leg.dir}
                  onChange={(e) =>
                    changeLeg(i, { ...leg, dir: dirOf(e.target.value) })
                  }
                >
                  {DIR_LIST.map((d) => (
                    <option key={d} value={d}>
                      {DIR_NAMES[d]}
                    </option>
                  ))}
                </select>
                {leg.t === 'walk' ? (
                  <select
                    aria-label={`Leg ${i + 1} paces`}
                    value={leg.count}
                    onChange={(e) =>
                      changeLeg(i, { ...leg, count: Number(e.target.value) })
                    }
                  >
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {n} stride{n === 1 ? '' : 's'}
                      </option>
                    ))}
                  </select>
                ) : leg.t === 'beside' ? (
                  <span className="fine">
                    (the direction is the answer; players are not told it)
                  </span>
                ) : (
                  <select
                    aria-label={`Leg ${i + 1} target`}
                    value={leg.feature}
                    onChange={(e) =>
                      changeLeg(i, {
                        ...leg,
                        feature:
                          e.target.value === 'rail'
                            ? 'rail'
                            : e.target.value === 'edge'
                              ? 'edge'
                              : e.target.value === 'river'
                                ? 'river'
                                : kindOf(e.target.value),
                      })
                    }
                  >
                    <option value="river">the river</option>
                    <option value="rail">the railway</option>
                    <option value="edge">the map&rsquo;s edge</option>
                    {placedKinds.map((k) => (
                      <option key={k} value={k}>
                        the {KIND_NAMES[k].toLowerCase()}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  className="link"
                  aria-label={`Remove leg ${i + 1}`}
                  onClick={() => setLegs(legs.filter((_, j) => j !== i))}
                >
                  &times;
                </button>
              </div>
            ))}
            <div className="row">
              {legs.length < MAX_LEGS && (
                <button
                  className="link"
                  onClick={() =>
                    setLegs([...legs, { t: 'walk', dir: 'N', count: 1 }])
                  }
                >
                  + Add a leg
                </button>
              )}
              {built.ok && (
                <button
                  className="link"
                  onClick={() =>
                    update({ wordSeed: (design.wordSeed + 1) % 10000 })
                  }
                >
                  Reword
                </button>
              )}
            </div>
          </>
        )}

        {tab === 'gold' && (
          <>
            <div className="chips">
              {TRICK_LIST.map((t) => (
                <button
                  key={t}
                  aria-pressed={tool === t}
                  onClick={() => setTool(t)}
                >
                  {TRICKS[t].name}
                </button>
              ))}
            </div>
            <p className="fine">
              {TRICKS[tool].about} Tap a plot to move it there.
            </p>
            <div className="row">
              <div
                className="seg small"
                role="group"
                aria-label="Preview what players see"
              >
                <button
                  aria-pressed={layer === 'ground'}
                  onClick={() => setLayer('ground')}
                >
                  Ground
                </button>
                <button
                  aria-pressed={layer === 'assay'}
                  onClick={() => setLayer('assay')}
                >
                  Assays
                </button>
              </div>
              <button
                className="link"
                onClick={() =>
                  update({ goldSeed: (design.goldSeed + 1) % 10000 })
                }
              >
                Reshuffle the honest gold
              </button>
            </div>
          </>
        )}
      </section>

      <footer className="controls">
        {tryout ? (
          <button className="cta wide" onClick={onClose}>
            Done trying
          </button>
        ) : (
          <button
            className="cta wide"
            disabled={!built.ok || busy}
            onClick={() => void post()}
          >
            {alreadyPosted ? 'Post changes' : `Post the map for Day ${day}`}
          </button>
        )}
      </footer>
    </>
  );
};
