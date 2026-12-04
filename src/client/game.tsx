import '@fontsource/rye/latin-400.css';
import '@fontsource/im-fell-english/latin-400-italic.css';
import './index.css';

// Turn on entry animations only once frames are really being drawn.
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
  postSurvey,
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

/** Storage can be blocked inside the Reddit frame; then the first-dig tips simply show again. */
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

/**
 * Show a share comment as Reddit will render it: **bold**, ^(small) and line
 * breaks. Only the few marks our own share texts use.
 */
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
    // Storage blocked: the comparison is simply not shown.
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
  help,
}: {
  day: number;
  sheriff: string;
  streak: number;
  tag?: string;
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

/**
 * The riddle as a note the player works through: tap a line to strike it off
 * once it is walked. An opening line such as "Found in a hat:" is a caption.
 */
/**
 * A riddle line with small plain-English notes after its frontier phrases,
 * so a first-timer can read it without opening the Key.
 */
const glossed = (line: string): ReactNode => {
  const parts: ReactNode[] = [];
  let rest = line;
  let key = 0;
  while (rest.length > 0) {
    let at = -1;
    let hit: readonly [string, string] | undefined;
    for (const g of GLOSSES) {
      const i = rest.indexOf(g[0]);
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
    // Punctuation right after a note stays with it, so a line never wraps
    // to leave a lone full stop.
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

/** Whether a media query holds, kept up to date as the window changes. */
const useMedia = (query: string): boolean => {
  const [hit, setHit] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setHit(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return hit;
};

/** A phone too short to show a whole riddle and a readable map together. */
const SHORT_SCREEN = '(max-width: 759px)';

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
  /**
   * Plain-English notes on the frontier phrases, behind a switch: 'on' to
   * start with them shown (the practice dig), 'off' to leave the riddle
   * its bite. Absent: no switch.
   */
  notes?: 'on' | 'off';
  /**
   * A first walk, one beat at a time: only verse lines `from` up to `to` are
   * shown, in a box of fixed height, so the map below never moves.
   */
  focus?: { from: number; to: number; label: string } | undefined;
}) => {
  // On a wide screen there is room to keep the riddle in view beside the map.
  const [open, setOpen] = useState(
    () => !folded || window.matchMedia('(min-width: 760px)').matches
  );
  const [walked, setWalked] = useState<number[]>([]);
  const [gloss, setGloss] = useState(notes === 'on');
  const [all, setAll] = useState(false);
  const short = useMedia(SHORT_SCREEN);
  const intro = lines[0]?.endsWith(':') ? lines[0] : null;
  const verse = intro ? lines.slice(1) : lines;
  const every = verse.map((_, i) => i);
  // On a short phone the riddle shows two lines at a time: the next two not
  // yet struck off. The map keeps the room, and the riddle is worked through
  // line by line.
  const windowed = short && !all && !focus && !folded && verse.length > 3;
  const unwalked = every.filter((i) => !walked.includes(i));
  const shown = focus
    ? every.filter((i) => i >= focus.from && i < focus.to)
    : windowed
      ? unwalked.length >= 2
        ? unwalked.slice(0, 2)
        : every.slice(-2)
      : every;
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
            {/* Beside the Trace switch there is no room for the strike-off hint. */}
            {!open
              ? 'show'
              : focus
                ? focus.label
                : onTrace
                  ? ''
                  : 'tap a line to strike it off'}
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
          {windowed || (short && all && !focus && !folded) ? (
            <p className="riddle-intro window-bar">
              <span>
                {windowed
                  ? `Lines ${(shown[0] ?? 0) + 1}–${(shown[1] ?? 0) + 1} of ${verse.length}. Tap a walked line for the next.`
                  : `All ${verse.length} lines.`}
              </span>
              <button className="link" onClick={() => setAll(!all)}>
                {windowed ? 'All lines' : 'Two at a time'}
              </button>
            </p>
          ) : (
            intro && !focus && <p className="riddle-intro">{intro}</p>
          )}
          <ol className={focus ? 'verse focus' : 'verse'}>
            {shown.map((i) => (
              <li key={i}>
                <button
                  aria-pressed={!focus && walked.includes(i)}
                  onClick={() => {
                    if (focus) return;
                    setWalked(
                      walked.includes(i)
                        ? walked.filter((w) => w !== i)
                        : [...walked, i]
                    );
                  }}
                >
                  {gloss ? glossed(verse[i] ?? '') : (verse[i] ?? '')}
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
};

/** Who a rank is counted against, so "of 14" one day and "of 6" the next makes sense. */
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

/**
 * The claim ledger. The same three slots carry a claim from stake, to the
 * gold dug up at filing, to the split at the end of the day.
 */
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

/**
 * One short tip at a time for a first dig, chosen by what the player has done
 * so far. Replaces a wall of rules: each tip appears when it becomes useful.
 */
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
      ? 'Walk the riddle with Trace on map, then tap Assays and dig the neighbour whose clean seal promises most.'
      : practice
        ? 'A warm-up on yesterday’s map. Tap Trace on map and walk the riddle to where it ends.'
        : 'Tap Trace on map and walk the riddle turn by turn. Stake the plot where it ends.';
  if (picks === 1)
    return 'Two more. Gold is split between diggers: tap Crowd and pick plots where few dig.';
  if (picks < need)
    return 'One more. Your three shares add up, so this pick counts as much as the riddle.';
  return `Ready. Tap ${cta}. Tap a stake again to pull it.`;
};

/** What a free trace asks for next. */
const traceTip = (corners: number, offLandmark: boolean): string =>
  corners === 0
    ? offLandmark
      ? 'A riddle always begins at a landmark. Tap one.'
      : 'Tap the landmark where the riddle begins.'
    : 'Tap where each leg ends. Tap the end again to step back.';

/**
 * The coach's line during a first walk of the practice riddle, where every
 * tap is checked: what to do next, a nudge after a miss, the answer after two.
 */
const guideTip = (
  guide: { starts: number[]; corners: number[] },
  at: number,
  miss: { cell: number; n: number } | null,
  papers: boolean
): string => {
  const want = guide.corners[at];
  if (want === undefined)
    return 'That is the whole walk. The Mother Lode lies where it ends: stake it.';
  if (miss && miss.n >= 2)
    return at === 0
      ? `It starts at ${plotLabel(want)}, ringed on the map. Tap it.`
      : `This line ends at ${plotLabel(want)}, ringed on the map. Tap it.`;
  if (at === 0) {
    if (!miss)
      return guide.starts.length > 1
        ? 'Yesterday’s riddle, a line at a time. Two ringed landmarks fit line one; line two says which. Tap it.'
        : 'Yesterday’s riddle, a line at a time. Tap the ringed landmark it starts at.';
    return guide.starts.includes(miss.cell)
      ? 'That is its twin. The second line tells them apart: read it again.'
      : 'The riddle starts at a ringed landmark. Tap one.';
  }
  if (papers && at === guide.corners.length - 1)
    return miss
      ? 'Not that one. A red blot is a forgery: take the clean seal with the biggest numbers.'
      : 'Last line: tap Assays, then the neighbour (N, S, E or W) whose ringed, ticked paper promises most.';
  if (miss)
    return 'Not there. Check the direction and the count, then tap where the line ends.';
  return at === 1
    ? 'Good. Now walk the next line from there: tap the plot where it ends.'
    : 'On you go. Tap the plot where this line ends.';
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
  /** Absent on the practice dig, and until a player has a few days behind them. */
  onSurvey?: ((cell: number) => void) | undefined;
  /** Mark the surveyor link NEW until the player has used it once. */
  surveyNew?: boolean;
  onFile: (picks: number[]) => void;
};

/** A try-out of the Sheriff's desk draws for a day this far ahead. */
const SHERIFF_AHEAD = 2;

/** Days of play before the surveyor appears, so a first visit stays simple. */
const SURVEY_AFTER = 2;
/**
 * Signs come with the first real day: a sign is planted after filing, so it
 * adds nothing to a first dig, and a new player meets other players at once.
 */
const SIGNS_AFTER = 0;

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
  surveyNew = false,
  onFile,
}: StakingProps) => {
  const shape = verseShape(map.riddle);
  // A first walk is checked tap by tap. Only the practice map carries the
  // answers, because its day is closed, and only a riddle whose verse has one
  // line per step can be shown a line at a time.
  const guide =
    practice && map.guide && map.guide.corners.length === shape.legs + 1
      ? map.guide
      : undefined;
  const [picked, setPicked] = useState<number[]>([]);
  const [layer, setLayer] = useState<Layer>('ground');
  const [last, setLast] = useState<number | null>(null);
  const [surveying, setSurveying] = useState(false);
  // The player's own walk of the riddle: the corners they tapped, in order.
  // On a real day the game never draws the answer; the player does.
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

  // The trail's end can take a stake once the walk is whole. On a papers
  // day a free trace ends beside the lode, not on it: no stake there.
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
    ...(guiding && miss && miss.cell !== traceEnd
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

  return (
    <>
      <Riddle
        // Once a first walk is done the riddle has done its work: it folds
        // away, and the map keeps the room for the other two claims.
        key={guide && walkOver ? 'walked' : 'riddle'}
        folded={guide !== undefined && walkOver}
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
        />
      </div>

      {coach && !surveying && (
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
      )}

      <section className="card ledger" aria-label="Your claims">
        <p className="card-head">
          <span>
            Your claims
            {filers !== undefined && ` · ${filers} filed today`}
          </span>
          <span>
            {picks.length} of {need} staked
          </span>
        </p>
        <Rows rows={rows} pickable />
      </section>

      {surveying ? (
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
            {!coach && `${traceTip(trace.length, miss !== null)} `}
            {!guiding && trace.length > 0 && (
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
            layer === 'crowd' ? (
              <span>
                {filers === undefined
                  ? 'Diggers on each plot so far.'
                  : filers === 0
                    ? 'Townsfolk on each plot so far; players join as they file.'
                    : `Diggers on each plot so far: townsfolk and ${filers === 1 ? 'one player' : `${filers} players`}.`}{' '}
                The Mother Lode’s own work by night and pitch no tents.
              </span>
            ) : surveyLine ? (
              <span className="report">{surveyLine}</span>
            ) : (
              !coach && <span>{hint}</span>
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

      <footer className="controls">
        {(layers || map.camps) && (
          <div
            className="seg"
            role="group"
            aria-label="Evidence shown on the map"
          >
            <button
              aria-pressed={layer === 'ground'}
              onClick={() => setLayer('ground')}
            >
              Ground
            </button>
            {layers && (
              <button
                aria-pressed={layer === 'assay'}
                onClick={() => setLayer('assay')}
              >
                Assays
              </button>
            )}
            {map.camps && (
              <button
                aria-pressed={layer === 'crowd'}
                onClick={() => setLayer('crowd')}
              >
                Crowd
              </button>
            )}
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
              if (papersEnd && trace.length > 1 && layers) setLayer('assay');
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
              onFile(picks);
            }}
          >
            {full ? cta : `Stake ${need - picks.length} more`}
          </button>
        )}
      </footer>
      {onSurvey && !survey && !surveying && (
        <button
          className="link under"
          onClick={() => {
            setLast(null);
            setTracing(false);
            setMiss(null);
            setSurveying(true);
          }}
        >
          {surveyNew && <span className="new-tag">New</span>}
          Send a surveyor instead of one claim
        </button>
      )}
    </>
  );
};

type FiledProps = {
  state: StateResponse;
  /** Claims filed just now: dig the gold up with a flourish. On a later visit it is simply there. */
  fresh: boolean;
  busy: boolean;
  onPlant: (cell: number, phrase: number) => void;
  onYesterday: () => void;
  onShare: () => void;
  onBadge: () => void;
};

/**
 * After filing: the gold under your own plots is dug up at once. Only the
 * split stays secret until midnight, because more diggers may still come.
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
  // The sign choices open under the map: bring them clear of the buttons.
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
  // What you would take if nobody else joined: today's best case for the split.
  const canSign = state.me.days > SIGNS_AFTER;
  const isLode = (i: number): boolean =>
    state.myLode && (gold[i] ?? 0) >= LODE_MIN;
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
  // The dig can be heard: a knock for each plot, a ring for gold, the stamp.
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
  // The split as it stands, worked out in the open: gold, divided by
  // everyone on the plot so far, is your share. The cap shows where it bites.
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
  const canShare =
    !reveal.practice && (myHaul !== null || sheriff !== null) && !reveal.shared;
  const next = toNextTitle(gold);
  const foundLode = myPicks?.includes(map.lode) ?? false;
  const shownHaul = useCountUp(
    sheriff ? sheriff.wage + sheriff.bounty : (myHaul ?? 0)
  );
  // The day's story, told first: did the place held at filing survive the
  // late diggers? "Jumped" only when someone really dug this player's plot.
  const before =
    reveal.filedRank ?? (reveal.practice ? null : filedRank(reveal.day));
  const beforeOf = reveal.filedOf;
  const jump = jumpOf(reveal);
  // Both places carry their field, so last of 6 to last of 14 reads true.
  const from =
    before === null
      ? ''
      : `${ordinal(before)}${beforeOf ? ` of ${beforeOf}` : ''}`;
  const to = myRank === null ? '' : `${ordinal(myRank)} of ${reveal.field}`;
  const story =
    before === null || myRank === null || sheriff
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
  // Under it, the people: who jumped the claim, or who shared a plot.
  const beside = [...reveal.sharers].sort(
    (a, b) => b.names.length - a.names.length
  )[0];
  const grudge = jump
    ? reveal.practice
      ? `u/${jump.names[0] ?? ''}${jump.names.length > 1 ? ` and ${jump.names.length - 1} more` : ''} dug ${plotLabel(jump.cell)} after dawn${jump.before - jump.after > 2 ? `: your share fell from ${jump.before} to ${jump.after}` : ''}.`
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
  // Lies first: they are the news.
  const shown = [...signs]
    .sort((a, b) => Number(a.truthful) - Number(b.truthful) || b.dug - a.dug)
    .slice(0, 3);
  // The split, worked out in the open: gold, divided by diggers, is your share.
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
                {reveal.practice && (
                  <p className="fine kicker">Had you filed at dawn:</p>
                )}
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
                  {shownHaul} gold{foundLode ? ' · Mother Lode!' : ''}
                </p>
                {myRank !== null && (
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
  // NEW on the surveyor's link, for the first visit that shows it.
  const [surveyNew] = useState(() => !newsSeen('surveyor'));
  // The screen the Sheriff came back to after posting: it says so there, once.
  const [postedOn, setPostedOn] = useState<Screen | null>(null);
  const [sheet, setSheet] = useState<'tutorial' | 'key' | 'badge' | null>(null);
  // A comment is only posted after the player has read it.
  const [preview, setPreview] = useState<{
    text: string;
    post: () => Promise<void>;
  } | null>(null);
  // First-dig tips. The full guide stays one tap away on the "?" button.
  const [coach, setCoach] = useState(() => !tutorialSeen());

  /**
   * In Reddit's frame, Reddit's own toast says it, off the game page. Outside
   * Reddit only errors get a toast: a success already shows on the card
   * (the sign appears, Share turns to Shared), so a toast would only cover it.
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
        // An old post shows how your dig went that day, then leads into today's.
        // If you did not dig it, the old results mean nothing to you: go straight to today.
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
        // A returning player sees how yesterday's dig went before staking today.
        // Only once per day: a reload goes straight to today's map.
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
  // So does the surveyor's tag, which sits on its own link.
  const surveyOnScreen =
    screen.at === 'stake' && (state?.me.days ?? 0) >= SURVEY_AFTER;
  useEffect(() => {
    if (surveyOnScreen) markNewsSeen('surveyor');
  }, [surveyOnScreen]);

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
  // Each new idea arrives alone, the first day it is really there to use.
  const fresh = (
    [
      [
        'assays',
        true,
        'Assay papers. Tap Assays to read each plot’s gold on paper. A ringed seal with a tick is honest; a red blot is forged.',
      ],
      [
        'signs',
        // From the day a player can plant their own sign once they file.
        me.days >= SIGNS_AFTER,
        state.signs.length > 0
          ? 'Signs. Tap a board to read another player’s sign; they may lie. After you file today, plant your own.'
          : 'Signs. After you file today, plant one on any plot for the next diggers. Truth or lie: your honesty is on record.',
      ],
    ] as const
  ).find(
    // Seen means seen on an earlier visit: the hint on screen now stays put.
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
            help={help}
          />
          <Staking
            map={state.practiceMap}
            hint="Stake three plots. Gold in a plot is split between everyone who digs it."
            // Ground only, unless the riddle itself needs the assay papers.
            layers={state.practiceMap.assayClue}
            practice
            gloss
            coach={coach}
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
        </>
      )}

      {screen.at === 'stake' && (
        <>
          <Header
            day={map.day}
            sheriff={map.sheriff}
            streak={me.streak}
            help={help}
          />
          <Staking
            map={map}
            hint={
              news ? (
                <>
                  <span className="new-tag">New</span>
                  {news}
                </>
              ) : state.players === 0 ? (
                `You are first on the land: ${LOCALS} townsfolk already dig. ${countdown(state.msLeft)} left.`
              ) : (
                `${state.players === 1 ? '1 prospector has' : `${state.players} prospectors have`} filed today. Crowded plots pay little. ${countdown(state.msLeft)} left.`
              )
            }
            layers
            filers={state.players}
            coach={coach}
            onCoachDone={endCoach}
            cta="File claims"
            busy={busy}
            need={state.claimsNeeded}
            // A first real day starts with Plain words on, like the practice.
            gloss={me.days === 0}
            signs={me.days >= SIGNS_AFTER ? state.signs : []}
            survey={state.mySurvey}
            surveyNew={surveyNew}
            onSurvey={
              me.days >= SURVEY_AFTER
                ? (cell) =>
                    void run(async () => {
                      const res = await postSurvey(cell);
                      // Used once is learned: no need for the hint again.
                      markNewsSeen('surveyor');
                      setState({
                        ...state,
                        mySurvey: {
                          cell: res.cell,
                          gold: res.gold,
                          atLeast: res.atLeast,
                        },
                        claimsNeeded: CLAIMS_PER_DAY - 1,
                      });
                    })
                : undefined
            }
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
          // A try-out of the Sheriff's desk, on a map of its own: nothing is
          // posted. Not from the practice dig, whose stakes would be lost.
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
