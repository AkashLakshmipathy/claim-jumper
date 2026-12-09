import '@fontsource/rye/latin-400.css';
import '@fontsource/im-fell-english/latin-400-italic.css';
import './index.css';

// Enable entry animations only once two frames confirm the page is painting.
requestAnimationFrame(() =>
  requestAnimationFrame(() => document.documentElement.classList.add('motion'))
);

import {
  StrictMode,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import { showToast } from '@devvit/web/client';
import type {
  DeskResponse,
  LeaderRow,
  Reveal,
  SignView,
  StateResponse,
} from '../shared/api';
import { PHRASES } from '../shared/signs';
import { LODE_MIN, randomDesign } from '../shared/map';
import {
  CAMP_WORDS,
  FOOLED_BOUNTY,
  LOCALS,
  LODE_SHARE_CAP,
  UNSOLVED_BOUNTY,
  shareOf,
} from '../shared/scoring';
import {
  CLAIMS_PER_DAY,
  plotLabel,
  type PublicMap,
  type PublicPlot,
} from '../shared/types';
import { titleFor, toNextTitle } from '../shared/titles';
import { filedShareText, jumpLine, jumpOf, shareText } from '../shared/share';
import { GLOSSES, verseShape } from '../shared/riddle';
import {
  fetchDesk,
  fetchReveal,
  fetchState,
  goLive,
  postClaim,
  postPractice,
  postShare,
  postSign,
} from './api';
import { MapView, type Layer, type Plan } from './MapView';
import {
  DIG_MS,
  DIG_START,
  STAMP_AFTER,
  stillMotion,
  useCountUp,
} from './count';
import { playDig, wakeSound, type DigSound } from './sound';
import { BadgeSheet, MapKey, Sheet, Tutorial } from './Guide';
import { mapBy } from './credit';
import { SheriffEditor } from './SheriffEditor';

const SEEN_KEY = 'claim-jumper:coached';

/** localStorage can be blocked in Reddit's iframe; the first-dig tips then show again. */
const tutorialSeen = (): boolean => {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
};

const markTutorialSeen = (): void => {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    // Nothing to do: see tutorialSeen.
  }
};

/** Minimal Markdown preview for share comments: **bold**, ^(small) and line breaks. */
const Markdownish = ({ text }: { text: string }) => (
  <>
    {text.split('\n').map((line, i) => {
      const small = /^\^\((.*)\)$/.exec(line.trim());
      if (small) return <small key={i}>{small[1]}</small>;
      if (line.trim() === '') return <br key={i} />;
      return (
        <span key={i}>
          {line
            .trimEnd()
            .split('**')
            .map((part, j) =>
              j % 2 === 1 ? <strong key={j}>{part}</strong> : part
            )}
        </span>
      );
    })}
  </>
);

const NEWS_KEY = 'claim-jumper:news-seen';

/** Which "NEW" hints this device has already shown through a whole dig. */
const newsSeen = (key: string): boolean => {
  try {
    return (localStorage.getItem(NEWS_KEY) ?? '').split(',').includes(key);
  } catch {
    return false;
  }
};

const markNewsSeen = (key: string): void => {
  try {
    const seen = (localStorage.getItem(NEWS_KEY) ?? '')
      .split(',')
      .filter(Boolean);
    if (!seen.includes(key))
      localStorage.setItem(NEWS_KEY, [...seen, key].join(','));
  } catch {
    // Storage blocked: the hint shows again, which is harmless.
  }
};

const RANK_KEY = 'claim-jumper:filed-rank:';

/** The place a player held when they filed, kept to compare with the final split. */
const rememberFiledRank = (day: number, rank: number): void => {
  try {
    if (localStorage.getItem(RANK_KEY + day) === null)
      localStorage.setItem(RANK_KEY + day, String(rank));
  } catch {
    // Storage blocked: skip the comparison.
  }
};

const filedRank = (day: number): number | null => {
  try {
    const raw = localStorage.getItem(RANK_KEY + day);
    return raw === null ? null : Number(raw);
  } catch {
    return null;
  }
};

const REVEAL_KEY = 'claim-jumper:seen-reveal';

const revealSeen = (day: number): boolean => {
  try {
    return localStorage.getItem(REVEAL_KEY) === String(day);
  } catch {
    return false;
  }
};

const markRevealSeen = (day: number): void => {
  try {
    localStorage.setItem(REVEAL_KEY, String(day));
  } catch {
    // Storage blocked: the reveal shows again, which is harmless.
  }
};

type Help = { onGuide: () => void; onKey: () => void };

const LOOK_WORDS = ['bare rock', 'a few flecks', 'good colour', 'glittering'];

/** A leaderboard name: a player as u/name, a townsfolk rival by name. */
const who = (row: LeaderRow): string => (row.town ? row.name : `u/${row.name}`);

/** 1st, 2nd, 3rd, 4th… */
const ordinal = (n: number): string => {
  const tens = n % 100;
  const suffix =
    tens >= 11 && tens <= 13
      ? 'th'
      : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${n % 10 > 3 ? 'th' : suffix}`;
};

const countdown = (ms: number): string => {
  const mins = Math.max(0, Math.floor(ms / 60_000));
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
};

const phraseText = (phrase: number): string => PHRASES[phrase]?.text ?? '';

const record = (sign: SignView): string =>
  sign.total === 0
    ? 'new in town'
    : `${sign.honest} of ${sign.total} signs true`;

/** The signs standing on one plot, each with its author's record. */
const SignLines = ({
  signs,
  cell,
}: {
  signs: readonly SignView[];
  cell: number;
}) => {
  const here = signs.filter((s) => s.cell === cell);
  if (here.length === 0) return null;
  return (
    <>
      {here.slice(0, 2).map((s) => (
        <span className="sign-line" key={s.name}>
          &ldquo;{phraseText(s.phrase)}&rdquo; &mdash; u/{s.name} ({record(s)})
        </span>
      ))}
      {here.length > 2 && (
        <span className="sign-line">and {here.length - 2} more signs</span>
      )}
    </>
  );
};

const Header = ({
  day,
  sheriff,
  streak,
  tag,
  pitch = false,
  help,
}: {
  day: number;
  sheriff: string;
  streak: number;
  tag?: string;
  /** The game in one line, for a first visit. */
  pitch?: boolean;
  help: Help;
}) => (
  <header className="bar">
    <div className="bar-main">
      <h1>Claim Jumper</h1>
      <p className="sub">
        {streak > 0 && (
          <span className="streak" aria-label={`${streak} day streak`}>
            <strong>{streak}</strong>-day streak &middot;{' '}
          </span>
        )}
        {tag ?? `Day ${day}`} &middot; {mapBy(sheriff)}
      </p>
      {pitch && (
        <p className="pitch-line">
          Walk the riddle to the gold. Stake 3 plots. Gold is split with
          everyone who digs there.
        </p>
      )}
    </div>
    <div className="bar-side">
      <div className="help">
        <button onClick={help.onKey}>Key</button>
        <button onClick={help.onGuide} aria-label="How to play">
          ?
        </button>
      </div>
    </div>
  </header>
);

/** A riddle line with plain-English notes after riddle phrases, so first-timers can skip the Key. */
const glossed = (line: string): ReactNode => {
  const parts: ReactNode[] = [];
  let rest = line;
  let key = 0;
  while (rest.length > 0) {
    let at = -1;
    let hit: readonly [string, string] | undefined;
    // Match case-insensitively; a line may start with a phrase.
    const lower = rest.toLowerCase();
    for (const g of GLOSSES) {
      const i = lower.indexOf(g[0].toLowerCase());
      if (i >= 0 && (at < 0 || i < at)) {
        at = i;
        hit = g;
      }
    }
    if (!hit || at < 0) {
      parts.push(rest);
      break;
    }
    parts.push(rest.slice(0, at + hit[0].length));
    rest = rest.slice(at + hit[0].length);
    // Keep trailing punctuation with the note so a line never wraps to a lone full stop.
    const stop = /^[.,;:!?]+/.exec(rest)?.[0] ?? '';
    rest = rest.slice(stop.length);
    parts.push(
      <span key={key++} className="nowrap">
        <small className="gloss">{hit[1]}</small>
        {stop}
      </span>
    );
  }
  return parts;
};

/** The riddle; tap a line to strike it off. An opener like "Found in a hat:" is a caption. */
const Riddle = ({
  lines,
  folded,
  notes,
  tracing,
  onTrace,
  focus,
}: {
  lines: string[];
  folded?: boolean;
  /** Walking the riddle on the map: the switch's state, and how to flip it. */
  tracing?: boolean;
  onTrace?: (() => void) | undefined;
  /** Plain-English notes toggle: 'on' starts shown, 'off' starts hidden. Absent: no toggle. */
  notes?: 'on' | 'off';
  /**
   * First walk: lines `from`..`to` are the current ones. All lines stay visible
   * (walked ones struck, later ones faint) so the riddle never changes size.
   */
  focus?: { from: number; to: number; label: string } | undefined;
}) => {
  // Keep the riddle open beside the map on wide screens.
  const [open, setOpen] = useState(
    () => !folded || window.matchMedia('(min-width: 760px)').matches
  );
  const [walked, setWalked] = useState<number[]>([]);
  const [gloss, setGloss] = useState(notes === 'on');
  const intro = lines[0]?.endsWith(':') ? lines[0] : null;
  const verse = intro ? lines.slice(1) : lines;
  const stage = (i: number): 'done' | 'now' | 'later' | undefined =>
    !focus
      ? undefined
      : i < focus.from
        ? 'done'
        : i < focus.to
          ? 'now'
          : 'later';
  return (
    <section className="riddle">
      <div className="riddle-top">
        <button
          className="riddle-head"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          <span>The riddle</span>
          <span className="riddle-hint">
            {!open ? 'show' : focus ? focus.label : ''}
          </span>
        </button>
        {onTrace && (
          <button
            className="notes-switch trace-switch"
            aria-pressed={tracing ?? false}
            onClick={onTrace}
          >
            Trace on map
          </button>
        )}
        {open && notes && (
          <button
            className="notes-switch"
            aria-pressed={gloss}
            onClick={() => setGloss(!gloss)}
          >
            Plain words
          </button>
        )}
      </div>
      {open && (
        <>
          {intro && <p className="riddle-intro">{intro}</p>}
          <ol className="verse">
            {verse.map((line, i) => (
              <li key={i} className={stage(i)}>
                <button
                  aria-pressed={
                    focus ? stage(i) === 'done' : walked.includes(i)
                  }
                  onClick={() => {
                    if (focus) return;
                    setWalked(
                      walked.includes(i)
                        ? walked.filter((w) => w !== i)
                        : [...walked, i]
                    );
                  }}
                >
                  {gloss ? glossed(line) : line}
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
};

/** Says who a rank is counted against, since the field size changes daily. */
const FieldNote = ({ players, town }: { players: number; town: number }) => (
  <p className="fine field-note">
    {players <= 1
      ? `So far it is you against ${town} named townsfolk.`
      : `You, ${players - 1} other player${players === 2 ? '' : 's'} and ${town} named townsfolk.`}
  </p>
);

/** One line of the claim ledger: a numbered slot for one of the day's claims. */
type Row = {
  key: string;
  plot: string | null;
  main: ReactNode;
  aside?: ReactNode | undefined;
  tone?: 'lode' | 'empty' | 'filled' | undefined;
  onPull?: (() => void) | undefined;
};

/** Claim ledger: each slot goes from stake, to gold at filing, to the final split. */
const Rows = ({
  rows,
  pickable,
}: {
  rows: readonly Row[];
  pickable?: boolean;
}) => (
  <ol className={pickable ? 'rows pickable' : 'rows'}>
    {rows.map((r, i) => (
      <li key={r.key} className={r.tone}>
        <span className="slot-n" aria-hidden="true">
          {i + 1}
        </span>
        <span className="slot-plot">{r.plot ?? '—'}</span>
        <span className="slot-main">{r.main}</span>
        {r.aside !== undefined && <span className="slot-aside">{r.aside}</span>}
        {r.onPull && (
          <button
            className="slot-x"
            aria-label={`Pull the stake from ${r.plot ?? 'this plot'}`}
            onClick={r.onPull}
          >
            &times;
          </button>
        )}
      </li>
    ))}
  </ol>
);

const surveyReport = (survey: {
  cell: number;
  gold: number;
  atLeast: boolean;
}): string =>
  survey.atLeast
    ? `Surveyor’s report: ${survey.gold} gold or more under ${plotLabel(survey.cell)}. The rope ran out.`
    : `Surveyor’s report: ${survey.gold} gold under ${plotLabel(survey.cell)}.`;

const evidence = (
  plot: PublicPlot | undefined,
  layers: boolean,
  tents?: number,
  diggers?: number
): string => {
  if (!plot) return '';
  const look = LOOK_WORDS[plot.look] ?? 'unknown ground';
  const camp =
    diggers !== undefined
      ? ` · ${diggers === 0 ? 'nobody' : diggers} digging`
      : tents === undefined
        ? ''
        : ` · ${CAMP_WORDS[tents] ?? 'no tents'}`;
  return `${layers ? `${look} · assay ${plot.assayLo}–${plot.assayHi}` : look}${camp}`;
};

/** The named townsfolk digging a plot, as a short line, or ''. */
const rivalsOn = (map: PublicMap, cell: number): string => {
  const names = (map.rivals ?? [])
    .filter((r) => r.picks.includes(cell))
    .map((r) => r.name);
  if (names.length === 0) return '';
  const last = names[names.length - 1] ?? '';
  const listed =
    names.length === 1 ? last : `${names.slice(0, -1).join(', ')} and ${last}`;
  return `${listed} ${names.length === 1 ? 'digs' : 'dig'} here.`;
};

/** One tip at a time for a first dig, based on progress, instead of a wall of rules. */
const coachTip = (
  picks: number,
  need: number,
  cta: string,
  practice: boolean,
  assayClue: boolean
): string => {
  // Kept short so every tip fits the same box and the map never jumps.
  if (picks === 0)
    return assayClue
      ? 'Trace the riddle, then tap Clues: dig the neighbour with the best clean paper.'
      : practice
        ? 'Tap Trace on map and walk the riddle to the gold.'
        : 'Tap Trace on map, walk the riddle, stake where it ends.';
  // The lode's cap goes first: it is why the other two picks matter.
  if (picks === 1)
    return 'Two more. The lode pays you 30 at most, so these two win the race.';
  if (picks < need)
    return 'One more. The number on a plot is how many dig it: pick a quiet one.';
  return `Ready: tap ${cta}.`;
};

/**
 * What a free trace asks for next. On a real day no landmark is ringed and the
 * riddle never names one plainly, so the first step points at the Key.
 */
const traceTip = (corners: number, offLandmark: boolean): string =>
  corners === 0
    ? offLandmark
      ? 'A riddle begins at a landmark: tap one. Key names each one.'
      : 'Tap the landmark where the riddle begins. Key names each one.'
    : 'Tap where each line ends. Tap the end again to undo.';

/** Coach line for the checked first walk: next step, a nudge after a miss, the answer after two. */
const guideTip = (
  guide: { starts: number[]; corners: number[] },
  at: number,
  miss: { cell: number; n: number } | null,
  papers: boolean
): string => {
  const want = guide.corners[at];
  if (want === undefined)
    return 'That is the walk. The gold lies where it ends: stake it.';
  if (miss && miss.n >= 2)
    return at === 0
      ? `It starts at ${plotLabel(want)}, ringed. Tap it.`
      : `This line ends at ${plotLabel(want)}, ringed. Tap it.`;
  if (at === 0) {
    if (!miss)
      return guide.starts.length > 1
        ? 'Two ringed landmarks fit. The second line says which: tap it.'
        : 'Tap the ringed landmark the riddle starts at.';
    return guide.starts.includes(miss.cell)
      ? 'Close: that is its twin. The second line says which.'
      : 'Start at a ringed landmark: the first line names it.';
  }
  if (papers && at === guide.corners.length - 1)
    return miss
      ? 'Try another: a red blot is forged, so take the best clean paper.'
      : 'Last line: tap Clues, then the neighbour with the best clean paper.';
  if (miss) return 'Almost. Follow the direction and count the plots.';
  return at === 1
    ? 'Good. Walk the next line: tap where it ends.'
    : 'Tap where this line ends.';
};

type StakingProps = {
  map: PublicMap;
  /** One line under the ledger: what to do, or what is new today. */
  hint: ReactNode;
  /** Show step-by-step tips for a first dig. */
  coach: boolean;
  onCoachDone: () => void;
  cta: string;
  busy: boolean;
  /** Claims to stake: three, or two after a survey. */
  need: number;
  /** Offer the assay papers. Off for the practice dig, to keep it simple. */
  layers: boolean;
  /** The warm-up dig on yesterday's map. */
  practice?: boolean;
  /** Start with plain-English notes on the riddle shown: the practice dig. */
  gloss?: boolean;
  /** Players who have filed today. Absent on the practice dig. */
  filers?: number;
  signs: readonly SignView[];
  survey: { cell: number; gold: number; atLeast: boolean } | null;
  /** Kept for a survey sent before the surveyor was retired. */
  onSurvey?: ((cell: number) => void) | undefined;
  onFile: (picks: number[]) => void;
};

/** A try-out of the Sheriff's desk draws for a day this far ahead. */
const SHERIFF_AHEAD = 2;

/** Signs unlock from the second real day; day one is only about the dig. */
const SIGNS_AFTER = 1;

/** Pick plots on a map. Used for both the practice dig and the real one. */
const Staking = ({
  map,
  hint,
  coach,
  onCoachDone,
  cta,
  busy,
  need,
  layers,
  practice = false,
  gloss = false,
  filers,
  signs,
  survey,
  onSurvey,
  onFile,
}: StakingProps) => {
  const shape = verseShape(map.riddle);
  // The first walk is checked tap by tap. Only the practice map has the answers
  // (its day is closed), and only a verse with one line per step can be shown line by line.
  const guide =
    practice && map.guide && map.guide.corners.length === shape.legs + 1
      ? map.guide
      : undefined;
  // Stakes not yet filed survive a reload, per map.
  const stakesKey = `claim-jumper:stakes:${practice ? 'p' : 'd'}${map.day}`;
  const [picked, setPicked] = useState<number[]>(() => {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(stakesKey) ?? '[]');
      return Array.isArray(raw)
        ? raw.filter(
            (c): c is number => Number.isInteger(c) && c >= 0 && c < 25
          )
        : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(stakesKey, JSON.stringify(picked));
    } catch {
      // Storage blocked: stakes last as long as the page.
    }
  }, [stakesKey, picked]);
  const [layer, setLayer] = useState<Layer>('ground');
  const [last, setLast] = useState<number | null>(null);
  const [surveying, setSurveying] = useState(false);
  // Corners the player tapped while walking the riddle. Real days never draw the answer.
  const [trace, setTrace] = useState<number[]>([]);
  const [tracing, setTracing] = useState(coach && guide !== undefined);
  const [walkOver, setWalkOver] = useState(false);
  // The last tap that could not be taken, and how many in a row.
  const [miss, setMiss] = useState<{ cell: number; n: number } | null>(null);
  const traceEnd = trace[trace.length - 1];
  // The checked walk lasts while the player still wants tips.
  const guiding = coach && guide !== undefined && !walkOver;
  const want = guiding && guide ? guide.corners[trace.length] : undefined;

  // A survey shrinks the day's claims, so drop any stake over the limit.
  const picks = picked.slice(0, need);
  const full = picks.length === need;

  const tap = (cell: number) => {
    if (guiding) {
      // The walk is done when no corner is left: only Stake remains.
      if (want === undefined) return;
      if (cell === want) {
        setTrace([...trace, cell]);
        setMiss(null);
      } else {
        setMiss({ cell, n: (miss?.n ?? 0) + 1 });
      }
      return;
    }
    if (tracing) {
      // A riddle always begins at a landmark.
      if (
        trace.length === 0 &&
        !map.terrain.landmarks.some((l) => l.cell === cell)
      ) {
        setMiss({ cell, n: 1 });
        return;
      }
      setMiss(null);
      // Tapping the end again steps back one leg.
      setTrace(traceEnd === cell ? trace.slice(0, -1) : [...trace, cell]);
      return;
    }
    setLast(cell);
    if (surveying) return;
    setPicked(
      picks.includes(cell)
        ? picks.filter((p) => p !== cell)
        : full
          ? picks
          : [...picks, cell]
    );
  };

  // The trail's end can be staked once the walk is complete. On a papers day a free
  // trace ends beside the lode, so no stake there.
  const papersEnd = map.assayClue && !guiding;
  const canStakeTrace =
    tracing &&
    trace.length > 1 &&
    traceEnd !== undefined &&
    !full &&
    !picks.includes(traceEnd) &&
    !papersEnd &&
    (!guiding || want === undefined);

  const traceMarks = [
    ...(traceEnd === undefined
      ? []
      : [{ cell: traceEnd, label: trace.length === 1 ? 'START' : 'END' }]),
    // Marked only after a second miss, so a first stray tap isn't scolded.
    ...(guiding && miss && miss.n >= 2 && miss.cell !== traceEnd
      ? [{ cell: miss.cell, label: 'NOT HERE' }]
      : []),
  ];
  const plan: Plan | undefined = survey
    ? {
        path: trace,
        lode: null,
        marks: [
          ...(tracing ? traceMarks : []).filter((m) => m.cell !== survey.cell),
          {
            cell: survey.cell,
            label: `${survey.gold}${survey.atLeast ? '+' : ''} gold`,
          },
        ],
      }
    : surveying && last !== null
      ? { path: trace, lode: null, marks: [{ cell: last, label: 'SURVEY?' }] }
      : trace.length > 0 || traceMarks.length > 0
        ? { path: trace, lode: null, marks: tracing ? traceMarks : [] }
        : undefined;
  // Rings on the map: where a first walk may start, or the answer after two misses.
  const pulse =
    guiding && guide && want !== undefined
      ? miss && miss.n >= 2
        ? [want]
        : trace.length === 0
          ? guide.starts
          : []
      : [];

  // Which lines of the verse the checked walk shows: the start, then one leg
  // at a time, then the closing line.
  const beat = Math.min(trace.length, shape.legs + 1);
  const focus = !guiding
    ? undefined
    : beat === 0
      ? { from: 0, to: shape.start, label: `line 1 of ${shape.legs + 1}` }
      : beat <= shape.legs
        ? {
            from: shape.start + beat - 1,
            to: shape.start + beat,
            label: `line ${beat + 1} of ${shape.legs + 1}`,
          }
        : {
            from: shape.start + shape.legs,
            to: shape.start + shape.legs + 1,
            label: 'the end of the trail',
          };

  const rows: Row[] = Array.from({ length: need }, (_, i): Row => {
    const cell = picks[i];
    return cell === undefined
      ? {
          key: `empty-${i}`,
          plot: null,
          main: i === picks.length ? 'Tap a plot on the map' : '',
          tone: 'empty',
        }
      : {
          key: `plot-${cell}`,
          plot: plotLabel(cell),
          main: evidence(
            map.plots[cell],
            layers,
            map.camps?.[cell],
            map.diggers?.[cell]
          ),
          tone: 'filled',
          onPull: () => setPicked(picks.filter((p) => p !== cell)),
        };
  });
  const surveyLine = survey ? surveyReport(survey) : null;

  const blocked = last !== null && full && !picks.includes(last);
  // While coaching, the tip stays up as plots are staked; tapping a plot
  // that is not staked shows its details instead.
  const showCoach =
    coach && !surveying && (last === null || tracing || picks.includes(last));

  return (
    <>
      <div className="map-wrap">
        <MapView
          map={map}
          layer={layer}
          picks={picks}
          onTap={tap}
          signs={signs}
          plan={plan}
          pulse={pulse}
          onSignTap={setLast}
          papers={layers}
        />
      </div>

      {/* One message line under the map: the coach's tip, or what is tapped. */}
      {showCoach ? (
        <p className="coach" aria-live="polite">
          <span>
            {guiding && guide
              ? guideTip(guide, trace.length, miss, map.assayClue)
              : tracing
                ? traceTip(trace.length, miss !== null)
                : coachTip(picks.length, need, cta, practice, map.assayClue)}
          </span>
          <button className="link" onClick={onCoachDone}>
            No more tips
          </button>
        </p>
      ) : surveying ? (
        <div className="note ask" aria-live="polite">
          <span>
            {last === null
              ? 'Tap the plot to survey. You learn its gold, and stake one claim fewer.'
              : `Survey plot ${plotLabel(last)}? You will stake ${need - 1} claims today instead of ${need}.`}{' '}
            <button
              className="link"
              onClick={() => {
                setSurveying(false);
                setLast(null);
              }}
            >
              Cancel
            </button>
          </span>
        </div>
      ) : tracing ? (
        <div className="note ask" aria-live="polite">
          <span>
            {`${traceTip(trace.length, miss !== null)} `}
            {trace.length > 0 && (
              <button
                className="link"
                onClick={() => {
                  setTrace([]);
                  setMiss(null);
                }}
              >
                Clear the trail
              </button>
            )}
          </span>
        </div>
      ) : (
        <p className="note" aria-live="polite">
          {last === null ? (
            surveyLine ? (
              <span className="report">{surveyLine}</span>
            ) : (
              <span>{hint}</span>
            )
          ) : blocked ? (
            <span>
              {need} stakes are down. Pull one with &times; to move it.
            </span>
          ) : (
            <>
              <span>
                <span className="only-compact">
                  {plotLabel(last)}:{' '}
                  {evidence(
                    map.plots[last],
                    layers,
                    map.camps?.[last],
                    map.diggers?.[last]
                  )}
                  .{' '}
                </span>
                {rivalsOn(map, last) && (
                  <em className="rivals">{rivalsOn(map, last)}</em>
                )}
              </span>
              <SignLines signs={signs} cell={last} />
            </>
          )}
        </p>
      )}

      <Riddle
        lines={map.riddle}
        notes={gloss ? 'on' : 'off'}
        tracing={tracing}
        focus={focus}
        onTrace={
          guiding
            ? undefined
            : () => {
                setTracing(!tracing);
                setSurveying(false);
                setLast(null);
                setMiss(null);
              }
        }
      />

      <section className="card ledger" aria-label="Your claims">
        <p className="card-head">
          <span>
            Your claims
            {filers !== undefined && ` · ${filers} filed today`}
          </span>
          {/* The lode's cap, always in view while staking: it is why the other picks matter. */}
          <span>
            {picks.length} of {need} · lode pays {LODE_SHARE_CAP} max
          </span>
        </p>
        <Rows rows={rows} pickable />
      </section>

      <footer className="controls">
        {(layers || map.diggers) && (
          <div className="seg" role="group" aria-label="What the map shows">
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
              Clues
            </button>
          </div>
        )}
        {surveying ? (
          // While surveying, the button sends the surveyor; the evidence
          // switch stays, so the plot can be chosen by its papers.
          <button
            className="cta"
            disabled={busy || last === null || !onSurvey}
            onClick={() => {
              if (last === null || !onSurvey) return;
              onSurvey(last);
              setSurveying(false);
              setLast(null);
            }}
          >
            {last === null ? 'Pick a plot' : `Survey ${plotLabel(last)}`}
          </button>
        ) : tracing ? (
          // While tracing, the button ends the walk: with a stake where
          // the trail ends, or without.
          <button
            className={canStakeTrace ? 'cta ready' : 'cta'}
            disabled={guiding && !canStakeTrace}
            onClick={() => {
              if (canStakeTrace && traceEnd !== undefined)
                setPicked([...picks, traceEnd]);
              // The last line is read on the papers: open them.
              if (papersEnd && trace.length > 1) setLayer('assay');
              setTracing(false);
              setWalkOver(true);
              setMiss(null);
            }}
          >
            {canStakeTrace && traceEnd !== undefined
              ? `Stake ${plotLabel(traceEnd)}`
              : papersEnd && trace.length > 1 && traceEnd !== undefined
                ? `Read the papers by ${plotLabel(traceEnd)}`
                : guiding
                  ? 'Walking…'
                  : 'Done'}
          </button>
        ) : (
          <button
            className={full ? 'cta ready' : 'cta'}
            disabled={!full || busy}
            onClick={() => {
              wakeSound();
              try {
                localStorage.removeItem(stakesKey);
              } catch {
                // Nothing to clear.
              }
              onFile(picks);
            }}
          >
            {full ? cta : `Stake ${need - picks.length} more`}
          </button>
        )}
      </footer>
    </>
  );
};

type FiledProps = {
  state: StateResponse;
  /** Just filed: animate the dig. On later visits the gold is already shown. */
  fresh: boolean;
  busy: boolean;
  onPlant: (cell: number, phrase: number) => void;
  onYesterday: () => void;
  onShare: () => void;
  onBadge: () => void;
};

/**
 * After filing: gold under your plots shows at once. The split stays hidden
 * until midnight because more diggers may still come.
 */
const Filed = ({
  state,
  fresh,
  busy,
  onPlant,
  onYesterday,
  onShare,
  onBadge,
}: FiledProps) => {
  const [cell, setCell] = useState<number | null>(null);
  const [phrase, setPhrase] = useState<number | null>(null);
  const [how, setHow] = useState(false);
  const chipsRef = useRef<HTMLDivElement>(null);
  // Remember the place at filing: tomorrow's result says whether it held.
  const rankNow = state.standing?.rank ?? 0;
  useEffect(() => {
    if (rankNow > 0) rememberFiledRank(state.map.day, rankNow);
  }, [rankNow, state.map.day]);
  // Scroll the sign choices clear of the buttons.
  useEffect(() => {
    if (cell !== null)
      chipsRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [cell]);
  // A new plot starts with no sign chosen: nothing is planted by default.
  const [phraseFor, setPhraseFor] = useState<number | null>(null);
  if (phraseFor !== cell) {
    setPhraseFor(cell);
    setPhrase(null);
  }
  const mine = state.signs.find((s) => s.mine);
  const picks = state.myPicks ?? [];
  const gold = state.myGold ?? [];
  const crowd = state.crowd ?? [];
  const total = gold.reduce((a, b) => a + b, 0);
  const canSign = state.me.days > SIGNS_AFTER;
  const isLode = (i: number): boolean =>
    state.myLode && (gold[i] ?? 0) >= LODE_MIN;
  // Share at the current crowd: the best case, since more diggers only lower it.
  const share = picks.reduce(
    (sum, _, i) =>
      sum + shareOf(gold[i] ?? 0, Math.max(1, crowd[i] ?? 1), isLode(i)),
    0
  );
  const found = picks.map((c, i) => ({
    cell: c,
    gold: gold[i] ?? 0,
    lode: isLode(i),
  }));
  // On a fresh filing the share counts up as the last plot is dug.
  const counted = useCountUp(
    share,
    DIG_START + DIG_MS * picks.length,
    fresh ? 600 : 0
  );
  const shownShare = fresh ? counted : share;
  // Dig sounds: a knock per plot, a ring for gold, then the stamp.
  const digSounds: DigSound[] = fresh
    ? [
        ...found.flatMap((plot, i): DigSound[] => {
          const at = DIG_START + i * DIG_MS;
          return plot.gold > 0
            ? [
                { at, kind: 'dig' },
                { at: at + 150, kind: plot.lode ? 'lode' : 'gold' },
              ]
            : [{ at, kind: 'dig' }];
        }),
        {
          at: DIG_START + found.length * DIG_MS + STAMP_AFTER,
          kind: 'stamp',
        },
      ]
    : [];
  const digKey = JSON.stringify(digSounds);
  useEffect(() => {
    const sounds: DigSound[] = JSON.parse(digKey);
    if (sounds.length > 0 && !stillMotion()) playDig(sounds);
  }, [digKey]);
  // Current split as gold / diggers so far, including where the lode cap applies.
  const rows: Row[] = picks.map((c, i) => {
    const g = gold[i] ?? 0;
    const n = Math.max(1, crowd[i] ?? 1);
    const lode = isLode(i);
    const capped = lode && Math.round(g / n) > LODE_SHARE_CAP;
    return {
      key: `plot-${c}`,
      plot: plotLabel(c),
      main: (
        <>
          <strong>{g}</strong> gold{' '}
          {n === 1 ? (
            <span className="muted">· only you</span>
          ) : (
            <>
              &divide; {n} <span className="muted">so far</span>
            </>
          )}
          {capped ? ` · cap ${LODE_SHARE_CAP}` : lode ? ' · Mother Lode' : ''}
        </>
      ),
      aside: <strong>{shareOf(g, n, lode)}</strong>,
      tone: lode ? 'lode' : undefined,
    };
  });

  return (
    <>
      <Riddle lines={state.map.riddle} folded />
      <div className={fresh ? 'map-wrap' : 'map-wrap still'}>
        <MapView
          map={state.map}
          layer="ground"
          picks={picks}
          signs={canSign ? state.signs : []}
          onTap={canSign ? setCell : undefined}
          found={found}
          digging={fresh}
        />
      </div>
      <section className={fresh ? 'card dug' : 'card still'}>
        <span className="stamp" aria-hidden="true">
          Filed
        </span>
        <p className={state.myLode ? 'big lode shine' : 'big'}>
          {state.myLode
            ? 'Mother Lode!'
            : total === 0
              ? 'Bare rock'
              : `${shownShare} gold so far`}
        </p>
        <p className="fine">
          {state.myLode
            ? 'You read the riddle right.'
            : 'No Mother Lode under these three.'}
        </p>
        <Rows rows={rows} />
        {state.mySurvey && (
          <p className="fine report">{surveyReport(state.mySurvey)}</p>
        )}
        {state.standing && state.standing.rank > 0 && (
          <div className="race">
            <p className="line standing">
              <span>
                If the dig closed now:{' '}
                <strong>{ordinal(state.standing.rank)}</strong> of{' '}
                {state.standing.of}
              </span>
            </p>
            {state.standing.of > 1 && (
              <p className="fine podium">
                {state.standing.top.map((row, i) => (
                  <span key={row.name}>
                    <b className={`medal m${i + 1}`}>{i + 1}</b>{' '}
                    {row.name === state.me.username ? 'you' : who(row)}{' '}
                    {row.haul}
                  </span>
                ))}
              </p>
            )}
          </div>
        )}
        <p className="pills">
          <span>
            Midnight UTC, in {countdown(state.msLeft)}: see who jumped you
          </span>
          {state.standing && state.standing.filed > 0 && (
            <span>Filed {ordinal(state.standing.filed)} today</span>
          )}
        </p>
        <button
          className="link"
          aria-expanded={how}
          onClick={() => setHow(!how)}
        >
          {how ? 'Hide' : 'How the split works'}
        </button>
        {how && (
          <div className="details">
            <p className="fine">
              {total} gold lies under your plots; your share so far is{' '}
              <strong>{share}</strong>. A plot&rsquo;s gold is split between
              everyone who digs it, so shares shrink as more diggers join before
              midnight UTC. The Mother Lode pays each finder at most{' '}
              {LODE_SHARE_CAP}. Equal hauls go to whoever filed first.
            </p>
            {state.standing && (
              <FieldNote
                players={state.players}
                town={state.standing.of - state.players}
              />
            )}
          </div>
        )}
        {!state.duty && (
          <button className="link teaser" onClick={onBadge}>
            &#9733; Richest at midnight draws a map for the town. Try the desk
          </button>
        )}
        {canSign &&
          (mine ? (
            <p className="fine">
              Your sign on {plotLabel(mine.cell)}: &ldquo;
              {phraseText(mine.phrase)}&rdquo;.
            </p>
          ) : cell === null ? (
            <p className="fine">
              Tap a plot to plant a sign. Truth or lie: your name is on it.
            </p>
          ) : (
            <>
              <div className="chips" ref={chipsRef}>
                {PHRASES.map((p, i) => (
                  <button
                    key={p.text}
                    aria-pressed={phrase === i}
                    onClick={() => setPhrase(i)}
                  >
                    {p.text}
                  </button>
                ))}
              </div>
              <p className="fine">
                <SignLines signs={state.signs} cell={cell} />
              </p>
            </>
          ))}
      </section>
      <footer className="controls">
        {canSign && !mine && cell !== null ? (
          <button
            className="cta"
            disabled={busy || phrase === null}
            onClick={() => {
              if (phrase !== null) onPlant(cell, phrase);
            }}
          >
            {phrase === null
              ? `Pick a sign for ${plotLabel(cell)}`
              : `Plant sign on ${plotLabel(cell)}`}
          </button>
        ) : (
          <>
            <button className="cta ghost" disabled={busy} onClick={onYesterday}>
              Yesterday
            </button>
            <button
              className="cta"
              disabled={busy || state.sharedToday}
              onClick={onShare}
            >
              {state.sharedToday ? 'Shared' : 'Share'}
            </button>
          </>
        )}
      </footer>
    </>
  );
};

type RevealProps = {
  reveal: Reveal;
  action?: { label: string; run: () => void } | undefined;
  /** Lifetime gold, for the title line. */
  gold: number;
  /** Whether this player has met signs yet. Unseen signs are not reported. */
  showSigns: boolean;
  /** Straight after the practice dig: keep the card about the dig alone. */
  justPractised: boolean;
  busy: boolean;
  /** The viewer's username, to pick out their own sign and their own win. */
  me: string | null;
  onShare: () => void;
  onBadge: () => void;
};

/** Up to two names, then how many more: "u/a, u/b and 3 more". */
const namesOf = (names: readonly string[], count: number): string => {
  const shown = names.slice(0, 2).map((n) => `u/${n}`);
  const more = count - shown.length;
  if (shown.length === 0) return `${count} claim${count === 1 ? '' : 's'}`;
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  return shown.length === 2 ? `${shown[0]} and ${shown[1]}` : (shown[0] ?? '');
};

/** Who found the lode, players and townsfolk told apart. */
const finderLine = (reveal: Reveal): string => {
  const locals = Math.max(0, reveal.solved - reveal.finders);
  const players = `${reveal.finders} player${reveal.finders === 1 ? '' : 's'}`;
  const town = locals === 1 ? 'one of the townsfolk' : `${locals} townsfolk`;
  const who =
    reveal.finders > 0 && locals > 0
      ? `${players} and ${town}`
      : reveal.finders > 0
        ? players
        : locals > 0
          ? town
          : 'nobody';
  const at = plotLabel(reveal.map.lode);
  if (reveal.practice && reveal.myPicks?.includes(reveal.map.lode))
    return `You found the Mother Lode at ${at}, and so did ${who}.`;
  return `The Mother Lode was under ${at}, found by ${who}.`;
};

/** One-glance result: haul, rank, and the split worked out plot by plot. */
const RevealView = ({
  reveal,
  action,
  gold,
  showSigns,
  justPractised,
  busy,
  me,
  onShare,
  onBadge,
}: RevealProps) => {
  const [details, setDetails] = useState(false);
  const { map, counts, myHaul, myRank, myPicks, top, signs } = reveal;
  const sheriff = reveal.mySheriff;
  // A practice dig can be shared too, by a player Reddit knows.
  const canShare =
    (myHaul !== null || sheriff !== null) &&
    !reveal.shared &&
    (!reveal.practice || me !== null);
  const next = toNextTitle(gold);
  const foundLode = myPicks?.includes(map.lode) ?? false;
  const shownHaul = useCountUp(
    sheriff ? sheriff.wage + sheriff.bounty : (myHaul ?? 0)
  );
  // Lead with whether the rank at filing held. "Jumped" only if another player
  // actually dug this player's plot.
  const before =
    reveal.filedRank ?? (reveal.practice ? null : filedRank(reveal.day));
  const beforeOf = reveal.filedOf;
  const jump = jumpOf(reveal);
  // Both ranks show their field size, so "last of 6" to "last of 14" reads correctly.
  const from =
    before === null
      ? ''
      : `${ordinal(before)}${beforeOf ? ` of ${beforeOf}` : ''}`;
  const to = myRank === null ? '' : `${ordinal(myRank)} of ${reveal.field}`;
  const story =
    before === null || myRank === null || sheriff || reveal.practice
      ? null
      : beforeOf !== null && before === beforeOf && myRank === reveal.field
        ? { text: `Last: ${from} → ${to}`, down: true }
        : myRank === before && beforeOf === reveal.field
          ? { text: `Held ${ordinal(myRank)}`, down: false }
          : myRank <= before
            ? {
                text: `${myRank === before ? 'Held' : 'Climbed'}: ${from} → ${to}`,
                down: false,
              }
            : {
                text: `${jump ? 'Jumped' : 'Slipped'}: ${from} → ${to}`,
                down: true,
              };
  // Then who jumped the claim or shared a plot.
  const beside = [...reveal.sharers].sort(
    (a, b) => b.names.length - a.names.length
  )[0];
  const grudge = jump
    ? reveal.practice
      ? `u/${jump.names[0] ?? ''}${jump.names.length > 1 ? ` and ${jump.names.length - 1} more` : ''} also dug ${plotLabel(jump.cell)}${jump.before - jump.after > 2 ? `: your share fell from ${jump.before} to ${jump.after}` : ''}.`
      : jumpLine(reveal, 'you')
    : beside && beside.names[0] !== undefined
      ? `u/${beside.names[0]}${beside.names.length > 1 ? ` and ${beside.names.length - 1} more` : ''} dug ${plotLabel(beside.cell)} beside you.`
      : '';
  // One line of news that is about this player.
  const mySign = me ? signs.find((s) => s.name === me) : undefined;
  const news = sheriff
    ? ''
    : mySign && showSigns
      ? `Your sign on ${plotLabel(mySign.cell)}, ${mySign.truthful ? 'the truth' : 'a lie'}, drew ${mySign.dug === 0 ? 'nobody' : `${mySign.dug} digger${mySign.dug === 1 ? '' : 's'}`}.`
      : reveal.nextSheriff
        ? reveal.nextSheriff.name === me
          ? `You struck richest: you draw the map for Day ${reveal.nextSheriff.day}.`
          : `u/${reveal.nextSheriff.name} struck richest and may draw Day ${reveal.nextSheriff.day}.`
        : '';
  // Lying signs first.
  const shown = [...signs]
    .sort((a, b) => Number(a.truthful) - Number(b.truthful) || b.dug - a.dug)
    .slice(0, 3);
  // The split as working: gold divided by diggers is your share.
  const rows: Row[] = (myPicks ?? []).map((c) => {
    const g = map.gold[c] ?? 0;
    const n = Math.max(1, counts[c] ?? 1);
    const lode = c === map.lode;
    const capped = lode && Math.round(g / n) > LODE_SHARE_CAP;
    return {
      key: `plot-${c}`,
      plot: plotLabel(c),
      main: (
        <>
          <strong>{g}</strong> gold &divide; {n}
          {capped ? ` · cap ${LODE_SHARE_CAP}` : ` digger${n === 1 ? '' : 's'}`}
        </>
      ),
      aside: <strong>{shareOf(g, n, lode)}</strong>,
      tone: c === map.lode ? 'lode' : undefined,
    };
  });
  return (
    <>
      <Riddle lines={map.riddle} folded />
      <div className="map-wrap">
        <MapView
          map={map}
          layer="ground"
          picks={myPicks ?? []}
          truth={{ map, counts }}
          pulse={jump ? [jump.cell] : []}
          plan={
            sheriff
              ? {
                  path: [],
                  lode: null,
                  marks: sheriff.traps.map((t) => ({
                    cell: t.cell,
                    label: `${t.kind === 'fools' ? 'FOOL' : 'FORGED'} ×${t.caught}`,
                  })),
                }
              : undefined
          }
        />
      </div>
      <section className="card">
        {sheriff ? (
          <>
            <p className="big lode shine">&#9733; +{shownHaul} gold</p>
            <p className="line">
              <span>
                Your traps caught {sheriff.caught} claim
                {sheriff.caught === 1 ? '' : 's'}
              </span>
              <span>
                {sheriff.solvers === 0
                  ? 'No player solved your riddle'
                  : `${sheriff.solvers} player${sheriff.solvers === 1 ? '' : 's'} solved your riddle`}
              </span>
            </p>
            <ul className="verdicts">
              <li>
                Sheriff&rsquo;s wage, the day&rsquo;s middle haul: +
                {sheriff.wage} gold.
              </li>
              {sheriff.traps.map((t) => (
                <li key={t.cell}>
                  Your {t.kind === 'fools' ? 'fool’s gold' : 'forged paper'} on{' '}
                  {plotLabel(t.cell)}{' '}
                  {t.caught === 0
                    ? 'caught nobody.'
                    : `caught ${namesOf(t.names, t.caught)}: +${t.caught * FOOLED_BOUNTY} gold.`}
                </li>
              ))}
              {sheriff.solvers === 0 && sheriff.bounty > 0 && (
                <li>Nobody solved your riddle: +{UNSOLVED_BOUNTY} gold.</li>
              )}
            </ul>
          </>
        ) : myHaul !== null ? (
          <>
            {story ? (
              <>
                <p className={story.down ? 'big jumped' : 'big lode'}>
                  {story.text}
                </p>
                <p className="line standing">
                  <span>
                    <strong>{shownHaul}</strong> gold
                    {foundLode ? ' · Mother Lode!' : ''}
                  </span>
                </p>
              </>
            ) : (
              <>
                <p className={foundLode ? 'big lode shine' : 'big'}>
                  {reveal.practice && myRank !== null
                    ? `${ordinal(myRank)} of ${reveal.field} · ${shownHaul} gold`
                    : `${shownHaul} gold${foundLode ? ' · Mother Lode!' : ''}`}
                </p>
                {reveal.practice && foundLode && (
                  <p className="line standing">
                    <span>You found the Mother Lode!</span>
                  </p>
                )}
                {myRank !== null && !reveal.practice && (
                  <p className="line standing">
                    <span>
                      {reveal.practice ? 'You’d have placed ' : 'You placed '}
                      <strong>
                        {reveal.tied ? 'tied ' : ''}
                        {ordinal(myRank)}
                      </strong>{' '}
                      of {reveal.field}
                    </span>
                  </p>
                )}
              </>
            )}
            {grudge && <p className="fine jumped">{grudge}</p>}
            <Rows rows={rows} />
            {news && <p className="fine news">{news}</p>}
            {justPractised && (
              <button className="link teaser" onClick={onBadge}>
                &#9733; Win a real day and you draw a later day&rsquo;s map. Try
                the desk
              </button>
            )}
          </>
        ) : (
          <p className="big">You sat this one out</p>
        )}
        {reveal.mySurvey && (
          <p className="fine report">{surveyReport(reveal.mySurvey)}</p>
        )}
        <p className="fine">{finderLine(reveal)}</p>
        {!justPractised && (
          <button
            className="link"
            aria-expanded={details}
            onClick={() => setDetails(!details)}
          >
            {details ? 'Hide the day’s news' : 'The day’s news'}
          </button>
        )}
        {details && (
          <div className="details">
            {myRank !== null && (
              <FieldNote
                players={reveal.players + (reveal.practice ? 1 : 0)}
                town={reveal.field - reveal.players - (reveal.practice ? 1 : 0)}
              />
            )}
            <p className="fine">
              The Mother Lode pays each finder at most {LODE_SHARE_CAP}. Equal
              hauls go to whoever filed first.
            </p>
            <p className="fine">
              <strong>{titleFor(gold)}</strong> &middot; {gold} gold lifetime
              {next ? ` · ${next.need} to ${next.name}` : ''}
            </p>
            <p className="fine">{reveal.headline}</p>
            {reveal.sheriffTake !== null && !sheriff && (
              <p className="fine">
                Sheriff u/{map.sheriff} earned{' '}
                <strong>{reveal.sheriffTake}</strong> gold in wages and bounties
                for this map.
              </p>
            )}
            {reveal.nextSheriff && (
              <p className="fine">
                u/{reveal.nextSheriff.name} struck richest and may draw the map
                for Day {reveal.nextSheriff.day}.
              </p>
            )}
            {shown.length > 0 && showSigns && (
              <ul className="verdicts">
                {shown.map((s) => (
                  <li key={s.name}>
                    <strong>{s.truthful ? 'True' : 'A lie'}:</strong> u/{s.name}{' '}
                    wrote &ldquo;{phraseText(s.phrase)}&rdquo; on{' '}
                    {plotLabel(s.cell)}
                    {s.dug > 0
                      ? ` · ${s.dug} other player${s.dug === 1 ? '' : 's'} dug it`
                      : ''}
                  </li>
                ))}
              </ul>
            )}
            {top.length > 0 && (
              <ol className="top">
                {top.map((row) => (
                  <li key={row.name}>
                    <span>{who(row)}</span>
                    <span>{row.haul}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </section>
      {(action || canShare || reveal.shared) && (
        <footer className="controls">
          {(canShare || reveal.shared) && (
            <button
              className="cta ghost"
              disabled={busy || reveal.shared}
              onClick={onShare}
            >
              {reveal.shared ? 'Shared' : 'Share'}
            </button>
          )}
          {action && (
            <button className="cta" onClick={action.run}>
              {action.label}
            </button>
          )}
        </footer>
      )}
    </>
  );
};

type Screen =
  | { at: 'loading' }
  | { at: 'error'; message: string }
  | { at: 'practice' }
  | { at: 'stake' }
  | { at: 'filed'; fresh?: boolean }
  | { at: 'badge' }
  | { at: 'desk'; desk: DeskResponse; back: Screen; tryout?: boolean }
  | {
      at: 'reveal';
      reveal: Reveal;
      next: 'stake' | 'filed' | 'badge' | 'live';
      /** True right after the practice dig itself, not when revisiting that day. */
      justPractised?: boolean;
    };

export const App = () => {
  const [state, setState] = useState<StateResponse | null>(null);
  const [screen, setScreen] = useState<Screen>({ at: 'loading' });
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [newsShown, setNewsShown] = useState<string | null>(null);
  // Screen the Sheriff returned to after posting; it shows a one-time confirmation.
  const [postedOn, setPostedOn] = useState<Screen | null>(null);
  const [sheet, setSheet] = useState<'tutorial' | 'key' | 'badge' | null>(null);
  // A comment is only posted after the player has read it.
  const [preview, setPreview] = useState<{
    text: string;
    post: () => Promise<void>;
  } | null>(null);
  // First-dig tips. The full guide stays one tap away on the "?" button.
  const [coach, setCoach] = useState(() => !tutorialSeen());
  // A first visit opens on how a day works, before the practice map.
  const [introDone, setIntroDone] = useState(false);

  /**
   * In Reddit, use Reddit's toast. Elsewhere, toast only errors: successes already
   * show on the card (sign appears, Share turns to Shared).
   */
  const notify = (text: string, kind: 'done' | 'error' = 'done') => {
    if (window.parent !== window) {
      try {
        showToast(text);
        return;
      } catch {
        // Fall through to the in-page toast.
      }
    }
    if (kind === 'error') setToast(text);
  };
  const fail = (error: unknown) =>
    notify(
      error instanceof Error ? error.message : 'Something went wrong.',
      'error'
    );

  const load = useCallback(async () => {
    try {
      let s = await fetchState();
      if (!s.open) {
        // An old post shows your result for that day, then today's map. If you didn't
        // dig that day, go straight to today.
        const old = await fetchReveal(s.postDay);
        if (old.myPicks) {
          setState(s);
          setScreen({ at: 'reveal', reveal: old, next: 'live' });
          return;
        }
        goLive();
        s = await fetchState();
      }
      setState(s);
      if (s.iAmSheriff) {
        setScreen({ at: 'badge' });
      } else if (s.myPicks) {
        setScreen({ at: 'filed' });
      } else if (s.practiceMap) {
        setScreen({ at: 'practice' });
      } else {
        // Returning players see yesterday's result before staking, once per day.
        const yesterday = revealSeen(s.today - 1)
          ? null
          : await fetchReveal(s.today - 1).catch(() => null);
        markRevealSeen(s.today - 1);
        setScreen(
          yesterday?.myPicks || yesterday?.mySheriff
            ? { at: 'reveal', reveal: yesterday, next: 'stake' }
            : { at: 'stake' }
        );
      }
    } catch (error) {
      setScreen({
        at: 'error',
        message:
          error instanceof Error ? error.message : 'Could not load the map.',
      });
    }
  }, []);

  useEffect(() => {
    // Fetch on mount. Every setState in load() runs after an await, never in the effect body.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // A NEW hint counts as seen the first day it is on screen.
  useEffect(() => {
    if (newsShown) markNewsSeen(newsShown);
  }, [newsShown]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(id);
  }, [toast]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  if (screen.at === 'loading' || screen.at === 'error' || !state) {
    return (
      <main className="shell">
        <p className="center">
          {screen.at !== 'error' && (
            <span className="spinner" aria-hidden="true" />
          )}
          {screen.at === 'error' ? screen.message : 'Unrolling the survey map…'}
        </p>
      </main>
    );
  }

  const { map, me } = state;
  // localStorage starts empty after every upload, so the server's record decides
  // who is new: once a player has practised or filed, the first-dig tips stay off.
  const coaching = coach && me.isNew;
  const showYesterday = () =>
    run(async () => {
      // Back to where the player came from. The Sheriff cannot stake today's map.
      const next = state.iAmSheriff
        ? 'badge'
        : state.myPicks
          ? 'filed'
          : 'stake';
      setScreen({
        at: 'reveal',
        reveal: await fetchReveal(state.today - 1),
        next,
      });
    });
  const openDesk = () =>
    run(async () => {
      setScreen({ at: 'desk', desk: await fetchDesk(), back: screen });
    });
  const help: Help = {
    onGuide: () => setSheet('tutorial'),
    onKey: () => setSheet('key'),
  };
  const closeTutorial = () => setSheet(null);
  const endCoach = () => {
    markTutorialSeen();
    setCoach(false);
  };
  // Each new feature's hint shows alone, on the first day it's usable.
  const fresh = (
    [
      [
        'assays',
        // The first real day. Tied to the server's day count, not only to this
        // device, so a new upload's empty storage can't show it to veterans again.
        me.days === 0,
        'Clues: each plot’s gold on paper. A red blot means forged.',
      ],
      [
        'signs',
        // On the day a player can plant their own sign once they file.
        me.days === SIGNS_AFTER,
        state.signs.length > 0
          ? 'Signs. Tap a board to read another player’s sign; they may lie. After you file today, plant your own.'
          : 'Signs. After you file today, plant one on any plot for the next diggers. Truth or lie: your honesty is on record.',
      ],
    ] as const
  ).find(
    // "Seen" means an earlier visit; the hint currently on screen stays.
    ([key, present]) => present && (!newsSeen(key) || key === newsShown)
  );
  const news = fresh ? fresh[2] : null;
  const freshKey = screen.at === 'stake' && fresh ? fresh[0] : null;
  if (freshKey !== newsShown && freshKey !== null) setNewsShown(freshKey);
  const shownMap =
    screen.at === 'practice' && state.practiceMap
      ? state.practiceMap
      : screen.at === 'reveal'
        ? screen.reveal.map
        : map;
  const duty = state.duty;
  // The banner asks for a map once. After posting, a quiet link lets the Sheriff edit it.
  const showBanner =
    duty !== null &&
    !duty.submitted &&
    screen.at !== 'desk' &&
    screen.at !== 'practice';
  const showEdit =
    duty !== null &&
    duty.submitted &&
    postedOn !== screen &&
    (screen.at === 'filed' || screen.at === 'badge' || screen.at === 'stake');
  // Straight after posting, the top banner says it went up, in place of the ask.
  const showPosted = duty !== null && duty.submitted && postedOn === screen;

  return (
    <main className="shell">
      {showBanner && duty && (
        <button className="badge" disabled={busy} onClick={openDesk}>
          <span aria-hidden="true">{'★'}</span> You struck richest. Tap to hide
          the gold for Day {duty.day}.
        </button>
      )}
      {showPosted && duty && (
        <button className="badge posted" disabled={busy} onClick={openDesk}>
          <span aria-hidden="true">{'✓'}</span> Map posted. It goes up on Day{' '}
          {duty.day}. Tap to edit.
        </button>
      )}

      {screen.at === 'desk' && (
        <SheriffEditor
          day={screen.desk.day}
          sheriff={me.username ?? 'Sheriff'}
          initial={screen.desk.design}
          alreadyPosted={screen.desk.submitted}
          tryout={screen.tryout ?? false}
          onClose={() => setScreen(screen.back)}
          onPosted={(day) => {
            setState({ ...state, duty: { day, submitted: true } });
            setPostedOn(screen.back);
            setScreen(screen.back);
            notify(`Posted. Day ${day} is yours.`);
          }}
        />
      )}

      {screen.at === 'badge' && (
        <>
          <Header
            day={map.day}
            sheriff={map.sheriff}
            streak={me.streak}
            help={help}
          />
          <Riddle lines={map.riddle} />
          <div className="map-wrap">
            <MapView map={map} layer="ground" picks={[]} signs={state.signs} />
          </div>
          <section className="card">
            <p className="big">&#9733; You wear the badge</p>
            <p className="fine">
              {state.players === 0
                ? 'No prospectors yet'
                : `${state.players} prospector${state.players === 1 ? ' is' : 's are'}`}{' '}
              on your map.{' '}
              {state.myTraps && state.players > 0
                ? `Your traps have caught ${state.myTraps.caught} claim${state.myTraps.caught === 1 ? '' : 's'} so far, and ${state.myTraps.solvers === 0 ? 'nobody has' : state.myTraps.solvers === 1 ? 'one player has' : `${state.myTraps.solvers} players have`} found your lode. `
                : ''}
              You draw the day&rsquo;s middle haul as a wage, plus a bounty for
              every claim caught. Your streak carries on. Results in{' '}
              {countdown(state.msLeft)}.
            </p>
          </section>
          <footer className="controls">
            <button
              className="cta ghost"
              disabled={busy}
              onClick={showYesterday}
            >
              Yesterday&rsquo;s results
            </button>
          </footer>
        </>
      )}

      {screen.at === 'practice' && state.practiceMap && (
        <>
          <Header
            day={state.practiceMap.day}
            sheriff={state.practiceMap.sheriff}
            streak={0}
            tag="Practice · yesterday"
            pitch
            help={help}
          />
          {coaching && !introDone ? (
            <>
              <div className="map-wrap">
                <MapView
                  map={state.practiceMap}
                  layer="ground"
                  picks={[]}
                  signs={[]}
                />
              </div>
              <section className="card intro">
                <p className="big">How a day works</p>
                <ol className="intro-steps">
                  <li>
                    <b>Walk the riddle.</b> It starts at a landmark and ends on
                    the Mother Lode. <b>Key</b> names each landmark.
                  </li>
                  <li>
                    <b>Stake two more plots.</b> Gold in a plot is split with
                    everyone who digs it, so quiet plots pay.
                  </li>
                  <li>
                    <b>Most gold wins.</b> The lode pays each finder 30 at most,
                    so your two extra picks decide the race.
                  </li>
                </ol>
                <p className="fine">
                  This first dig is practice on yesterday&rsquo;s map, and every
                  tap is checked.
                </p>
              </section>
              <footer className="controls">
                <button className="cta" onClick={() => setIntroDone(true)}>
                  Let&rsquo;s dig
                </button>
              </footer>
            </>
          ) : (
            <Staking
              map={state.practiceMap}
              hint="Stake three plots. Gold in a plot is split between everyone who digs it."
              // Ground only, unless the riddle itself needs the assay papers.
              layers={state.practiceMap.assayClue}
              practice
              gloss
              coach={coaching}
              onCoachDone={endCoach}
              cta="Dig"
              busy={busy}
              need={CLAIMS_PER_DAY}
              signs={[]}
              survey={null}
              onFile={(picks) =>
                run(async () => {
                  setScreen({
                    at: 'reveal',
                    reveal: await postPractice(picks),
                    next: 'stake',
                    justPractised: true,
                  });
                  endCoach();
                  // A practice riddle that ended on the papers already taught them.
                  if (state.practiceMap?.assayClue) markNewsSeen('assays');
                })
              }
            />
          )}
        </>
      )}

      {screen.at === 'stake' && (
        <>
          <Header
            day={map.day}
            sheriff={map.sheriff}
            streak={me.streak}
            pitch={me.days === 0}
            help={help}
          />
          <Staking
            map={map}
            hint={
              news ? (
                <>
                  <span className="new-tag">New</span>
                  {news} The lode pays {LODE_SHARE_CAP} max.
                </>
              ) : state.players === 0 ? (
                `You are first on the land: ${LOCALS} townsfolk already dig. The lode pays ${LODE_SHARE_CAP} max. ${countdown(state.msLeft)} left.`
              ) : (
                `${state.players === 1 ? '1 prospector has' : `${state.players} prospectors have`} filed today. Crowded plots pay little; the lode pays ${LODE_SHARE_CAP} max. ${countdown(state.msLeft)} left.`
              )
            }
            layers
            filers={state.players}
            coach={coaching}
            onCoachDone={endCoach}
            cta="File claims"
            busy={busy}
            need={state.claimsNeeded}
            // Plain words start on for the first three real days.
            gloss={me.days <= 2}
            signs={me.days >= SIGNS_AFTER ? state.signs : []}
            survey={state.mySurvey}
            onFile={(picks) =>
              run(async () => {
                await postClaim(picks);
                endCoach();
                // Refetch so the filed screen shows the crowd already on these plots.
                setState(await fetchState());
                setScreen({ at: 'filed', fresh: true });
              })
            }
          />
        </>
      )}

      {screen.at === 'filed' && (
        <>
          <Header
            day={map.day}
            sheriff={map.sheriff}
            streak={me.streak}
            help={help}
          />
          <Filed
            state={state}
            fresh={screen.fresh ?? false}
            busy={busy}
            onYesterday={showYesterday}
            onBadge={() => setSheet('badge')}
            onShare={() =>
              setPreview({
                text: filedShareText({
                  day: map.day,
                  sheriff: map.sheriff,
                  gold: state.myGold ?? [],
                  crowd: state.crowd ?? [],
                  lode: state.myLode,
                  standing: state.standing,
                }),
                post: async () => {
                  await postShare(map.day, 'filed');
                  setState({ ...state, sharedToday: true });
                },
              })
            }
            onPlant={(cell, phrase) =>
              void run(async () => {
                const res = await postSign(cell, phrase);
                markNewsSeen('signs');
                setState({ ...state, signs: [...state.signs, res.sign] });
                notify('Sign planted.');
              })
            }
          />
        </>
      )}

      {screen.at === 'reveal' && (
        <>
          <Header
            day={screen.reveal.day}
            sheriff={screen.reveal.map.sheriff}
            // The streak belongs to today; a past day's header stays on one line.
            streak={0}
            tag={
              screen.justPractised
                ? 'Practice results'
                : `Day ${screen.reveal.day} results`
            }
            help={help}
          />
          <RevealView
            reveal={screen.reveal}
            justPractised={screen.justPractised ?? false}
            onBadge={() => setSheet('badge')}
            gold={me.lifetime}
            me={me.username}
            showSigns={me.days > SIGNS_AFTER}
            busy={busy}
            onShare={() =>
              void run(async () => {
                if (screen.at !== 'reveal') return;
                const text = shareText(screen.reveal);
                if (!text) return;
                const current = screen;
                setPreview({
                  text,
                  post: async () => {
                    await postShare(current.reveal.day, 'result');
                    setScreen({
                      ...current,
                      reveal: { ...current.reveal, shared: true },
                    });
                  },
                });
              })
            }
            action={
              screen.next === 'stake'
                ? { label: 'Play today', run: () => setScreen({ at: 'stake' }) }
                : screen.next === 'filed'
                  ? {
                      label: 'Back to today',
                      run: () => setScreen({ at: 'filed' }),
                    }
                  : screen.next === 'badge'
                    ? {
                        label: 'Back to today',
                        run: () => setScreen({ at: 'badge' }),
                      }
                    : {
                        label: 'Play today',
                        run: () => {
                          goLive();
                          setScreen({ at: 'loading' });
                          void load();
                        },
                      }
            }
          />
        </>
      )}

      {sheet === 'tutorial' && (
        <Tutorial
          onClose={closeTutorial}
          last={screen.at === 'practice' ? 'Practice dig' : 'Start digging'}
        />
      )}
      {sheet === 'badge' && (
        <BadgeSheet
          onClose={() => setSheet(null)}
          // Sheriff's desk try-out on its own map; posts nothing. Not offered from the
          // practice dig, whose stakes would be lost.
          onTry={
            screen.at === 'practice' || screen.at === 'desk'
              ? undefined
              : () => {
                  const day = state.today + SHERIFF_AHEAD;
                  setSheet(null);
                  setScreen({
                    at: 'desk',
                    desk: {
                      type: 'desk',
                      day,
                      design: randomDesign(day),
                      submitted: false,
                    },
                    back: screen,
                    tryout: true,
                  });
                }
          }
        />
      )}
      {sheet === 'key' && (
        <MapKey
          onClose={() => setSheet(null)}
          kinds={[...new Set(shownMap.terrain.landmarks.map((l) => l.kind))]}
          simple={screen.at === 'practice'}
        />
      )}
      {preview && (
        <Sheet
          title="Post to the comments"
          onClose={() => setPreview(null)}
          foot={
            <>
              <span className="dots" />
              <button
                className="cta ghost small"
                onClick={() => setPreview(null)}
              >
                Cancel
              </button>
              <button
                className="cta small"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await preview.post();
                    setPreview(null);
                    notify('Posted to the comments.');
                  })
                }
              >
                Post comment
              </button>
            </>
          }
        >
          <p className="fine">
            This comment will be posted to the thread under your name:
          </p>
          <div className="share-text">
            <Markdownish text={preview.text} />
          </div>
        </Sheet>
      )}

      {showEdit && duty && (
        <button className="link under edit" disabled={busy} onClick={openDesk}>
          &#9733; Edit your map for Day {duty.day}
        </button>
      )}

      {toast && (
        <p className="toast" role="alert">
          {toast}
        </p>
      )}
    </main>
  );
};

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
