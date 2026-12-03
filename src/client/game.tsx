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
import { LODE_MIN } from '../shared/map';
import { CAMP_WORDS, LODE_SHARE_CAP, shareOf } from '../shared/scoring';
import {
  CLAIMS_PER_DAY,
  plotLabel,
  type PublicMap,
  type PublicPlot,
} from '../shared/types';
import { titleFor, toNextTitle } from '../shared/titles';
import { filedShareText, shareText } from '../shared/share';
import { GLOSSES } from '../shared/riddle';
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

const Riddle = ({
  lines,
  folded,
  notes,
}: {
  lines: string[];
  folded?: boolean;
  /**
   * Plain-English notes on the frontier phrases, behind a switch: 'on' to
   * start with them shown (the practice dig), 'off' to leave the riddle
   * its bite. Absent: no switch.
   */
  notes?: 'on' | 'off';
}) => {
  // On a wide screen there is room to keep the riddle in view beside the map.
  const [open, setOpen] = useState(
    () => !folded || window.matchMedia('(min-width: 760px)').matches
  );
  const [walked, setWalked] = useState<number[]>([]);
  const [gloss, setGloss] = useState(notes === 'on');
  const intro = lines[0]?.endsWith(':') ? lines[0] : null;
  const verse = intro ? lines.slice(1) : lines;
  return (
    <section className="riddle">
      <div className="riddle-top">
        <button
          className="riddle-head"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          <span>The riddle</span>
          <span>{open ? 'tap a line to strike it off' : 'show'}</span>
        </button>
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
              <li key={i}>
                <button
                  aria-pressed={walked.includes(i)}
                  onClick={() =>
                    setWalked(
                      walked.includes(i)
                        ? walked.filter((w) => w !== i)
                        : [...walked, i]
                    )
                  }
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

/** Who a rank is counted against, so "of 14" one day and "of 6" the next makes sense. */
const FieldNote = ({ players, town }: { players: number; town: number }) => (
  <p className="fine field-note">
    {players} player{players === 1 ? '' : 's'} and {town} named townsfolk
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

/** Count a number up from zero, after a short wait for the map to settle. */
const useCountUp = (target: number, delay = 450, ms = 700): number => {
  const still =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [value, setValue] = useState(still ? target : 0);
  useEffect(() => {
    if (still) return;
    let frame = 0;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / ms));
      setValue(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, delay, ms, still]);
  return value;
};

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
  tents?: number
): string => {
  if (!plot) return '';
  const look = LOOK_WORDS[plot.look] ?? 'unknown ground';
  const camp =
    tents === undefined ? '' : ` · ${CAMP_WORDS[tents] ?? 'no tents'}`;
  return `${layers ? `${look} · assay ${plot.assayLo}–${plot.assayHi}` : look}${camp}`;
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
      ? 'Ends on the papers: walk it, tap Assays, then dig the neighbour whose ringed, ticked seal promises most. A red blot is forged.'
      : practice
        ? 'A warm-up on yesterday’s map. Follow the riddle and tap the plot where it ends.'
        : 'Follow the riddle across the map. Tap the plot where it ends.';
  if (picks === 1)
    return 'Two more. Gold is split between diggers: tap Crowd to see the town’s tents, and pick a plot with few.';
  if (picks < need)
    return `One more. The lode pays each finder at most ${LODE_SHARE_CAP}, so this pick counts.`;
  return `Ready. Tap ${cta}. Tap a stake again to pull it.`;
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
  onFile: (picks: number[]) => void;
};

/** Days of play before the surveyor and signs appear, so a first visit stays simple. */
const SURVEY_AFTER = 2;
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
  const [picked, setPicked] = useState<number[]>([]);
  const [layer, setLayer] = useState<Layer>('ground');
  const [last, setLast] = useState<number | null>(null);
  const [surveying, setSurveying] = useState(false);

  // A survey shrinks the day's claims, so drop any stake over the limit.
  const picks = picked.slice(0, need);
  const full = picks.length === need;

  const tap = (cell: number) => {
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

  const plan: Plan | undefined = survey
    ? {
        path: [],
        lode: null,
        marks: [
          {
            cell: survey.cell,
            label: `${survey.gold}${survey.atLeast ? '+' : ''} gold`,
          },
        ],
      }
    : surveying && last !== null
      ? { path: [], lode: null, marks: [{ cell: last, label: 'SURVEY?' }] }
      : undefined;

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
          main: evidence(map.plots[cell], layers, map.camps?.[cell]),
          tone: 'filled',
          onPull: () => setPicked(picks.filter((p) => p !== cell)),
        };
  });
  const surveyLine = survey ? surveyReport(survey) : null;

  const blocked = last !== null && full && !picks.includes(last);

  return (
    <>
      <Riddle lines={map.riddle} notes={gloss ? 'on' : 'off'} />
      <div className="map-wrap">
        <MapView
          map={map}
          layer={layer}
          picks={picks}
          onTap={tap}
          signs={signs}
          plan={plan}
          onSignTap={setLast}
        />
      </div>

      {coach && !surveying && (
        <p className="coach" aria-live="polite">
          <span>
            {coachTip(picks.length, need, cta, practice, map.assayClue)}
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
          {last === null ? (
            <span>
              Tap the plot to survey. You learn its gold, and stake one claim
              fewer.
            </span>
          ) : (
            <span>
              Survey plot {plotLabel(last)}? You will stake {need - 1} claims
              today instead of {need}.
            </span>
          )}
        </div>
      ) : (
        <p className="note" aria-live="polite">
          {surveyLine && <span className="report">{surveyLine}</span>}
          {last === null ? (
            layer === 'crowd' ? (
              <span>
                Tents are the townsfolk’s.{' '}
                {filers === undefined
                  ? 'Players'
                  : `${filers} player${filers === 1 ? ' has' : 's have'} filed today; they`}{' '}
                and riddle solvers pitch none, and show up at the split.
              </span>
            ) : (
              !coach && !surveyLine && <span>{hint}</span>
            )
          ) : blocked ? (
            <span>
              {need} stakes are down. Pull one with &times; to move it.
            </span>
          ) : (
            <>
              <span className="only-compact">
                {plotLabel(last)}:{' '}
                {evidence(map.plots[last], layers, map.camps?.[last])}
              </span>
              <SignLines signs={signs} cell={last} />
            </>
          )}
        </p>
      )}

      <footer className="controls">
        {surveying ? (
          // While surveying, the footer holds the survey's own two buttons.
          <>
            <button
              className="cta ghost"
              onClick={() => {
                setSurveying(false);
                setLast(null);
              }}
            >
              Cancel
            </button>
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
          </>
        ) : (
          <>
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
            <button
              className={full ? 'cta ready' : 'cta'}
              disabled={!full || busy}
              onClick={() => onFile(picks)}
            >
              {full ? cta : `Stake ${need - picks.length} more`}
            </button>
          </>
        )}
      </footer>
      {onSurvey && !survey && !surveying && (
        <button
          className="link under"
          onClick={() => {
            setLast(null);
            setSurveying(true);
          }}
        >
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
  const [phrase, setPhrase] = useState(0);
  const chipsRef = useRef<HTMLDivElement>(null);
  // The sign choices open under the map: bring them clear of the buttons.
  useEffect(() => {
    if (cell !== null)
      chipsRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [cell]);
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
          {capped
            ? ` · finder’s cap ${LODE_SHARE_CAP}`
            : lode
              ? ' · Mother Lode'
              : ''}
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
        />
      </div>
      <section className={fresh ? 'card' : 'card still'}>
        <span className="stamp" aria-hidden="true">
          Filed
        </span>
        <p className={state.myLode ? 'big lode shine' : 'big'}>
          {state.myLode
            ? 'Mother Lode!'
            : total === 0
              ? 'Bare rock'
              : `${total} gold struck`}
        </p>
        <p className="fine">
          {state.myLode
            ? 'You read the riddle right.'
            : 'No Mother Lode under these three. The riddle’s trail is drawn at midnight.'}
        </p>
        <Rows rows={rows} />
        {state.mySurvey && (
          <p className="fine report">{surveyReport(state.mySurvey)}</p>
        )}
        {state.standing && state.standing.rank > 0 && (
          <>
            <p className="line standing">
              <span>
                If the dig closed now:{' '}
                <strong>
                  {state.standing.tied ? 'tied ' : ''}
                  {ordinal(state.standing.rank)}
                </strong>{' '}
                of {state.standing.of}
              </span>
            </p>
            <FieldNote
              players={state.players}
              town={state.standing.of - state.players}
            />
            {state.standing.of > 1 && (
              <p className="fine podium">
                {state.standing.top.map((row, i) => (
                  <span key={row.name}>
                    {['🥇', '🥈', '🥉'][i]}{' '}
                    {row.name === state.me.username ? 'you' : who(row)}{' '}
                    {row.haul}
                  </span>
                ))}
              </p>
            )}
          </>
        )}
        <p className="fine">
          Your share so far: <strong>{share} gold</strong>. Shares shrink as
          more diggers join before the split at midnight UTC, in{' '}
          {countdown(state.msLeft)}.
        </p>
        <button className="link teaser" onClick={onBadge}>
          &#9733; Richest at midnight draws a map for the whole town. See how
        </button>
        {canSign &&
          (mine ? (
            <p className="fine">
              Your sign on {plotLabel(mine.cell)}: &ldquo;
              {phraseText(mine.phrase)}&rdquo;.
            </p>
          ) : cell === null ? (
            <p className="fine">
              Tap a plot to plant one sign for later diggers. Truth or lie: your
              name is on it.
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
            disabled={busy}
            onClick={() => onPlant(cell, phrase)}
          >
            Plant sign on {plotLabel(cell)}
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
  onShare: () => void;
  onBadge: () => void;
};

/** Who found the lode, players and townsfolk told apart. */
const finderLine = (reveal: Reveal): string => {
  const locals = Math.max(0, reveal.solved - reveal.finders);
  const players = `${reveal.finders} player${reveal.finders === 1 ? '' : 's'}`;
  const town = `${locals} local${locals === 1 ? '' : 's'}`;
  const who =
    reveal.finders > 0 && locals > 0
      ? `${players} and ${town}`
      : reveal.finders > 0
        ? players
        : locals > 0
          ? town
          : 'nobody';
  const you =
    reveal.practice && reveal.myPicks?.includes(reveal.map.lode)
      ? ', and you on practice'
      : '';
  return `Lode at ${plotLabel(reveal.map.lode)}, found by ${who}${you}`;
};

/** One-glance result: haul, rank, and the split worked out plot by plot. */
const RevealView = ({
  reveal,
  action,
  gold,
  showSigns,
  justPractised,
  busy,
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
  const shownHaul = useCountUp(sheriff ? sheriff.bounty : (myHaul ?? 0));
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
          <strong>{g}</strong> gold &divide; {n} digger{n === 1 ? '' : 's'}
          {capped ? ` · finder’s cap` : ''}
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
        />
      </div>
      <section className="card">
        {sheriff ? (
          <>
            <p className="big lode shine">&#9733; +{shownHaul} bounty</p>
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
          </>
        ) : myHaul !== null ? (
          <>
            <p className={foundLode ? 'big lode shine' : 'big'}>
              {shownHaul} gold{foundLode ? ' · Mother Lode!' : ''}
            </p>
            <Rows rows={rows} />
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
            {myRank !== null && (
              <FieldNote
                players={reveal.players + (reveal.practice ? 1 : 0)}
                town={reveal.field - reveal.players - (reveal.practice ? 1 : 0)}
              />
            )}
            {justPractised && (
              <button className="link teaser" onClick={onBadge}>
                &#9733; Win a real day and you draw tomorrow&rsquo;s map. See
                how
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
            <p className="fine">
              <strong>{titleFor(gold)}</strong> &middot; {gold} gold lifetime
              {next ? ` · ${next.need} to ${next.name}` : ''}
            </p>
            <p className="fine">{reveal.headline}</p>
            {reveal.sheriffTake !== null && !sheriff && (
              <p className="fine">
                Sheriff u/{map.sheriff} earned{' '}
                <strong>{reveal.sheriffTake}</strong> gold in bounties for this
                map.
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
  | { at: 'desk'; desk: DeskResponse; back: Screen }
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
        // Signs on the map to read, or the day a player may plant their own.
        me.days >= SIGNS_AFTER &&
          (state.signs.length > 0 || me.days > SIGNS_AFTER),
        state.signs.length > 0
          ? 'Signs from other players. Tap a board to read it. They may lie.'
          : 'Signs. After you file, plant one on any plot for the next diggers. Truth or lie: your honesty is on record.',
      ],
      [
        'surveyor',
        me.days >= SURVEY_AFTER && !state.mySurvey,
        'The surveyor. Trade one claim to learn a plot’s gold: see the link below.',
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
    (screen.at === 'filed' || screen.at === 'badge' || screen.at === 'stake');

  return (
    <main className="shell">
      {showBanner && duty && (
        <button className="badge" disabled={busy} onClick={openDesk}>
          <span aria-hidden="true">{'★'}</span> You struck richest. Tap to hide
          the gold for Day {duty.day}.
        </button>
      )}

      {screen.at === 'desk' && (
        <SheriffEditor
          day={screen.desk.day}
          sheriff={me.username ?? 'Sheriff'}
          initial={screen.desk.design}
          alreadyPosted={screen.desk.submitted}
          onClose={() => setScreen(screen.back)}
          onPosted={(day) => {
            setState({ ...state, duty: { day, submitted: true } });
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
              on your map. Every claim your tricks catch pays you a bounty, and
              the bounty joins your lifetime gold. Your streak carries on.
              Results in {countdown(state.msLeft)}.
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
            tag="Practice: yesterday’s map"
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
              ) : (
                `${state.players === 0 ? 'Nobody has' : state.players === 1 ? '1 prospector has' : `${state.players} prospectors have`} filed today. Crowded plots pay little. ${countdown(state.msLeft)} left.`
              )
            }
            layers
            filers={state.players}
            coach={coach}
            onCoachDone={endCoach}
            cta="File claims"
            busy={busy}
            need={state.claimsNeeded}
            signs={me.days >= SIGNS_AFTER ? state.signs : []}
            survey={state.mySurvey}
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
                text: filedShareText(map.day, state.myGold ?? [], state.myLode),
                post: async () => {
                  await postShare(map.day, 'filed');
                  setState({ ...state, sharedToday: true });
                },
              })
            }
            onPlant={(cell, phrase) =>
              void run(async () => {
                const res = await postSign(cell, phrase);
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
            streak={me.streak}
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
      {sheet === 'badge' && <BadgeSheet onClose={() => setSheet(null)} />}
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
            This comment will be posted from your Reddit account:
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
