import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { StateResponse } from '../shared/api';
import { fetchState } from './api';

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
      <p className="sub">{state ? `Day ${state.postDay} · Sheriff: ${state.map.sheriff}` : 'A daily gold rush'}</p>
      <h1>Claim Jumper</h1>
      <p className="pitch">
        Stake three claims. Gold in a plot is split between everyone who digs it. One plot hides the Mother Lode, and only the riddle points to it.
      </p>
      <button className="cta" onClick={(e) => open(e.nativeEvent)}>
        {label}
      </button>
      {state && state.open && (
        <p className="fine">
          {state.players} prospector{state.players === 1 ? '' : 's'} and 30 locals are digging today.
        </p>
      )}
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
