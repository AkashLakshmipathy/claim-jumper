import '@fontsource/rye/latin-400.css';
import '@fontsource/im-fell-english/latin-400-italic.css';
import './index.css';

// Turn on entry animations only once frames are really being drawn.
requestAnimationFrame(() =>
  requestAnimationFrame(() => document.documentElement.classList.add('motion'))
);

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { StateResponse } from '../shared/api';
import { fetchState } from './api';
import { MapView } from './MapView';
import { riddleTease } from '../shared/riddle';
import { mapBy } from './credit';

/** 1st, 2nd, 3rd, 4th… */
const place = (n: number): string => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};

const open = (event: MouseEvent) => {
  try {
    requestExpandedMode(event, 'game');
  } catch {
    // Outside Reddit (local preview) there is no expanded mode.
    window.location.assign('game.html');
  }
};

export const Splash = () => {
  const [state, setState] = useState<StateResponse | null>(null);
  useEffect(() => {
    fetchState()
      .then(setState)
      .catch(() => setState(null));
  }, []);

  const label = !state
    ? 'Open the map'
    : !state.open
      ? // A closed day's post: your own result, or for anyone else today's map.
        state.myPicks
        ? 'See how your dig went'
        : 'Play today’s map'
      : state.iAmSheriff
        ? 'Watch your map'
        : state.myPicks
          ? 'View your claims'
          : state.dugYesterday
            ? 'See if you held'
            : 'Stake your claims';

  return (
    <main className="splash">
      {/* Today's map is the hook: a reader sees the game before tapping. */}
      <button
        className="splash-map"
        onClick={(e) => open(e.nativeEvent)}
        aria-label="Open today's map"
      >
        {state && (
          <MapView map={state.map} layer="ground" picks={state.myPicks ?? []} />
        )}
      </button>
      <div className="splash-text">
        <p className="sub">
          {state
            ? `Day ${state.postDay} · ${mapBy(state.map.sheriff)}`
            : 'A daily gold rush'}
        </p>
        <h1>Claim Jumper</h1>
        {state ? (
          <p className="pitch tease">
            &ldquo;{riddleTease(state.map.riddle)}&rdquo;
          </p>
        ) : (
          <p className="pitch">
            Solve the riddle. Stake three plots. Share the gold with whoever
            digs beside you.
          </p>
        )}
        <button className="cta" onClick={(e) => open(e.nativeEvent)}>
          {label}
        </button>
        {/* One line that gives a reason to tap: your own stake first, else the town's. */}
        {state && state.open && (
          <p className="fine">
            {state.iAmSheriff
              ? 'You’re the Sheriff today: your traps are set. See who walks into them.'
              : state.myPicks
                ? `${
                    state.myLode
                      ? 'You struck the Mother Lode'
                      : 'Your claims are filed'
                  }${
                    state.standing && state.standing.rank > 0
                      ? `: ${place(state.standing.rank)} so far. Will you hold it at midnight UTC?`
                      : '. The split comes at midnight UTC.'
                  }`
                : state.dugYesterday
                  ? 'Did you hold your place yesterday, or were you jumped?'
                  : state.me.streak > 0
                    ? `Your ${state.me.streak}-day streak is waiting.`
                    : state.yesterdayFinders === null
                      ? ''
                      : state.yesterdayFinders <= 3
                        ? `Only ${state.yesterdayFinders} found yesterday’s Mother Lode.`
                        : `${state.yesterdayFinders} found yesterday’s Mother Lode.`}
          </p>
        )}
      </div>
    </main>
  );
};

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Splash />
    </StrictMode>
  );
}
