import './index.css';

import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type {
  DeskResponse,
  Reveal,
  SignView,
  StateResponse,
} from '../shared/api';
import { PHRASES } from '../shared/signs';
import { DEFAULT_SHERIFF, LODE_GOLD } from '../shared/map';
import {
  CLAIMS_PER_DAY,
  plotLabel,
  type PublicMap,
  type PublicPlot,
} from '../shared/types';
import { titleFor, toNextTitle } from '../shared/titles';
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
import { MapKey, Tutorial } from './Guide';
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

type Help = { onGuide: () => void; onKey: () => void };

const LOOK_WORDS = ['bare rock', 'a few flecks', 'good colour', 'glittering'];

const describe = (cell: number, plot: PublicPlot | undefined): string =>
  plot
    ? `Plot ${plotLabel(cell)}: ${LOOK_WORDS[plot.look] ?? 'unknown ground'}, assay ${plot.assayLo}–${plot.assayHi}.`
    : '';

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
        {tag ?? `Day ${day}`} &middot; Sheriff{' '}
        {sheriff === DEFAULT_SHERIFF ? sheriff : `u/${sheriff}`}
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

const Riddle = ({ lines }: { lines: string[] }) => {
  const [open, setOpen] = useState(true);
  return (
    <section className="riddle">
      <button
        className="riddle-head"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <span>The Sheriff&rsquo;s riddle</span>
        <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      {open && (
        <p className="verse">
          {lines.map((line, i) => (
            <span key={i}>{line}</span>
          ))}
        </p>
      )}
    </section>
  );
};

/**
 * One short tip at a time for a first dig, chosen by what the player has done
 * so far. Replaces a wall of rules: each tip appears when it becomes useful.
 */
const coachTip = (
  picks: number,
  need: number,
  layer: Layer,
  cta: string
): string => {
  if (picks === 0)
    return 'Read the riddle above, then tap any plot on the map to stake a claim.';
  if (picks === 1)
    return 'Gold in a plot is split between everyone who digs it, and thirty locals dig too. A quiet plot can pay more than a rich, crowded one.';
  if (picks < need)
    return layer === 'ground'
      ? 'Tap Assays below to see each plot’s gold on paper. A smudged seal means a forged paper.'
      : 'Where the riddle ends lies the Mother Lode: 200 gold. Its ground looks like any other plot.';
  return `Ready. Tap ${cta}. To move a stake, tap it again to pull it.`;
};

type StakingProps = {
  map: PublicMap;
  hint: string;
  /** Show step-by-step tips for a first dig. */
  coach: boolean;
  onCoachDone: () => void;
  cta: string;
  busy: boolean;
  /** Claims to stake: three, or two after a survey. */
  need: number;
  signs: readonly SignView[];
  survey: { cell: number; gold: number } | null;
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
        marks: [{ cell: survey.cell, label: `${survey.gold} gold` }],
      }
    : undefined;

  return (
    <>
      <Riddle lines={map.riddle} />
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
          <span>{coachTip(picks.length, need, layer, cta)}</span>
          <button className="link" onClick={onCoachDone}>
            No more tips
          </button>
        </p>
      )}

      {surveying ? (
        <div className="note ask" aria-live="polite">
          {last === null ? (
            <span>
              Tap the plot to survey. You learn its true gold, and stake one
              claim fewer.
            </span>
          ) : (
            <span>
              Survey plot {plotLabel(last)}? You will stake {need - 1} claims
              today instead of {need}.
            </span>
          )}
          <span className="row center">
            {last !== null && onSurvey && (
              <button
                className="link"
                disabled={busy}
                onClick={() => {
                  onSurvey(last);
                  setSurveying(false);
                }}
              >
                Yes, survey {plotLabel(last)}
              </button>
            )}
            <button className="link" onClick={() => setSurveying(false)}>
              Cancel
            </button>
          </span>
        </div>
      ) : (
        <p className="note" aria-live="polite">
          {last === null ? (
            coach ? null : (
              hint
            )
          ) : (
            <>
              <span>
                {full && !picks.includes(last)
                  ? `${need} stakes are down. Pull one to move it.`
                  : describe(last, map.plots[last])}
              </span>
              <SignLines signs={signs} cell={last} />
            </>
          )}
          {survey && last === null && (
            <span className="sign-line">
              Your surveyor found {survey.gold} gold under{' '}
              {plotLabel(survey.cell)}.
            </span>
          )}
        </p>
      )}

      <footer className="controls">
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
          <button
            aria-pressed={layer === 'assay'}
            onClick={() => setLayer('assay')}
          >
            Assays
          </button>
        </div>
        <button
          className="cta"
          disabled={!full || busy}
          onClick={() => onFile(picks)}
        >
          {full ? cta : `Stake ${need - picks.length} more`}
        </button>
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
  busy: boolean;
  onPlant: (cell: number, phrase: number) => void;
  onYesterday: () => void;
};

/**
 * After filing: the gold under your own plots is dug up at once. Only the
 * split stays secret until midnight, because more diggers may still come.
 */
const Filed = ({ state, busy, onPlant, onYesterday }: FiledProps) => {
  const [cell, setCell] = useState<number | null>(null);
  const [phrase, setPhrase] = useState(0);
  const mine = state.signs.find((s) => s.mine);
  const picks = state.myPicks ?? [];
  const gold = state.myGold ?? [];
  const crowd = state.crowd ?? [];
  const total = gold.reduce((a, b) => a + b, 0);
  // What you would take if nobody else joined: today's lower bound on the split.
  const share = Math.round(
    picks.reduce(
      (sum, _, i) => sum + (gold[i] ?? 0) / Math.max(1, crowd[i] ?? 1),
      0
    )
  );
  const canSign = state.me.days > SIGNS_AFTER;
  const found = picks.map((c, i) => ({
    cell: c,
    gold: gold[i] ?? 0,
    lode: state.myLode && (gold[i] ?? 0) === LODE_GOLD,
  }));

  return (
    <>
      <div className="map-wrap">
        <MapView
          map={state.map}
          layer="ground"
          picks={picks}
          signs={canSign ? state.signs : []}
          onTap={canSign ? setCell : undefined}
          found={found}
        />
      </div>
      <section className="result card">
        <p className={state.myLode ? 'big lode' : 'big'}>
          {state.myLode
            ? 'Mother Lode!'
            : total === 0
              ? 'Bare rock.'
              : `${total} gold in the ground`}
        </p>
        <p className="line">
          {picks.map((c, i) => (
            <span key={c}>
              {plotLabel(c)} <strong>{gold[i] ?? 0}</strong>
              <span className="muted"> ÷{crowd[i] ?? 1}</span>
            </span>
          ))}
        </p>
        <p className="fine">
          Split so far: <strong>{share} gold</strong> to you. More diggers may
          join before the split at midnight UTC, in {countdown(state.msLeft)}.
        </p>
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
              <div className="chips">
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
          <button className="cta ghost" disabled={busy} onClick={onYesterday}>
            Yesterday&rsquo;s results
          </button>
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
  busy: boolean;
  onShare: () => void;
};

/** One-glance result: haul, rank, lode. Everything else sits behind "Details". */
const RevealView = ({ reveal, action, gold, busy, onShare }: RevealProps) => {
  const [details, setDetails] = useState(false);
  const canShare = !reveal.practice && reveal.myHaul !== null && !reveal.shared;
  const next = toNextTitle(gold);
  const { map, counts, myHaul, myRank, myPicks, players, top, solved, signs } =
    reveal;
  const foundLode = myPicks?.includes(map.lode) ?? false;
  // Lies first: they are the news.
  const shown = [...signs]
    .sort((a, b) => Number(a.truthful) - Number(b.truthful) || b.dug - a.dug)
    .slice(0, 3);
  return (
    <>
      <div className="map-wrap">
        <MapView
          map={map}
          layer="ground"
          picks={myPicks ?? []}
          truth={{ map, counts }}
        />
      </div>
      <section className="result card">
        {myHaul !== null ? (
          <>
            <p className={foundLode ? 'big lode pop' : 'big pop'}>
              {myHaul} gold{foundLode ? ' · Mother Lode!' : ''}
            </p>
            <p className="line">
              {myRank !== null && players > 0 ? (
                <span>
                  Rank {myRank} of {players}
                </span>
              ) : (
                <span>Practice: not ranked</span>
              )}
              <span>
                {solved} found the lode at {plotLabel(map.lode)}
              </span>
            </p>
          </>
        ) : (
          <>
            <p className="big">No claims that day</p>
            <p className="line">
              <span>
                {solved} found the lode at {plotLabel(map.lode)}
              </span>
            </p>
          </>
        )}
        {!reveal.practice && (
          <p className="fine">
            <strong>{titleFor(gold)}</strong> &middot; {gold} gold lifetime
            {next ? ` · ${next.need} to ${next.name}` : ''}
          </p>
        )}
        <button
          className="link"
          aria-expanded={details}
          onClick={() => setDetails(!details)}
        >
          {details ? 'Hide details' : 'Details'}
        </button>
        {details && (
          <div className="details">
            <p className="fine">{reveal.headline}</p>
            <p className="fine">
              Big number: gold in the plot. &divide;: how many dug there. The
              star is the Mother Lode; the dotted trail is the riddle&rsquo;s
              answer.
            </p>
            {reveal.sheriffTake !== null && (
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
            {shown.length > 0 && (
              <ul className="verdicts">
                {shown.map((s) => (
                  <li key={s.name}>
                    <strong>{s.truthful ? 'True' : 'A lie'}:</strong> u/{s.name}{' '}
                    wrote &ldquo;{phraseText(s.phrase)}&rdquo; on{' '}
                    {plotLabel(s.cell)}
                    {s.dug > 0 ? ` · ${s.dug} dug there` : ''}
                  </li>
                ))}
              </ul>
            )}
            {top.length > 0 && (
              <ol className="top">
                {top.map((row) => (
                  <li key={row.name}>
                    <span>u/{row.name}</span>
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
  | { at: 'filed' }
  | { at: 'badge' }
  | { at: 'desk'; desk: DeskResponse; back: Screen }
  | {
      at: 'reveal';
      reveal: Reveal;
      next: 'stake' | 'filed' | 'badge' | 'live';
    };

export const App = () => {
  const [state, setState] = useState<StateResponse | null>(null);
  const [screen, setScreen] = useState<Screen>({ at: 'loading' });
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'tutorial' | 'key' | null>(null);
  // First-dig tips. The full guide stays one tap away on the "?" button.
  const [coach, setCoach] = useState(() => !tutorialSeen());

  const fail = (error: unknown) =>
    setToast(error instanceof Error ? error.message : 'Something went wrong.');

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
        const yesterday = await fetchReveal(s.today - 1).catch(() => null);
        setScreen(
          yesterday?.myPicks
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
  const duty = state.duty;
  const showBanner =
    duty !== null && screen.at !== 'desk' && screen.at !== 'practice';

  return (
    <main className="shell">
      {showBanner && duty && (
        <button className="badge" disabled={busy} onClick={openDesk}>
          <span aria-hidden="true">{'★'}</span>{' '}
          {duty.submitted
            ? `Your map for Day ${duty.day} is posted. Tap to edit it.`
            : `You struck richest. Tap to hide the gold for Day ${duty.day}.`}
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
            setToast(`Posted. Day ${day} is yours.`);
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
          <section className="result card">
            <p className="big">&#9733; You wear the badge</p>
            <p className="fine">
              {state.players} prospector{state.players === 1 ? ' is' : 's are'}{' '}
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
            tag={'Practice dig · yesterday’s map'}
            help={help}
          />
          <Staking
            map={state.practiceMap}
            hint="Tap 3 plots. Gold in a plot is split between everyone who digs it."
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
                });
                endCoach();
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
            hint={`Tap ${state.claimsNeeded} plots. Crowded plots pay little. ${countdown(state.msLeft)} left today.`}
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
                      setState({
                        ...state,
                        mySurvey: { cell: res.cell, gold: res.gold },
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
                setScreen({ at: 'filed' });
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
            busy={busy}
            onYesterday={showYesterday}
            onPlant={(cell, phrase) =>
              void run(async () => {
                const res = await postSign(cell, phrase);
                setState({ ...state, signs: [...state.signs, res.sign] });
                setToast('Sign planted.');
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
              screen.reveal.practice
                ? 'Practice dig · results'
                : `Day ${screen.reveal.day} · results`
            }
            help={help}
          />
          <RevealView
            reveal={screen.reveal}
            gold={me.lifetime}
            busy={busy}
            onShare={() =>
              void run(async () => {
                if (screen.at !== 'reveal') return;
                await postShare(screen.reveal.day);
                setScreen({
                  ...screen,
                  reveal: { ...screen.reveal, shared: true },
                });
                setToast('Posted to the comments.');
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
      {sheet === 'key' && <MapKey onClose={() => setSheet(null)} />}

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
