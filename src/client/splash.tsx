import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { StateResponse } from '../shared/api';
import { fetchState } from './api';
import { MapView } from './MapView';
import { DEFAULT_SHERIFF } from '../shared/map';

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

  const sheriff = state ? (state.map.sheriff === DEFAULT_SHERIFF ? state.map.sheriff : `u/${state.map.sheriff}`) : '';
  return (
    <main className="splash">
      {/* Today's map is the hook: a reader sees the game before tapping. */}
      <button className="splash-map" onClick={(e) => open(e.nativeEvent)} aria-label="Open today's map">
        {state && <MapView map={state.map} layer="ground" picks={state.myPicks ?? []} />}
      </button>
      <div className="splash-text">
        <p className="sub">{state ? `Day ${state.postDay} · Sheriff ${sheriff}` : 'A daily gold rush'}</p>
        <h1>Claim Jumper</h1>
        <p className="pitch">Solve the riddle. Stake three plots. Share the gold with whoever digs beside you.</p>
        <button className="cta" onClick={(e) => open(e.nativeEvent)}>
          {label}
        </button>
        {state && state.open && (
          <p className="fine">
            {state.players} prospector{state.players === 1 ? '' : 's'} digging today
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
