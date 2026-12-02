import './index.css';

import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { DeskResponse, Reveal, SignView, StateResponse } from '../shared/api';
import { PHRASES } from '../shared/signs';
import { CLAIMS_PER_DAY, plotLabel, type PublicMap, type PublicPlot } from '../shared/types';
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
  sign.total === 0 ? 'new in town' : `${sign.honest} of ${sign.total} signs true`;

/** The signs standing on one plot, each with its author's record. */
const SignLines = ({ signs, cell }: { signs: readonly SignView[]; cell: number }) => {
  const here = signs.filter((s) => s.cell === cell);
  if (here.length === 0) return null;
  return (
    <>
      {here.slice(0, 2).map((s) => (
        <span className="sign-line" key={s.name}>
          &ldquo;{phraseText(s.phrase)}&rdquo; &mdash; u/{s.name} ({record(s)})
        </span>
      ))}
      {here.length > 2 && <span className="sign-line">and {here.length - 2} more signs</span>}
    </>
  );
};

const Header = ({ day, sheriff, streak, tag, help }: { day: number; sheriff: string; streak: number; tag?: string; help: Help }) => (
  <header className="bar">
    <div>
      <h1>Claim Jumper</h1>
      <p className="sub">
        {tag ?? `Day ${day}`} &middot; Sheriff: {sheriff}
      </p>
    </div>
    <div className="bar-side">
      {streak > 0 && (
        <p className="streak" aria-label={`${streak} day streak`}>
          <strong>{streak}</strong> day{streak === 1 ? '' : 's'} running
        </p>
      )}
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
      <button className="riddle-head" onClick={() => setOpen(!open)} aria-expanded={open}>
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
const coachTip = (picks: number, need: number, layer: Layer, cta: string): string => {
  if (picks === 0) return 'Read the riddle above, then tap any plot on the map to stake a claim.';
  if (picks === 1)
    return 'Gold in a plot is split between everyone who digs it, and thirty locals dig too. A quiet plot can pay more than a rich, crowded one.';
  if (picks < need)
    return layer === 'ground'
      ? 'Tap Assays below to see each plot’s gold on paper. A smudged seal means a forged paper.'
      : 'Where the riddle ends lies the Mother Lode: 120 gold, under poor-looking ground.';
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
  /** Absent on the practice dig, where there is nothing to survey. */
  onSurvey?: ((cell: number) => void) | undefined;
  onFile: (picks: number[]) => void;
};

/** Pick plots on a map. Used for both the practice dig and the real one. */
const Staking = ({ map, hint, coach, onCoachDone, cta, busy, need, signs, survey, onSurvey, onFile }: StakingProps) => {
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
    setPicked(picks.includes(cell) ? picks.filter((p) => p !== cell) : full ? picks : [...picks, cell]);
  };

  const plan: Plan | undefined = survey
    ? { path: [], lode: null, marks: [{ cell: survey.cell, label: `${survey.gold} gold` }] }
    : undefined;

  return (
    <>
      <Riddle lines={map.riddle} />
      <div className="map-wrap">
        <MapView map={map} layer={layer} picks={picks} onTap={tap} signs={signs} plan={plan} />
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
            <span>Tap the plot to survey. You learn its true gold, and stake one claim fewer.</span>
          ) : (
            <span>Survey plot {plotLabel(last)}? You will stake {need - 1} claims today instead of {need}.</span>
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
            coach ? null : hint
          ) : (
            <>
              <span>
                {full && !picks.includes(last) ? `${need} stakes are down. Pull one to move it.` : describe(last, map.plots[last])}
              </span>
              <SignLines signs={signs} cell={last} />
            </>
          )}
          {survey && last === null && (
            <span className="sign-line">
              Your surveyor found {survey.gold} gold under {plotLabel(survey.cell)}.
            </span>
          )}
        </p>
      )}

      <footer className="controls">
        <div className="seg" role="group" aria-label="Evidence shown on the map">
          <button aria-pressed={layer === 'ground'} onClick={() => setLayer('ground')}>
            Ground
          </button>
          <button aria-pressed={layer === 'assay'} onClick={() => setLayer('assay')}>
            Assays
          </button>
        </div>
        <button className="cta" disabled={!full || busy} onClick={() => onFile(picks)}>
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

/** After filing: the locked map, and the chance to plant one sign. */
const Filed = ({ state, busy, onPlant, onYesterday }: FiledProps) => {
  const [cell, setCell] = useState<number | null>(null);
  const [phrase, setPhrase] = useState(0);
  const mine = state.signs.find((s) => s.mine);

  return (
    <>
      <Riddle lines={state.map.riddle} />
      <div className="map-wrap">
        <MapView map={state.map} layer="ground" picks={state.myPicks ?? []} signs={state.signs} onTap={setCell} />
      </div>
      <section className="result">
        <p className="haul">Claims filed. The gold is revealed in {countdown(state.msLeft)}.</p>
        {state.myPicks && state.crowd && (
          <ul className="crowd" aria-label="Diggers on your plots so far">
            {state.myPicks.map((pick, i) => {
              const n = state.crowd?.[i] ?? 1;
              return (
                <li key={pick}>
                  <strong>{plotLabel(pick)}</strong>
                  <span>
                    {n === 1 ? 'Only you so far' : `${n} digging so far`}
                    {n >= 5 ? ' · crowded' : n <= 2 ? ' · quiet' : ''}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <p className="fine">
          Each plot&rsquo;s gold is split by everyone who digs it. More diggers may arrive before midnight UTC.
          {state.me.streak > 0 ? ` Streak: ${state.me.streak} day${state.me.streak === 1 ? '' : 's'}.` : ''}
        </p>
        {mine ? (
          <p className="fine">
            Your sign on {plotLabel(mine.cell)} reads &ldquo;{phraseText(mine.phrase)}&rdquo;. Come back tomorrow to see who believed it.
          </p>
        ) : cell === null ? (
          <p className="fine">Plant one sign for those who dig after you. Tell the truth, or do not. Tap a plot to begin.</p>
        ) : (
          <>
            <p className="fine">
              Sign for plot {plotLabel(cell)}. It carries your name and cannot be moved.
            </p>
            <div className="chips">
              {PHRASES.map((p, i) => (
                <button key={p.text} aria-pressed={phrase === i} onClick={() => setPhrase(i)}>
                  {p.text}
                </button>
              ))}
            </div>
          </>
        )}
        {cell !== null && (
          <p className="fine">
            <SignLines signs={state.signs} cell={cell} />
          </p>
        )}
      </section>
      <footer className="controls">
        {!mine && cell !== null ? (
          <button className="cta wide" disabled={busy} onClick={() => onPlant(cell, phrase)}>
            Plant sign on {plotLabel(cell)}
          </button>
        ) : (
          <button className="cta wide ghost" disabled={busy} onClick={onYesterday}>
            See yesterday&rsquo;s dig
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

const RevealView = ({ reveal, action, gold, busy, onShare }: RevealProps) => {
  const canShare = !reveal.practice && reveal.myHaul !== null && !reveal.shared;
  const next = toNextTitle(gold);
  const { map, counts, myHaul, myRank, myPicks, players, top, solved, signs } = reveal;
  const foundLode = myPicks?.includes(map.lode) ?? false;
  // Lies first: they are the news.
  const shown = [...signs].sort((a, b) => Number(a.truthful) - Number(b.truthful) || b.dug - a.dug).slice(0, 3);
  return (
    <>
      <p className="headline">{reveal.headline}</p>
      <div className="map-wrap">
        <MapView map={map} layer="ground" picks={myPicks ?? []} truth={{ map, counts }} />
      </div>
      <section className="result">
        {myHaul !== null ? (
          <p className="haul">
            You hauled <strong>{myHaul}</strong> gold
            {myRank !== null && players > 0 ? ` · rank ${myRank} of ${players}` : ''}
            {foundLode ? ' · you found the Mother Lode' : ''}
          </p>
        ) : (
          <p className="haul">You staked no claims that day.</p>
        )}
        {!reveal.practice && (
          <p className="fine">
            <strong>{titleFor(gold)}</strong> · {gold} gold lifetime
            {next ? ` · ${next.need} more to ${next.name}` : ''}. Your title shows as flair in the subreddit.
          </p>
        )}
        <p className="fine">
          Big number: gold in the plot. &divide;: how many dug there. The star marks the Mother Lode; {solved} found it. The dotted trail is the riddle&rsquo;s answer.
        </p>
        {reveal.sheriffTake !== null && (
          <p className="fine">
            Sheriff u/{map.sheriff} took <strong>{reveal.sheriffTake}</strong> gold in bounties for this map.
          </p>
        )}
        {reveal.nextSheriff && (
          <p className="fine">
            u/{reveal.nextSheriff.name} struck richest and hides the gold on Day {reveal.nextSheriff.day}.
          </p>
        )}
        {shown.length > 0 && (
          <ul className="verdicts">
            {shown.map((s) => (
              <li key={s.name}>
                <strong>{s.truthful ? 'True' : 'A lie'}:</strong> u/{s.name} wrote &ldquo;{phraseText(s.phrase)}&rdquo; on {plotLabel(s.cell)}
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
      </section>
      {(action || canShare || reveal.shared) && (
        <footer className="controls">
          {(canShare || reveal.shared) && (
            <button className="cta ghost" disabled={busy || reveal.shared} onClick={onShare}>
              {reveal.shared ? 'Shared' : 'Share to comments'}
            </button>
          )}
          {action && (
            <button className="cta wide" onClick={action.run}>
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
  | { at: 'reveal'; reveal: Reveal; next: 'stake' | 'filed' | 'live' };

export const App = () => {
  const [state, setState] = useState<StateResponse | null>(null);
  const [screen, setScreen] = useState<Screen>({ at: 'loading' });
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'tutorial' | 'key' | null>(null);
  // First-dig tips. The full guide stays one tap away on the "?" button.
  const [coach, setCoach] = useState(() => !tutorialSeen());

  const fail = (error: unknown) => setToast(error instanceof Error ? error.message : 'Something went wrong.');

  const load = useCallback(async () => {
    try {
      const s = await fetchState();
      setState(s);
      if (!s.open) {
        // An old post shows how its day ended, then leads straight into today's dig.
        setScreen({ at: 'reveal', reveal: await fetchReveal(s.postDay), next: 'live' });
      } else if (s.iAmSheriff) {
        setScreen({ at: 'badge' });
      } else if (s.myPicks) {
        setScreen({ at: 'filed' });
      } else if (s.practiceMap) {
        setScreen({ at: 'practice' });
      } else {
        // A returning player sees how yesterday's dig went before staking today.
        const yesterday = await fetchReveal(s.today - 1).catch(() => null);
        setScreen(yesterday?.myPicks ? { at: 'reveal', reveal: yesterday, next: 'stake' } : { at: 'stake' });
      }
    } catch (error) {
      setScreen({ at: 'error', message: error instanceof Error ? error.message : 'Could not load the map.' });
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
        <p className="center">{screen.at === 'error' ? screen.message : 'Unrolling the survey map…'}</p>
      </main>
    );
  }

  const { map, me } = state;
  const showYesterday = () =>
    run(async () => {
      setScreen({ at: 'reveal', reveal: await fetchReveal(state.today - 1), next: state.myPicks ? 'filed' : 'stake' });
    });
  const openDesk = () =>
    run(async () => {
      setScreen({ at: 'desk', desk: await fetchDesk(), back: screen });
    });
  const help: Help = { onGuide: () => setSheet('tutorial'), onKey: () => setSheet('key') };
  const closeTutorial = () => setSheet(null);
  const endCoach = () => {
    markTutorialSeen();
    setCoach(false);
  };
  const duty = state.duty;
  const showBanner = duty !== null && screen.at !== 'desk' && screen.at !== 'practice';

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
          <Header day={map.day} sheriff={map.sheriff} streak={me.streak} help={help} />
          <Riddle lines={map.riddle} />
          <div className="map-wrap">
            <MapView map={map} layer="ground" picks={[]} signs={state.signs} />
          </div>
          <section className="result">
            <p className="haul">You wear the badge today.</p>
            <p className="fine">
              You hid this gold, so you cannot dig it. {state.players} prospector{state.players === 1 ? ' is' : 's are'} on your map. You earn a bounty for every claim your tricks catch, and more if nobody finds the Mother Lode. Results in {countdown(state.msLeft)}.
            </p>
          </section>
          <footer className="controls">
            <button className="cta wide ghost" disabled={busy} onClick={showYesterday}>
              See yesterday&rsquo;s dig
            </button>
          </footer>
        </>
      )}

      {screen.at === 'practice' && state.practiceMap && (
        <>
          <Header day={state.practiceMap.day} sheriff={state.practiceMap.sheriff} streak={0} tag={'Practice dig · yesterday’s map'} help={help} />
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
                setScreen({ at: 'reveal', reveal: await postPractice(picks), next: 'stake' });
                endCoach();
              })
            }
          />
        </>
      )}

      {screen.at === 'stake' && (
        <>
          <Header day={map.day} sheriff={map.sheriff} streak={me.streak} help={help} />
          <Staking
            map={map}
            hint={`Tap ${state.claimsNeeded} plots. Crowded plots pay little. ${countdown(state.msLeft)} left today.`}
            coach={coach}
            onCoachDone={endCoach}
            cta="File claims"
            busy={busy}
            need={state.claimsNeeded}
            signs={state.signs}
            survey={state.mySurvey}
            onSurvey={(cell) =>
              void run(async () => {
                const res = await postSurvey(cell);
                setState({ ...state, mySurvey: { cell: res.cell, gold: res.gold }, claimsNeeded: CLAIMS_PER_DAY - 1 });
              })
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
          <Header day={map.day} sheriff={map.sheriff} streak={me.streak} help={help} />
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
            tag={screen.reveal.practice ? 'Practice dig · results' : `Day ${screen.reveal.day} · results`} help={help} />
          <RevealView
            reveal={screen.reveal}
            gold={me.lifetime}
            busy={busy}
            onShare={() =>
              void run(async () => {
                if (screen.at !== 'reveal') return;
                await postShare(screen.reveal.day);
                setScreen({ ...screen, reveal: { ...screen.reveal, shared: true } });
                setToast('Posted to the comments.');
              })
            }
            action={
              screen.next === 'stake'
                ? { label: 'Stake today’s claims', run: () => setScreen({ at: 'stake' }) }
                : screen.next === 'filed'
                  ? { label: 'Back to today', run: () => setScreen({ at: 'filed' }) }
                  : {
                      label: 'Play today’s map',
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
        <Tutorial onClose={closeTutorial} last={screen.at === 'practice' ? 'Practice dig' : 'Start digging'} />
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
