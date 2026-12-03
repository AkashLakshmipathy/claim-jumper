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
      ? 'See how the dig went'
      : state.myPicks
        ? 'View your claims'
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
            {state.myPicks
              ? state.myLode
                ? 'You struck the Mother Lode. The split comes at midnight UTC.'
                : 'Your claims are filed. The split comes at midnight UTC.'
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
